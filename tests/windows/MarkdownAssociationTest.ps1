# Test the installer in a private registry subtree, including a pre-existing editor.
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '..\..\installer\tools\markdown-association.ps1')
$path = 'Software\ESI-AssociationTest-' + [Guid]::NewGuid().ToString('N')
$root = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey($path)
$exe = 'C:\Example Folder\ESI.exe'
function Value($keyName, $valueName) {
    $key = $root.OpenSubKey($keyName)
    if ($key) { try { $key.GetValue($valueName) } finally { $key.Dispose() } }
}
try {
    $extension = 'Software\Classes\.md'
    $openWith = "$extension\OpenWithProgids"
    $registered = 'Software\RegisteredApplications'
    $cap = 'Software\ESI\Capabilities'
    $class = 'Software\Classes\ESI.Markdown'
    foreach ($name in $extension, $openWith, $registered) {
        $key = $root.CreateSubKey($name)
        try { $key.SetValue('Another editor', 'keep') } finally { $key.Dispose() }
    }
    $key = $root.OpenSubKey($extension, $true)
    try { $key.SetValue('', 'Other.Markdown') } finally { $key.Dispose() }
    1..2 | ForEach-Object { Set-EsiMarkdownAssociation -UserRoot $root -Exe $exe }
    if ((Value "$class\shell\open\command" '') -ne ('"{0}" "%1"' -f $exe) -or
        (Value "$cap\FileAssociations" '.md') -ne 'ESI.Markdown' -or
        (Value $registered 'ESI - Editor Supporting Information') -ne $cap -or
        $null -eq (Value $openWith 'ESI.Markdown')) { throw 'Markdown handler registration is incomplete.' }
    1..2 | ForEach-Object { Set-EsiMarkdownAssociation -UserRoot $root -Remove }
    if ($null -ne (Value "$class\shell\open\command" '') -or $null -ne (Value $openWith 'ESI.Markdown') -or
        $null -ne (Value $registered 'ESI - Editor Supporting Information') -or $null -ne (Value "$cap\FileAssociations" '.md')) {
        throw 'An ESI registration survived removal.'
    }
    foreach ($name in $extension, $openWith, $registered) {
        if ((Value $name 'Another editor') -ne 'keep') { throw 'A different application registration was removed.' }
    }
    if ((Value $extension '') -ne 'Other.Markdown') { throw 'The existing default was overwritten.' }
    'PASS register, upgrade and uninstall the Markdown handler alongside an existing default'
}
finally {
    $root.Dispose()
    [Microsoft.Win32.Registry]::CurrentUser.DeleteSubKeyTree($path, $false)
}
