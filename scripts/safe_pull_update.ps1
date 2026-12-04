param(
  [string]$Remote = "origin",
  [string]$Branch = "main"
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

$Timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
$BackupDir = Join-Path $RepoRoot "CobbDashboard/backups/safe_pull_$Timestamp"
New-Item -ItemType Directory -Force -Path "$BackupDir/CobbDashboard", "$BackupDir/whatsapp_gateway", "$BackupDir/cobb-ui" | Out-Null

$ProtectedPaths = @(
  "CobbDashboard/.env",
  "CobbDashboard/firebase-admin.json",
  "CobbDashboard/store_config.json",
  "CobbDashboard/staff_config.json",
  "CobbDashboard/staff_daily_history.json",
  "CobbDashboard/holds.json",
  "CobbDashboard/pending_tags.json",
  "CobbDashboard/pending_tags.backup.json",
  "CobbDashboard/pending_tags_audit.jsonl",
  "CobbDashboard/alterations.json",
  "CobbDashboard/damage_records.json",
  "CobbDashboard/expenses.json",
  "CobbDashboard/khata.json",
  "CobbDashboard/daily_tea_records.json",
  "CobbDashboard/denomination_records.json",
  "CobbDashboard/customer_ratings.json",
  "CobbDashboard/inbound_alerts.json",
  "CobbDashboard/rack_audits.json",
  "CobbDashboard/automation_dispatches.json",
  "CobbDashboard/broadcast_sent_ledger.json",
  "CobbDashboard/sent_eod_date.txt",
  "whatsapp_gateway/dispatch_ledger.json",
  "whatsapp_gateway/nps_queue.json",
  "whatsapp_gateway/review_sessions.json",
  "cobb-ui/.env",
  "cobb-ui/.env.production"
)

Write-Host "[SAFE PULL] Backing up store-specific runtime data & .env files to $BackupDir..."
foreach ($rel in $ProtectedPaths) {
  $src = Join-Path $RepoRoot $rel
  if (Test-Path $src) {
    $dest = Join-Path $BackupDir $rel
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $dest) | Out-Null
    Copy-Item $src $dest -Force
  }
}

Write-Host "[SAFE PULL] Updating repository from $Remote/$Branch..."
git fetch $Remote $Branch
$pullOutput = git pull --no-rebase $Remote $Branch 2>&1
Write-Host $pullOutput

Write-Host "[SAFE PULL] Restoring store-specific runtime files & .env configs..."
foreach ($rel in $ProtectedPaths) {
  $bakFile = Join-Path $BackupDir $rel
  $destFile = Join-Path $RepoRoot $rel
  if (Test-Path $bakFile) {
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $destFile) | Out-Null
    Copy-Item $bakFile $destFile -Force
  }
}

Write-Host "[SAFE PULL] Installing any new dependencies & rebuilding UI..."
Push-Location (Join-Path $RepoRoot "CobbDashboard")
npm install --no-audit --no-fund
Pop-Location

Push-Location (Join-Path $RepoRoot "cobb-ui")
npm install --no-audit --no-fund
npm run build
npm run repack
Pop-Location

Write-Host "[SAFE PULL] Restarting PM2 services if installed..."
npx pm2 restart all 2>$null

Write-Host "[SAFE PULL] Done! Store data preserved and code updated safely."
