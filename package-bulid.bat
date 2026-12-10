@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"

set "REL=src-tauri\target\release"
set "EXE=%REL%\vertax.exe"
set "RES=%REL%\resources"

if not exist "%EXE%" ( echo [x] missing %EXE% & goto :err )
if not exist "%RES%" ( echo [x] missing %RES% & goto :err )

for /f %%i in ('powershell -NoProfile -Command "Get-Date -Format yyMMdd"') do set "STAMP=%%i"
set "ARCH=%~dp0vertax%STAMP%.zip"

if exist "%ARCH%" del /f /q "%ARCH%"

echo [..] packaging: %ARCH%
rem  npm workspaces 扁平实体 node_modules，无符号链接；-a 按 .zip 扩展名自动选择 zip 格式
tar -a -cf "%ARCH%" -C "%REL%" vertax.exe resources
if errorlevel 1 ( echo [x] package failed & goto :err )

echo [ok] packaged: %ARCH%
endlocal & exit /b 0

:err
endlocal & exit /b 1
