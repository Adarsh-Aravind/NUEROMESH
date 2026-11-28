@echo off
setlocal
echo NeuroMesh backend setup (Python 3.10, PyTorch CUDA 12.8, Hunyuan3D 2.1)
echo ========================================================================

py -3.10 --version >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Python 3.10 not found. Install it with:
    echo     winget install -e --id Python.Python.3.10 --scope user
    pause
    exit /b 1
)

if not exist venv (
    echo Creating virtual environment "venv" with Python 3.10...
    py -3.10 -m venv venv
)
call venv\Scripts\activate.bat
python -m pip install --upgrade pip

echo.
echo Installing PyTorch (stable, CUDA 12.8 - supports RTX 50-series)...
pip install --no-cache-dir torch torchvision --index-url https://download.pytorch.org/whl/cu128

echo.
echo Installing backend requirements...
pip install --no-cache-dir -r requirements.txt

echo.
if not exist "..\..\Hunyuan3D-2.1\hy3dshape" (
    echo Cloning Hunyuan3D 2.1 next to the project...
    git clone --depth 1 https://github.com/Tencent-Hunyuan/Hunyuan3D-2.1.git "..\..\Hunyuan3D-2.1"
) else (
    echo Hunyuan3D 2.1 code already present.
)

echo.
python -c "import torch; print('PyTorch', torch.__version__, '| CUDA available:', torch.cuda.is_available())"
echo.
echo Done. Start the server with run_server.bat
echo Model weights (about 25 GB the first time) download into backend\models on first use.
pause
