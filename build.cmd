@echo off
setlocal EnableExtensions
title ESI - build
cd /d "%~dp0"
set "ROOT=%~dp0"
set "LOG=%ROOT%build-logs\build.log"
if not exist "%ROOT%bin" mkdir "%ROOT%bin"
if not exist "%ROOT%build-logs" mkdir "%ROOT%build-logs"
echo ESI (Editor Supporting Information) build %date% %time% > "%LOG%"

rem ---- 0) a running ESI (or the old Research Workspace, RWApp.exe, from this folder) is asked to close normally:
rem         it saves the document and gives the Mnova / ChemDraw windows back
if exist "%ROOT%bin\ESI.exe" "%ROOT%bin\ESI.exe" --close-running
if exist "%ROOT%bin\RWApp.exe" "%ROOT%bin\RWApp.exe" --close-running
set /a WAITED=0
:waitexit
set "RUNNING="
tasklist /fi "imagename eq ESI.exe" 2>nul | find /i "ESI.exe" >nul && set "RUNNING=1"
tasklist /fi "imagename eq RWApp.exe" 2>nul | find /i "RWApp.exe" >nul && set "RUNNING=1"
if defined RUNNING (
  if %WAITED% geq 20 ( echo ESI is still running - please close it and build again. >> "%LOG%" & goto failed )
  set /a WAITED+=1
  timeout /t 1 /nobreak >nul
  goto waitexit
)

rem ---- 1) WebView2 SDK: the official NuGet package from nuget.org, downloaded once
set "WV=%ROOT%third_party\webview2"
set "WVVER=1.0.3856.49"
call :checksdk
if not errorlevel 1 goto compile
echo Downloading the WebView2 SDK %WVVER% from nuget.org ...
echo Downloading WebView2 SDK %WVVER% >> "%LOG%"
if not exist "%WV%\pkg" mkdir "%WV%\pkg"
curl.exe -L --fail --silent --show-error -o "%WV%\webview2.nupkg" "https://www.nuget.org/api/v2/package/Microsoft.Web.WebView2/%WVVER%" >> "%LOG%" 2>&1
if errorlevel 1 goto failed
tar.exe -xf "%WV%\webview2.nupkg" -C "%WV%\pkg" >> "%LOG%" 2>&1
if errorlevel 1 goto failed
set "WVLIB=%WV%\pkg\lib\net462"
if not exist "%WVLIB%\Microsoft.Web.WebView2.Core.dll" set "WVLIB=%WV%\pkg\lib\net45"
copy /y "%WVLIB%\Microsoft.Web.WebView2.Core.dll" "%WV%\" >> "%LOG%" 2>&1
copy /y "%WVLIB%\Microsoft.Web.WebView2.WinForms.dll" "%WV%\" >> "%LOG%" 2>&1
copy /y "%WV%\pkg\runtimes\win-x64\native\WebView2Loader.dll" "%WV%\" >> "%LOG%" 2>&1
if exist "%WV%\pkg\LICENSE.txt" copy /y "%WV%\pkg\LICENSE.txt" "%WV%\LICENSE.txt" >> "%LOG%" 2>&1
call :checksdk
if errorlevel 1 goto failed

:compile
rem ---- 2) compile the native focus component and the C# application
echo Compiling native focus support ...
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%ROOT%native\build.ps1" >> "%LOG%" 2>&1
if errorlevel 1 goto failed
echo Compiling ESI ...
set "CSC=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
set "CONFIG=/optimize+"
if /i "%~2"=="debug" set "CONFIG=/debug:full /optimize- /define:DEBUG"
set REFS=/r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Web.Extensions.dll /r:System.Core.dll /r:System.IO.Compression.dll /r:System.Xml.dll /r:"%WV%\Microsoft.Web.WebView2.Core.dll" /r:"%WV%\Microsoft.Web.WebView2.WinForms.dll"
"%CSC%" /nologo /target:winexe /platform:x64 %CONFIG% /codepage:65001 /win32manifest:"%ROOT%src\app.manifest" /win32icon:"%ROOT%src\esi.ico" /resource:"%ROOT%src\esi.ico",ESI.esi.ico /out:"%ROOT%bin\ESI.exe" %REFS% /recurse:"%ROOT%src\*.cs" >> "%LOG%" 2>&1
if errorlevel 1 goto failed
"%CSC%" /nologo /target:exe /platform:x64 %CONFIG% /codepage:65001 /r:System.Web.Extensions.dll /r:System.Windows.Forms.dll /r:System.Drawing.dll /out:"%ROOT%bin\ESI.Analysis.exe" "%ROOT%native\ChemDrawAnalysisWorker.cs" >> "%LOG%" 2>&1
if errorlevel 1 goto failed
copy /y "%WV%\Microsoft.Web.WebView2.Core.dll" "%ROOT%bin\" >> "%LOG%" 2>&1
copy /y "%WV%\Microsoft.Web.WebView2.WinForms.dll" "%ROOT%bin\" >> "%LOG%" 2>&1
copy /y "%WV%\WebView2Loader.dll" "%ROOT%bin\" >> "%LOG%" 2>&1
copy /y "%ROOT%src\ESI.exe.config" "%ROOT%bin\ESI.exe.config" >> "%LOG%" 2>&1
copy /y "%ROOT%src\ESI.exe.config" "%ROOT%bin\ESI.Analysis.exe.config" >> "%LOG%" 2>&1
echo build OK >> "%LOG%"

rem ---- 3) start (a development build never makes shortcuts: the Start menu and the desktop belong to the installed ESI).
rem         With a test project in work\sample-project it opens that one, so a real project is never used for testing.
if /i "%~1"=="nostart" exit /b 0
set "SAMPLE=%ROOT%work\sample-project"
if exist "%SAMPLE%\project.json" ( start "" "%ROOT%bin\ESI.exe" "%SAMPLE%" ) else ( start "" "%ROOT%bin\ESI.exe" )
exit /b 0

:checksdk
powershell.exe -NoProfile -Command "foreach ($dll in 'Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll','WebView2Loader.dll') { $item = Get-Item -LiteralPath (Join-Path $env:WV $dll) -ErrorAction SilentlyContinue; if (!$item -or $item.VersionInfo.FileVersion -ne $env:WVVER) { exit 1 } }" >> "%LOG%" 2>&1
exit /b %errorlevel%

:failed
echo.
echo BUILD FAILED - see build-logs\build.log
echo BUILD FAILED >> "%LOG%"
timeout /t 30 >nul
exit /b 1
