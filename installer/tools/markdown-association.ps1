# Register ESI as a per-user Markdown editor. Windows records the user's default separately.
function Set-EsiMarkdownAssociation {
    param([Microsoft.Win32.RegistryKey]$UserRoot, [string]$Exe, [switch]$Remove)
    $progId = 'ESI.Markdown'
    $appName = 'ESI - Editor Supporting Information'
    $capabilities = 'Software\ESI\Capabilities'
    $class = "Software\Classes\$progId"
    $openWith = 'Software\Classes\.md\OpenWithProgids'
    $registered = 'Software\RegisteredApplications'

    if ($Remove) {
        $key = $UserRoot.OpenSubKey($registered, $true)
        if ($key) {
            try { if ($key.GetValue($appName) -eq $capabilities) { $key.DeleteValue($appName, $false) } }
            finally { $key.Dispose() }
        }
        $key = $UserRoot.OpenSubKey($openWith, $true)
        if ($key) { try { $key.DeleteValue($progId, $false) } finally { $key.Dispose() } }
        $UserRoot.DeleteSubKeyTree($class, $false)
        $UserRoot.DeleteSubKeyTree($capabilities, $false)
        return
    }

    $values = [ordered]@{
        $class = @{ '' = 'Markdown Document (ESI)' }
        "$class\DefaultIcon" = @{ '' = ('"{0}",0' -f $Exe) }
        "$class\Application" = @{ ApplicationName = $appName; ApplicationIcon = ('"{0}",0' -f $Exe) }
        "$class\shell\open\command" = @{ '' = ('"{0}" "%1"' -f $Exe) }
        $openWith = @{ $progId = '' }
        $capabilities = @{ ApplicationName = $appName; ApplicationDescription = 'Write Markdown with spectra and chemical structures in ESI.' }
        "$capabilities\FileAssociations" = @{ '.md' = $progId }
        $registered = @{ $appName = $capabilities }
    }
    foreach ($item in $values.GetEnumerator()) {
        $key = $UserRoot.CreateSubKey($item.Key)
        try { foreach ($value in $item.Value.GetEnumerator()) { $key.SetValue($value.Key, $value.Value, [Microsoft.Win32.RegistryValueKind]::String) } }
        finally { $key.Dispose() }
    }
}

function Update-EsiShellAssociations {
    if (-not ('EsiInstaller.EsiShellAssociations' -as [type])) {
        Add-Type -Name EsiShellAssociations -Namespace EsiInstaller -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("shell32.dll")]
public static extern void SHChangeNotify(int eventId, uint flags, System.IntPtr item1, System.IntPtr item2);
'@
    }
    [EsiInstaller.EsiShellAssociations]::SHChangeNotify(0x08000000, 0, [IntPtr]::Zero, [IntPtr]::Zero)
}
