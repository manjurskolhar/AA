@echo off
rem Keeps the Academic Counselling server running: starts it, and starts it again 10 seconds after it stops.
rem The "Academic Counselling Server" scheduled task runs this at every Windows start-up.
setlocal
set "ROOT=%~dp0..\.."
set "LOG=%ROOT%\logs\server.log"
set "NODE=%ProgramFiles%\nodejs\node.exe"
if not exist "%NODE%" set "NODE=node"
if not exist "%ROOT%\logs" mkdir "%ROOT%\logs"
cd /d "%ROOT%\app\server"

:loop
rem Start a fresh log once it passes 10 MB, keeping the previous one.
if exist "%LOG%" for %%F in ("%LOG%") do if %%~zF GTR 10485760 move /y "%LOG%" "%ROOT%\logs\server.previous.log" >nul
echo [%date% %time%] Starting the server >> "%LOG%"
"%NODE%" --no-warnings --env-file="%ROOT%\counselling.env" src\index.js >> "%LOG%" 2>&1
echo [%date% %time%] The server stopped (exit code %errorlevel%); starting again in 10 seconds >> "%LOG%"
ping -n 11 127.0.0.1 >nul
goto loop
