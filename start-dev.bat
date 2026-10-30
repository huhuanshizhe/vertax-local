@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion

set "SCRIPT_DIR=%~dp0"
set "PROJECT_DIR=%SCRIPT_DIR%"
set "ROOT_NODE_MODULES=%PROJECT_DIR%node_modules"
set "START_PATH=/customer/home"
set "APP_PORT=3375"
set "APP_HOST=127.0.0.1"
set "DESKTOP_START_PATH=%START_PATH%"

echo ================================
echo   Vertax Local Dev Start
echo   ^(Vite :3375 + Tauri → Nest/queue worker/Redis^)
echo ================================

cd /d "%PROJECT_DIR%"
if errorlevel 1 (
    echo Failed to cd into project dir
    pause
    exit /b 1
)

REM Prefer portable Node early (ensure-node-dist / wait-and-start / nested tools)
if exist "%PROJECT_DIR%portable\node\node.exe" (
    set "PATH=%PROJECT_DIR%portable\node;%PATH%"
    set "NODE_EXECUTABLE=%PROJECT_DIR%portable\node\node.exe"
    set "NODE_BINARY=%PROJECT_DIR%portable\node\node.exe"
)

if not exist "%ROOT_NODE_MODULES%" (
    echo [1/4] Installing dependencies ^(pnpm install^)...
    call pnpm install
    if errorlevel 1 (
        echo Dependency install failed
        pause
        exit /b 1
    )
) else (
    echo [1/4] Root dependencies OK
)

REM Tauri loads node-service/dist (not nest --watch). Rebuild when src newer or missing.
REM FORCE_NODE_BUILD=1 force rebuild; SKIP_NODE_BUILD=1 skip. Compiles tsc only (no web-dist copy).
echo [2/4] Checking node-service dist ^(vs src^)...
call node "%PROJECT_DIR%scripts\ensure-node-service-dist.mjs"
if errorlevel 1 (
    echo node-service dist check/build failed
    pause
    exit /b 1
)

echo [3/4] Cleaning leftover processes...
call "%PROJECT_DIR%stop.bat" --no-pause
if errorlevel 1 (
    echo Cleanup failed
    pause
    exit /b 1
)

REM Release vertax_lib.dll lock (EBUSY on tauri rebuild) — short wait without interactive timeout.
ping 127.0.0.1 -n 3 >nul
taskkill /F /IM vertax.exe >nul 2>&1
for /f "tokens=5" %%a in ('netstat -ano ^| findstr :3375 ^| findstr LISTENING 2^>nul') do (
    taskkill /F /PID %%a >nul 2>&1
)

echo [4/4] Starting Vite + Tauri ^(壳层拉起 Redis / Nest :18900 / queue worker^)...
REM Background cmd inherits current directory (already PROJECT_DIR).
start "" /b cmd /c "set DESKTOP_START_PATH=%START_PATH%&& set APP_PORT=%APP_PORT%&& set APP_HOST=%APP_HOST%&& set PATH=%PATH%&& node scripts\wait-and-start.mjs"
call pnpm exec vite --host %APP_HOST% --port %APP_PORT%

set "EXIT_CODE=%ERRORLEVEL%"
endlocal & exit /b %EXIT_CODE%
