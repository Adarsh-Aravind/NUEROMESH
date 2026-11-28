@echo off
setlocal
cd /d "%~dp0"
echo NeuroMesh: download all models
echo ========================================================
echo   BiRefNet background remover   ~1 GB
echo   Hunyuan3D 2.1 shape model     ~7.4 GB
echo   FLUX.2 klein text-to-image    ~16 GB download, kept as ~5 GB
echo Everything goes into backend\models. You can stop and re-run any time;
echo finished files are skipped and partial downloads resume.
echo.

if not exist venv (
    echo [ERROR] Virtual environment "venv" not found. Run setup_gpu.bat first.
    pause
    exit /b 1
)

rem Optional: reclaim 7.8 GB from the old Python 3.14 setup, which Hunyuan3D cannot use.
set "OLD="
if exist venv310 set "OLD=1"
if exist "torch-*.whl" set "OLD=1"
if defined OLD (
    echo The old environment "venv310" and the PyTorch nightly wheel are still here ^(about 7.8 GB^).
    echo They are no longer used. FLUX needs about 23 GB free while it is being prepared.
    choice /c YN /m "Delete them now to free space"
    if errorlevel 2 (
        echo Keeping them.
    ) else (
        if exist venv310 rmdir /s /q venv310
        del /q "torch-*.whl" 2>nul
        echo Removed.
    )
    echo.
)

venv\Scripts\python.exe download_models.py %*
echo.
pause
