@echo off
setlocal
where node >nul 2>nul
if errorlevel 1 (
  echo error: no se encontro Node.js ^(v18 o superior^). Instalalo desde https://nodejs.org
  exit /b 127
)
node "%~dp0src\cli.js" %*
