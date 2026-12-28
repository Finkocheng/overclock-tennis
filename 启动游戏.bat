@echo off
cd /d "%~dp0"
chcp 65001 >nul
title Overclock Tennis
where node >nul 2>&1
if errorlevel 1 goto no_node
if not exist "game.bundle.js" node build.mjs
node server.mjs --open
pause
exit /b 0
:no_node
echo [ERROR] Node.js not found in PATH. Please install Node.js first.
pause
exit /b 1
