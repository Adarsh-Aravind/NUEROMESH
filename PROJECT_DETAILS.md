# NeuroMesh — Technical Documentation

## 1. Project Overview

NeuroMesh is a locally-hosted web platform that generates 3D models from **text**, **images**, or **video**, using free/open generative AI models. Everything runs on the user's GPU, so there is no cloud dependency, no API cost, and no network latency during generation.

**Feature summary**
*   **Text-to-3D** — a prompt is rendered to a reference image, then reconstructed into geometry.
*   **Image-to-3D** — a single photo is reconstructed into a mesh.
*   **Video-to-3D** — the backend selects the sharpest frame from a clip, then runs image-to-3D.
*   **AI texture generation** — seamless texture images from a text prompt.
*   **Real-time material editor** — color / roughness / metalness adjusted live in the viewer.

---

## 2. Architecture

The system is a **client–server** application.

### A. Frontend (static web app)
*   **Stack**: HTML5, CSS3, and vanilla JavaScript (ES modules). No build step, no Node.js.
*   **3D engine**: Three.js, loaded in the browser via a native `<script type="importmap">` pointing at a CDN (`unpkg.com/three@0.160.0`).
*   **Hosting**: a minimal Python static server (`Frontend/server_nocache.py`) serves the pages on port 3000 with caching disabled (so edits show up immediately during development).
*   **Responsibilities**: UI, calling the backend REST API, loading the returned `.glb`, computing vertex normals, applying image-based lighting, and exporting the model.

### B. Backend (AI service)
*   **Framework**: FastAPI + Uvicorn. Chosen for speed and clean typing. Heavy inference runs in a thread pool so the event loop stays responsive, and a GPU lock serialises requests to protect VRAM.
*   **Models** (all free / open, lazily loaded):
    *   **Hunyuan3D (Tencent)** — image-to-3D reconstruction producing watertight, higher-quality geometry than earlier implicit-function methods.
    *   **FLUX.2 [klein] 4B (Black Forest Labs, Apache-2.0)**, quantised to 4-bit NF4: 4-step text→image, used for texture generation *and* the text→image stage of text-to-3D. SDXL-Turbo remains as a lighter option.
    *   **BiRefNet** (via `rembg`) — background removal to isolate the subject before reconstruction (with a `u2net` fallback).
    *   **OpenCV** — video frame sampling and sharpness scoring.
*   **Compute**: PyTorch with CUDA. Stable PyTorch builds for CUDA 12.8 support RTX 50-series (Blackwell); developed on PyTorch 2.11 + cu128 and Python 3.10.

### C. Fallback engine
The backend ships with a selectable **Shap-E** engine (`ENGINE="shape"`). It is lower quality but has no heavy install, so the server still boots and demos even before the Hunyuan3D setup is complete.

---

## 3. Pipelines

### Text-to-3D
```
prompt ──▶ FLUX.2 klein (text→image) ──▶ BiRefNet (isolate subject) ──▶ Hunyuan3D (image→3D) ──▶ .glb
```
Rendering the prompt to an image first, then reconstructing it, produces far cleaner geometry than direct text-to-3D.

### Image-to-3D
```
image ──▶ BiRefNet (isolate subject) ──▶ Hunyuan3D (image→3D) ──▶ mesh cleanup / decimation ──▶ .glb
```

### Video-to-3D
```
video ──▶ OpenCV samples N frames ──▶ pick sharpest (variance of Laplacian) ──▶ [image-to-3D pipeline]
```
This is an **honest** description of the feature: it is single-frame reconstruction with automatic best-frame selection, **not** multi-view photogrammetry. Frame selection happens server-side, which is more reliable than the browser grabbing a fixed timestamp (which often lands on a blurry frame).

### Mesh post-processing
Hunyuan3D output is cleaned with floater removal and degenerate-face removal, then decimated to a triangle budget (`MESH_MAX_FACES`, default 40k) to keep `.glb` files small and smooth to load in the browser.

---

## 4. Design Decisions

### Why Hunyuan3D over Shap-E?
The project originally used Shap-E, which is fast (~15 s) but produces "blobby", low-polygon meshes because it decodes an implicit function at a fixed grid resolution. Hunyuan3D reconstructs sharper, watertight geometry at the cost of a heavier install and longer runtime. Shap-E is retained as a zero-setup fallback.

### Why SDXL-Turbo over Stable Diffusion 1.5?
The original texture model (`runwayml/stable-diffusion-v1-5`) was **removed from Hugging Face** and no longer loads. SDXL-Turbo is free, higher quality, and generates in 1–4 steps (`guidance_scale=0`), so it is actually *faster* than the old 20-step SD 1.5 pass while producing better textures. It is reused for the text→image stage of text-to-3D.

### VRAM management (12 GB budget)
Models are loaded lazily and SDXL-Turbo can be offloaded to CPU between calls (`NEUROMESH_SD_CPU_OFFLOAD=1`) so it coexists with the 3D model. VRAM is freed (`torch.cuda.empty_cache()`) after each job.

### Rendering the mesh well (the "glossy" viewer)
Generated meshes export without normals, so the viewer calls `computeVertexNormals()` on load — without this, lighting fails and models render flat black. The viewer uses real-time `RoomEnvironment` image-based lighting so materials pick up realistic reflections.

---

## 5. Known Limitations & Honest Caveats

*   **Texture ≠ automatic PBR mapping.** The texture endpoint generates a *texture image*. Applying it as a properly UV-mapped PBR material is a manual/viewer-side step, not automatic UV unwrapping.
*   **Video-to-3D is single-frame**, as described above — not true multi-view reconstruction.
*   **First run is slow**: models download several GB and compile CUDA kernels the first time.

---

## 6. Future Improvements

1.  **Multi-view reconstruction** — feed several video frames into a multi-view 3D model for true geometry recovery instead of single-frame.
2.  **Automatic UV + PBR texturing** — enable Hunyuan3D's texture-paint pipeline (requires building its custom CUDA rasterizer) so meshes come out fully textured.
3.  **Gaussian Splatting viewer** — real-time high-fidelity rendering.
4.  **Job queue + progress streaming** — WebSocket progress updates and a proper queue for multiple users.
