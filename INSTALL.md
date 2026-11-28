# NeuroMesh: Installation Guide

## Prerequisites

1. **Python 3.10.** Hunyuan3D is tested on 3.10. Other versions can sit alongside it.
   ```powershell
   winget install -e --id Python.Python.3.10 --scope user
   ```
2. **Git**: [download](https://git-scm.com/downloads).
3. **NVIDIA GPU with 12 GB of VRAM** and current drivers (developed on an RTX 5070), plus **16 GB of system RAM**.
4. **About 25 GB of free disk** on the drive that holds the project: roughly 6 GB for the Python environment, and about 14 GB of model weights after setup. FLUX needs about 23 GB free while it is being prepared.

> **No Node.js required.** The frontend is static HTML/JS and loads Three.js from a CDN.

---

## 1. Backend setup (one time)

```powershell
cd backend
setup_gpu.bat
```
This script:
- creates `backend\venv` with Python 3.10
- installs **stable** PyTorch for CUDA 12.8, which supports RTX 50-series cards (no nightly builds needed)
- installs `requirements.txt`
- clones the Hunyuan3D 2.1 code next to the project, into `..\..\Hunyuan3D-2.1`

## 2. Download the models (one time)

```powershell
download_models.bat
```

| Model | Used for | Download | Kept on disk |
|---|---|---|---|
| BiRefNet | Removes the background from photos | ~1 GB | ~1 GB |
| Hunyuan3D 2.1 (shape) | Image to 3D mesh | ~7.4 GB | ~7.4 GB |
| FLUX.2 [klein] 4B | Text to reference image | ~16 GB | ~5 GB (shrunk to 4-bit) |

- Everything goes into `backend\models` (gitignored).
- Interrupted downloads resume. Re-run the script any time; finished models are skipped.
- `download_models.bat --check` only reports what is present.
- `download_models.bat --skip-flux` skips FLUX, if you only need image and video to 3D.
- If the old `venv310` folder is still there, the script offers to delete it to free space.

You can also skip this step: the server downloads anything missing on the first request that needs it. It just makes that first request very slow.

## 3. Run

**Terminal 1: backend**
```powershell
cd backend
run_server.bat
```
Check [http://127.0.0.1:8000/](http://127.0.0.1:8000/). It should return `"engine_ready": true` and your GPU name.

**Terminal 2: frontend**
```powershell
cd Frontend
run_frontend.bat
```
Open [http://localhost:3000](http://localhost:3000). The generator pages show whether the engine is online.

---

## Settings (environment variables, all optional)

| Variable | Default | Purpose |
|---|---|---|
| `NEUROMESH_ENGINE` | `hunyuan3d` | `hunyuan3d`, or `shape` for the Shap-E fallback |
| `NEUROMESH_HUNYUAN_REPO` | `tencent/Hunyuan3D-2.1` | Shape model repo. `tencent/Hunyuan3D-2mini` (with subfolder `hunyuan3d-dit-v2-mini-turbo`) is lighter |
| `NEUROMESH_HUNYUAN_SUBFOLDER` | `hunyuan3d-dit-v2-1` | Subfolder inside that repo |
| `NEUROMESH_HUNYUAN_STEPS` | `30` | Denoising steps. Up to 50 for slightly more detail, fewer for speed |
| `NEUROMESH_OCTREE_RESOLUTION` | `384` | Mesh extraction resolution. Lower it (256) if you run out of VRAM |
| `NEUROMESH_MAX_FACES` | `40000` | Triangle budget after decimation |
| `NEUROMESH_T2I_MODEL` | `flux2-klein` | Text to image: `flux2-klein`, or `sdxl-turbo` (lighter) |
| `NEUROMESH_MODELS_DIR` | `backend\models` | Where all weights are stored |
| `NEUROMESH_HUNYUAN_CODE` | `..\..\Hunyuan3D-2.1\hy3dshape` | Location of the Hunyuan3D 2.1 code |

The API also accepts an optional `seed` (JSON field for text, form field for images), and returns the seed it used in the `X-NeuroMesh-Seed` header so you can reproduce a result.

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| Health check says `"engine_ready": false` | The Hunyuan3D 2.1 code is missing. Re-run `setup_gpu.bat`, or set `NEUROMESH_HUNYUAN_CODE`. |
| `CUDA available: False` | A CPU-only PyTorch got installed. Run `venv\Scripts\pip install --force-reinstall torch torchvision --index-url https://download.pytorch.org/whl/cu128`. |
| CUDA out of memory | Set `NEUROMESH_OCTREE_RESOLUTION=256`, or `NEUROMESH_T2I_MODEL=sdxl-turbo`. Restart the server. |
| "Not enough disk space" while preparing FLUX | Free space, or run `download_models.bat --skip-flux` and use `NEUROMESH_T2I_MODEL=sdxl-turbo`. |
| Port 8000 or 3000 already in use | `taskkill /F /IM python.exe /T` in an Administrator terminal. |
| Rough or blobby model | Use one clear, well-lit object on a plain background. For video, use steady footage. |
