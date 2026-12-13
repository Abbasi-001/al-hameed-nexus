<#
  Al-Hameed Nexus - Windows server installer (run on the OFFICE computer, as the person who will run the server).
  Prerequisites: Node.js 22+ and PostgreSQL 16+ already installed (see docs/windows-installation.md).

  Example:
    powershell -ExecutionPolicy Bypass -File scripts\install.ps1 -DbPassword "YourStrongDbPassword" -DataDir "D:\AlHamidNexusData"
#>
param(
  [string]$DbHost = "127.0.0.1",
  [int]$DbPort = 5432,
  [string]$DbName = "alhamid_nexus",
  [string]$DbUser = "nexus",          # OWNER role: migrations and restore only
  [string]$AppDbUser = "nexus_app",   # least-privilege role the running server uses
  [Parameter(Mandatory = $true)][string]$DbPassword,
  [string]$PgAdminUser = "postgres",
  [string]$PgAdminPassword = "",
  [string]$DataDir = "D:\AlHamidNexusData",
  [int]$AppPort = 3000
)
$ErrorActionPreference = "Stop"
if ($DbPassword -notmatch '^[A-Za-z0-9._~-]{10,}$') { throw "-DbPassword must be at least 10 characters and use only letters, digits and . _ ~ - (symbols such as @ # $ % break the migration tool's database login). Example: Nexus2026Office" }
Set-Location (Split-Path $PSScriptRoot -Parent)

function Write-Utf8NoBom([string]$Path, [string]$Text) { [IO.File]::WriteAllText((Join-Path (Get-Location) $Path), $Text, (New-Object Text.UTF8Encoding($false))) }   # Windows PowerShell 5.1 Set-Content -Encoding utf8 adds a BOM that breaks node --env-file
function Step($m) { Write-Host "`n==> $m" -ForegroundColor Yellow }
function New-RandomBytes([int]$n) { $b = New-Object byte[] $n; $g = [Security.Cryptography.RandomNumberGenerator]::Create(); try { $g.GetBytes($b) } finally { $g.Dispose() }; return ,$b }   # Fill() does not exist on Windows PowerShell 5.1
function Assert-Native($what) { if ($LASTEXITCODE -ne 0) { throw "$what failed (exit code $LASTEXITCODE). Fix the message above and run the installer again." } }   # PowerShell 5.1 does not stop on a failing .exe by itself

Step "Checking environment"
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw "Node.js is not installed. Install Node.js LTS from https://nodejs.org first." }
if ([int]((node -v).TrimStart("v").Split(".")[0]) -lt 22) { throw "Node.js 22 or newer is required (found $(node -v))." }
$psql = (Get-Command psql -ErrorAction SilentlyContinue).Source
if (-not $psql) { $psql = Get-ChildItem "C:\Program Files\PostgreSQL\*\bin\psql.exe" -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | Select-Object -First 1 -ExpandProperty FullName }
if (-not $psql) { throw "PostgreSQL (psql.exe) not found. Install PostgreSQL first." }

Step "Creating private data folders under $DataDir"
foreach ($d in "files", "backups") { New-Item -ItemType Directory -Force (Join-Path $DataDir $d) | Out-Null }

Step "Creating database role and database (skips if they already exist)"
$env:PGPASSWORD = $PgAdminPassword
$q = "DO `$`$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='$DbUser') THEN CREATE ROLE $DbUser LOGIN PASSWORD '$($DbPassword.Replace("'", "''"))'; ELSE ALTER ROLE $DbUser PASSWORD '$($DbPassword.Replace("'", "''"))'; END IF; END `$`$;"
$q | & $psql -h $DbHost -p $DbPort -U $PgAdminUser -d postgres -v ON_ERROR_STOP=1 -f -   # SQL via stdin: no password in process arguments
Assert-Native "Connecting to PostgreSQL as '$PgAdminUser' (is the PostgreSQL admin password correct?)"
$ab = New-RandomBytes 24; $AppDbPassword = [Convert]::ToBase64String($ab).Replace("+","a").Replace("/","b").Replace("=","")
$qa = "DO `$`$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='$AppDbUser') THEN CREATE ROLE $AppDbUser LOGIN PASSWORD '$AppDbPassword' NOSUPERUSER NOCREATEDB NOCREATEROLE; ELSE ALTER ROLE $AppDbUser PASSWORD '$AppDbPassword'; END IF; END `$`$;"
$qa | & $psql -h $DbHost -p $DbPort -U $PgAdminUser -d postgres -v ON_ERROR_STOP=1 -f -   # SQL via stdin: no password in process arguments
Assert-Native "Creating the application database role"
$exists = & $psql -h $DbHost -p $DbPort -U $PgAdminUser -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='$DbName'"
# UTF8 is required so Urdu names/notes can be stored (a Windows default install may otherwise use WIN1252).
if (-not $exists) { & $psql -h $DbHost -p $DbPort -U $PgAdminUser -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE $DbName OWNER $DbUser ENCODING 'UTF8' TEMPLATE template0"; Assert-Native "Creating the database" }
$enc = (& $psql -h $DbHost -p $DbPort -U $PgAdminUser -d postgres -tAc "SELECT pg_encoding_to_char(encoding) FROM pg_database WHERE datname='$DbName'").Trim()
if ($enc -ne "UTF8") { throw "Database '$DbName' uses encoding $enc, but UTF8 is required. Drop it and re-run, or create it with ENCODING 'UTF8' TEMPLATE template0." }
Remove-Item Env:PGPASSWORD

Step "Writing .env with freshly generated secrets (never commit this file)"
if (Test-Path .env) {
  $envDb = (Select-String -Path .env -Pattern '^DATABASE_URL="?([^"\r\n]+)' | Select-Object -First 1).Matches.Groups[1].Value
  if ($envDb -and $envDb -notmatch ":${DbPort}/") { throw "An old .env in this folder points to a different database ($($envDb -replace '//[^@]*@','//***@')). Rename or delete .env (keep a copy if it holds real data), then run the installer again." }
  Write-Host ".env already exists - keeping it (existing encryption key must not change)."
}
else {
  $b = New-RandomBytes 32; $enc = [Convert]::ToBase64String($b)
  $b2 = New-RandomBytes 48; $sess = [Convert]::ToBase64String($b2)
  $b3 = New-RandomBytes 12; $setupKey = (($b3 | ForEach-Object { $_.ToString("x2") }) -join "")
  $ownerUrl = "postgresql://${DbUser}:$([uri]::EscapeDataString($DbPassword))@${DbHost}:${DbPort}/${DbName}"
  $url = "postgresql://${AppDbUser}:${AppDbPassword}@${DbHost}:${DbPort}/${DbName}"
  @"
DATABASE_URL="$url"
NEXUS_APP_DB_ROLE="$AppDbUser"
NEXUS_ENCRYPTION_KEY="$enc"
NEXUS_SESSION_SECRET="$sess"
NEXUS_STORAGE_DIR='$DataDir\files'
NEXUS_BACKUP_DIR='$DataDir\backups'
NEXUS_HTTPS="false"
NEXUS_SETUP_TOKEN="$setupKey"
"@ | ForEach-Object { Write-Utf8NoBom ".env" ($_ + "`r`n") }
  # The OWNER url lives in a SEPARATE file that the web server never loads (a compromised app must not be able to read it).
  Write-Utf8NoBom ".env.migrate" ("MIGRATION_DATABASE_URL=`"$ownerUrl`"`r`n")
  icacls .env.migrate /inheritance:r /grant:r "$($env:USERNAME):(R,W)" | Out-Null
  Write-Host "SETUP KEY (needed once, on the first-run screen): $setupKey   (also stored as NEXUS_SETUP_TOKEN in .env)"
  # Restrict the file to the current user.
  icacls .env /inheritance:r /grant:r "$($env:USERNAME):(R,W)" | Out-Null
  Write-Host "IMPORTANT: back up .env somewhere safe and OFFLINE. Without NEXUS_ENCRYPTION_KEY, encrypted secrets/backups cannot be recovered."
}

Step "Installing dependencies, applying migrations, building"
npm ci; Assert-Native "npm ci"
npx prisma generate; Assert-Native "prisma generate"
npm run db:migrate; Assert-Native "db:migrate"   # runs as the OWNER role (MIGRATION_DATABASE_URL from .env.migrate)
npm run db:grants; Assert-Native "db:grants" #               # gives the server's least-privilege role data access only
npm run build; Assert-Native "npm run build"

Step "Done"
Write-Host "Start the server with:  scripts\start.ps1 -Port $AppPort"
Write-Host "Then open http://localhost:$AppPort on this computer to create the first Super Administrator."
