@echo off
if exist "%LOCALAPPDATA%\Programs\nodejs" set "PATH=%LOCALAPPDATA%\Programs\nodejs;%PATH%"
if exist "C:\Program Files\nodejs" set "PATH=C:\Program Files\nodejs;%PATH%"
echo Starting Cobb Project UI...
echo (Backend and Ngrok are managed automatically in the background by PM2)
cd cobb-ui && npm run dev
