"""
NeuroMesh backend API.

A local FastAPI service that turns text / images / video into 3D meshes and
generates seamless PBR-style textures. Everything runs on-device (GPU) using
free, open models.

3D engine:
    - "hunyuan3d" (default): Tencent Hunyuan3D image-to-3D for high-quality,
      watertight geometry. Text-to-3D is a two-stage pipeline
      (text -> image via SDXL-Turbo -> image -> 3D).
    - "shape" (fallback): OpenAI Shap-E. Lower quality but tiny and dependency
      free. Kept as a safety net so the server still boots if the Hunyuan3D
      install is not finished yet. Switch with the ENGINE constant below.

See INSTALL.md / HUNYUAN3D_SETUP.md for the one-time model setup.
"""

import io
import os
import gc
import time
import logging
import tempfile
import threading

import numpy as np
import torch
import trimesh
from PIL import Image
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from pydantic import BaseModel

# ---------------------------------------------------------------------------
# Configuration  (edit these — no need to touch the rest of the file)
# ---------------------------------------------------------------------------

# Which 3D engine to use: "hunyuan3d" (better) or "shape" (fallback, no extra install).
ENGINE = os.environ.get("NEUROMESH_ENGINE", "hunyuan3d")

# Hunyuan3D shape model. "Hunyuan3D-2mini" fits comfortably on a 12 GB GPU.
# NOTE: the subfolder name must match the model repo. Check the current repo
# README if loading fails — Tencent occasionally renames these:
#   tencent/Hunyuan3D-2mini  -> "hunyuan3d-dit-v2-mini-turbo"
#   tencent/Hunyuan3D-2      -> "hunyuan3d-dit-v2-0-turbo"
HUNYUAN_REPO = os.environ.get("NEUROMESH_HUNYUAN_REPO", "tencent/Hunyuan3D-2mini")
HUNYUAN_SUBFOLDER = os.environ.get("NEUROMESH_HUNYUAN_SUBFOLDER", "hunyuan3d-dit-v2-mini-turbo")
HUNYUAN_STEPS = int(os.environ.get("NEUROMESH_HUNYUAN_STEPS", "30"))
# Target triangle count after decimation. Keeps .glb small + browser-friendly.
MESH_MAX_FACES = int(os.environ.get("NEUROMESH_MAX_FACES", "40000"))

# Texture / text-to-image model. SDXL-Turbo is free, fast (1-4 steps) and
# far better than SD 1.5. Use "stabilityai/sd-turbo" instead on <8 GB GPUs.
SD_MODEL = os.environ.get("NEUROMESH_SD_MODEL", "stabilityai/sdxl-turbo")
# Offload SD layers to CPU between calls so it can coexist with the 3D model
# on a 12 GB card. Slightly slower, much safer on VRAM. Set to 0 to disable.
SD_CPU_OFFLOAD = os.environ.get("NEUROMESH_SD_CPU_OFFLOAD", "1") == "1"

# Upload guard rails.
MAX_UPLOAD_MB = int(os.environ.get("NEUROMESH_MAX_UPLOAD_MB", "50"))
VIDEO_EXTS = (".mp4", ".mov", ".webm", ".mkv", ".avi", ".m4v")

# Browser origins allowed to call this API (the local frontend on port 3000).
ALLOWED_ORIGINS = [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
]

logging.basicConfig(level=logging.INFO, format="%(asctime)s  %(levelname)s  %(message)s")
log = logging.getLogger("neuromesh")

device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
DTYPE = torch.float16 if device.type == "cuda" else torch.float32
log.info("Using device: %s (engine=%s)", device, ENGINE)

app = FastAPI(title="NeuroMesh API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)

# The GPU can only run one heavy job at a time; serialise generation requests so
# two concurrent calls can't fight over VRAM and OOM the process.
GPU_LOCK = threading.Lock()

# Lazily-loaded models live here so startup is instant and we only pay for what
# the user actually exercises.
_models: dict = {}


# ---------------------------------------------------------------------------
# Model loaders (lazy)
# ---------------------------------------------------------------------------

def _get_bg_remover():
    """Background remover. Prefers BiRefNet (much cleaner than u2net), with a
    graceful fallback if the model isn't available in the installed rembg."""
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
    """Load the Hunyuan3D image-to-3D pipeline and mesh post-processors."""
    if "hunyuan" not in _models:
        # Hunyuan3D needs a CUDA GPU. Fail early with a clear message instead of
        # crashing deep inside the pipeline with "Torch not compiled with CUDA".
        if device.type != "cuda":
            raise RuntimeError(
                "Hunyuan3D requires a CUDA GPU, but PyTorch reports CUDA is NOT available. "
                "You are almost certainly running a CPU-only PyTorch. Install the CUDA build:\n"
                "  pip install --pre --force-reinstall torch torchvision torchaudio "
                "--index-url https://download.pytorch.org/whl/nightly/cu128\n"
                "Then verify: python -c \"import torch; print(torch.cuda.is_available())\" -> True. "
                "(Or set NEUROMESH_ENGINE=shape to run the CPU-friendly fallback engine.)"
            )

        log.info("Loading Hunyuan3D (%s / %s)...", HUNYUAN_REPO, HUNYUAN_SUBFOLDER)
        # Imported lazily so the server still starts (in "shape" mode) on a box
        # where hy3dgen isn't installed yet.
        from hy3dgen.shapegen import (
            Hunyuan3DDiTFlowMatchingPipeline,
            FaceReducer,
            FloaterRemover,
            DegenerateFaceRemover,
        )

        pipe = Hunyuan3DDiTFlowMatchingPipeline.from_pretrained(
            HUNYUAN_REPO, subfolder=HUNYUAN_SUBFOLDER, device=device.type
        )
        _models["hunyuan"] = {
            "pipe": pipe,
            "clean": (FloaterRemover(), DegenerateFaceRemover()),
            "reduce": FaceReducer(),
        }
        log.info("Hunyuan3D loaded.")
    return _models["hunyuan"]


def _get_shap_e():
    """Fallback engine: OpenAI Shap-E. Only imported if ENGINE == 'shape'."""
    if "shape" not in _models:
        log.info("Loading Shap-E (fallback engine)...")
        from shap_e.diffusion.sample import sample_latents  # noqa: F401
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


def _get_sd():
    """SDXL-Turbo, shared by the texture endpoint and the text->image stage of
    text-to-3D."""
    if "sd" not in _models:
        log.info("Loading %s...", SD_MODEL)
        from diffusers import AutoPipelineForText2Image

        pipe = AutoPipelineForText2Image.from_pretrained(
            SD_MODEL, torch_dtype=DTYPE, variant="fp16" if DTYPE == torch.float16 else None
        )
        if device.type == "cuda" and SD_CPU_OFFLOAD:
            pipe.enable_model_cpu_offload()  # keeps VRAM free for the 3D model
        else:
            pipe = pipe.to(device)
        _models["sd"] = pipe
        log.info("%s loaded.", SD_MODEL)
    return _models["sd"]


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _free_vram():
    gc.collect()
    if device.type == "cuda":
        torch.cuda.empty_cache()


def _mesh_to_glb_bytes(mesh: trimesh.Trimesh) -> bytes:
    """Export a trimesh to in-memory GLB (no temp files left on disk)."""
    return mesh.export(file_type="glb")


def _pick_sharpest_frame(video_path: str, num_samples: int = 12) -> Image.Image:
    """Sample frames across a video and return the sharpest one (highest
    variance-of-Laplacian). Much more reliable than grabbing a fixed timestamp,
    which often lands on a blurry / transitional frame."""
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
        score = cv2.Laplacian(gray, cv2.CV_64F).var()  # focus / sharpness metric
        if score > best_score:
            best_score, best_frame = score, frame
    cap.release()

    if best_frame is None:
        raise HTTPException(status_code=400, detail="Could not read any frame from the video.")
    rgb = cv2.cvtColor(best_frame, cv2.COLOR_BGR2RGB)
    return Image.fromarray(rgb)


def _load_input_image(contents: bytes, filename: str) -> Image.Image:
    """Turn an uploaded image OR video into a single PIL image."""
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

def _image_to_mesh(pil_image: Image.Image) -> bytes:
    """Single-image -> 3D, using the configured engine. Returns GLB bytes."""
    with GPU_LOCK:
        t0 = time.time()

        if ENGINE == "hunyuan3d":
            # Isolate the subject on a clean background — big accuracy win.
            from rembg import remove

            subject = remove(pil_image.convert("RGBA"), session=_get_bg_remover())
            hy = _get_hunyuan()
            result = hy["pipe"](image=subject, num_inference_steps=HUNYUAN_STEPS)
            mesh = result[0] if isinstance(result, (list, tuple)) else result
            # Best-effort cleanup: a failure here (e.g. pymeshlab not available on
            # Windows) must NOT sink the whole generation — return the raw mesh.
            try:
                for step in hy["clean"]:
                    mesh = step(mesh)
                mesh = hy["reduce"](mesh, max_facenum=MESH_MAX_FACES)
            except Exception as exc:  # noqa: BLE001
                log.warning("Mesh post-processing skipped (%s): %s", type(exc).__name__, exc)
        else:
            mesh = _shape_e_image_to_mesh(pil_image)

        n_verts = len(getattr(mesh, "vertices", []))
        n_faces = len(getattr(mesh, "faces", []))
        log.info("Mesh ready: %d verts, %d faces (type=%s)", n_verts, n_faces, type(mesh).__name__)

        glb = _mesh_to_glb_bytes(mesh)
        _free_vram()
        log.info("image->3D done in %.1fs (%d bytes)", time.time() - t0, len(glb))
        return glb


def _text_to_mesh(prompt: str) -> bytes:
    """Text -> 3D. For Hunyuan3D this is text -> image -> 3D."""
    if ENGINE == "hunyuan3d":
        with GPU_LOCK:
            sd = _get_sd()
            image = sd(
                prompt=f"{prompt}, single object, centered, isolated on a plain white background, "
                f"studio product photo, high detail",
                num_inference_steps=4,
                guidance_scale=0.0,
            ).images[0]
            _free_vram()
        # Re-acquires the lock inside; fine, locks are released between stages.
        return _image_to_mesh(image)

    # Shap-E native text-to-3D.
    with GPU_LOCK:
        t0 = time.time()
        mesh = _shape_e_text_to_mesh(prompt)
        glb = _mesh_to_glb_bytes(mesh)
        _free_vram()
        log.info("text->3D done in %.1fs", time.time() - t0)
        return glb


def _generate_texture(prompt: str) -> bytes:
    with GPU_LOCK:
        sd = _get_sd()
        image = sd(
            prompt=f"seamless tileable texture, {prompt}, highly detailed, 4k, flat lighting",
            num_inference_steps=4,
            guidance_scale=0.0,
            height=1024,
            width=1024,
        ).images[0]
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


GLB_HEADERS = {"Content-Disposition": 'inline; filename="model.glb"'}


@app.get("/")
def health():
    return {
        "status": "running",
        "engine": ENGINE,
        "gpu": torch.cuda.is_available(),
        "gpu_name": torch.cuda.get_device_name(0) if torch.cuda.is_available() else None,
    }


@app.post("/generate/text-to-3d")
async def generate_text_to_3d(data: TextPrompt):
    prompt = (data.prompt or "").strip()
    if not prompt:
        raise HTTPException(status_code=400, detail="Prompt is required")
    try:
        glb = await run_in_threadpool(_text_to_mesh, prompt)
        return Response(content=glb, media_type="model/gltf-binary", headers=GLB_HEADERS)
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001
        log.exception("text-to-3d failed")
        raise HTTPException(status_code=500, detail=str(exc))


@app.post("/generate/image-to-3d")
async def generate_image_to_3d(file: UploadFile = File(...)):
    contents = await file.read()
    if not contents:
        raise HTTPException(status_code=400, detail="Empty file")
    if len(contents) > MAX_UPLOAD_MB * 1024 * 1024:
        raise HTTPException(status_code=413, detail=f"File exceeds {MAX_UPLOAD_MB} MB limit")

    try:
        image = _load_input_image(contents, file.filename or "upload")
        glb = await run_in_threadpool(_image_to_mesh, image)
        return Response(content=glb, media_type="model/gltf-binary", headers=GLB_HEADERS)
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
    try:
        png = await run_in_threadpool(_generate_texture, prompt)
        return Response(content=png, media_type="image/png")
    except Exception as exc:  # noqa: BLE001
        log.exception("texture failed")
        raise HTTPException(status_code=500, detail=str(exc))


if __name__ == "__main__":
    import uvicorn

    log.info("Starting NeuroMesh backend... GPU available: %s", torch.cuda.is_available())
    uvicorn.run(app, host="127.0.0.1", port=8000)
