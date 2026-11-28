"""
NeuroMesh backend API.

A local FastAPI service that turns text / images / video into 3D meshes and
generates texture images. Everything runs on-device (GPU) using free, open models.

3D engine:
    - "hunyuan3d" (default): Tencent Hunyuan3D 2.1 shape model (image -> mesh).
      Text-to-3D is two stages: text -> image (FLUX.2 [klein] 4B) -> 3D.
    - "shape" (fallback): OpenAI Shap-E. Lower quality, kept as a safety net.

Hardware this is tuned for: one 12 GB GPU and 16 GB of system RAM. Only one
heavy model lives on the GPU at a time; see _use_gpu_for().

See INSTALL.md / HUNYUAN3D_SETUP.md for the one-time setup.
"""

import io
import os
import sys
import gc
import time
import random
import logging
import tempfile
import threading
from typing import Optional

# ---------------------------------------------------------------------------
# Paths and model caches. Set BEFORE anything imports huggingface_hub, so all
# weights land in backend/models (on this drive) instead of the user profile.
# ---------------------------------------------------------------------------

BACKEND_DIR = os.path.dirname(os.path.abspath(__file__))
MODELS_DIR = os.environ.get("NEUROMESH_MODELS_DIR", os.path.join(BACKEND_DIR, "models"))
os.environ.setdefault("HF_HOME", os.path.join(MODELS_DIR, "hf"))
os.environ.setdefault("HY3DGEN_MODELS", os.path.join(MODELS_DIR, "hy3dgen"))
os.environ.setdefault("U2NET_HOME", os.path.join(MODELS_DIR, "rembg"))

# Hunyuan3D 2.1 is not a pip package: point at the repo's hy3dshape folder.
HUNYUAN_CODE = os.environ.get(
    "NEUROMESH_HUNYUAN_CODE",
    os.path.normpath(os.path.join(BACKEND_DIR, "..", "..", "Hunyuan3D-2.1", "hy3dshape")),
)
if os.path.isdir(HUNYUAN_CODE) and HUNYUAN_CODE not in sys.path:
    sys.path.insert(0, HUNYUAN_CODE)

import numpy as np
import torch
import trimesh
from PIL import Image
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from pydantic import BaseModel

# ---------------------------------------------------------------------------
# Configuration (environment variables; defaults suit a 12 GB card)
# ---------------------------------------------------------------------------

ENGINE = os.environ.get("NEUROMESH_ENGINE", "hunyuan3d")

HUNYUAN_REPO = os.environ.get("NEUROMESH_HUNYUAN_REPO", "tencent/Hunyuan3D-2.1")
HUNYUAN_SUBFOLDER = os.environ.get("NEUROMESH_HUNYUAN_SUBFOLDER", "hunyuan3d-dit-v2-1")
HUNYUAN_STEPS = int(os.environ.get("NEUROMESH_HUNYUAN_STEPS", "30"))
HUNYUAN_OCTREE = int(os.environ.get("NEUROMESH_OCTREE_RESOLUTION", "384"))
HUNYUAN_FLASHVDM = os.environ.get("NEUROMESH_FLASHVDM", "1") == "1"
MESH_MAX_FACES = int(os.environ.get("NEUROMESH_MAX_FACES", "40000"))

# Text -> image: "flux2-klein" (default) or "sdxl-turbo" (lighter fallback).
T2I_MODEL = os.environ.get("NEUROMESH_T2I_MODEL", "flux2-klein")
FLUX_REPO = os.environ.get("NEUROMESH_FLUX_REPO", "black-forest-labs/FLUX.2-klein-4B")
# FLUX is quantised to 4-bit once and saved here, so it fits 12 GB VRAM and
# 16 GB RAM and reloads quickly. Delete the folder to re-quantise.
FLUX_LOCAL = os.path.join(MODELS_DIR, "flux2-klein-4b-nf4")
SD_MODEL = os.environ.get("NEUROMESH_SD_MODEL", "stabilityai/sdxl-turbo")

MAX_UPLOAD_MB = int(os.environ.get("NEUROMESH_MAX_UPLOAD_MB", "50"))
VIDEO_EXTS = (".mp4", ".mov", ".webm", ".mkv", ".avi", ".m4v")

ALLOWED_ORIGINS = [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
]

logging.basicConfig(level=logging.INFO, format="%(asctime)s  %(levelname)s  %(message)s")
log = logging.getLogger("neuromesh")

device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
DTYPE = torch.float16 if device.type == "cuda" else torch.float32
log.info("Using device: %s (engine=%s, t2i=%s)", device, ENGINE, T2I_MODEL)

app = FastAPI(title="NeuroMesh API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
    expose_headers=["X-NeuroMesh-Seed"],
)

# One heavy job at a time. Re-entrant so text-to-3D can hold it across both
# stages (text -> image -> mesh) without another request slipping in between.
GPU_LOCK = threading.RLock()

_models: dict = {}


# ---------------------------------------------------------------------------
# GPU residency: one heavy model on the card at a time
# ---------------------------------------------------------------------------

def _free_vram():
    gc.collect()
    if device.type == "cuda":
        torch.cuda.empty_cache()


def _use_gpu_for(name: str):
    """Make room on the GPU for `name` ("hunyuan" or "t2i").

    Hunyuan3D 2.1 (~7.4 GB) and FLUX.2 klein in 4-bit (~5 GB + activations)
    do not fit together on 12 GB. Hunyuan is parked in system RAM while the
    image model runs; the 4-bit image model cannot move to RAM, so it is
    dropped and reloaded from its saved 4-bit copy next time (a few seconds).
    """
    if device.type != "cuda":
        return
    if name == "t2i":
        hy = _models.get("hunyuan")
        if hy and hy.get("on_gpu"):
            log.info("Parking Hunyuan3D in system RAM.")
            hy["pipe"].to(device="cpu")
            hy["on_gpu"] = False
            _free_vram()
    elif name == "hunyuan":
        if T2I_MODEL == "flux2-klein" and "t2i" in _models:
            log.info("Releasing FLUX.2 klein from the GPU.")
            del _models["t2i"]
            _free_vram()
        hy = _models.get("hunyuan")
        if hy and not hy.get("on_gpu"):
            hy["pipe"].to(device="cuda")
            hy["on_gpu"] = True


# ---------------------------------------------------------------------------
# Model loaders (lazy)
# ---------------------------------------------------------------------------

def hunyuan_available() -> bool:
    try:
        import hy3dshape  # noqa: F401
        return True
    except Exception:  # noqa: BLE001
        return False


def _get_bg_remover():
    """BiRefNet background remover, with u2net as a fallback."""
    if "bg" not in _models:
        from rembg import new_session

        for model_name in ("birefnet-general", "u2net"):
            try:
                _models["bg"] = new_session(model_name)
                log.info("Background remover: %s", model_name)
                break
            except Exception as exc:  # noqa: BLE001
                log.warning("Could not load rembg '%s' (%s); trying next.", model_name, exc)
        if "bg" not in _models:
            raise RuntimeError("No rembg model could be loaded.")
    return _models["bg"]


def _get_hunyuan():
    """Load the Hunyuan3D 2.1 shape pipeline and mesh post-processors."""
    if "hunyuan" not in _models:
        if device.type != "cuda":
            raise RuntimeError(
                "Hunyuan3D needs a CUDA GPU, but PyTorch reports CUDA is not available. "
                "Install the CUDA build of PyTorch (see INSTALL.md), or set "
                "NEUROMESH_ENGINE=shape for the fallback engine."
            )
        if not hunyuan_available():
            raise RuntimeError(
                f"Hunyuan3D 2.1 code not found at {HUNYUAN_CODE}. Clone "
                "https://github.com/Tencent-Hunyuan/Hunyuan3D-2.1 next to the project, "
                "or set NEUROMESH_HUNYUAN_CODE to its hy3dshape folder (see HUNYUAN3D_SETUP.md)."
            )

        log.info("Loading Hunyuan3D (%s / %s)...", HUNYUAN_REPO, HUNYUAN_SUBFOLDER)
        from hy3dshape.pipelines import Hunyuan3DDiTFlowMatchingPipeline
        from hy3dshape.postprocessors import FaceReducer, FloaterRemover, DegenerateFaceRemover

        pipe = Hunyuan3DDiTFlowMatchingPipeline.from_pretrained(
            HUNYUAN_REPO, subfolder=HUNYUAN_SUBFOLDER, device="cuda", dtype=torch.float16
        )
        if HUNYUAN_FLASHVDM:
            try:
                # Faster surface extraction in the VAE decoder.
                pipe.enable_flashvdm(mc_algo="mc")
            except Exception as exc:  # noqa: BLE001
                log.warning("FlashVDM not enabled (%s): %s", type(exc).__name__, exc)
        _models["hunyuan"] = {
            "pipe": pipe,
            "on_gpu": True,
            "clean": (FloaterRemover(), DegenerateFaceRemover()),
            "reduce": FaceReducer(),
        }
        log.info("Hunyuan3D loaded.")
    return _models["hunyuan"]


def _get_shap_e():
    """Fallback engine: OpenAI Shap-E. Only imported if ENGINE == 'shape'."""
    if "shape" not in _models:
        log.info("Loading Shap-E (fallback engine)...")
        from shap_e.diffusion.gaussian_diffusion import diffusion_from_config
        from shap_e.models.download import load_config, load_model

        _models["shape"] = {
            "xm": load_model("transmitter", device=device),
            "text": load_model("text300M", device=device),
            "image": load_model("image300M", device=device),
            "diffusion": diffusion_from_config(load_config("diffusion")),
        }
        log.info("Shap-E loaded.")
    return _models["shape"]


# Only the diffusers-format folders. The repo also ships a 7.75 GB single-file
# copy of the transformer at its root, which diffusers does not need.
FLUX_PATTERNS = ["model_index.json", "scheduler/*", "text_encoder/*", "tokenizer/*",
                 "transformer/*", "vae/*"]


def flux_ready() -> bool:
    return os.path.isfile(os.path.join(FLUX_LOCAL, "model_index.json"))


def quantize_flux() -> str:
    """Download FLUX.2 klein (bf16, ~16 GB), quantise transformer and text
    encoder to 4-bit NF4 on the GPU, and save the result (~5 GB) to FLUX_LOCAL.
    Returns the snapshot path of the full-precision download, which the caller
    may delete afterwards."""
    from huggingface_hub import snapshot_download
    from diffusers import Flux2KleinPipeline
    from diffusers.quantizers import PipelineQuantizationConfig

    src = snapshot_download(FLUX_REPO, allow_patterns=FLUX_PATTERNS)
    log.info("Quantising FLUX.2 klein to 4-bit (one time only)...")
    bf16 = torch.bfloat16
    quant = PipelineQuantizationConfig(
        quant_backend="bitsandbytes_4bit",
        quant_kwargs={"load_in_4bit": True, "bnb_4bit_quant_type": "nf4", "bnb_4bit_compute_dtype": bf16},
        components_to_quantize=["transformer", "text_encoder"],
    )
    pipe = Flux2KleinPipeline.from_pretrained(src, torch_dtype=bf16, quantization_config=quant)
    pipe.save_pretrained(FLUX_LOCAL)
    del pipe
    _free_vram()
    log.info("Saved 4-bit FLUX.2 klein to %s", FLUX_LOCAL)
    return src


def _load_flux():
    from diffusers import Flux2KleinPipeline

    if not flux_ready():
        log.info("FLUX.2 klein not prepared yet; preparing now (run download_models.bat to do this ahead of time).")
        quantize_flux()
    log.info("Loading FLUX.2 klein (4-bit) from %s", FLUX_LOCAL)
    pipe = Flux2KleinPipeline.from_pretrained(FLUX_LOCAL, torch_dtype=torch.bfloat16)
    pipe.to("cuda")
    return pipe


def _load_sdxl():
    from diffusers import AutoPipelineForText2Image

    pipe = AutoPipelineForText2Image.from_pretrained(
        SD_MODEL, torch_dtype=DTYPE, variant="fp16" if DTYPE == torch.float16 else None
    )
    if device.type == "cuda":
        pipe.enable_model_cpu_offload()  # coexists with the 3D model
    return pipe


def _get_t2i():
    """Text -> image model, shared by text-to-3D and the texture endpoint."""
    _use_gpu_for("t2i")
    if "t2i" not in _models:
        t0 = time.time()
        _models["t2i"] = _load_flux() if T2I_MODEL == "flux2-klein" else _load_sdxl()
        log.info("%s ready in %.1fs", T2I_MODEL, time.time() - t0)
    return _models["t2i"]


def _text_to_image(prompt: str, seed: int, size: int) -> Image.Image:
    pipe = _get_t2i()
    gen = torch.Generator(device="cuda" if device.type == "cuda" else "cpu").manual_seed(seed)
    if T2I_MODEL == "flux2-klein":
        return pipe(prompt=prompt, height=size, width=size, guidance_scale=1.0,
                    num_inference_steps=4, generator=gen).images[0]
    return pipe(prompt=prompt, height=size, width=size, guidance_scale=0.0,
                num_inference_steps=4, generator=gen).images[0]


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _new_seed(seed: Optional[int]) -> int:
    return int(seed) if seed is not None else random.randint(0, 2**31 - 1)


def _mesh_to_glb_bytes(mesh: trimesh.Trimesh) -> bytes:
    return mesh.export(file_type="glb")


def _pick_sharpest_frame(video_path: str, num_samples: int = 12) -> Image.Image:
    """Sample frames across a video and return the sharpest one (highest
    variance-of-Laplacian)."""
    import cv2

    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        raise HTTPException(status_code=400, detail="Could not open video file.")

    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) or 0
    best_frame, best_score = None, -1.0
    indices = (
        np.linspace(0, max(total - 1, 0), num=min(num_samples, max(total, 1)), dtype=int)
        if total > 0
        else range(num_samples)
    )
    for idx in indices:
        if total > 0:
            cap.set(cv2.CAP_PROP_POS_FRAMES, int(idx))
        ok, frame = cap.read()
        if not ok or frame is None:
            continue
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        score = cv2.Laplacian(gray, cv2.CV_64F).var()
        if score > best_score:
            best_score, best_frame = score, frame
    cap.release()

    if best_frame is None:
        raise HTTPException(status_code=400, detail="Could not read any frame from the video.")
    return Image.fromarray(cv2.cvtColor(best_frame, cv2.COLOR_BGR2RGB))


def _load_input_image(contents: bytes, filename: str) -> Image.Image:
    """Turn an uploaded image OR video into a single PIL image. Runs in a worker
    thread: video decoding is slow and must not block the event loop."""
    if filename.lower().endswith(VIDEO_EXTS):
        with tempfile.NamedTemporaryFile(suffix=os.path.splitext(filename)[1], delete=False) as tmp:
            tmp.write(contents)
            tmp_path = tmp.name
        try:
            return _pick_sharpest_frame(tmp_path)
        finally:
            try:
                os.remove(tmp_path)
            except OSError:
                pass
    try:
        return Image.open(io.BytesIO(contents)).convert("RGB")
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=400, detail=f"Unsupported or corrupt image: {exc}")


# ---------------------------------------------------------------------------
# Core generation (runs under GPU_LOCK, off the event loop)
# ---------------------------------------------------------------------------

def _image_to_mesh(pil_image: Image.Image, seed: int) -> bytes:
    """Single image -> 3D with the configured engine. Returns GLB bytes."""
    with GPU_LOCK:
        t0 = time.time()

        if ENGINE == "hunyuan3d":
            from rembg import remove

            subject = remove(pil_image.convert("RGBA"), session=_get_bg_remover())
            hy = _get_hunyuan()
            _use_gpu_for("hunyuan")
            gen = torch.Generator(device="cuda").manual_seed(seed)
            result = hy["pipe"](
                image=subject,
                num_inference_steps=HUNYUAN_STEPS,
                octree_resolution=HUNYUAN_OCTREE,
                generator=gen,
            )
            mesh = result[0] if isinstance(result, (list, tuple)) else result
            if isinstance(mesh, (list, tuple)):
                mesh = mesh[0]
            # Best-effort cleanup: a failure here must not sink the generation.
            try:
                for step in hy["clean"]:
                    mesh = step(mesh)
                mesh = hy["reduce"](mesh, max_facenum=MESH_MAX_FACES)
            except Exception as exc:  # noqa: BLE001
                log.warning("Mesh post-processing skipped (%s): %s", type(exc).__name__, exc)
        else:
            torch.manual_seed(seed)
            mesh = _shape_e_image_to_mesh(pil_image)

        log.info("Mesh ready: %d verts, %d faces",
                 len(getattr(mesh, "vertices", [])), len(getattr(mesh, "faces", [])))
        glb = _mesh_to_glb_bytes(mesh)
        _free_vram()
        log.info("image->3D done in %.1fs (%d bytes, seed=%d)", time.time() - t0, len(glb), seed)
        return glb


def _text_to_mesh(prompt: str, seed: int) -> bytes:
    """Text -> 3D. For Hunyuan3D this is text -> image -> 3D, under one lock."""
    with GPU_LOCK:
        if ENGINE == "hunyuan3d":
            t0 = time.time()
            image = _text_to_image(
                f"{prompt}. A single object, centred and fully in frame, on a plain white "
                f"background, soft even studio lighting, product photo.",
                seed, 1024,
            )
            log.info("text->image done in %.1fs", time.time() - t0)
            return _image_to_mesh(image, seed)

        t0 = time.time()
        torch.manual_seed(seed)
        mesh = _shape_e_text_to_mesh(prompt)
        glb = _mesh_to_glb_bytes(mesh)
        _free_vram()
        log.info("text->3D done in %.1fs", time.time() - t0)
        return glb


def _generate_texture(prompt: str, seed: int) -> bytes:
    with GPU_LOCK:
        image = _text_to_image(
            f"Seamless tileable texture of {prompt}, flat even lighting, top-down, highly detailed.",
            seed, 1024,
        )
        buf = io.BytesIO()
        image.save(buf, format="PNG")
        _free_vram()
        return buf.getvalue()


# ----- Shap-E fallback implementation --------------------------------------

def _shape_e_to_trimesh(shap_mesh) -> trimesh.Trimesh:
    verts = np.asarray(shap_mesh.verts)
    faces = np.asarray(shap_mesh.faces)
    colors = None
    ch = shap_mesh.vertex_channels
    if all(k in ch for k in ("R", "G", "B")):
        colors = np.stack([np.array(ch["R"]), np.array(ch["G"]), np.array(ch["B"])], axis=1)
        colors = np.clip(colors * 255.0, 0, 255).astype(np.uint8)
    return trimesh.Trimesh(vertices=verts, faces=faces, vertex_colors=colors)


def _shape_e_text_to_mesh(prompt: str) -> trimesh.Trimesh:
    from shap_e.diffusion.sample import sample_latents
    from shap_e.util.notebooks import decode_latent_mesh

    m = _get_shap_e()
    latents = sample_latents(
        batch_size=1, model=m["text"], diffusion=m["diffusion"], guidance_scale=15.0,
        model_kwargs=dict(texts=[prompt]), progress=True, clip_denoised=True,
        use_fp16=(device.type == "cuda"), use_karras=True, karras_steps=128,
        sigma_min=1e-3, sigma_max=160, s_churn=0,
    )
    return _shape_e_to_trimesh(decode_latent_mesh(m["xm"], latents[0]).tri_mesh())


def _shape_e_image_to_mesh(pil_image: Image.Image) -> trimesh.Trimesh:
    from shap_e.diffusion.sample import sample_latents
    from shap_e.util.notebooks import decode_latent_mesh
    from rembg import remove

    img = remove(pil_image.convert("RGBA"), session=_get_bg_remover()).convert("RGB")
    m = _get_shap_e()
    latents = sample_latents(
        batch_size=1, model=m["image"], diffusion=m["diffusion"], guidance_scale=4.0,
        model_kwargs=dict(images=[img]), progress=True, clip_denoised=True,
        use_fp16=(device.type == "cuda"), use_karras=True, karras_steps=128,
        sigma_min=1e-3, sigma_max=160, s_churn=0,
    )
    return _shape_e_to_trimesh(decode_latent_mesh(m["xm"], latents[0]).tri_mesh())


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------

class TextPrompt(BaseModel):
    prompt: str
    seed: Optional[int] = None


def _glb_response(glb: bytes, seed: int) -> Response:
    return Response(
        content=glb,
        media_type="model/gltf-binary",
        headers={"Content-Disposition": 'inline; filename="model.glb"', "X-NeuroMesh-Seed": str(seed)},
    )


@app.get("/")
def health():
    cuda = torch.cuda.is_available()
    ready = hunyuan_available() if ENGINE == "hunyuan3d" else True
    return {
        "status": "running" if ready else "engine-missing",
        "engine": f"{ENGINE} ({HUNYUAN_REPO.split('/')[-1]})" if ENGINE == "hunyuan3d" else ENGINE,
        "engine_ready": ready,
        "text_to_image": T2I_MODEL,
        "gpu": cuda,
        "gpu_name": torch.cuda.get_device_name(0) if cuda else None,
        "vram_gb": round(torch.cuda.get_device_properties(0).total_memory / 2**30, 1) if cuda else None,
    }


@app.post("/generate/text-to-3d")
async def generate_text_to_3d(data: TextPrompt):
    prompt = (data.prompt or "").strip()
    if not prompt:
        raise HTTPException(status_code=400, detail="Prompt is required")
    seed = _new_seed(data.seed)
    try:
        glb = await run_in_threadpool(_text_to_mesh, prompt, seed)
        return _glb_response(glb, seed)
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001
        log.exception("text-to-3d failed")
        raise HTTPException(status_code=500, detail=str(exc))


@app.post("/generate/image-to-3d")
async def generate_image_to_3d(file: UploadFile = File(...), seed: Optional[int] = Form(None)):
    contents = await file.read()
    if not contents:
        raise HTTPException(status_code=400, detail="Empty file")
    if len(contents) > MAX_UPLOAD_MB * 1024 * 1024:
        raise HTTPException(status_code=413, detail=f"File exceeds {MAX_UPLOAD_MB} MB limit")
    seed = _new_seed(seed)
    try:
        image = await run_in_threadpool(_load_input_image, contents, file.filename or "upload")
        glb = await run_in_threadpool(_image_to_mesh, image, seed)
        return _glb_response(glb, seed)
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001
        log.exception("image-to-3d failed")
        raise HTTPException(status_code=500, detail=str(exc))


@app.post("/generate/texture")
async def generate_texture(data: TextPrompt):
    prompt = (data.prompt or "").strip()
    if not prompt:
        raise HTTPException(status_code=400, detail="Prompt is required")
    seed = _new_seed(data.seed)
    try:
        png = await run_in_threadpool(_generate_texture, prompt, seed)
        return Response(content=png, media_type="image/png", headers={"X-NeuroMesh-Seed": str(seed)})
    except Exception as exc:  # noqa: BLE001
        log.exception("texture failed")
        raise HTTPException(status_code=500, detail=str(exc))


if __name__ == "__main__":
    import uvicorn

    log.info("Starting NeuroMesh backend... GPU available: %s", torch.cuda.is_available())
    uvicorn.run(app, host="127.0.0.1", port=8000)
