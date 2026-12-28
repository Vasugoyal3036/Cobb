@echo off
title Cobb WhatsApp ^& Dashboard Lite - Package Builder
node "%~dp0scripts\build_lite_package.cjs"
if errorlevel 1 (
    echo.
    echo [ERROR] Lite package build failed!
    pause
    exit /b 1
)
