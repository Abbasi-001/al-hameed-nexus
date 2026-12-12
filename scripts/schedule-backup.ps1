# Creates a Windows scheduled task that runs the encrypted backup every day.
# Run once from an elevated PowerShell in the project folder:  powershell -File scripts/schedule-backup.ps1 -Time 02:00
param([string]$Time = "02:00", [string]$TaskName = "Al-Hameed Nexus Backup")
$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
$npm = (Get-Command npm.cmd).Source
$action = New-ScheduledTaskAction -Execute $npm -Argument "run backup" -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -Daily -At $Time
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 2)
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Description "Encrypted daily backup of Al-Hameed Nexus" -Force | Out-Null
"Scheduled '$TaskName' daily at $Time. Test it now with:  Start-ScheduledTask -TaskName '$TaskName'"
"Remember: copy the backup folder to a second disk / machine regularly, and store NEXUS_ENCRYPTION_KEY separately."
