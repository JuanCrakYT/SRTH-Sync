@echo off
setlocal
where node >nul 2>nul
if errorlevel 1 (
  echo error: Node.js ^(v18 or newer^) not found. Install it from https://nodejs.org
  exit /b 127
)
if /i "%~1"=="cd" if /i not "%~2"=="--install" if /i not "%~2"=="--uninstall" (
  for /f "delims=" %%i in ('node "%~dp0src\cli.js" root') do (
    endlocal
    cd /d "%%i"
    exit /b 0
  )
  exit /b 1
)
node "%~dp0src\cli.js" %*
