<#
  Shows the office-network link for Al-Hameed Nexus and rewrites the two shortcut files (.url) for employees.
  Run it after you connect this computer to the office Wi-Fi. Usage: powershell -File scripts\lan-link.ps1 [-Port 3000]
#>
param([int]$Port = 3000, [string]$OutDir = "")
$ips = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -notmatch '^(127|169\.254)' -and $_.PrefixOrigin -ne 'WellKnown' }
if (-not $ips) { throw "No network address found. Connect to the office Wi-Fi first." }
if (-not $OutDir) { $OutDir = Join-Path (Split-Path $PSScriptRoot -Parent) "employee-shortcuts" }
New-Item -ItemType Directory -Force $OutDir | Out-Null
$ip = ($ips | Select-Object -First 1).IPAddress
foreach ($i in $ips) { Write-Host ("{0,-20} http://{1}:{2}" -f $i.InterfaceAlias, $i.IPAddress, $Port) }
[IO.File]::WriteAllText((Join-Path $OutDir "Nexus - Register (first time).url"), "[InternetShortcut]`r`nURL=http://${ip}:$Port/register`r`n")
[IO.File]::WriteAllText((Join-Path $OutDir "Nexus - Login.url"), "[InternetShortcut]`r`nURL=http://${ip}:$Port/login`r`n")
Write-Host "`nGive employees:  http://${ip}:$Port/register   (first time)  and  http://${ip}:$Port/login" -ForegroundColor Green
Write-Host "Shortcut files updated in: $OutDir"
Get-NetConnectionProfile | ForEach-Object { if ($_.NetworkCategory -ne 'Private') { Write-Host "Note: network '$($_.Name)' is '$($_.NetworkCategory)'. Windows Firewall rule 'Nexus 3000' only covers Private networks - set it to Private in Windows Settings > Network." -ForegroundColor Yellow } }