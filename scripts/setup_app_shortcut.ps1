# ==============================================================================
# COBB Retail Command Center — Chrome App-Mode Shortcut Installer (localhost:5000)
# Sets up Windows Desktop & Start Menu shortcuts with Ctrl+Shift+X global hotkey
# ==============================================================================

$sh = New-Object -ComObject WScript.Shell
$RepoRoot = Split-Path -Parent $PSScriptRoot

$browserCandidates = @(
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
  "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
)

$browserPath = $browserCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1

if (-not $browserPath) {
  Write-Error "[Shortcut Setup] Could not find Google Chrome or Microsoft Edge."
  exit 1
}

$iconCandidates = @(
  (Join-Path $RepoRoot "cobb-ui\public\app.ico"),
  (Join-Path $RepoRoot "cobb-ui\public\ors-logo.ico"),
  $browserPath
)
$iconPath = $iconCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1

$appUrl = "http://localhost:5000"
$arguments = "--app=$appUrl"
$hotkey = "Ctrl+Shift+X"
$desc = "COBB Retail POS & Intelligence Command Center [Ctrl+Shift+X]"
$name = "COBB Retail Command Center.lnk"

# 1. Desktop Shortcut
$desktopPath = Join-Path ([Environment]::GetFolderPath('Desktop')) $name
$desktopLnk = $sh.CreateShortcut($desktopPath)
$desktopLnk.TargetPath = $browserPath
$desktopLnk.Arguments = $arguments
$desktopLnk.WorkingDirectory = Split-Path -Path $browserPath -Parent
$desktopLnk.Hotkey = $hotkey
$desktopLnk.Description = $desc
$desktopLnk.IconLocation = "$iconPath,0"
$desktopLnk.Save()
Write-Host "Desktop shortcut created: $desktopPath -> $appUrl [Hotkey: $hotkey]" -ForegroundColor Green

# 2. Start Menu Shortcut
$startMenuDir = Join-Path ([Environment]::GetFolderPath('StartMenu')) "Programs"
$startMenuPath = Join-Path $startMenuDir $name
$startMenuLnk = $sh.CreateShortcut($startMenuPath)
$startMenuLnk.TargetPath = $browserPath
$startMenuLnk.Arguments = $arguments
$startMenuLnk.WorkingDirectory = Split-Path -Path $browserPath -Parent
$startMenuLnk.Hotkey = $hotkey
$startMenuLnk.Description = $desc
$startMenuLnk.IconLocation = "$iconPath,0"
$startMenuLnk.Save()
Write-Host "Start Menu shortcut created: $startMenuPath -> $appUrl [Hotkey: $hotkey]" -ForegroundColor Green

# 3. Notify Windows Explorer shell
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class WinShellNotify {
    [DllImport("shell32.dll")]
    public static extern void SHChangeNotify(int wEventId, int uFlags, IntPtr dwItem1, IntPtr dwItem2);
}
"@ -ErrorAction SilentlyContinue

try {
  [WinShellNotify]::SHChangeNotify(0x08000000, 0, [IntPtr]::Zero, [IntPtr]::Zero)
  Write-Host "Windows Explorer shell refreshed." -ForegroundColor Cyan
} catch {
  # Non-fatal
}
