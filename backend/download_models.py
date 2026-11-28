"""
Download (and prepare) every model NeuroMesh needs, ahead of time.

    python download_models.py            # download whatever is missing
    python download_models.py --check    # only report what is present / missing
    python download_models.py --skip-flux
    python download_models.py --keep-flux-original

Everything lands in backend/models (same paths the server uses):
    models/rembg                     BiRefNet background remover   ~1 GB
    models/hy3dgen/tencent/...       Hunyuan3D 2.1 shape model     ~7.4 GB
    models/flux2-klein-4b-nf4        FLUX.2 klein, 4-bit           ~5 GB
FLUX is downloaded at full precision (~16 GB), quantised to 4-bit on the GPU,
saved, and the full-precision copy is then deleted. Interrupted downloads
resume when you run this again.
"""

import argparse
import os
import shutil
import sys
import time

# server.py sets the cache locations and the Hunyuan3D code path on import.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import server  # noqa: E402

GB = 1024 ** 3
HY_CKPT = os.path.join(os.environ["HY3DGEN_MODELS"], server.HUNYUAN_REPO, server.HUNYUAN_SUBFOLDER, "model.fp16.ckpt")
BIREFNET = os.path.join(os.environ["U2NET_HOME"], "birefnet-general.onnx")


def free_gb(path: str) -> float:
    os.makedirs(path, exist_ok=True)
    return shutil.disk_usage(path).free / GB


def size_gb(path: str) -> float:
    return os.path.getsize(path) / GB if os.path.isfile(path) else 0.0


def status() -> dict:
    return {
        "birefnet": size_gb(BIREFNET) > 0.9,
        "hunyuan": size_gb(HY_CKPT) > 7.0,
        "flux": server.flux_ready(),
    }


def report():
    s = status()
    print("\nModel status (backend/models):")
    print(f"  BiRefNet background remover   {'ready' if s['birefnet'] else 'missing'}   ({size_gb(BIREFNET):.2f} GB on disk)")
    print(f"  Hunyuan3D 2.1 shape model     {'ready' if s['hunyuan'] else 'missing'}   ({size_gb(HY_CKPT):.2f} GB on disk)")
    print(f"  FLUX.2 klein (4-bit)          {'ready' if s['flux'] else 'missing'}")
    print(f"  Free space on that drive:     {free_gb(server.MODELS_DIR):.1f} GB")
    print(f"  Hunyuan3D 2.1 code:           {'found' if server.hunyuan_available() else 'MISSING'} ({server.HUNYUAN_CODE})")
    print(f"  CUDA GPU:                     {server.torch.cuda.get_device_name(0) if server.torch.cuda.is_available() else 'NOT available'}\n")
    return s


def step(title):
    print(f"\n== {title} " + "=" * max(0, 60 - len(title)), flush=True)
    return time.time()


def get_birefnet():
    t = step("BiRefNet background remover (~1 GB, verified by hash)")
    from rembg import new_session
    new_session("birefnet-general")  # downloads + hash-checks into U2NET_HOME
    print(f"   done in {time.time() - t:.0f}s")


def get_hunyuan():
    t = step("Hunyuan3D 2.1 shape model (~7.4 GB)")
    if not server.hunyuan_available():
        sys.exit(f"   Hunyuan3D 2.1 code not found at {server.HUNYUAN_CODE}. Run setup_gpu.bat first.")
    from hy3dshape.utils.utils import smart_load_model
    smart_load_model(server.HUNYUAN_REPO, subfolder=server.HUNYUAN_SUBFOLDER, use_safetensors=False, variant="fp16")
    if size_gb(HY_CKPT) < 7.0:
        sys.exit("   Download looks incomplete. Run this script again to resume.")
    print(f"   done in {time.time() - t:.0f}s")


def get_flux(keep_original: bool):
    t = step("FLUX.2 klein: download ~16 GB, shrink to ~5 GB")
    if not server.torch.cuda.is_available():
        sys.exit("   Quantising FLUX needs the CUDA GPU, and PyTorch can't see it.")
    need = 23.0
    have = free_gb(server.MODELS_DIR)
    if have < need:
        sys.exit(f"   Not enough disk space: {have:.1f} GB free, about {need:.0f} GB needed while preparing "
                 f"(it drops to ~5 GB afterwards). Free some space and run again, or use --skip-flux.")
    src = server.quantize_flux()
    if not keep_original:
        from huggingface_hub import scan_cache_dir
        cache = scan_cache_dir()
        revs = [r.commit_hash for repo in cache.repos if repo.repo_id == server.FLUX_REPO for r in repo.revisions]
        if revs:
            plan = cache.delete_revisions(*revs)
            print(f"   Removing the full-precision copy ({plan.expected_freed_size / GB:.1f} GB)...")
            plan.execute()
    print(f"   done in {time.time() - t:.0f}s  (source was {src})")


def main():
    ap = argparse.ArgumentParser(description="Download NeuroMesh models.")
    ap.add_argument("--check", action="store_true", help="only report status")
    ap.add_argument("--skip-flux", action="store_true", help="skip FLUX.2 klein (text-to-image)")
    ap.add_argument("--keep-flux-original", action="store_true", help="keep the 16 GB full-precision FLUX download")
    args = ap.parse_args()

    s = report()
    if args.check:
        return
    get_birefnet()  # always: rembg hash-checks the file and re-downloads only if it is bad
    if not s["hunyuan"]:
        get_hunyuan()
    if not args.skip_flux and server.T2I_MODEL == "flux2-klein" and not s["flux"]:
        get_flux(args.keep_flux_original)
    print("\nAll done.")
    report()


if __name__ == "__main__":
    main()
