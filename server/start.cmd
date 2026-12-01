@echo off
setlocal
cd /d "%~dp0"
if /i "%~1"=="setup" goto setup
if exist node_modules\typescript\bin\tsc goto start
call npm.cmd ci
if errorlevel 1 exit /b 1
:start
call npm.cmd start
exit /b %errorlevel%
:setup
make setup
exit /b %errorlevel%
