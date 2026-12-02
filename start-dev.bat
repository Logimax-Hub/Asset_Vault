@echo off
rem Starts Asset Vault on this laptop:
rem   API (Django)  -> http://127.0.0.1:8000   (window "Asset Vault API")
rem   App (React)   -> http://localhost:5173   (window "Asset Vault app")
rem Close those two windows to stop it. First time: run setup-local-db.bat once.
setlocal
set "ROOT=%~dp0"
if not exist "%ROOT%.dev\venv-backend\Scripts\python.exe" (
  echo The backend is not installed yet. Ask Claude Code to set up the developer tools.
  pause
  exit /b 1
)
start "Asset Vault API" /d "%ROOT%backend" cmd /k "..\.dev\venv-backend\Scripts\python.exe manage.py migrate && ..\.dev\venv-backend\Scripts\python.exe manage.py runserver 127.0.0.1:8000"
start "Asset Vault app" /d "%ROOT%frontend" cmd /k "npm run dev"
timeout /t 6 >nul
start "" "http://localhost:5173"
