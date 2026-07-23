# NeuroMesh

![Status](https://img.shields.io/badge/Status-Active-green) ![Tech](https://img.shields.io/badge/Tech-Three.js%20%7C%20FastAPI%20%7C%20PyTorch%20%7C%20Hunyuan3D-blue)

An AI-powered web application that generates 3D models and textures from text prompts, images, or video. It runs generative AI models entirely on local GPU hardware and renders the results in a browser-based WebGL viewer for real-time inspection and material editing.

> **Note:** the repository folder is named `Nueromesh` (a historical typo); the project itself is **NeuroMesh**.

## Key Features

*   **Text-to-3D**: Generate a 3D mesh from a text prompt. The prompt is first rendered to a reference image (SDXL-Turbo), which is then reconstructed into geometry.
*   **Image-to-3D**: Upload a photo of an object and reconstruct it into a textured 3D mesh.
*   **Video-to-3D**: Upload a short clip; the backend samples frames, automatically selects the **sharpest** one, and reconstructs it into 3D.
*   **AI Texture Generation**: Generate seamless texture images from a text prompt (SDXL-Turbo) to apply to a model.
*   **Real-Time Material Editor**: Adjust color, roughness, and metalness live in the WebGL viewer, with image-based lighting for a studio finish.
*   **Fully Local**: No cloud APIs. All models are free/open and run on-device.

## Technology Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | HTML5, CSS3, vanilla JavaScript (ES modules) |
| **3D Rendering** | Three.js (loaded via CDN import maps) |
| **Backend API** | FastAPI + Uvicorn (Python) |
| **3D Generation** | Tencent **Hunyuan3D** (image-to-3D) |
| **Texture / Text→Image** | **SDXL-Turbo** (Stable Diffusion XL Turbo) |
| **Background Removal** | BiRefNet (via `rembg`) |
| **Video Frame Extraction** | OpenCV (sharpest-frame selection) |
| **Compute** | PyTorch + CUDA |

> The frontend is fully static — it needs **no Node.js or npm**. Three.js is pulled from a CDN via `<script type="importmap">`, and a small Python static server hosts the pages.

## Quick Start

### Prerequisites
*   **NVIDIA GPU** with ~12 GB VRAM recommended (developed on an RTX 5070, Blackwell).
*   **Python 3.10** (required for the AI dependencies).
*   Latest NVIDIA drivers.

> **Full setup:** see [INSTALL.md](./INSTALL.md), and [HUNYUAN3D_SETUP.md](./HUNYUAN3D_SETUP.md) for the one-time 3D-engine install.

### 1. Backend (Python + AI)
```bash
cd backend

# Automated: creates venv310, installs deps + PyTorch nightly (CUDA 12.8)
setup_gpu_overnight.bat

# Then install the Hunyuan3D engine (see HUNYUAN3D_SETUP.md)

.\venv310\Scripts\activate
python server.py
```

### 2. Frontend (Web Portal)
```bash
cd Frontend
run_frontend.bat
```

### 3. Open the app
Go to [http://localhost:3000](http://localhost:3000).

## Configuration

The backend reads a few environment variables (all optional — sensible defaults in `backend/server.py`):

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `NEUROMESH_ENGINE` | `hunyuan3d` | 3D engine: `hunyuan3d` or `shape` (Shap-E fallback) |
| `NEUROMESH_HUNYUAN_REPO` | `tencent/Hunyuan3D-2mini` | Hunyuan3D model repo |
| `NEUROMESH_SD_MODEL` | `stabilityai/sdxl-turbo` | Texture / text→image model |
| `NEUROMESH_SD_CPU_OFFLOAD` | `1` | Offload SD to CPU between calls to save VRAM |
| `NEUROMESH_MAX_FACES` | `40000` | Triangle budget after mesh decimation |

If the Hunyuan3D install isn't ready yet, set `NEUROMESH_ENGINE=shape` to run on the lightweight Shap-E fallback (lower quality, no extra install).

## Process Management

If a port is stuck ("Address already in use") or a model hangs, force-stop the Python processes from an Administrator terminal:

```powershell
taskkill /F /IM python.exe /T
```

*   `/F` forcefully terminates, `/IM python.exe` targets the servers, `/T` also kills child worker processes.

## Documentation

*   [INSTALL.md](./INSTALL.md) — full installation guide.
*   [HUNYUAN3D_SETUP.md](./HUNYUAN3D_SETUP.md) — installing the Hunyuan3D 3D engine.
*   [PROJECT_DETAILS.md](./PROJECT_DETAILS.md) — architecture, pipelines, and design trade-offs.
*   [TEAM_GUIDE.md](./TEAM_GUIDE.md) — running and demoing the project.
