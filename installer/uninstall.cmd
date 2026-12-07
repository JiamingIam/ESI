@echo off
rem ESI (Editor Supporting Information) - uninstall (your documents and project folders are not touched)
if exist "%LOCALAPPDATA%\Programs\ESI\uninstall.ps1" (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%LOCALAPPDATA%\Programs\ESI\uninstall.ps1"
) else (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\uninstall.ps1"
)
