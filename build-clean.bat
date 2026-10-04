@echo off
setlocal enabledelayedexpansion
chcp 65001 >nul

set "SCRIPT_DIR=%~dp0"
set "PROJECT_DIR=%SCRIPT_DIR%"
set "RELEASE_DIR=%PROJECT_DIR%release"
set "WEB_DIST_DIR=%PROJECT_DIR%web-dist"
set "NODE_DIST_DIR=%PROJECT_DIR%node-service\dist"
set "NODE_DIST_BUNDLE_DIR=%PROJECT_DIR%node-service\dist-bundle"
set "NODE_PUBLIC_DIR=%PROJECT_DIR%node-service\public"
set "BUILD_DIR=%PROJECT_DIR%build"
set "TAURI_RELEASE_DIR=%PROJECT_DIR%src-tauri\target\release"
set NO_PAUSE=0

if /I "%~1"=="--no-pause" (
    set NO_PAUSE=1
)

echo ================================
echo   Vertax Local Desktop Build Clean
echo ================================

cd /d "%PROJECT_DIR%"

echo Cleaning release...
if exist "%RELEASE_DIR%" (
    rmdir /s /q "%RELEASE_DIR%"
)

echo Cleaning web-dist...
if exist "%WEB_DIST_DIR%" (
    rmdir /s /q "%WEB_DIST_DIR%"
)

echo Cleaning node-service dist / public...
if exist "%NODE_DIST_DIR%" (
    rmdir /s /q "%NODE_DIST_DIR%"
)
if exist "%NODE_DIST_BUNDLE_DIR%" (
    rmdir /s /q "%NODE_DIST_BUNDLE_DIR%"
)
if exist "%NODE_PUBLIC_DIR%" (
    rmdir /s /q "%NODE_PUBLIC_DIR%"
)

echo Cleaning build/ (pnpm deploy staging)...
if exist "%BUILD_DIR%" (
    rmdir /s /q "%BUILD_DIR%"
)

echo Cleaning tauri release output...
if exist "%TAURI_RELEASE_DIR%" (
    rmdir /s /q "%TAURI_RELEASE_DIR%"
)
if exist "%TAURI_RELEASE_DIR%" (
    echo WARNING: could not fully remove %TAURI_RELEASE_DIR%
    echo Close vertax.exe / any process locking files, then retry.
    if "%NO_PAUSE%"=="0" pause
    endlocal & exit /b 1
)

echo.
echo Build cleaned successfully
echo.

if "%NO_PAUSE%"=="0" (
    pause
)

endlocal & exit /b 0
