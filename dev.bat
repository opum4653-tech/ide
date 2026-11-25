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
echo  NinIDE development launcher
echo ========================================
echo  [B] Build bundles and start NinIDE
echo  [R] Run the existing build
echo  [E] Exit NinIDE and stop its process tree
echo.
choice /C BRE /N /M "Choose B, R, or E: "

if errorlevel 3 goto stop
if errorlevel 2 goto run_existing
if errorlevel 1 goto build_and_run

:build_and_run
echo [dev.bat] Building and starting NinIDE in the background...
start "NinIDE" /B node "%~dp0scripts\electron\dev.mjs"
goto menu

:run_existing
echo [dev.bat] Starting NinIDE with the existing dist build...
start "NinIDE" /B node "%~dp0scripts\electron\dev.mjs" --no-build
goto menu

:stop
echo [dev.bat] Stopping only the NinIDE process tree started by this launcher...
node scripts\electron\dev.mjs --stop
if errorlevel 1 (
  echo [dev.bat] Could not safely stop the tracked NinIDE process tree.
  pause
)
endlocal
exit /b
