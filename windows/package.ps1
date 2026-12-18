# Build only from reviewed, committed sources. Never zip a running installation.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$dist = Join-Path $root 'dist'
$work = Join-Path ([IO.Path]::GetTempPath()) ('token-atlas-build-' + [guid]::NewGuid().ToString('N'))
$source = Join-Path $work 'source'
$archive = Join-Path $work 'Token-Atlas-windows.zip'
$allowed = @(
    'LICENSE', 'README.md', 'Web.md', 'THIRD-PARTY-NOTICES.txt', 'package.json', 'server.mjs',
    'docs/preview.png', 'docs/mobile.png', 'windows/Launcher.cs', 'windows/build.ps1',
    'lib/*.mjs', 'web/*.js', 'web/*.css', 'web/index.html', 'web/join.html',
    'web/icon.png', 'web/app.webmanifest'
)
Add-Type -AssemblyName System.IO.Compression.FileSystem
New-Item -ItemType Directory -Path $work | Out-Null
try {
    & git -C $root archive --format=zip "--output=$archive" HEAD -- @allowed
    if ($LASTEXITCODE -ne 0) { throw 'Cannot archive the current commit.' }
    [IO.Compression.ZipFile]::ExtractToDirectory($archive, $source)
    & (Join-Path $source 'windows\build.ps1') | Out-Null
    # Add the launcher alone, leaving the build cache outside the archive.
    $zip = [IO.Compression.ZipFile]::Open($archive, 'Update')
    try {
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
            $zip, (Join-Path $source 'Token Atlas.exe'), 'Token Atlas.exe'
        ) | Out-Null
    } finally {
        $zip.Dispose()
    }
    New-Item -ItemType Directory -Path $dist -Force | Out-Null
    $hash = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant()
    Copy-Item -LiteralPath $archive -Destination $dist -Force
    "$hash  Token-Atlas-windows.zip" | Set-Content -LiteralPath (Join-Path $dist 'SHA256SUMS.txt') -Encoding Ascii
    Get-ChildItem -LiteralPath $dist -File | Select-Object Name,Length
} finally {
    $resolved = (Resolve-Path -LiteralPath $work).Path
    if ($resolved -eq [IO.Path]::GetFullPath($work)) {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
