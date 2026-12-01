@echo off
rem RhythmicVisual v12-lite: serves this folder at http://localhost:8123/ and opens it.
rem   start.bat          app window (Chrome/Edge, sound allowed from the start)
rem   start.bat kiosk    full screen kiosk
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1" %*
