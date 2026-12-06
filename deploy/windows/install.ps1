# Sets up the Academic Counselling server on this Windows PC. Run once, in PowerShell as administrator:
#   powershell -ExecutionPolicy Bypass -File C:\Counselling\app\windows\install.ps1
# Safe to run again (for example after copying in a new version): it keeps the settings file and the data.
#Requires -RunAsAdministrator
$ErrorActionPreference = 'Stop'

$Root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$App = Join-Path $Root 'app'
$Data = Join-Path $Root 'data'
$Logs = Join-Path $Root 'logs'
$Certs = Join-Path $Root 'certs'
$EnvFile = Join-Path $Root 'counselling.env'
$TaskPath = '\Academic Counselling\'

function Step([string]$Text) { Write-Host ''; Write-Host "== $Text" -ForegroundColor Cyan }

if (-not (Test-Path (Join-Path $App 'server\src\index.js'))) {
  throw "The app is not where expected. Unzip the package so that $Root\app\server\src\index.js exists."
}

Step 'Checking Node.js'
$node = Join-Path $env:ProgramFiles 'nodejs\node.exe'
if (-not (Test-Path $node)) {
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if ($cmd) { $node = $cmd.Source } else {
    throw 'Node.js is not installed. Install Node.js 24 LTS (Windows Installer .msi, 64-bit) from nodejs.org, then run this again.'
  }
}
$version = (& $node -p 'process.versions.node').Trim()
$parts = $version.Split('.') | ForEach-Object { [int]$_ }
if ($parts[0] -lt 22 -or ($parts[0] -eq 22 -and $parts[1] -lt 13)) {
  throw "Node.js $version is too old. Install Node.js 24 LTS from nodejs.org, then run this again."
}
Write-Host "Node.js $version at $node"

Step 'Creating folders and locking the data folder'
foreach ($dir in @($Data, $Logs, $Certs)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
# Student records: only Windows itself (SYSTEM, which runs the server) and administrators may open these.
# SIDs instead of names, so this also works on Windows in other languages.
foreach ($dir in @($Data, $Certs)) {
  & icacls $dir /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Could not set permissions on $dir" }
}
Write-Host "Data:     $Data (SYSTEM and administrators only)"
Write-Host "Logs:     $Logs"

Step 'Settings file'
$newPassphrase = $null
if (Test-Path $EnvFile) {
  Write-Host "Keeping the existing $EnvFile"
} else {
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  $bytes = New-Object byte[] 48
  $rng.GetBytes($bytes)
  $jwt = -join ($bytes | ForEach-Object { $_.ToString('x2') })
  # Passphrase without look-alike characters, easy to copy onto paper.
  $chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'.ToCharArray()
  $pb = New-Object byte[] 24
  $rng.GetBytes($pb)
  $newPassphrase = -join ($pb | ForEach-Object { $chars[$_ % $chars.Length] })
  $text = Get-Content (Join-Path $PSScriptRoot 'counselling.env.example') -Raw
  $text = $text.Replace('__ROOT__', $Root).Replace('__JWT_SECRET__', $jwt).Replace('__BACKUP_PASSPHRASE__', $newPassphrase)
  [IO.File]::WriteAllText($EnvFile, $text, (New-Object Text.UTF8Encoding($false)))
  Write-Host "Created $EnvFile"
}
& icacls $EnvFile /inheritance:r /grant:r '*S-1-5-18:F' '*S-1-5-32-544:F' | Out-Null

function Get-Setting([string]$Name, [string]$Default) {
  $line = Get-Content $EnvFile | Where-Object { $_ -match "^\s*$Name\s*=" } | Select-Object -Last 1
  if (-not $line) { return $Default }
  $value = ($line -split '=', 2)[1].Trim()
  if ($value) { return $value } else { return $Default }
}
$port = [int](Get-Setting 'PORT' '4000')
$redirect = [int](Get-Setting 'HTTP_REDIRECT_PORT' '0')

Step 'Windows Firewall'
Get-NetFirewallRule -DisplayName 'Academic Counselling*' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
$ports = @($port)
if ($redirect) { $ports += $redirect }
# Domain and Private networks only (the campus network), never Public ones.
New-NetFirewallRule -DisplayName "Academic Counselling (TCP $($ports -join ', '))" -Direction Inbound -Action Allow `
  -Protocol TCP -LocalPort $ports -Profile Domain, Private | Out-Null
Write-Host "Allowed incoming TCP $($ports -join ', ') on Domain and Private networks"
$public = Get-NetConnectionProfile -ErrorAction SilentlyContinue | Where-Object { $_.NetworkCategory -eq 'Public' }
if ($public) {
  Write-Warning ("Windows treats the network '" + ($public.Name -join "', '") + "' as Public, so other computers cannot reach the server yet. " +
    'Ask IT to join the PC to the domain, or set the network to Private in Settings > Network & Internet.')
}

Step 'Keeping the PC awake'
& powercfg /change standby-timeout-ac 0
& powercfg /change hibernate-timeout-ac 0
Write-Host 'Sleep and hibernate are off while on mains power (the screen may still turn off)'

Step 'Scheduled tasks: server at start-up, backup every night'
$system = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
$cmdExe = Join-Path $env:SystemRoot 'System32\cmd.exe'

$serverSettings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew `
  -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskPath $TaskPath -TaskName 'Academic Counselling Server' -Force `
  -Description 'Runs the Academic Counselling server and keeps it running.' `
  -Action (New-ScheduledTaskAction -Execute $cmdExe -Argument "/c `"$App\windows\run-server.cmd`"") `
  -Trigger (New-ScheduledTaskTrigger -AtStartup) -Principal $system -Settings $serverSettings | Out-Null

$backupSettings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Hours 1) -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries -StartWhenAvailable
Register-ScheduledTask -TaskPath $TaskPath -TaskName 'Academic Counselling Backup' -Force `
  -Description 'Encrypted backup of the Academic Counselling database.' `
  -Action (New-ScheduledTaskAction -Execute $cmdExe -Argument "/c `"$App\windows\backup.cmd`"") `
  -Trigger (New-ScheduledTaskTrigger -Daily -At '02:00') -Principal $system -Settings $backupSettings | Out-Null
Write-Host 'Server: every Windows start-up (it restarts by itself if it stops). Backup: every night at 02:00.'

Step 'Starting the server'
& (Join-Path $PSScriptRoot 'server.ps1') restart

if ($newPassphrase) {
  Write-Host ''
  Write-Host '=====================================================================' -ForegroundColor Yellow
  Write-Host ' BACKUP PASSPHRASE - write it down and keep it away from this PC:' -ForegroundColor Yellow
  Write-Host ''
  Write-Host "     $newPassphrase" -ForegroundColor Yellow
  Write-Host ''
  Write-Host ' Without it the nightly backups cannot be opened. It is also in' -ForegroundColor Yellow
  Write-Host " $EnvFile (administrators only)." -ForegroundColor Yellow
  Write-Host '=====================================================================' -ForegroundColor Yellow
}
