@echo off
cd /d %~dp0
cd redis
redis-server.exe redis.conf
pause
