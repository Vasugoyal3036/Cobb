$ErrorActionPreference = 'SilentlyContinue'
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
$RepoRoot = Split-Path -Parent $PSScriptRoot
$BackendDir = Join-Path $RepoRoot 'CobbDashboard'
$ServerScript = Join-Path $BackendDir 'server.js'

if (-not (Test-Path $ServerScript)) { exit 1 }

# Check if backend is already active on port 5000
try {
    $resp = Invoke-WebRequest -Uri 'http://127.0.0.1:5000/api/config/current' -UseBasicParsing -TimeoutSec 2
    if ($resp.StatusCode -eq 200) { exit 0 }
} catch {}

# Start Node backend silently and independently so sync runs even without tray UI
$NodeExe = @(
    "$env:ProgramFiles\nodejs\node.exe",
    "${env:ProgramFiles(x86)}\nodejs\node.exe",
    "$env:LOCALAPPDATA\Programs\nodejs\node.exe"
) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1

if (-not $NodeExe) {
    $cmd = Get-Command node -ErrorAction SilentlyContinue
    if ($cmd) { $NodeExe = $cmd.Source }
}

if ($NodeExe) {
    Start-Process -FilePath $NodeExe -ArgumentList 'server.js' -WorkingDirectory $BackendDir -WindowStyle Hidden
}
exit 0
