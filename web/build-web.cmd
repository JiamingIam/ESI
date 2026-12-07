@echo off
rem ESI - development only: fetches the editor page's building blocks (Milkdown, ProseMirror, KaTeX ...; versions pinned
rem in web\package.json) into web\node_modules with npm, then bundles web\src into web\editor (app.js, app.css,
rem index.html). Needs Node.js from nodejs.org. End users never need this: web\editor is part of the program.
rem Result: build-logs\build-web.log (last line "web build OK").
setlocal EnableExtensions
cd /d "%~dp0"
set "LOGDIR=%~dp0..\build-logs"
if not exist "%LOGDIR%" mkdir "%LOGDIR%"
set "LOG=%LOGDIR%\build-web.log"
echo ESI web build %date% %time% > "%LOG%"
where npm >> "%LOG%" 2>&1
if errorlevel 1 ( echo npm was not found - install Node.js from nodejs.org >> "%LOG%" & goto failed )
echo npm ci ... >> "%LOG%"
call npm ci --no-audit --no-fund >> "%LOG%" 2>&1
if errorlevel 1 goto failed
node build-web.mjs >> "%LOG%" 2>&1
if errorlevel 1 goto failed
echo web build OK >> "%LOG%"
exit /b 0

:failed
echo WEB BUILD FAILED >> "%LOG%"
echo WEB BUILD FAILED - see build-logs\build-web.log
timeout /t 20 >nul
exit /b 1
