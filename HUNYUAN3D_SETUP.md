# The Hunyuan3D 2.1 engine

NeuroMesh uses Tencent's **Hunyuan3D 2.1** shape model for image-to-3D. It is the
newest Hunyuan3D release with downloadable weights (3.0 and 3.1 are hosted only).
It is **not** on PyPI: the code is used straight from Tencent's repository.

`backend\setup_gpu.bat` does all of this for you. These are the manual steps.

## 1. Get the code

Clone it **next to** the NeuroMesh folder (not inside it):
```powershell
cd ..            # the folder that contains NUEROMESH
git clone --depth 1 https://github.com/Tencent-Hunyuan/Hunyuan3D-2.1.git
```
The server looks for `..\..\Hunyuan3D-2.1\hy3dshape` relative to `backend`. If you
put it elsewhere, set:
```powershell
$env:NEUROMESH_HUNYUAN_CODE = "D:\path\to\Hunyuan3D-2.1\hy3dshape"
```

## 2. Dependencies

Only the **shape** half of Hunyuan3D 2.1 is used, so do **not** install the repo's
top-level `requirements.txt`. It pulls in Blender, deepspeed and CUDA build tools
for the texture painter. The shape-only packages are already in
`backend\requirements.txt`.

## 3. Weights

```powershell
cd NUEROMESH\backend
download_models.bat
```
This puts `tencent/Hunyuan3D-2.1 / hunyuan3d-dit-v2-1 / model.fp16.ckpt` (~7.4 GB) in
`backend\models\hy3dgen`. The image encoder is bundled inside that checkpoint.

## 4. Check

```powershell
run_server.bat
```
Then open `http://127.0.0.1:8000/`:
```json
{"status": "running", "engine": "hunyuan3d (Hunyuan3D-2.1)", "engine_ready": true, "gpu": true, ...}
```

## Memory on a 12 GB card

- Hunyuan3D 2.1 shape needs about 10 GB of VRAM while generating.
- FLUX.2 klein (text to image) is kept in 4-bit form, about 5 GB.
- They do not fit together, so the server keeps only one on the GPU at a time.
  Hunyuan is parked in system RAM while FLUX runs, and FLUX is unloaded while
  Hunyuan runs. Text-to-3D therefore takes a few extra seconds to swap.
- **Texture painting** (Hunyuan3D-Paint 2.1) needs about 21 GB of VRAM, so it is
  not used. Models come back as untextured geometry, and the viewer applies a
  material colour.

## Lighter fallback

For a smaller, faster but less detailed model, use Hunyuan3D-2mini:
```powershell
$env:NEUROMESH_HUNYUAN_REPO = "tencent/Hunyuan3D-2mini"
$env:NEUROMESH_HUNYUAN_SUBFOLDER = "hunyuan3d-dit-v2-mini-turbo"
$env:NEUROMESH_HUNYUAN_STEPS = "5"
```

## Licence

Hunyuan3D weights use the Tencent Hunyuan Community License: free for research and
non-commercial use (fine for an academic project), and not licensed for use in the
EU, UK or South Korea. FLUX.2 [klein] 4B is Apache-2.0. BiRefNet is MIT.
