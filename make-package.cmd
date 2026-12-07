@echo off
rem ESI - development only: makes the installation package dist\ESI-<version>-<date>-win-x64.zip from the built
rem program (run build.cmd first). Same as running installer\tools\make-package.ps1 in PowerShell; double-click it.
rem Result: build-logs\make-package.log (last line "package OK").
setlocal EnableExtensions
cd /d "%~dp0"
set "LOG=%~dp0build-logs\make-package.log"
if not exist "%~dp0build-logs" mkdir "%~dp0build-logs"
echo ESI package %date% %time% > "%LOG%"
if not exist "%~dp0bin\ESI.exe" ( echo bin\ESI.exe is missing - run build.cmd first >> "%LOG%" & goto failed )
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0installer\tools\make-package.ps1" >> "%LOG%" 2>&1
if errorlevel 1 goto failed
echo package OK >> "%LOG%"
type "%LOG%"
timeout /t 5 >nul
exit /b 0

:failed
echo PACKAGE FAILED >> "%LOG%"
type "%LOG%"
echo PACKAGE FAILED - see build-logs\make-package.log
timeout /t 20 >nul
exit /b 1
