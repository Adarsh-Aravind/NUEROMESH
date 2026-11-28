# NeuroMesh — Team Guide

**Project:** NeuroMesh (AI 3D model generation & editing)
**Overview:** A web application that uses AI to generate 3D models from text prompts, images, or video, and lets you edit materials in real time. Everything runs locally on the GPU.

---

## System Requirements (Important)

*   **GPU**: NVIDIA, ~12 GB VRAM recommended (developed on an RTX 5070). Without a CUDA GPU, generation is impractically slow.
*   **RAM**: 16 GB minimum.
*   **OS**: Windows 10/11.
*   **Software**: **Python 3.10** and **Git**. *(No Node.js — the frontend is static and CDN-based.)*

---

## Installation

Full steps are in [INSTALL.md](./INSTALL.md) and [HUNYUAN3D_SETUP.md](./HUNYUAN3D_SETUP.md). Short version:

```powershell
# 1. Backend + AI
cd backend
setup_gpu.bat          # venv (Python 3.10) + PyTorch cu128 + deps + Hunyuan3D 2.1 code
download_models.bat    # all model weights, one time (~25 GB download)
#   then install Hunyuan3D  -> see HUNYUAN3D_SETUP.md

# 2. Frontend needs no install (static site)
```

> **No Hunyuan3D yet?** Run on the fallback engine so you can still demo:
> `\$env:NEUROMESH_ENGINE = "shape"` then `pip install git+https://github.com/openai/shap-e.git`.

---

## Running (two terminals)

**Terminal 1 — Backend**
```powershell
cd backend
run_server.bat
```
Wait for `Uvicorn running on http://127.0.0.1:8000` and `GPU available: True`.

**Terminal 2 — Frontend**
```powershell
cd Frontend
run_frontend.bat
```
Then open [http://localhost:3000](http://localhost:3000).

---

## Features & How to Demo

### 1. Text-to-3D
Type a prompt (e.g. *"A wooden chair"*) and generate. Under the hood: FLUX.2 klein renders a reference image, then Hunyuan3D 2.1 reconstructs the mesh. Takes up to ~1 minute the first time.

### 2. Image-to-3D
Drag & drop a photo (JPG/PNG) of a single clear object. The background is removed automatically and the object is reconstructed.

### 3. Video-to-3D
Drag a short `.mp4`. The **backend** samples frames and automatically picks the **sharpest** one, then reconstructs it. *(This is smart single-frame reconstruction — not multi-view photogrammetry.)*

### 4. AI Texture Generation
In the Material panel, type a texture prompt (e.g. *"Rusty metal"*). FLUX.2 klein generates a seamless texture image you can apply to the model.

### 5. Manual Material Editing
Use the color swatches / picker and the roughness & metalness controls to adjust the look live in the viewer.

---

## Troubleshooting

*   **"Failed to fetch"** — the backend (Terminal 1) isn't running.
*   **CUDA out of memory** — restart `python server.py`; or set `NEUROMESH_OCTREE_RESOLUTION=256`.
*   **Port busy** — `taskkill /F /IM python.exe /T` in an Admin terminal.
*   **Hunyuan3D won't install** — see HUNYUAN3D_SETUP.md, or switch to the Shap-E fallback for the demo.

---

**Good luck with the presentation!**
