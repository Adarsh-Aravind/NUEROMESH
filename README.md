# NeuroMesh

![Status](https://img.shields.io/badge/Status-Active-green) ![Tech](https://img.shields.io/badge/Tech-Three.js%20%7C%20FastAPI%20%7C%20PyTorch%20%7C%20Hunyuan3D-blue)

An AI-powered web application that generates 3D models and textures from text prompts, images, or video. It runs generative AI models entirely on local GPU hardware and renders the results in a browser-based WebGL viewer for real-time inspection and material editing.

> **Note:** the repository folder is named `Nueromesh` (a historical typo); the project itself is **NeuroMesh**.

## Key Features

*   **Text-to-3D**: Generate a 3D mesh from a text prompt. The prompt is first rendered to a reference image (FLUX.2 [klein]), which is then reconstructed into geometry.
*   **Image-to-3D**: Upload a photo of an object and reconstruct it into a textured 3D mesh.
*   **Video-to-3D**: Upload a short clip; the backend samples frames, automatically selects the **sharpest** one, and reconstructs it into 3D.
*   **AI Texture Generation**: Generate seamless texture images from a text prompt (FLUX.2 [klein]) to apply to a model.
*   **Real-Time Material Editor**: Adjust color, roughness, and metalness live in the WebGL viewer, with image-based lighting for a studio finish.
*   **Fully Local**: No cloud APIs. All models are free/open and run on-device.

## Technology Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | HTML5, CSS3, vanilla JavaScript (ES modules) |
| **3D Rendering** | Three.js (loaded via CDN import maps) |
| **Backend API** | FastAPI + Uvicorn (Python) |
| **3D Generation** | Tencent **Hunyuan3D 2.1** shape model (image-to-3D) |
| **Texture / Text→Image** | **FLUX.2 [klein] 4B**, 4-bit (SDXL-Turbo as a lighter option) |
| **Background Removal** | BiRefNet (via `rembg`) |
| **Video Frame Extraction** | OpenCV (sharpest-frame selection) |
| **Compute** | PyTorch + CUDA |

> The frontend is fully static — it needs **no Node.js or npm**. Three.js is pulled from a CDN via `<script type="importmap">`, and a small Python static server hosts the pages.

## Quick Start

### Prerequisites
*   **NVIDIA GPU** with ~12 GB VRAM recommended (developed on an RTX 5070, Blackwell).
*   **Python 3.10** (`winget install -e --id Python.Python.3.10 --scope user`).
*   **16 GB RAM** and about **25 GB** free disk for the environment and model weights.
*   Latest NVIDIA drivers.

> **Full setup:** see [INSTALL.md](./INSTALL.md), and [HUNYUAN3D_SETUP.md](./HUNYUAN3D_SETUP.md) for the one-time 3D-engine install.

### 1. Backend (Python + AI)
```bash
cd backend

setup_gpu.bat          # venv (Python 3.10) + stable PyTorch cu128 + deps + Hunyuan3D 2.1 code
download_models.bat    # BiRefNet, Hunyuan3D 2.1, FLUX.2 klein (one time, ~25 GB download)
run_server.bat
```

### 2. Frontend (Web Portal)
```bash
cd Frontend
run_frontend.bat
```

### 3. Open the app
Go to [http://localhost:3000](http://localhost:3000).

## Configuration

The backend reads a few environment variables (all optional; the full list is in [INSTALL.md](./INSTALL.md)):

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `NEUROMESH_ENGINE` | `hunyuan3d` | 3D engine: `hunyuan3d` or `shape` (Shap-E fallback) |
| `NEUROMESH_HUNYUAN_REPO` | `tencent/Hunyuan3D-2.1` | Hunyuan3D model repo |
| `NEUROMESH_HUNYUAN_STEPS` | `30` | Shape denoising steps |
| `NEUROMESH_T2I_MODEL` | `flux2-klein` | Text→image model: `flux2-klein` or `sdxl-turbo` |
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
