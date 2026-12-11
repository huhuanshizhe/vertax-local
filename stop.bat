@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion

set SCRIPT_DIR=%~dp0
set NO_PAUSE=0
set APP_KEYWORD=vertax-local-new

if /I "%~1"=="--no-pause" (
    set NO_PAUSE=1
)

echo ========================================
echo   Vertax Local Stop / Cleanup
echo ========================================
echo.

REM UI :3375 / Nest API :18900 (dev) / Redis :6380
set PORTS=3375 18900 6380

:: 1. Stop processes on ports
echo [1/4] Stopping processes on ports...
for %%p in (%PORTS%) do (
    echo   Checking port %%p...
    for /f "tokens=5" %%a in ('netstat -ano ^| findstr :%%p ^| findstr LISTENING 2^>nul') do (
        set PID=%%a
        if defined PID (
            taskkill /F /PID !PID! > nul 2>&1
            if !errorlevel! equ 0 (
                echo     - Killed process on port %%p PID: !PID!
            ) else (
                echo     - Failed to kill on port %%p PID: !PID!
            )
        )
    )
    echo   - Port %%p cleanup done
)
echo.

echo [2/4] Stopping Tauri app (vertax.exe)...
for /f "tokens=2 delims=," %%a in ('wmic process where "name='vertax.exe'" get ProcessId /format:csv 2^>nul ^| findstr "[0-9]"') do (
    set "PID=%%a"
    set "PID=!PID: =!"
    set "PID=!PID:"=!"
    set "PID=!PID:~0,-1!"
    for /f "delims=0123456789" %%n in ("!PID!") do set "PID="
    if defined PID (
        taskkill /F /PID !PID! > nul 2>&1
        if !errorlevel! equ 0 (
            echo     - Killed vertax.exe PID: !PID!
        ) else (
            echo     - Failed to kill vertax.exe PID: !PID!
        )
    )
)
echo.

REM Nest main/worker + legacy celery leftovers under this repo
set PATTERNS=node-service\dist\main.js node-service\dist\worker.js dist\worker.js dist\main.js celery

echo [3/4] Stopping Nest / queue worker / legacy Celery by command line...
for %%p in (%PATTERNS%) do (
    echo   Checking for "%%~p" in processes...
    set "PATTERN=%%~p"
    powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-CimInstance Win32_Process ^| Where-Object { $_.CommandLine -and $_.CommandLine -like '*!PATTERN!*' -and $_.CommandLine -like '*!APP_KEYWORD!*' -and @('python.exe','node.exe','cmd.exe') -contains $_.Name } ^| ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop; Write-Host ('    - Killed process for !PATTERN! PID: ' + $_.ProcessId) } catch { Write-Host ('    - Failed to kill process for !PATTERN! PID: ' + $_.ProcessId) } }"
)
echo.

echo [4/4] Deleting PID files...
set PID_COUNT=0
for %%f in ("%SCRIPT_DIR%*.pid") do (
    del "%%f" > nul 2>&1
    if !errorlevel! equ 0 (
        echo     - Deleted: %%~nxf
        set /a PID_COUNT+=1
    )
)
if !PID_COUNT! equ 0 (
    echo   - No PID files found
) else (
    echo   - Deleted !PID_COUNT! PID files
)
echo.

echo ========================================
echo   Cleanup Complete
echo ========================================

if "%NO_PAUSE%"=="0" (
    pause
)

endlocal & exit /b 0
