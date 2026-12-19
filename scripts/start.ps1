<#
  Starts Al-Hameed Nexus. Reads .env from the project folder.
  -Lan  : listen on all network interfaces so office devices can connect (also open the Windows Firewall port).
  Default: localhost only (safest).
#>
param([int]$Port = 3000, [switch]$Lan)
$ErrorActionPreference = "Stop"
Set-Location (Split-Path $PSScriptRoot -Parent)
if (-not (Test-Path .env)) { throw ".env not found. Run scripts\install.ps1 first." }
Get-Content .env | ForEach-Object { if ($_ -match '^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$') { $v = $Matches[2]; if ($v -match '^(["''])(.*)\1$') { $v = $Matches[2] }; Set-Item "Env:$($Matches[1])" $v } }   # strip one pair of single OR double quotes, like Node does
$bind = if ($Lan) { "0.0.0.0" } else { "127.0.0.1" }
$env:NEXUS_LAN = if ($Lan) { "true" } else { "false" }   # LAN mode: rate limits are counted per computer, not for the whole office at once
if ($Lan) { Write-Host "LAN mode: allow inbound TCP $Port only from your office network in Windows Firewall. Never expose PostgreSQL (5432)." -ForegroundColor Yellow }
npx next start -H $bind -p $Port
