@echo off
if exist "%LOCALAPPDATA%\Programs\nodejs" set "PATH=%LOCALAPPDATA%\Programs\nodejs;%PATH%"
if exist "C:\Program Files\nodejs" set "PATH=C:\Program Files\nodejs;%PATH%"
title Cobb POS - System Health Diagnostics
color 0B
echo Running Cobb Retail POS Diagnostics...
echo.
node "%~dp0diagnose_system.js"
echo.
pause
