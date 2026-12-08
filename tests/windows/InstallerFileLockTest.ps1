# Windows PowerShell 5.1. Exercises the same payload installer used by install.cmd.
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '..\..\installer\tools\install-payload.ps1')
. (Join-Path $PSScriptRoot '..\..\installer\tools\uninstall.ps1') -FunctionsOnly
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
public static class EsiDirectoryLease {
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    public static extern SafeFileHandle CreateFile(string path, uint access, uint share,
        IntPtr security, uint mode, uint flags, IntPtr template);
}
'@
$tempRoot = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\')
$root = Join-Path $tempRoot ('esi-install-test-' + [Guid]::NewGuid().ToString('N'))
function Assert-ProgramFolder([string]$path) {
    if ([IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($path)) -ne $root) { throw "Unexpected test path: $path" }
}
function Check([bool]$ok, [string]$name) { if (!$ok) { throw $name }; Write-Output "PASS $name" }
function Stage($entries) {
    $stage = Join-Path $root ([Guid]::NewGuid().ToString('N'))
    foreach ($name in $entries.Keys) {
        $file = Join-Path $stage $name
        [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($file))
        [IO.File]::WriteAllText($file, $entries[$name])
    }
    return $stage
}
$dest = Join-Path $root 'ESI'
$lease = $null
$openFile = $null
try {
    [void][IO.Directory]::CreateDirectory($root)
    $stage = Stage @{ 'first.txt'='installed' }
    Install-EsiPayload $stage $dest @('first.txt')
    Check ([IO.File]::ReadAllText((Join-Path $dest 'first.txt')) -eq 'installed') 'clean installation'
    [IO.File]::Delete((Join-Path $dest 'first.txt'))

    $lease = [EsiDirectoryLease]::CreateFile($dest, 1, 3, [IntPtr]::Zero, 3, 0x02000000, [IntPtr]::Zero)
    Check (!$lease.IsInvalid) 'existing install directory held open during update'
    $denied = $false
    try { [IO.Directory]::Move($dest, (Join-Path $root 'renamed')) }
    catch [IO.IOException] {
        $denied = [IO.Directory]::Exists($dest) -and ![IO.Directory]::Exists((Join-Path $root 'renamed'))
    }
    Check $denied 'directory rename reproduces the Windows sharing violation'
    $stage = Stage @{ 'app.txt'='old'; 'web/editor.txt'='old editor' }
    $files = @('app.txt','web/editor.txt')
    Install-EsiPayload $stage $dest $files
    $app = Join-Path $dest 'app.txt'
    $editor = Join-Path $dest 'web/editor.txt'
    Check ([IO.File]::ReadAllText($editor) -eq 'old editor') 'install into a locked empty directory'

    $userFile = Join-Path $dest 'personal.md'
    [IO.File]::WriteAllText($userFile, 'manuscript')
    $openFile = [IO.File]::Open($editor, 'Open', 'Read', 'Read')
    $stage = Stage @{ 'app.txt'='new'; 'new.txt'='added'; 'web/editor.txt'='new editor' }
    $rejected = $false
    try { Install-EsiPayload $stage $dest @('app.txt','new.txt','web/editor.txt') }
    catch { $rejected = $_.Exception.Message.Contains($editor) }
    Check $rejected 'failure identifies the locked file'
    Check (([IO.File]::ReadAllText($app) -eq 'old') -and ![IO.File]::Exists((Join-Path $dest 'new.txt'))) 'failed upgrade restores earlier files and removes new ones'
    $openFile.Dispose()
    $openFile = $null
    $stage = Stage @{ 'app.txt'='new'; 'web/editor.txt'='new editor' }
    Install-EsiPayload $stage $dest $files
    Check (([IO.File]::ReadAllText($app) -eq 'new') -and ([IO.File]::ReadAllText($editor) -eq 'new editor')) 'upgrade succeeds with directory still held open'
    Check ([IO.File]::ReadAllText($userFile) -eq 'manuscript') 'unrelated content survives both paths'
    $raw = Join-Path $dest 'web\fid'
    [IO.File]::WriteAllText($raw, 'original data')
    $openFile = [IO.File]::Open($editor, 'Open', 'Read', 'Read')
    $blocked = $false
    try { Remove-EsiProgramFiles $dest $files } catch [IO.IOException] { $blocked = $true }
    Check ($blocked -and ([IO.File]::ReadAllText($app) -eq 'new')) 'uninstall restores earlier program files when a later file is locked'
    $openFile.Dispose()
    $openFile = $null
    Remove-EsiProgramFiles $dest $files
    Check (![IO.File]::Exists($app) -and ![IO.File]::Exists($editor)) 'uninstall removes program files'
    Check (([IO.File]::ReadAllText($raw) -eq 'original data') -and ([IO.File]::ReadAllText($userFile) -eq 'manuscript')) 'uninstall preserves manuscripts and raw data even inside a program subdirectory'
} finally {
    if ($openFile) { $openFile.Dispose() }
    if ($lease) { $lease.Dispose() }
    if ([IO.Path]::GetDirectoryName($root) -eq $tempRoot -and [IO.Path]::GetFileName($root) -match '^esi-install-test-[0-9a-f]{32}$') {
        Remove-Item -LiteralPath $root -Recurse -Force
    }
}
