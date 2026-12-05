@echo off
title Football Match Counter Server
cd /d "%~dp0"

echo Menjalankan server Football Match Counter...
timeout /t 2 /nobreak >nul
start http://127.0.0.1:5000

.venv\Scripts\python.exe backend\server.py
pause