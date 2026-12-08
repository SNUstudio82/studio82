@echo off
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo Node.js is required. See README.md for another way to start.
  pause
  exit /b 1
)
node dev-server.js
pause
