# Start, stop, restart or check the Academic Counselling server. Run in PowerShell as administrator:
#   powershell -ExecutionPolicy Bypass -File C:\Counselling\app\windows\server.ps1 status
#   (start, stop, restart, status)
#Requires -RunAsAdministrator
param([ValidateSet('start', 'stop', 'restart', 'status')][string]$Action = 'status')
$ErrorActionPreference = 'Stop'

$Root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$EnvFile = Join-Path $Root 'counselling.env'
$TaskPath = '\Academic Counselling\'
$TaskName = 'Academic Counselling Server'

function Get-Setting([string]$Name, [string]$Default) {
  if (-not (Test-Path $EnvFile)) { return $Default }
  $line = Get-Content $EnvFile | Where-Object { $_ -match "^\s*$Name\s*=" } | Select-Object -Last 1
  if (-not $line) { return $Default }
  $value = ($line -split '=', 2)[1].Trim()
  if ($value) { return $value } else { return $Default }
}

function Get-AppProcesses {
  # The keep-running loop (cmd.exe running run-server.cmd) and the node.exe it started.
  Get-CimInstance Win32_Process -Filter "Name = 'cmd.exe' OR Name = 'node.exe'" |
    Where-Object { $_.CommandLine -and ($_.CommandLine -like '*run-server.cmd*' -or
      ($_.CommandLine -like '*counselling.env*' -and $_.CommandLine -like '*index.js*')) }
}

function Stop-App {
  Stop-ScheduledTask -TaskPath $TaskPath -TaskName $TaskName -ErrorAction SilentlyContinue
  # Stop the loop first so it cannot start node again, then node itself.
  Get-AppProcesses | Sort-Object { if ($_.Name -eq 'cmd.exe') { 0 } else { 1 } } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Start-Sleep -Seconds 2
}

function Test-Port([int]$Port) {
  $client = New-Object Net.Sockets.TcpClient
  try { $client.Connect('127.0.0.1', $Port); return $true } catch { return $false } finally { $client.Close() }
}

function Wait-Started([int]$Port) {
  for ($i = 0; $i -lt 30; $i++) {
    if (Test-Port $Port) { return $true }
    Start-Sleep -Seconds 1
  }
  return $false
}

function Show-Status {
  $port = [int](Get-Setting 'PORT' '4000')
  $https = [bool]((Get-Setting 'HTTPS_PFX' '') -or (Get-Setting 'HTTPS_CERT' ''))
  $task = Get-ScheduledTask -TaskPath $TaskPath -TaskName $TaskName -ErrorAction SilentlyContinue
  $backup = Get-ScheduledTask -TaskPath $TaskPath -TaskName 'Academic Counselling Backup' -ErrorAction SilentlyContinue
  Write-Host ''
  Write-Host ('Start-up task:   ' + $(if ($task) { $task.State } else { 'NOT INSTALLED (run install.ps1)' }))
  Write-Host ('Server:          ' + $(if (Test-Port $port) { "running on port $port" } else { "NOT answering on port $port" }))
  if ($backup) {
    $info = Get-ScheduledTaskInfo -TaskPath $TaskPath -TaskName 'Academic Counselling Backup'
    $last = if ($info.LastRunTime -and $info.LastRunTime.Year -gt 2000) { "$($info.LastRunTime) (result $($info.LastTaskResult), 0 = OK)" } else { 'not run yet' }
    Write-Host "Last backup:     $last"
  }
  $scheme = if ($https) { 'https' } else { 'http' }
  $ips = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } | Select-Object -ExpandProperty IPAddress
  $portPart = if (($https -and $port -eq 443) -or (-not $https -and $port -eq 80)) { '' } else { ":$port" }
  foreach ($ip in $ips) { Write-Host "Address:         ${scheme}://$ip$portPart" }
  Write-Host "Computer name:   ${scheme}://$($env:COMPUTERNAME.ToLower())$portPart"
  $log = Join-Path $Root 'logs\server.log'
  if (Test-Path $log) {
    Write-Host ''
    Write-Host "Last lines of $log :"
    Get-Content $log -Tail 12 | ForEach-Object { Write-Host "  $_" }
  }
  Write-Host ''
}

$port = [int](Get-Setting 'PORT' '4000')
switch ($Action) {
  'stop' { Stop-App; Write-Host 'The server is stopped. It starts again at the next Windows start-up, or with: server.ps1 start' }
  'start' {
    if (Test-Port $port) { Write-Host "Something is already answering on port $port."; Show-Status; break }
    Start-ScheduledTask -TaskPath $TaskPath -TaskName $TaskName
    if (Wait-Started $port) { Write-Host 'The server is running.' } else { Write-Warning "The server did not start within 30 seconds. See $Root\logs\server.log" }
    Show-Status
  }
  'restart' {
    Stop-App
    Start-ScheduledTask -TaskPath $TaskPath -TaskName $TaskName
    if (Wait-Started $port) { Write-Host 'The server was restarted.' } else { Write-Warning "The server did not start within 30 seconds. See $Root\logs\server.log" }
    Show-Status
  }
  'status' { Show-Status }
}
