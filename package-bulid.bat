@echo off
setlocal enabledelayedexpansion
chcp 65001 >nul
cd /d "%~dp0"

set "REL=src-tauri\target\release"
set "EXE=%REL%\vertax.exe"
set "RES=%REL%\resources"

if not exist "%EXE%" ( echo [x] missing %EXE% & goto :err )
if not exist "%RES%" ( echo [x] missing %RES% & goto :err )

for /f %%i in ('powershell -NoProfile -Command "Get-Date -Format yyMMdd"') do set "STAMP=%%i"
set "ZIP=%~dp0vertax%STAMP%.zip"

if exist "%ZIP%" del /f /q "%ZIP%"

echo [..] compressing: %ZIP%
powershell -NoProfile -ExecutionPolicy Bypass -Command "Compress-Archive -Path '%EXE%','%RES%' -DestinationPath '%ZIP%' -Force"
if errorlevel 1 ( echo [x] compress failed & goto :err )

echo [ok] packaged: %ZIP%
endlocal & exit /b 0

:err
endlocal & exit /b 1
