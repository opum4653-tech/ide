@echo off
setlocal
cd /d "%~dp0"

where /q node
if errorlevel 1 (
  echo [dev.bat] Node.js was not found in PATH.
  pause
  exit /b 1
)

:menu
echo.
echo ========================================
echo  NinIDE
echo ========================================
echo  [R] Run existing build
echo  [B] Build and run
echo  [P] Commit and push to GitHub
echo  [K] Kill NinIDE processes
echo  [E] Exit
echo.
choice /C RBPKE /N /M "Choose R, B, P, K, or E: "

if errorlevel 5 goto exit
if errorlevel 4 goto kill_app
if errorlevel 3 goto push_github
if errorlevel 2 goto build_run
if errorlevel 1 goto run_app

:run_app
if not exist "dist\main\index.js" (
  echo [dev.bat] Build output is missing. Choose Build and run first.
  goto menu
)
echo [dev.bat] Starting NinIDE...
start "" /B node ".\node_modules\electron\cli.js" .
goto menu

:build_run
echo [dev.bat] Building NinIDE...
call pnpm.cmd run build
if errorlevel 1 (
  echo [dev.bat] Build failed. NinIDE was not started.
  goto menu
)
echo [dev.bat] Starting NinIDE...
start "" /B node ".\node_modules\electron\cli.js" .
goto menu

:push_github
where /q git
if errorlevel 1 (
  echo [dev.bat] Git was not found in PATH.
  goto menu
)
git remote get-url origin >nul 2>nul
if errorlevel 1 (
  echo [dev.bat] Git remote "origin" is not configured.
  goto menu
)
echo.
git --no-pager status --short --branch
echo This will stage all repository changes, including untracked files.
choice /C YN /N /M "Continue and prepare a commit? [Y/N]: "
if errorlevel 2 goto menu

git add -A
if errorlevel 1 (
  echo [dev.bat] Staging failed. Nothing was pushed.
  goto menu
)

echo.
git --no-pager status --short
git diff --cached --stat
git diff --cached --quiet
if errorlevel 2 (
  echo [dev.bat] Could not inspect staged changes. Nothing was pushed.
  goto menu
)
if not errorlevel 1 goto confirm_push

set "COMMIT_MSG="
set /p "COMMIT_MSG=Commit message (Enter for default): "
if "%COMMIT_MSG%"=="" set "COMMIT_MSG=chore: update app"
set "COMMIT_MSG=%COMMIT_MSG:"='%"
git commit -m "%COMMIT_MSG%"
if errorlevel 1 (
  echo [dev.bat] Commit failed. Nothing was pushed.
  goto menu
)

:confirm_push
echo.
git --no-pager log -1 --oneline --stat
choice /C YN /N /M "Push HEAD to origin/main now? [Y/N]: "
if errorlevel 2 goto menu
git push origin HEAD:main
if errorlevel 1 (
  echo [dev.bat] Push failed. Review the Git output above.
  goto menu
)
echo [dev.bat] Push completed.
goto menu

:kill_app
choice /C YN /N /M "Stop NinIDE processes launched from this repository? [Y/N]: "
if errorlevel 2 goto menu
powershell.exe -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "$root=(Resolve-Path '%~dp0').Path.TrimEnd('\'); $processes=@(Get-CimInstance Win32_Process); $apps=@($processes | Where-Object { $_.Name -ieq 'electron.exe' -and $_.ExecutablePath -ieq (Join-Path $root 'node_modules\electron\dist\electron.exe') -and $_.CommandLine -and $_.CommandLine.IndexOf($root,[StringComparison]::OrdinalIgnoreCase) -ge 0 }); $script:failed=$false; function Stop-AppTree([int]$parentId) { $children=@($processes | Where-Object { $_.ParentProcessId -eq $parentId -and (($_.ExecutablePath -and $_.ExecutablePath.StartsWith($root,[StringComparison]::OrdinalIgnoreCase)) -or ($_.CommandLine -and $_.CommandLine.IndexOf($root,[StringComparison]::OrdinalIgnoreCase) -ge 0)) }); foreach($child in $children) { Stop-AppTree ([int]$child.ProcessId) }; try { Stop-Process -Id $parentId -Force -ErrorAction Stop; Write-Output ('Stopped PID ' + $parentId) } catch { Write-Error ('Could not stop PID ' + $parentId + ': ' + $_.Exception.Message); $script:failed=$true } }; foreach($app in $apps) { Stop-AppTree ([int]$app.ProcessId) }; if($apps.Count -eq 0) { Write-Output 'No NinIDE process was found.' }; if($script:failed) { exit 1 }"
if errorlevel 1 echo [dev.bat] Some processes could not be stopped.
goto menu

:exit
endlocal
exit /b 0
