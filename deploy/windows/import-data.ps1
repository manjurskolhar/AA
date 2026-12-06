# Loads the database from an encrypted backup (a .db.enc file made with "npm run backup" or by the nightly task),
# for example to move the data from the Mac. Run in PowerShell as administrator:
#   powershell -ExecutionPolicy Bypass -File C:\Counselling\app\windows\import-data.ps1 -BackupFile D:\counselling-XXXX.db.enc -Replace
# It asks for the passphrase the backup was made with. The database it replaces is kept beside it, renamed.
#Requires -RunAsAdministrator
param(
  [Parameter(Mandatory = $true)][string]$BackupFile,
  [switch]$Replace
)
$ErrorActionPreference = 'Stop'

$Root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Data = Join-Path $Root 'data'
$Db = Join-Path $Data 'counselling.db'
$node = Join-Path $env:ProgramFiles 'nodejs\node.exe'
if (-not (Test-Path $node)) { $node = 'node' }

$BackupFile = (Resolve-Path $BackupFile).Path
if ((Test-Path $Db) -and -not $Replace) {
  throw "There is already a database at $Db. Add -Replace to replace it (the current one is kept, renamed)."
}

$secure = Read-Host 'Passphrase the backup was made with' -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$tmp = Join-Path $Data "import-$stamp.db"
try {
  $env:BACKUP_PASSPHRASE = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
  Push-Location (Join-Path $Root 'app\server')
  & $node --no-warnings src\restore.js $BackupFile $tmp
  $ok = $LASTEXITCODE -eq 0
} finally {
  Pop-Location
  Remove-Item Env:\BACKUP_PASSPHRASE -ErrorAction SilentlyContinue
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
}
if (-not $ok) { Remove-Item $tmp -ErrorAction SilentlyContinue; throw 'The backup could not be opened; nothing was changed.' }

& (Join-Path $PSScriptRoot 'server.ps1') stop
foreach ($suffix in @('', '-wal', '-shm')) {
  if (Test-Path "$Db$suffix") { Move-Item "$Db$suffix" "$Db.before-import-$stamp$suffix" }
}
Move-Item $tmp $Db
Write-Host "Loaded $BackupFile into $Db"
if (Test-Path "$Db.before-import-$stamp") { Write-Host "The previous database is kept as $Db.before-import-$stamp" }
& (Join-Path $PSScriptRoot 'server.ps1') start
