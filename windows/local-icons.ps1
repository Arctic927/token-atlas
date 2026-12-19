# Copy the installed applications' own icons into the user's private cache.
# Shortcuts are read for the local icon resource only. No target is launched.
$ErrorActionPreference='Stop'
$cache=Join-Path (Split-Path $PSScriptRoot -Parent) '.local\custom-agent-icons'
New-Item -ItemType Directory -Path $cache -Force | Out-Null
foreach ($item in @{codex='OpenAI.Codex'; claude='Claude'}.GetEnumerator()) {
    try {
        $app=Get-AppxPackage -Name $item.Value | Select-Object -First 1
        if (!$app) {continue}
        $assets=Join-Path $app.InstallLocation 'Assets'
        foreach($file in 'Square44x44Logo.targetsize-64_altform-lightunplated.png','Square44x44Logo.scale-200.png','Square44x44Logo.png') {
            $logo=Join-Path $assets $file
            if (Test-Path -LiteralPath $logo -PathType Leaf) {
                Copy-Item -LiteralPath $logo -Destination (Join-Path $cache ($item.Key+'.png')) -Force
                break
            }
        }
    } catch { continue }
}
Add-Type -AssemblyName System.Drawing
$links=New-Object -ComObject WScript.Shell
foreach ($item in @{workbuddy='WorkBuddy'; dsh='DSH NEXT'}.GetEnumerator()) {
    foreach ($place in 'DesktopDirectory','CommonDesktopDirectory','Programs','CommonPrograms') {
        $dir=[Environment]::GetFolderPath($place)
        if (!$dir) {continue}
        $file=Join-Path $dir ($item.Value+'.lnk')
        if (!(Test-Path -LiteralPath $file -PathType Leaf)) {continue}
        try {
            $target=$links.CreateShortcut($file).TargetPath
            if ($target -notmatch '^[A-Za-z]:\\' -or [IO.Path]::GetFileName($target) -ne ($item.Value+'.exe')) {continue}
            $icon=[Drawing.Icon]::ExtractAssociatedIcon($target)
            $bitmap=$icon.ToBitmap()
            try { $bitmap.Save((Join-Path $cache ($item.Key+'.png')),[Drawing.Imaging.ImageFormat]::Png) }
            finally { $bitmap.Dispose(); $icon.Dispose() }
            break
        } catch { continue }
    }
}
