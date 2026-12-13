const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const root = __dirname;
const outDir = path.join(root, '..', 'Pundri_Frontend_Update');
const stage = path.join(root, 'staging_pundri');
const targetAsar = path.join(outDir, 'app.asar');

if (!fs.existsSync(outDir)) {
  fs.mkdirSync(outDir, { recursive: true });
}
if (fs.existsSync(stage)) {
  fs.rmSync(stage, { recursive: true, force: true });
}
fs.mkdirSync(stage);

console.log('1/4 Building Pundri frontend + Electron bundle (https://cobb-store.web.app)...');
execSync('npm run build', {
  cwd: root,
  stdio: 'inherit',
  env: {
    ...process.env,
    VITE_ELECTRON_LIVE_URL: 'https://cobb-store.web.app',
    VITE_LOCKED_STORE_ID: 'DEMO_STORE_001',
    VITE_DEFAULT_STORE_ID: 'DEMO_STORE_001',
  },
});

fs.copyFileSync(path.join(root, 'package.json'), path.join(stage, 'package.json'));
fs.cpSync(path.join(root, 'dist-electron'), path.join(stage, 'dist-electron'), { recursive: true });
fs.cpSync(path.join(root, 'dist'), path.join(stage, 'dist'), { recursive: true });

console.log('2/4 Packing Pundri app.asar...');
execSync(`npx -y @electron/asar pack "${stage}" "${targetAsar}"`, { stdio: 'inherit' });
fs.rmSync(stage, { recursive: true, force: true });

const batContent = `@echo off
setlocal
title Cobb Pundri - Frontend Update Installer
echo ========================================================
echo   Cobb Pundri Desktop Frontend Updater
echo   (Updates UI only - keeps Pundri backend untouched)
echo ========================================================
echo.

set "SRC_ASAR=%~dp0app.asar"
if not exist "%SRC_ASAR%" (
  echo [ERROR] app.asar not found next to this script!
  pause
  exit /b 1
)

set "APP_DIR=%LOCALAPPDATA%\\Programs\\cobb-ui"
set "TARGET_ASAR=%APP_DIR%\\resources\\app.asar"
set "TARGET_EXE=%APP_DIR%\\Goyal - House Of Fashion.exe"

if not exist "%TARGET_ASAR%" (
  for /d %%D in ("%LOCALAPPDATA%\\Programs\\*") do (
    if exist "%%D\\resources\\app.asar" (
      set "APP_DIR=%%D"
      set "TARGET_ASAR=%%D\\resources\\app.asar"
    )
  )
)

if not exist "%TARGET_ASAR%" (
  echo [ERROR] Could not find installed Cobb desktop app in %LOCALAPPDATA%\\Programs\\
  pause
  exit /b 1
)

echo Found installed app at: %APP_DIR%
echo Closing running desktop window so app.asar can be updated...
taskkill /F /IM "Goyal - House Of Fashion.exe" >nul 2>&1
timeout /t 2 /nobreak >nul

echo Backing up previous app.asar to app.asar.bak...
copy /Y "%TARGET_ASAR%" "%TARGET_ASAR%.bak" >nul 2>&1

echo Installing updated Pundri frontend (https://cobb-store.web.app)...
copy /Y "%SRC_ASAR%" "%TARGET_ASAR%"
if errorlevel 1 (
  echo [ERROR] Failed to copy app.asar. Close the app from system tray and retry.
  pause
  exit /b 1
)

echo.
echo [OK] Pundri frontend updated successfully!
if exist "%TARGET_EXE%" (
  echo Launching Cobb Pundri Desktop App...
  start "" "%TARGET_EXE%"
) else (
  for %%E in ("%APP_DIR%\\*.exe") do (
    echo Launching %%~nxE...
    start "" "%%E"
    goto :done
  )
)
:done
timeout /t 2 /nobreak >nul
endlocal
`;

fs.writeFileSync(path.join(outDir, 'Update_Pundri_Frontend.bat'), batContent, 'utf8');

console.log('3/4 Restoring local Nigdhu build in cobb-ui/dist...');
execSync('npm run build', { cwd: root, stdio: 'inherit' });

console.log('4/4 Done! Pundri update bundle ready at:', outDir);
