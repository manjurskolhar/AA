@echo off
rem Sets a temporary password for one account, for example when the only Advising Unit account is locked out.
rem Run as administrator:  reset-password.cmd admin@university.edu
setlocal
if "%~1"=="" (
  echo Usage: reset-password.cmd email@university.edu
  exit /b 1
)
set "ROOT=%~dp0..\.."
set "NODE=%ProgramFiles%\nodejs\node.exe"
if not exist "%NODE%" set "NODE=node"
cd /d "%ROOT%\app\server"
"%NODE%" --no-warnings --env-file="%ROOT%\counselling.env" src\reset-password.js "%~1"
