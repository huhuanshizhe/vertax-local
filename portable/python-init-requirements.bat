@echo on
cd /d %~dp0
cd python
for /f "delims=" %%i in ('python.exe -m pip list --format=freeze ^| findstr /V /I "^pip=="') do python.exe -m pip uninstall -y %%i
python.exe -m pip install uv
python.exe -m uv pip install -r ..\..\requirements.txt
pause
