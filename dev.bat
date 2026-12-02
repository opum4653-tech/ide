@echo off
setlocal
cd /d "%~dp0"

where /q node
if errorlevel 1 (
  echo [dev.bat] Node.js not found. Install Node.js LTS and try again.
  pause
  exit /b 1
)

:menu
echo.
echo ========================================
echo  NinIDE Launcher
echo ========================================
echo  [R] Run NinIDE
echo  [B] Build and Run NinIDE
echo  [F] Fresh start (clean temp profile)
echo  [E] Exit and kill all NinIDE processes
echo.
choice /C RBFE /N /M "Choose R, B, F, or E: "

if errorlevel 4 goto stop
if errorlevel 3 goto fresh_start
if errorlevel 2 goto build_and_run
if errorlevel 1 goto run_existing

:run_existing
echo [dev.bat] Starting NinIDE...
node --experimental-strip-types "%~dp0scripts\electron\dev.ts" --no-build
goto menu

:build_and_run
echo [dev.bat] Building bundles and starting NinIDE...
node --experimental-strip-types "%~dp0scripts\electron\dev.ts"
goto menu

:fresh_start
echo [dev.bat] Starting NinIDE with a fresh profile...
node --experimental-strip-types "%~dp0scripts\electron\dev.ts" --fresh
goto menu

:stop
echo [dev.bat] Stopping all NinIDE processes, localhost servers, and child trees...
node --experimental-strip-types "%~dp0scripts\electron\dev.ts" --stop
endlocal
exit /b
