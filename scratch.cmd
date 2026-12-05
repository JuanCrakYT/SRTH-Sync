@echo off
setlocal
where node >nul 2>nul
if errorlevel 1 (
  echo error: Node.js ^(v18 or newer^) not found. Install it from https://nodejs.org
  exit /b 127
)
node "%~dp0src\cli.js" %*
