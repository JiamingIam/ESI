# Builds the installation package (zip) from a built development folder.
# Usage on Windows, after build.cmd has built bin\ESI.exe: double-click make-package.cmd (log in build-logs), or
#   powershell -NoProfile -ExecutionPolicy Bypass -File installer\tools\make-package.ps1
# Result: dist\ESI-<version>-<date>-win-x64.zip (folder ESI-<version> inside)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$root = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path))
$ver = (Get-Item (Join-Path $root 'bin\ESI.exe')).VersionInfo.ProductVersion
if (-not $ver -or $ver -eq '0.0.0.0') { $ver = '0.2.0' }
if ($ver -notmatch '\A[0-9][0-9A-Za-z.-]*\z') { throw 'Invalid product version.' }
$folder = "ESI-$ver"
$name = "ESI-$ver-" + (Get-Date -Format 'yyyyMMdd') + "-win-x64"
$dist = [IO.Path]::GetFullPath((Join-Path $root 'dist'))
$stage = Join-Path $dist $folder
if (Test-Path -LiteralPath $stage) {
    $existing = Get-Item -LiteralPath $stage -Force
    if ($existing.FullName -ne $stage -or !$existing.PSIsContainer -or
        ($existing.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Unexpected package staging directory.' }
    Remove-Item -LiteralPath $stage -Recurse -Force
}
$app = Join-Path $stage 'app'
New-Item -ItemType Directory -Force -Path (Join-Path $app 'web\editor'), (Join-Path $app 'scripts'), (Join-Path $app 'licenses'), (Join-Path $stage 'tools') | Out-Null
foreach ($f in 'ESI.exe', 'ESI.exe.config', 'ESI.Analysis.exe', 'ESI.Analysis.exe.config', 'ESI.ToolFocus.dll', 'Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.WinForms.dll', 'WebView2Loader.dll') { Copy-Item (Join-Path $root "bin\$f") $app }
Copy-Item (Join-Path $root 'web\editor\*') (Join-Path $app 'web\editor')
Copy-Item (Join-Path $root 'scripts\rw_mnova.qs') (Join-Path $app 'scripts')
Copy-Item (Join-Path $root 'installer\tools\markdown-association.ps1') (Join-Path $app 'scripts')
Copy-Item (Join-Path $root 'web\THIRD-PARTY-web.md') (Join-Path $app 'licenses')
Copy-Item (Join-Path $root 'web\THIRD-PARTY-LICENSES.txt') (Join-Path $app 'licenses')
if (Test-Path (Join-Path $root 'third_party\webview2\LICENSE.txt')) { Copy-Item (Join-Path $root 'third_party\webview2\LICENSE.txt') (Join-Path $app 'licenses\WebView2-SDK-LICENSE.txt') }
foreach ($f in 'install.cmd', 'uninstall.cmd', 'README.txt') { Copy-Item (Join-Path $root "installer\$f") $stage }
foreach ($f in 'install.ps1', 'install-payload.ps1', 'uninstall.ps1') { Copy-Item (Join-Path $root "installer\tools\$f") (Join-Path $stage 'tools') }
$files = @(Get-ChildItem -LiteralPath $app -File -Recurse | Sort-Object FullName | ForEach-Object {
    [ordered]@{ path = $_.FullName.Substring($app.Length + 1).Replace('\', '/'); sha256 = (Get-FileHash -LiteralPath $_.FullName).Hash }
})
$manifest = [ordered]@{ files = $files; uninstall = (Get-FileHash -LiteralPath (Join-Path $stage 'tools\uninstall.ps1')).Hash }
$manifest | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $stage 'tools\payload.json') -Encoding UTF8
$zip = Join-Path $dist "$name.zip"
$candidate = Join-Path $dist ($name + '.' + [Guid]::NewGuid().ToString('N') + '.zip')
try {
    $archive = [IO.Compression.ZipFile]::Open($candidate, [IO.Compression.ZipArchiveMode]::Create)
    try {
        foreach ($file in (Get-ChildItem -LiteralPath $stage -Recurse -File | Sort-Object FullName)) {
            $relative = $file.FullName.Substring($stage.Length + 1).Replace('\', '/')
            [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $file.FullName, "$folder/$relative",
                [IO.Compression.CompressionLevel]::Optimal) | Out-Null
        }
    }
    finally { $archive.Dispose() }
    if (Test-Path -LiteralPath $zip) { [IO.File]::Replace($candidate, $zip, [NullString]::Value) }
    else { [IO.File]::Move($candidate, $zip) }
}
finally { if (Test-Path -LiteralPath $candidate) { Remove-Item -LiteralPath $candidate -Force } }
Write-Host "package: $zip"
