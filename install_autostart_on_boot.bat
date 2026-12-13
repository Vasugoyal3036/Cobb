@echo off
title Install Cobb Auto-Sync Silent Windows Boot
color 0B

echo ========================================================
echo   COBB STORE INTELLIGENCE - SILENT AUTO-SYNC BOOT SETUP
echo   Starts Backend, Cloud Sync, POS Listener ^& WhatsApp
echo   silently on Windows logon with ZERO popup windows.
echo ========================================================
echo.

set "REPO_DIR=%~dp0"
if "%REPO_DIR:~-1%"=="\" set "REPO_DIR=%REPO_DIR:~0,-1%"
set "VBS_PATH=%REPO_DIR%\start_silent_background.vbs"
set "SHORTCUT_PATH=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\CobbPOS_AutoStart.lnk"

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ws = New-Object -ComObject WScript.Shell; " ^
  "$s = $ws.CreateShortcut('%SHORTCUT_PATH%'); " ^
  "$s.TargetPath = \"$env:SystemRoot\System32\wscript.exe\"; " ^
  "$s.Arguments = '//B \"' + '%VBS_PATH%' + '\"'; " ^
  "$s.WorkingDirectory = '%REPO_DIR%'; " ^
  "$s.WindowStyle = 7; " ^
  "$s.Description = 'Cobb Store Silent Background Auto-Sync'; " ^
  "$s.Save(); " ^
  "Write-Host '[SUCCESS] Startup shortcut installed:' '%SHORTCUT_PATH%'"

schtasks /create /tn "CobbAutoSyncOnLogon" /tr "wscript.exe //B \"%VBS_PATH%\"" /sc ONLOGON /f >nul 2>&1
if %errorlevel% equ 0 (
    echo [SUCCESS] Windows Scheduled Task "CobbAutoSyncOnLogon" installed!
) else (
    echo [INFO] Scheduled Task skipped ^(non-admin^); Startup folder shortcut will auto-start Cobb cleanly!
)

echo.
echo Testing silent launcher status...
powershell -NoProfile -ExecutionPolicy Bypass -File "%REPO_DIR%\scripts\launch_silent_sync.ps1"
echo Done! Background Auto-Sync is ready.
pause
