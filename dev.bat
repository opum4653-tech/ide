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
echo  [R] Run NinIDE (Fresh start)
echo  [B] Build and Run NinIDE (Fresh start)
echo  [E] Exit and kill all NinIDE processes
echo.
choice /C RBE /N /M "Choose R, B, or E: "

if errorlevel 3 goto stop
if errorlevel 2 goto build_and_run
if errorlevel 1 goto run_existing

:run_existing
echo [dev.bat] Starting NinIDE from the beginning...
start "NinIDE" /B node "%~dp0scripts\electron\dev.mjs" --no-build --fresh
goto menu

:build_and_run
echo [dev.bat] Building bundles and starting NinIDE from the beginning...
start "NinIDE" /B node "%~dp0scripts\electron\dev.mjs" --fresh
goto menu

:stop
echo [dev.bat] Stopping all NinIDE processes, localhost servers, and child trees...
node "%~dp0scripts\electron\dev.mjs" --stop
endlocal
exit /b
