@echo off
cd /d "%~dp0"

rem #1 download get-pip.py into portable\python
cd python
curl -L -o get-pip.py https://bootstrap.pypa.io/get-pip.py
if errorlevel 1 (
  echo Failed to download get-pip.py
  pause
  exit /b 1
)

rem #2 uncomment "import site" in python3xx._pth
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "Get-ChildItem -Filter 'python*._pth' | ForEach-Object { $c = Get-Content -Raw -LiteralPath $_.FullName; $n = $c -replace '(?m)^[ \t]*#\s*import site[ \t]*\r?$','import site'; if ($n -ne $c) { [System.IO.File]::WriteAllText($_.FullName, $n); Write-Host ('updated ' + $_.Name) } else { Write-Host ('no change: ' + $_.Name) } }"

rem #3 install pip
python.exe get-pip.py
if errorlevel 1 (
  echo get-pip.py failed
  pause
  exit /b 1
)

rem #4 verify
python.exe -m pip --version
if errorlevel 1 (
  echo pip --version failed
  pause
  exit /b 1
)
del /q get-pip.py 2>nul

rem #5
pause
