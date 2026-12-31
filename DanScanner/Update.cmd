@echo off
setlocal EnableExtensions DisableDelayedExpansion
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0Update.ps1" -TargetPath "%~dp0."
set "result=%errorlevel%"
echo.
pause
exit /b %result%
