@echo off
REM Shared Nest / queue-worker runtime paths for manual service startup.
REM Prefer portable\node\node.exe (same layout as portable\python\python.exe).
REM NOTE: Do not use parenthesis blocks here; install paths may contain "(".

set "REPO_ROOT=%~dp0.."
for %%I in ("%REPO_ROOT%") do set "REPO_ROOT=%%~fI"

set "DEV_PORTABLE=%REPO_ROOT%\portable"
set "PACKAGED_PORTABLE=%REPO_ROOT%\resources\portable"
if not exist "%PACKAGED_PORTABLE%\node\node.exe" if exist "%REPO_ROOT%\..\portable\node\node.exe" (
  set "PACKAGED_PORTABLE=%REPO_ROOT%\..\portable"
)

if exist "%DEV_PORTABLE%\node\node.exe" (
  set "PORTABLE_DIR=%DEV_PORTABLE%\"
  set "VERTAX_RUNTIME_LAYOUT=development"
  set "VERTAX_APP_ROOT=%REPO_ROOT%"
  set "VERTAX_DATA_DIR=%REPO_ROOT%\data"
  set "VERTAX_LOG_DIR=%REPO_ROOT%\logs"
  goto :resolve_paths
)

if exist "%PACKAGED_PORTABLE%\node\node.exe" (
  set "PORTABLE_DIR=%PACKAGED_PORTABLE%\"
  set "VERTAX_RUNTIME_LAYOUT=packaged"
  REM Prefer `<release>/resources` as APP_ROOT when present (matches Tauri get_app_root).
  if exist "%REPO_ROOT%\resources\portable\node\node.exe" (
    set "VERTAX_APP_ROOT=%REPO_ROOT%\resources"
  ) else (
    set "VERTAX_APP_ROOT=%REPO_ROOT%"
  )
  set "VERTAX_DATA_DIR=%VERTAX_APP_ROOT%\data"
  set "VERTAX_LOG_DIR=%VERTAX_APP_ROOT%\logs"
  goto :resolve_paths
)

echo [vertax-node-runtime-env] portable node not found
echo   tried: %DEV_PORTABLE%\node\node.exe
echo   tried: %PACKAGED_PORTABLE%\node\node.exe
exit /b 1

:resolve_paths
for %%I in ("%PORTABLE_DIR%.") do set "PORTABLE_DIR=%%~fI\"
for %%I in ("%VERTAX_APP_ROOT%") do set "VERTAX_APP_ROOT=%%~fI"
for %%I in ("%VERTAX_DATA_DIR%") do set "VERTAX_DATA_DIR=%%~fI"
for %%I in ("%VERTAX_LOG_DIR%") do set "VERTAX_LOG_DIR=%%~fI"

if defined NODE_BINARY if exist "%NODE_BINARY%" set "NODE_EXE=%NODE_BINARY%"
if defined NODE_EXECUTABLE if exist "%NODE_EXECUTABLE%" set "NODE_EXE=%NODE_EXECUTABLE%"
if not defined NODE_EXE set "NODE_EXE=%PORTABLE_DIR%node\node.exe"

if not exist "%NODE_EXE%" (
  echo [vertax-node-runtime-env] node executable not found: %NODE_EXE%
  exit /b 1
)

REM Ensure portable node wins over any system node on PATH
set "PATH=%PORTABLE_DIR%node;%PATH%"
set "NODE_BINARY=%NODE_EXE%"
set "NODE_EXECUTABLE=%NODE_EXE%"

if not defined BACKEND_PORT set "BACKEND_PORT=18900"
if not defined PORT set "PORT=%BACKEND_PORT%"
if not defined BACKEND_URL set "BACKEND_URL=http://127.0.0.1:%BACKEND_PORT%"
if not defined NEXT_PUBLIC_BACKEND_URL set "NEXT_PUBLIC_BACKEND_URL=%BACKEND_URL%"
if not defined WEB_ORIGIN set "WEB_ORIGIN=http://127.0.0.1:3375"
if not defined REDIS_URL set "REDIS_URL=redis://127.0.0.1:6380/0"
if not defined WORKER_CONCURRENCY set "WORKER_CONCURRENCY=16"
REM Nest DB = %VERTAX_DATA_DIR%\vertax.db（见 node-service paths / sqlite-path）

if not exist "%VERTAX_DATA_DIR%" mkdir "%VERTAX_DATA_DIR%" 2>nul
if not exist "%VERTAX_LOG_DIR%" mkdir "%VERTAX_LOG_DIR%" 2>nul

set "DESKTOP_MODE=true"
set "NEXT_PUBLIC_DESKTOP_MODE=true"
REM Business timezone — Nest nowIso() reads APP_TIMEZONE (keep in sync with .env.example)
if not defined APP_TIMEZONE set "APP_TIMEZONE=Asia/Shanghai"
if not defined NEXT_PUBLIC_APP_TIMEZONE set "NEXT_PUBLIC_APP_TIMEZONE=%APP_TIMEZONE%"
set "TZ=%APP_TIMEZONE%"

echo [vertax-node-runtime-env] layout=%VERTAX_RUNTIME_LAYOUT%
echo [vertax-node-runtime-env] NODE_EXE=%NODE_EXE%
echo [vertax-node-runtime-env] VERTAX_APP_ROOT=%VERTAX_APP_ROOT%
echo [vertax-node-runtime-env] VERTAX_DATA_DIR=%VERTAX_DATA_DIR%
echo [vertax-node-runtime-env] VERTAX_LOG_DIR=%VERTAX_LOG_DIR%
echo [vertax-node-runtime-env] BACKEND_URL=%BACKEND_URL%
echo [vertax-node-runtime-env] BACKEND_PORT=%BACKEND_PORT%

exit /b 0
