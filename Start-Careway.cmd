@echo off
cd /d "%~dp0"
where npm >nul 2>nul
if errorlevel 1 (
  where fnm >nul 2>nul
  if not errorlevel 1 (
    for /f "tokens=*" %%i in ('fnm env --shell cmd') do call %%i
    call fnm use 26 || call fnm use 24
  )
)
where npm >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 24 LTS and reopen this file.
  pause
  exit /b 1
)
if not exist "node_modules\.bin\next.cmd" (
  call npm ci
  if errorlevel 1 goto failed
)
echo When Next.js says Ready, open http://127.0.0.1:3000
call npm run local
if errorlevel 1 goto failed
exit /b 0
:failed
echo Careway could not start. Please keep this window open to read the error above.
pause
exit /b 1
