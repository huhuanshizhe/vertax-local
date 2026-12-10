@echo off
setlocal
cd /d "%~dp0"

call "%~dp0scripts\vertax-node-runtime-env.bat"
if errorlevel 1 (
  echo [node-worker] failed to resolve portable node
  exit /b 1
)

if not exist "%~dp0node_modules\" (
  echo [workspace] installing dependencies at repo root...
  call npm install
  if errorlevel 1 exit /b 1
)

echo [node-worker] BullMQ default queue concurrency=%WORKER_CONCURRENCY% with %NODE_EXE%
call npm --prefix node-service run dev:worker
