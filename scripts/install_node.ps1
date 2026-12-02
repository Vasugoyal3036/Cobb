$destDir = "C:\Users\RC\AppData\Local\Programs\nodejs"
New-Item -ItemType Directory -Force -Path $destDir | Out-Null
$zipPath = Join-Path $env:TEMP "node-win-x64.zip"

Write-Host "Downloading Node.js zip..."
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Invoke-WebRequest -Uri "https://nodejs.org/dist/v22.14.0/node-v22.14.0-win-x64.zip" -OutFile $zipPath

Write-Host "Extracting..."
Expand-Archive -Path $zipPath -DestinationPath $env:TEMP -Force
$extracted = Join-Path $env:TEMP "node-v22.14.0-win-x64"
Copy-Item -Path "$extracted\*" -Destination $destDir -Recurse -Force
Remove-Item $zipPath -Force -ErrorAction SilentlyContinue
Remove-Item $extracted -Recurse -Force -ErrorAction SilentlyContinue

$currentPath = [Environment]::GetEnvironmentVariable("Path", "User")
if ($currentPath -notlike "*$destDir*") {
    [Environment]::SetEnvironmentVariable("Path", "$destDir;$currentPath", "User")
}

Write-Host "Node installed successfully!"
& "$destDir\node.exe" --version
& "$destDir\npm.cmd" --version
