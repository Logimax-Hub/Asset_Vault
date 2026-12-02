@echo off
rem Runs a Django management command with the project's Python, for example:
rem   manage.bat create_admin --username akila --email akila@company.com --name "Akila"
"%~dp0..\.dev\venv-backend\Scripts\python.exe" "%~dp0manage.py" %*
