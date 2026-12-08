# ESI (Editor Supporting Information) - 安装 / install
# Installs for the current Windows user into %LOCALAPPDATA%\Programs\ESI (no administrator rights), with shortcuts on
# the desktop and in the Start menu and an entry in Settings > Apps for uninstalling. An installed "Research Workspace"
# (the program's name before 2026-11-16) is replaced: its program folder, shortcuts and Apps entry are removed; its
# settings are taken over by ESI on the first start, and its logs and recovery copies are left where they are.
# Nothing is downloaded and nothing is sent anywhere. Keep this file UTF-8 with BOM and without curly quotes.
param([switch]$ValidateOnly, [switch]$NonInteractive)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
$title = 'ESI - Editor Supporting Information'
$name = 'ESI - Editor Supporting Information'
function Say([string]$text, [string]$icon = 'Information', [string]$buttons = 'OK') {
    if ($NonInteractive) {
        if ($icon -eq 'Information') { [Console]::Out.WriteLine($text) }
        else { [Console]::Error.WriteLine($text) }
        return 'No'
    }
    return [string][System.Windows.Forms.MessageBox]::Show($text, $title, $buttons, $icon)
}
# only shortcuts that point into the given folder are ours (a development build may point elsewhere)
function Remove-OurShortcut([string]$lnkName, [string]$folder) {
    foreach ($dir in @([Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('Desktop'))) {
        $lnk = Join-Path $dir $lnkName
        if (Test-Path $lnk) {
            $t = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk).TargetPath
            if ($t -and $t.StartsWith($folder, [StringComparison]::OrdinalIgnoreCase)) { Remove-Item $lnk -Force }
        }
    }
}
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$src = Join-Path (Split-Path -Parent $here) 'app'
$programs = [IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA 'Programs'))
$dest = Join-Path $programs 'ESI'
$exe = Join-Path $dest 'ESI.exe'
$oldDest = Join-Path $programs 'ResearchWorkspace'
function Assert-ProgramFolder([string]$path) {
    $full = [IO.Path]::GetFullPath($path)
    if ([IO.Path]::GetDirectoryName($full) -ne $programs) { throw "Unexpected program folder: $full" }
    if (Test-Path -LiteralPath $full) {
        $item = Get-Item -LiteralPath $full -Force
        if (!$item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw "Unexpected program folder: $full"
        }
    }
}
function Assert-Payload([string]$root, $manifest) {
    $prefix = [IO.Path]::GetFullPath($root).TrimEnd('\') + '\'
    $required = 'ESI.exe','ESI.exe.config','ESI.Analysis.exe','ESI.Analysis.exe.config','ESI.ToolFocus.dll','Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll','WebView2Loader.dll',
        'web/editor/index.html','web/editor/app.js','web/editor/app.css','web/editor/archive.html','web/editor/archive.js','web/editor/archive.css',
        'scripts/rw_mnova.qs','scripts/markdown-association.ps1','licenses/THIRD-PARTY-LICENSES.txt'
    $seen = @{}
    foreach ($entry in $manifest.files) {
        $relative = [string]$entry.path
        if ($relative -notmatch '\A[A-Za-z0-9][A-Za-z0-9_./-]*\z' -or $relative -match '(?:^|/)\.\.?(?:/|$)' -or $seen.ContainsKey($relative)) {
            throw "Invalid file entry in the installer: $relative"
        }
        $file = [IO.Path]::GetFullPath((Join-Path $root $relative))
        if (!$file.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase) -or !(Test-Path -LiteralPath $file -PathType Leaf) -or
            (Get-FileHash -LiteralPath $file).Hash -ne $entry.sha256) {
            throw "Missing or damaged installer file: $relative"
        }
        $seen[$relative] = $true
    }
    foreach ($file in $required) {
        if (!$seen.ContainsKey($file)) { throw "The installer is missing $file." }
    }
}
$stage = $null
$installLock = $null
$ownsLock = $false
try {
    . (Join-Path $here 'install-payload.ps1')
    $manifest = Get-Content -Raw -LiteralPath (Join-Path $here 'payload.json') | ConvertFrom-Json
    Assert-Payload $src $manifest
    $uninstaller = Join-Path $here 'uninstall.ps1'
    if ((Get-FileHash -LiteralPath $uninstaller).Hash -ne $manifest.uninstall) { throw 'Missing or damaged uninstall script.' }
    if ($ValidateOnly) { Write-Output 'Installer payload verified.'; exit 0 }
    if (-not [Environment]::Is64BitOperatingSystem) { Say "需要 64 位的 Windows 10 或 Windows 11。`nNeeds 64-bit Windows 10 or 11." 'Error' | Out-Null; exit 1 }

    # .NET Framework 4.8 (built into Windows 10 version 1903 and later, and Windows 11)
    $rel = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full' -ErrorAction SilentlyContinue).Release
    if (-not $rel -or [int]$rel -lt 528040) {
        Say "这台电脑缺少 .NET Framework 4.8（Windows 10 1903 以后和 Windows 11 都自带）。`n请先从微软官网安装：https://dotnet.microsoft.com/download/dotnet-framework/net48`n`nThis computer needs .NET Framework 4.8 (see the link above)." 'Error' | Out-Null
        exit 1
    }

    # Microsoft Edge WebView2 Runtime (the document editor on the right runs in it; Windows 11 has it)
    $wv = $null
    foreach ($k in @('HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
                     'HKLM:\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
                     'HKCU:\Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}')) {
        $v = (Get-ItemProperty $k -ErrorAction SilentlyContinue).pv
        if ($v -and $v -ne '0.0.0.0') { $wv = $v; break }
    }
    if (-not $wv) {
        $r = Say "没有找到 Microsoft Edge WebView2 运行时（右边的文档编辑区需要它；Windows 11 自带）。`n可以从微软官网免费安装（「Evergreen Bootstrapper」）：https://developer.microsoft.com/microsoft-edge/webview2/`n`n现在继续安装 ESI 吗？（以后装上 WebView2 也可以）`n`nThe Microsoft Edge WebView2 Runtime was not found (link above). Continue anyway?" 'Warning' 'YesNo'
        if ($r -ne 'Yes') { exit 1 }
    }

    # Validate a complete side-by-side copy before asking the running app to close.
    $userSid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $installLock = New-Object Threading.Mutex($false, "Local\ESI-Install-$userSid")
    try { $ownsLock = $installLock.WaitOne(0) } catch [Threading.AbandonedMutexException] { $ownsLock = $true }
    if (!$ownsLock) { throw "已有 ESI 安装正在进行。请等它完成。 Another ESI installation is in progress." }
    Assert-ProgramFolder $dest
    Assert-ProgramFolder $oldDest
    $stage = Join-Path $programs ('.ESI-install-' + [Guid]::NewGuid().ToString('N'))
    Assert-ProgramFolder $stage
    New-Item -ItemType Directory -Path $stage -Force | Out-Null
    foreach ($entry in $manifest.files) {
        $file = Join-Path $stage $entry.path
        New-Item -ItemType Directory -Path (Split-Path -Parent $file) -Force | Out-Null
        Copy-Item -LiteralPath (Join-Path $src $entry.path) -Destination $file
    }
    Copy-Item -LiteralPath $uninstaller -Destination (Join-Path $stage 'uninstall.ps1')
    Copy-Item -LiteralPath (Join-Path $here 'payload.json') -Destination (Join-Path $stage 'install-manifest.json')
    Assert-Payload $stage $manifest
    if ((Get-FileHash -LiteralPath (Join-Path $stage 'uninstall.ps1')).Hash -ne $manifest.uninstall) { throw 'Damaged staged uninstall script.' }

    # a running copy (ESI, or Research Workspace from before the rename) is asked to close normally: it saves the
    # document and gives the Mnova / ChemDraw windows back
    foreach ($e in @($exe, (Join-Path $oldDest 'RWApp.exe'))) {
        $appName = [IO.Path]::GetFileNameWithoutExtension($e)
        if (Get-Process -Name $appName -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $e }) {
            Start-Process -FilePath $e -ArgumentList '--close-running' -WindowStyle Hidden | Out-Null
        }
    }
    function Running { Get-Process -Name ESI,RWApp -ErrorAction SilentlyContinue | Where-Object { $_.Path -in $exe,(Join-Path $oldDest 'RWApp.exe') } }
    for ($i = 0; $i -lt 20 -and @(Running).Count -gt 0; $i++) { Start-Sleep -Seconds 1 }
    if (@(Running).Count -gt 0) {
        Say "ESI（或改名前的 Research Workspace）正在运行。请先关闭它（文件 → 退出），再重新运行 install.cmd。`n`nESI (or Research Workspace) is running: close it first, then run install.cmd again." 'Error' | Out-Null
        exit 1
    }

    Assert-ProgramFolder $stage
    Assert-ProgramFolder $dest
    Install-EsiPayload $stage $dest (@($manifest.files | ForEach-Object { $_.path }) + 'uninstall.ps1' + 'install-manifest.json')

    # shortcuts: desktop and Start menu
    $shell = New-Object -ComObject WScript.Shell
    foreach ($dir in @([Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('Desktop'))) {
        $lnk = $shell.CreateShortcut((Join-Path $dir ($name + '.lnk')))
        $lnk.TargetPath = $exe
        $lnk.WorkingDirectory = $dest
        $lnk.IconLocation = "$exe,0"
        $lnk.Description = 'ESI - Editor Supporting Information'
        $lnk.Save()
    }

    # entry in Settings > Apps (for this user only)
    $key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\ESI'
    New-Item -Path $key -Force | Out-Null
    $ver = (Get-Item $exe).VersionInfo.ProductVersion
    if (-not $ver -or $ver -eq '0.0.0.0') { $ver = '0.2.0' }
    Set-ItemProperty -Path $key -Name DisplayName -Value $name
    Set-ItemProperty -Path $key -Name DisplayVersion -Value $ver
    Set-ItemProperty -Path $key -Name Publisher -Value 'ESI'
    Set-ItemProperty -Path $key -Name InstallLocation -Value $dest
    Set-ItemProperty -Path $key -Name DisplayIcon -Value "$exe,0"
    Set-ItemProperty -Path $key -Name UninstallString -Value ('powershell.exe -NoProfile -ExecutionPolicy Bypass -File "' + (Join-Path $dest 'uninstall.ps1') + '"')
    Set-ItemProperty -Path $key -Name NoModify -Value 1 -Type DWord
    Set-ItemProperty -Path $key -Name NoRepair -Value 1 -Type DWord

    . (Join-Path $dest 'scripts\markdown-association.ps1')
    Set-EsiMarkdownAssociation -UserRoot ([Microsoft.Win32.Registry]::CurrentUser) -Exe $exe
    Update-EsiShellAssociations

    # the same program under its old name: program folder, shortcuts and Apps entry go (settings, logs and recovery
    # copies stay; ESI takes over the settings when it first starts)
    $replaced = $false
    if (Test-Path -LiteralPath $oldDest) {
        Assert-ProgramFolder $oldDest
        Remove-OurShortcut 'Research Workspace.lnk' $oldDest
        . $uninstaller -FunctionsOnly
        Remove-EsiProgramFiles $oldDest (@($manifest.files.path) + 'RWApp.exe' + 'RWApp.exe.config' + 'uninstall.ps1')
        $replaced = $true
    }
    if (Test-Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\ResearchWorkspace') { Remove-Item 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\ResearchWorkspace' -Recurse -Force -ErrorAction SilentlyContinue; $replaced = $true }

    $note = ''
    if ($replaced) { $note = "`n`n原来的 Research Workspace 已被 ESI 替换（设置会自动带过来）。`nThe old Research Workspace was replaced by ESI (its settings come along)." }
    $r = Say "安装完成：$dest`n桌面和开始菜单里都有「$name」。$note`n`n现在启动吗？`n`nInstalled. Start ESI now?" 'Information' 'YesNo'
    if ($r -eq 'Yes') { Start-Process -FilePath $exe -WorkingDirectory $dest }
    exit 0
}
catch {
    if ($ValidateOnly) { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }
    Say ("安装失败 / Installation failed:`n" + $_.Exception.Message) 'Error' | Out-Null
    exit 1
}
finally {
    if ($ownsLock) { $installLock.ReleaseMutex() }
    if ($installLock) { $installLock.Dispose() }
    if ($stage -and (Test-Path -LiteralPath $stage)) {
        Assert-ProgramFolder $stage
        Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction SilentlyContinue
    }
}
