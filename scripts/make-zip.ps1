# Builds a clean source zip (no node_modules, .next, .env, generated client, local DB data).
# Usage (from the project folder):  powershell -File scripts/make-zip.ps1
param([string]$Out = (Join-Path (Split-Path $PSScriptRoot -Parent | Split-Path -Parent) "nexus.zip"))
$ErrorActionPreference = "Stop"
$src = Split-Path $PSScriptRoot -Parent
$stage = Join-Path $env:TEMP "nexus-zip-stage"
Remove-Item $stage -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force "$stage\nexus" | Out-Null
robocopy $src "$stage\nexus" /E /XD "$src\node_modules" "$src\.next" "$src\.next-alt" "$src\.devdata" "$src\src\generated" "$src\coverage" "$src\storage" "$src\e2e\.auth" "$src\e2e\.results" "$src\playwright-report" /XF .env .env.migrate tsconfig.tsbuildinfo next-env.d.ts *.log vitest-out.txt verify-*.txt zip-*.txt backup-test.txt ai-test.txt .devdata-db.log /NFL /NDL /NJH /NJS | Out-Null
Remove-Item $Out -ErrorAction SilentlyContinue
Compress-Archive -Path "$stage\nexus" -DestinationPath $Out -CompressionLevel Optimal
Remove-Item $stage -Recurse -Force
"Created {0} ({1:N0} KB)" -f $Out, ((Get-Item $Out).Length / 1KB)
