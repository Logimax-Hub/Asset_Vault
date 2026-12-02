@echo off
rem One-time setup: creates the local database "asset_vault_dev" and its own MySQL user "vault_dev".
rem It asks for your MySQL root password. The password is typed into MySQL only; nothing stores it.
setlocal
set "MYSQL=C:\Program Files\MySQL\MySQL Server 8.4\bin\mysql.exe"
if not exist "%MYSQL%" set "MYSQL=C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe"
set "SQL=%~dp0.dev\create_local_db.sql"
if not exist "%MYSQL%" (
  echo MySQL 8.4 was not found at "%MYSQL%".
  pause
  exit /b 1
)
if not exist "%SQL%" (
  echo "%SQL%" is missing. Ask Claude Code to generate it.
  pause
  exit /b 1
)
echo Enter your MySQL root password when asked.
"%MYSQL%" -u root -p < "%SQL%"
if errorlevel 1 (
  echo.
  echo Something went wrong. Check the root password and try again.
) else (
  echo.
  echo Done. You can now run start-dev.bat
)
pause
