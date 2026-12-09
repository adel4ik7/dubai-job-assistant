@echo off
setlocal
cd /d "%~dp0.."
".venv\Scripts\python.exe" "miniapp\sync.py" --collect
pause
