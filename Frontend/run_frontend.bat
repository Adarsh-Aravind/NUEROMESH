@echo off
echo Starting NeuroMesh Frontend Portal
echo ========================================================
echo Running a local Python HTTP server on port 3000...
echo Access the frontend at: http://localhost:3000

py -3.10 server_nocache.py
pause
