# ESI (Editor Supporting Information) - 卸载 / uninstall
# Removes the program, its shortcuts and its entry in Settings > Apps. Your documents and project folders are never
# touched. The program's settings and logs (and the recovery copies of unsaved text) are removed only if you say so;
# that question also covers the folders left by Research Workspace (the name before 2026-11-16).
# Keep this file UTF-8 with BOM and without curly quotes.
$ErrorActionPreference = 'Continue'
Add-Type -AssemblyName System.Windows.Forms
$title = 'ESI - Editor Supporting Information'
function Say([string]$text, [string]$icon = 'Information', [string]$buttons = 'OK', [string]$def = 'Button1') {
    return [string][System.Windows.Forms.MessageBox]::Show($text, $title, $buttons, $icon, $def)
}
$dest = Join-Path $env:LOCALAPPDATA 'Programs\ESI'
$exe = Join-Path $dest 'ESI.exe'
$r = Say "卸载 ESI（Editor Supporting Information）？`n你的文档和项目文件夹不会被删除。`n`nUninstall ESI? Your documents and project folders are not touched." 'Question' 'YesNo'
if ($r -ne 'Yes') { exit 0 }

if (Test-Path $exe) { try { Start-Process -FilePath $exe -ArgumentList '--close-running' -Wait } catch { } }
function Running { return @(Get-Process -Name ESI -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith($dest, [StringComparison]::OrdinalIgnoreCase) }) }
for ($i = 0; $i -lt 20 -and (Running).Count -gt 0; $i++) { Start-Sleep -Seconds 1 }
if ((Running).Count -gt 0) {
    Say "ESI 还在运行。请先关闭它，再卸载。`n`nClose ESI first, then uninstall again." 'Error' | Out-Null
    exit 1
}
foreach ($dir in @([Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('Desktop'))) {
    $lnk = Join-Path $dir 'ESI - Editor Supporting Information.lnk'
    if (Test-Path $lnk) {
        # only our own shortcut
        $t = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk).TargetPath
        if ($t -and $t.StartsWith($dest, [StringComparison]::OrdinalIgnoreCase)) { Remove-Item $lnk -Force }
    }
}
$association = Join-Path $dest 'scripts\markdown-association.ps1'
if (Test-Path -LiteralPath $association -PathType Leaf) {
    . $association
    Set-EsiMarkdownAssociation -UserRoot ([Microsoft.Win32.Registry]::CurrentUser) -Remove
    Update-EsiShellAssociations
}
Remove-Item 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\ESI' -Recurse -Force -ErrorAction SilentlyContinue
if (Test-Path $dest) { Remove-Item $dest -Recurse -Force -ErrorAction SilentlyContinue }

$folders = @()
foreach ($f in @((Join-Path $env:APPDATA 'ESI'), (Join-Path $env:LOCALAPPDATA 'ESI'), (Join-Path $env:APPDATA 'ResearchWorkspace'), (Join-Path $env:LOCALAPPDATA 'ResearchWorkspace'))) {
    if (Test-Path $f) { $folders += $f }
}
if ($folders.Count -gt 0) {
    $list = $folders -join "`n"
    $r = Say "也删除程序的设置和日志吗？`n$list`n`n注意：其中的 recovery 文件夹里有未保存文字的备份。不确定就选「否」。`n`nAlso delete the program's settings and logs (including recovery copies of unsaved text)? If unsure, choose No." 'Question' 'YesNo' 'Button2'
    if ($r -eq 'Yes') { foreach ($f in $folders) { Remove-Item $f -Recurse -Force -ErrorAction SilentlyContinue } }
}
Say "已卸载 ESI。`nESI has been uninstalled." | Out-Null
