@echo off
setlocal enabledelayedexpansion
chcp 65001 >nul

REM Desktop packaging script for Vertax Local (Tauri)
REM Backend: Nest (node-service) + BullMQ. Portable Python is for workspace/skills only.

set "SCRIPT_DIR=%~dp0"
set "PROJECT_DIR=%SCRIPT_DIR%"
set "ROOT_NODE_MODULES=%PROJECT_DIR%node_modules"
set "PORTABLE_DIR=%PROJECT_DIR%portable"
set "CARGO_TARGET_DIR=%PROJECT_DIR%src-tauri\target"
set "OUT_DIR=%CARGO_TARGET_DIR%\release"

echo ================================
echo   Vertax Local Desktop Build
echo ================================

cd /d "%PROJECT_DIR%"

REM Avoid pnpm treating installs as --production during script deps checks.
REM (confirm-modules-purge=false is in .npmrc for non-TTY builds; do not set CI=true
REM here — it enables frozen-lockfile and breaks when package.json ahead of lockfile.)
set "NODE_ENV="

echo [0/5] Cleaning previous build output...
call "%PROJECT_DIR%build-clean.bat" --no-pause
if !errorlevel! neq 0 (
    echo Build clean failed
    pause
    exit /b 1
)

if not exist "%ROOT_NODE_MODULES%" (
    echo [1/5] Installing root dependencies...
    call pnpm install
    if !errorlevel! neq 0 (
        echo Root dependency install failed
        pause
        exit /b 1
    )
) else (
    echo [1/5] Root dependencies OK
)

echo [2/5] Checking resource directories...
if not exist "%PORTABLE_DIR%" (
    echo Missing portable directory: %PORTABLE_DIR%
    pause
    exit /b 1
)

echo   - Found portable directory
echo   - These will be packaged into %OUT_DIR%\resources\

echo [3/5] Running web build...
call pnpm run build:web
if !errorlevel! neq 0 (
    echo Web build failed
    pause
    exit /b 1
)

echo [4/5] Building node-service + copying web-dist to public...
call pnpm run build:node
if !errorlevel! neq 0 (
    echo Node service build failed
    pause
    exit /b 1
)

echo [5/5] Running tauri build + assemble release...
set "CARGO_TARGET_DIR=%PROJECT_DIR%src-tauri\target"
call pnpm exec tauri build --no-bundle
if !errorlevel! neq 0 (
    echo tauri build failed
    pause
    exit /b 1
)

call node "%PROJECT_DIR%scripts\assemble-release.mjs"
if !errorlevel! neq 0 (
    echo assemble release failed
    pause
    exit /b 1
)

REM Resolve absolute output dir (same layout as assemble-release.mjs)
set "OUT_DIR=%PROJECT_DIR%src-tauri\target\release"
for %%I in ("%OUT_DIR%") do set "OUT_DIR=%%~fI"

echo.
echo ================================
echo   Build completed successfully
echo ================================
echo.
echo Output directory:
echo   %OUT_DIR%
echo.
echo Key artifacts:
echo   %OUT_DIR%\vertax.exe
echo   %OUT_DIR%\resources\
echo   %OUT_DIR%\resources\portable\
echo   %OUT_DIR%\resources\workspace\skills\
echo   %OUT_DIR%\resources\app\node-service\
echo.
pause
endlocal & exit /b 0
