@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo Cleaning Tauri debug + node-service dist ^(dev rebuild^)...

if exist "src-tauri\target\debug" (
    rmdir /s /q "src-tauri\target\debug"
)

if exist "node-service\dist" (
    rmdir /s /q "node-service\dist"
)

echo Done.
