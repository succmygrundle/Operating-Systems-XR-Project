@echo off
cd /d %~dp0
py coordinator.py %*
pause
