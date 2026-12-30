@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 24 first.
  pause
  exit /b 1
)
if not exist node_modules\.bin\vite.cmd (
  call npm.cmd ci --no-audit --no-fund
  if errorlevel 1 goto failed
)
if not exist admin\dist\index.html (
  call npm.cmd run build
  if errorlevel 1 goto failed
)
node server/start.ts
if errorlevel 1 goto failed
exit /b 0
:failed
pause
exit /b 1
