# Installing the Hunyuan3D Engine

NeuroMesh uses Tencent's **Hunyuan3D** for image-to-3D. It is **not** available on
PyPI — you install it from source into the **same** `backend/venv310` environment
you already created.

> **Heads-up:** this is the one part of the stack that is fiddly on Windows.
> Follow the steps in order, and see *Troubleshooting* below. If you get stuck,
> you can always run the project on the built-in Shap-E fallback in the meantime
> (`$env:NEUROMESH_ENGINE = "shape"`).

---

## 1. Activate the backend environment first

```powershell
cd backend
.\venv310\Scripts\activate
```
You should see `(venv310)` in your prompt. Everything below installs into this env.

## 2. Confirm PyTorch is the CUDA build

```powershell
python -c "import torch; print(torch.__version__, torch.cuda.is_available())"
```
This must print `True`. Keep note of the torch version — step 3 sometimes tries to
change it, and you'll want to restore it if so.

## 3. Clone and install Hunyuan3D

```powershell
# Clone somewhere OUTSIDE this project folder (e.g. your Desktop) to keep the repo clean
cd ..
git clone https://github.com/Tencent-Hunyuan/Hunyuan3D-2.git
cd Hunyuan3D-2
pip install -e .
```

> If that GitHub URL 404s, the mirror `https://github.com/Tencent/Hunyuan3D-2.git`
> is the same project.

**Only shape generation is required** for NeuroMesh — you do **not** need to build
the optional texture-painting extensions (`custom_rasterizer`,
`differentiable_renderer`), which need the CUDA toolkit + MSVC and are the hardest
part to build on Windows. NeuroMesh keeps texture-paint disabled by default.

## 4. Re-verify PyTorch (important on Windows)

`pip install -e .` can silently downgrade torch to a non-CUDA build. Check again:
```powershell
python -c "import torch; print(torch.__version__, torch.cuda.is_available())"
```
If it now prints `False`, reinstall the nightly wheel:
```powershell
pip install --pre --force-reinstall torch torchvision torchaudio --index-url https://download.pytorch.org/whl/nightly/cu128
```

## 5. Confirm the model subfolder name

NeuroMesh loads (`backend/server.py`):
```python
HUNYUAN_REPO      = "tencent/Hunyuan3D-2mini"
HUNYUAN_SUBFOLDER = "hunyuan3d-dit-v2-mini-turbo"
```
Open the model page on Hugging Face
([tencent/Hunyuan3D-2mini](https://huggingface.co/tencent/Hunyuan3D-2mini)) and
check the folder names under it. Common variants:
`hunyuan3d-dit-v2-mini`, `hunyuan3d-dit-v2-mini-fast`, `hunyuan3d-dit-v2-mini-turbo`.
If the default doesn't match, set the right one:
```powershell
$env:NEUROMESH_HUNYUAN_SUBFOLDER = "hunyuan3d-dit-v2-mini"
```

## 6. Run it

```powershell
cd ..\Nueromesh\backend   # back to the NeuroMesh backend
.\venv310\Scripts\activate
python server.py
```
On the **first** text/image generation, Hunyuan3D downloads its weights (a few GB)
from Hugging Face. Subsequent runs are fast.

Check the health endpoint — it should report the engine and your GPU:
```
http://127.0.0.1:8000/
→ {"status":"running","engine":"hunyuan3d","gpu":true,"gpu_name":"NVIDIA GeForce RTX 5070"}
```

---

## Troubleshooting

| Symptom | Fix |
| :--- | :--- |
| `ModuleNotFoundError: hy3dgen` | The `pip install -e .` didn't run in `venv310`. Re-activate the env and retry. |
| `torch.cuda.is_available()` is `False` after install | Step 3 downgraded torch. Re-run the force-reinstall command in step 4. |
| `subfolder ... not found` / repo load error | Wrong `HUNYUAN_SUBFOLDER`. Do step 5. |
| CUDA out of memory | Keep `NEUROMESH_SD_CPU_OFFLOAD=1`; stick to `Hunyuan3D-2mini`; restart the server between runs. |
| Build errors mentioning `custom_rasterizer` / `nvcc` | You're trying to build the optional texture extensions — skip them; NeuroMesh doesn't need them. |
| Nothing works and you have a demo in an hour | `\$env:NEUROMESH_ENGINE = "shape"` + `pip install git+https://github.com/openai/shap-e.git`, then `python server.py`. Lower quality but reliable. |

---

## Model licensing (for your report)

Hunyuan3D weights are released under Tencent's community license — **free** for
research and non-commercial use, which covers an academic final-year project.
SDXL-Turbo, BiRefNet, and Shap-E are likewise free/open. No paid API is used
anywhere in NeuroMesh.
