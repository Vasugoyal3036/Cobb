param(
  [switch]$Deploy
)

$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

Write-Host "=== Cobb Unified Branch Sync ===" -ForegroundColor Cyan
Write-Host "Repo: $RepoRoot"

$env:GIT_TERMINAL_PROMPT = '0'

$dirty = git status --porcelain
$didStash = $false
if ($dirty) {
  Write-Host "[1/4] Stashing local uncommitted edits safely..." -ForegroundColor Yellow
  git stash push -u -m "auto-sync-$(Get-Date -Format 'yyyyMMdd-HHmmss')" | Out-Null
  $didStash = $true
}

Write-Host "[2/4] Pulling latest unified code from origin/main..." -ForegroundColor Cyan
git pull --rebase origin main

if ($didStash) {
  Write-Host "[3/4] Restoring local edits..." -ForegroundColor Yellow
  git stash pop | Out-Null
} else {
  Write-Host "[3/4] Working tree clean." -ForegroundColor Green
}

if ($Deploy) {
  Write-Host "[4/4] Testing, building & deploying to Pundri, Nigdhu & HQ..." -ForegroundColor Cyan
  Push-Location "$RepoRoot\cobb-ui"
  try {
    npx vitest run --run --maxWorkers=2
    if ($LASTEXITCODE -ne 0) { throw "Vitest failed" }
    npm run build
    if ($LASTEXITCODE -ne 0) { throw "Build failed" }
    npx -y firebase-tools deploy --only "hosting:cobb-store,hosting:cobb-nigdhu,hosting:cobb-hq" --project cobb-store --non-interactive --config firebase.json
  } finally {
    Pop-Location
  }
} else {
  Write-Host "[4/4] Sync complete! (Backend/database files were untouched. Run with -Deploy to also publish hosting.)" -ForegroundColor Green
}
