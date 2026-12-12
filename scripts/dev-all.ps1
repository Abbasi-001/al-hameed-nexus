# Starts everything needed to try NEXUS locally: dev PostgreSQL, migrations, web server.
# DEVELOPMENT ONLY. Keep this file ASCII-only.
$ErrorActionPreference = "Stop"
Set-Location (Split-Path $PSScriptRoot -Parent)
$dbUrl = "postgresql://nexus:nexus_dev_only@127.0.0.1:54329/alhamid_nexus"

if (-not (Test-Path .env)) {
  $k = (node -e "console.log(require('crypto').randomBytes(32).toString('base64'))").Trim()
  $s = (node -e "console.log(require('crypto').randomBytes(48).toString('base64'))").Trim()
  New-Item -ItemType Directory -Force .devdata\files, .devdata\backups | Out-Null
  $lines = @(
    "DATABASE_URL=`"$dbUrl`"",
    "NEXUS_ENCRYPTION_KEY=`"$k`"",
    "NEXUS_SESSION_SECRET=`"$s`"",
    "NEXUS_STORAGE_DIR='$((Resolve-Path .devdata\files).Path)'",
    "NEXUS_BACKUP_DIR='$((Resolve-Path .devdata\backups).Path)'",
    "NEXUS_HTTPS=`"false`""
  )
  Set-Content -Path .env -Value $lines -Encoding ascii
  "created .env (dev secrets, not shown)"
}

$up = $false
try { $up = (Test-NetConnection 127.0.0.1 -Port 54329 -WarningAction SilentlyContinue).TcpTestSucceeded } catch {}
if (-not $up) {
  Start-Process -FilePath cmd.exe -ArgumentList "/c npm run devdb > .devdata-db.log 2>&1" -WindowStyle Hidden
  for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Seconds 2
    try { if ((Test-NetConnection 127.0.0.1 -Port 54329 -WarningAction SilentlyContinue).TcpTestSucceeded) { $up = $true; break } } catch {}
  }
}
if (-not $up) { throw "dev database did not start (see .devdata-db.log)" }
Start-Sleep -Seconds 3

$env:DATABASE_URL = $dbUrl
npx prisma generate
npx prisma migrate deploy
$port = 3000
if ($env:PORT) { $port = [int]$env:PORT }
$busy = $false
try { $busy = (Test-NetConnection 127.0.0.1 -Port 3000 -WarningAction SilentlyContinue).TcpTestSucceeded } catch {}
if ($busy) {
  # Another dev server from this folder already runs on 3000: use a separate build folder and port.
  if ($port -eq 3000) { $port = 3100 }
  $env:NEXUS_DIST_DIR = ".next-alt"
}
"starting web server on port $port"
npx next dev -p $port
