@echo off
rem Encrypted backup of the database. The "Academic Counselling Backup" scheduled task runs this every night.
setlocal
set "ROOT=%~dp0..\.."
set "NODE=%ProgramFiles%\nodejs\node.exe"
if not exist "%NODE%" set "NODE=node"
if not exist "%ROOT%\logs" mkdir "%ROOT%\logs"
cd /d "%ROOT%\app\server"
echo [%date% %time%] Backup >> "%ROOT%\logs\backup.log"
"%NODE%" --no-warnings --env-file="%ROOT%\counselling.env" src\backup.js >> "%ROOT%\logs\backup.log" 2>&1
exit /b %errorlevel%
