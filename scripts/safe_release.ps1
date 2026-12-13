$ErrorActionPreference = "Stop"

Write-Host "====================================================" -ForegroundColor Cyan
Write-Host "   COBB RETAIL SYSTEM - FAILSAFE RELEASE PIPELINE   " -ForegroundColor Cyan
Write-Host "====================================================" -ForegroundColor Cyan

$RootDir = Split-Path -Parent $PSScriptRoot
$UiDir = Join-Path $RootDir "cobb-ui"

Write-Host "`n[1/5] Running ESLint no-undef guard on cobb-ui/src..." -ForegroundColor Yellow
Set-Location $UiDir
npx eslint --config eslint.ci.config.js src
if ($LASTEXITCODE -ne 0) { throw "ESLint no-undef check failed! Aborting release." }

Write-Host "`n[2/5] Building production frontend & Electron bundles..." -ForegroundColor Yellow
npm run build
if ($LASTEXITCODE -ne 0) { throw "Vite production build failed! Aborting release." }

Write-Host "`n[3/5] Running full automated test suite (11 tiers + Vitest)..." -ForegroundColor Yellow
Set-Location $RootDir
npm test
if ($LASTEXITCODE -ne 0) { throw "Test suite failed! Aborting release." }

Write-Host "`n[4/5] Deploying Firestore Rules + Phone Link Hosting (cobb-store, cobb-nigdhu, cobb-hq)..." -ForegroundColor Yellow
Set-Location $UiDir
npx -y firebase-tools deploy --only firestore:rules,hosting
if ($LASTEXITCODE -ne 0) { throw "Firebase deploy failed!" }

Write-Host "`n[5/5] Repacking Electron desktop app..." -ForegroundColor Yellow
npm run repack
if ($LASTEXITCODE -ne 0) { throw "Electron repack failed!" }

Write-Host "`nALL FAILSAFE CHECKS, DEPLOYMENTS, AND ELECTRON REPACK SUCCEEDED!" -ForegroundColor Green
