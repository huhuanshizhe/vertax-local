@echo on
cd /d %~dp0
cd python
python.exe -m pip install uv
python.exe -m uv pip install -r ..\..\requirements.txt
pause
