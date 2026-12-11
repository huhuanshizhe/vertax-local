@echo off
setlocal enabledelayedexpansion
chcp 65001>nul

set PROJECT_DIR=%~dp0
set PORTABLE_DIR=%PROJECT_DIR%portable\
set REDIS_DIR=%PORTABLE_DIR%redis\

echo Starting Redis Services...

pushd %REDIS_DIR%
redis-server.exe redis.conf
popd
