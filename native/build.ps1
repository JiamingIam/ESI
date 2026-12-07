$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$cache = Join-Path $root 'third_party\zig'
$version = '0.15.2'
$folder = "zig-x86_64-windows-$version"
$compiler = $env:ESI_ZIG
if (!$compiler) {
    $compiler = Join-Path $cache "$folder\zig.exe"
    if (!(Test-Path -LiteralPath $compiler -PathType Leaf)) {
        New-Item -ItemType Directory -Force -Path $cache | Out-Null
        $archive = Join-Path $cache ($folder + '.' + [Guid]::NewGuid().ToString('N') + '.zip')
        try {
            & curl.exe --fail --silent --show-error --location --proto '=https' --output $archive "https://ziglang.org/download/$version/$folder.zip"
            if ($LASTEXITCODE) { throw "The Zig download failed with code $LASTEXITCODE." }
            $expected = '3A0ED1E8799A2F8CE2A6E6290A9FF22E6906F8227865911FB7DDEDC3CC14CB0C'
            if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $expected) {
                throw 'The Zig archive does not match its published SHA-256.'
            }
            Expand-Archive -LiteralPath $archive -DestinationPath $cache -Force
        }
        finally {
            if (Test-Path -LiteralPath $archive) { Remove-Item -LiteralPath $archive -Force }
        }
    }
}

$env:ZIG_GLOBAL_CACHE_DIR = Join-Path $cache 'global'
$env:ZIG_LOCAL_CACHE_DIR = Join-Path $cache 'local'
$output = Join-Path $root 'bin\ESI.ToolFocus.dll'
$headers = Join-Path (Split-Path -Parent $compiler) 'lib\libc\include\any-windows-any'
$compilerArgs = @('cc', '-target', 'x86_64-windows-gnu', '-shared', '-O2', '-s', '-Wall', '-Wextra', '-Werror',
    '-nostdlib', '-isystem', $headers, '-fno-stack-protector', '-Wl,--entry,DllMain', '-o', $output,
    (Join-Path $PSScriptRoot 'tool-focus.c'), '-luser32', '-lkernel32')
& $compiler @compilerArgs
if ($LASTEXITCODE) { throw "The native focus component failed to build with code $LASTEXITCODE." }
