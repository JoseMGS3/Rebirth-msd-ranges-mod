@echo off
setlocal EnableExtensions DisableDelayedExpansion
cd /d "%~dp0"
chcp 65001 >nul
title Rebirth - Dan Scanner - Mixed RC
set "NODE_OPTIONS="
set "RUNTIME=node.exe"
node.exe -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)" >nul 2>&1
if not errorlevel 1 goto scan
set "RUNTIME=runtime\node.exe"
if exist "%RUNTIME%" goto verify
echo Se necesita Node.js 24. Se descargara una copia portable de nodejs.org dentro de DanScanner\runtime.
echo No se instalara nada en el sistema.
if not exist runtime mkdir runtime
"%SystemRoot%\System32\curl.exe" --fail --location --proto "=https" --retry 2 --output "runtime\node.part" "https://nodejs.org/dist/v24.24.0/win-x64/node.exe"
if errorlevel 1 goto failed
move /y "runtime\node.part" "%RUNTIME%" >nul
if errorlevel 1 goto failed
:verify
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; if ((Get-FileHash -Algorithm SHA256 -LiteralPath 'runtime\node.exe').Hash -ne '48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e') { exit 1 }"
if errorlevel 1 goto failed
:scan
"%RUNTIME%" ".\scanner.mjs" %*
set "result=%errorlevel%"
goto end
:failed
echo No se pudo obtener o verificar Node.js. Instala Node.js 24 LTS y vuelve a abrir el escaner.
set "result=1"
:end
echo.
pause
exit /b %result%
