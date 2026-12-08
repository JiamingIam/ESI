# Update only files in the verified package. Keep the existing installation directory at the same path:
# Windows can hold the directory open even when every file in it is available for replacement.
function Install-EsiPayload([string]$stage, [string]$dest, [string[]]$files) {
    if (![IO.Directory]::Exists($dest)) {
        [IO.Directory]::Move($stage, $dest)
        return
    }
    $parent = [IO.Path]::GetDirectoryName($dest)
    $backup = Join-Path $parent ('.ESI-previous-' + [Guid]::NewGuid().ToString('N'))
    Assert-ProgramFolder $backup
    [void][IO.Directory]::CreateDirectory($backup)
    $undo = New-Object 'Collections.Generic.List[object]'
    $keepBackup = $false
    $target = $dest
    try {
        foreach ($relative in $files) {
            $source = Join-Path $stage $relative
            $target = [IO.Path]::GetFullPath((Join-Path $dest $relative))
            if (!$target.StartsWith(($dest + '\'), [StringComparison]::OrdinalIgnoreCase)) { throw "Invalid installation path: $relative" }
            for ($path = $target; $path -ne $dest; $path = [IO.Path]::GetDirectoryName($path)) {
                $item = Get-Item -Force -LiteralPath $path -ErrorAction SilentlyContinue
                if ($item -and ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw "Unexpected link: $path" }
            }
            [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target))
            if ([IO.File]::Exists($target)) {
                if ((Get-FileHash -LiteralPath $source).Hash -eq (Get-FileHash -LiteralPath $target).Hash) { continue }
                $previous = Join-Path $backup ($undo.Count.ToString())
                $undo.Add(@{ Target=$target; Previous=$previous })
                [IO.File]::Replace($source, $target, $previous)
            } else {
                [IO.File]::Move($source, $target)
                $undo.Add(@{ Target=$target; Previous=$null })
            }
        }
    } catch {
        $cause = $_.Exception.GetBaseException().Message
        for ($index = $undo.Count - 1; $index -ge 0; $index--) {
            $entry = $undo[$index]
            try {
                if (!$entry.Previous) { [IO.File]::Delete($entry.Target) }
                elseif ([IO.File]::Exists($entry.Previous)) {
                    if ([IO.File]::Exists($entry.Target)) { [IO.File]::Replace($entry.Previous, $entry.Target, [NullString]::Value) }
                    else { [IO.File]::Move($entry.Previous, $entry.Target) }
                }
            } catch { $keepBackup = $true }
        }
        if ($keepBackup) { throw "Could not finish restoring the installation. Backups: $backup. Failed file: $target. $cause" }
        throw "Could not install file '$target'. $cause"
    } finally {
        if (!$keepBackup) {
            Assert-ProgramFolder $backup
            Remove-Item -LiteralPath $backup -Force -Recurse -ErrorAction SilentlyContinue
        }
    }
}
