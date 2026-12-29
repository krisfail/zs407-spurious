@echo off
cd /d "%~dp0"
uv run --locked tools/rsp1b_deviation.py --gui
if errorlevel 1 pause
