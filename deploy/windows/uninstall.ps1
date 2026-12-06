# Stops the Academic Counselling server and removes its scheduled tasks and firewall rule.
# The data, logs and settings in C:\Counselling are NOT deleted. Run in PowerShell as administrator.
#Requires -RunAsAdministrator
$ErrorActionPreference = 'Stop'
& (Join-Path $PSScriptRoot 'server.ps1') stop
foreach ($name in @('Academic Counselling Server', 'Academic Counselling Backup')) {
  Unregister-ScheduledTask -TaskPath '\Academic Counselling\' -TaskName $name -Confirm:$false -ErrorAction SilentlyContinue
}
Get-NetFirewallRule -DisplayName 'Academic Counselling*' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
Write-Host 'Removed the scheduled tasks and the firewall rule. The data folder was not touched.'
