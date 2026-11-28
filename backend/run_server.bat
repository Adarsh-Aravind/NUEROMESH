@echo off
echo Starting NeuroMesh backend on http://127.0.0.1:8000
echo ========================================================

if not exist venv (
    echo [ERROR] Virtual environment "venv" not found. Run setup_gpu.bat first.
    pause
    exit /b 1
)

venv\Scripts\python.exe -m uvicorn server:app --host 127.0.0.1 --port 8000
pause
