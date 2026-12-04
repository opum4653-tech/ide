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
echo  [P] Commit and Push all to GitHub (main)
echo  [E] Exit and kill all NinIDE processes
echo.
choice /C RBFPE /N /M "Choose R, B, F, P, or E: "

if errorlevel 5 goto stop
if errorlevel 4 goto push_github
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

:push_github
where /q git
if errorlevel 1 (
  echo [dev.bat] Git not found in PATH.
  pause
  goto menu
)
echo.
choice /C YN /N /M "Stage all changes, commit, and push to GitHub (origin/main)? [Y/N]: "
if errorlevel 2 goto menu

set "HAS_CHANGES="
for /f "delims=" %%i in ('git status --porcelain') do set "HAS_CHANGES=1"
if not defined HAS_CHANGES goto do_push

set "COMMIT_MSG="
set /p "COMMIT_MSG=Commit message (Enter for default): "
if "%COMMIT_MSG%"=="" set "COMMIT_MSG=chore: update NinIDE"
set "COMMIT_MSG=%COMMIT_MSG:"='%"

git add -A
if errorlevel 1 (
  echo [dev.bat] git add failed.
  pause
  goto menu
)

git commit -m "%COMMIT_MSG%"
if errorlevel 1 (
  echo [dev.bat] git commit failed.
  pause
  goto menu
)

:do_push
echo [dev.bat] Pushing to GitHub (origin/main)...
git push origin HEAD:main
if errorlevel 1 (
  echo [dev.bat] git push failed. Check remote state or permissions.
  pause
  goto menu
)
echo [dev.bat] Successfully pushed to GitHub (origin/main).
goto menu

:stop
echo [dev.bat] Stopping all NinIDE processes, localhost servers, and child trees...
node --experimental-strip-types "%~dp0scripts\electron\dev.ts" --stop
endlocal
exit /b
