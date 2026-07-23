# NeuroMesh — Installation Guide

## Prerequisites

1.  **Python 3.10** — [download](https://www.python.org/downloads/release/python-31011/). Tick **"Add Python to PATH"**. Version 3.10 is required for the AI dependencies.
2.  **Git** — [download](https://git-scm.com/downloads).
3.  **NVIDIA GPU + latest drivers** — ~12 GB VRAM recommended (developed on an RTX 5070).

> **No Node.js required.** The frontend is static HTML/JS and loads Three.js from a CDN. Only Python is needed.

---

## 1. Backend Setup (the AI service)

The backend runs the AI models. It needs a specific PyTorch build for RTX 50-series GPUs.

### Option A — Automated (recommended for RTX 50xx)
```powershell
cd backend
setup_gpu_overnight.bat
```
This creates the `venv310` virtual environment, installs `requirements.txt`, and downloads the PyTorch **nightly** wheel (CUDA 12.8) via `install_pytorch.py`.

### Option B — Manual
```powershell
cd backend
py -3.10 -m venv venv310
.\venv310\Scripts\activate

# PyTorch nightly for RTX 50xx (Blackwell). If cu128 fails, try cu126.
pip install --pre torch torchvision torchaudio --index-url https://download.pytorch.org/whl/nightly/cu128

# Everything else
pip install -r requirements.txt
```

### 2. Install the 3D engine (Hunyuan3D)
The primary 3D engine is **not** on PyPI — install it from Tencent's repo.
**See [HUNYUAN3D_SETUP.md](./HUNYUAN3D_SETUP.md) for step-by-step instructions.**

> **Want to test before installing Hunyuan3D?** Set the fallback engine and skip this step for now:
> ```powershell
> $env:NEUROMESH_ENGINE = "shape"
> pip install git+https://github.com/openai/shap-e.git
> ```
> Shap-E is lower quality but requires no extra build steps.

### 3. Run the backend
```powershell
.\venv310\Scripts\activate
python server.py
```
*   **Success**: you see `Starting NeuroMesh backend... GPU available: True` and Uvicorn on `http://127.0.0.1:8000`.
*   **First run** downloads several GB of model weights — be patient.
*   **Verify** by opening [http://127.0.0.1:8000/](http://127.0.0.1:8000/) — it returns JSON with the engine name and GPU status.

---

## 2. Frontend Setup (the website)

No install needed — just start the static server:
```powershell
cd Frontend
run_frontend.bat
```
*   **Success**: `Running a local Python HTTP server on port 3000...`
*   **Open**: [http://localhost:3000](http://localhost:3000)

---

## 3. Daily Usage

Open **two terminals**:

**Terminal 1 — backend**
```powershell
cd backend
.\venv310\Scripts\activate
python server.py
```

**Terminal 2 — frontend**
```powershell
cd Frontend
run_frontend.bat
```

---

## Troubleshooting

### "Address already in use" (port 8000 or 3000)
Open an Administrator terminal and run:
```powershell
taskkill /F /IM python.exe /T
```

### "Out of memory" (CUDA OOM)
*   Keep `NEUROMESH_SD_CPU_OFFLOAD=1` (the default) so SDXL-Turbo offloads to CPU.
*   Restart `python server.py` to clear VRAM.
*   Use the smaller `tencent/Hunyuan3D-2mini` model (the default).

### "CUDA not available"
You installed a CPU-only PyTorch. Re-run the nightly install command in Section 1, Option B.

### Model looks rough / low detail
*   Use clear, well-lit, single-object inputs on plain backgrounds.
*   For video, use steady, high-contrast footage so the sharpest-frame picker has a clean frame to choose.
