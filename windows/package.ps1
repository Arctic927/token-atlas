# Build only from reviewed, committed sources. Never zip a running installation.
param([switch]$Standalone)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$dist = Join-Path $root 'dist'
$work = Join-Path ([IO.Path]::GetTempPath()) ('token-atlas-build-' + [guid]::NewGuid().ToString('N'))
$source = Join-Path $work 'source'
$archive = Join-Path $work 'Token-Atlas-windows.zip'
$allowed = @(
    'LICENSE', 'THIRD-PARTY-NOTICES.txt', 'package.json', 'server.mjs', 'windows/local-icons.ps1',
    'lib/*.mjs', 'web/*.js', 'web/*.css', 'web/index.html', 'web/join.html',
    'web/icon.png', 'web/app.webmanifest'
)
$buildFiles = @('windows/Launcher.cpp', 'windows/build.ps1', 'windows/Atlas.manifest',
                'windows/Atlas.rc', 'windows/QuickStart.txt','windows/Standalone.hpp','windows/pack-runtime.ps1',
                'windows/sign-update.ps1')
Add-Type -AssemblyName System.IO.Compression.FileSystem
New-Item -ItemType Directory -Path $work | Out-Null
try {
    $commit = & git -C $root rev-parse --verify HEAD
    if ($LASTEXITCODE -ne 0) { throw 'No committed source available.' }
    $build = Join-Path $work 'build.zip'
    & git -C $root archive --format=zip "--output=$build" $commit -- @allowed @buildFiles
    if ($LASTEXITCODE -ne 0) { throw 'Cannot archive the current commit.' }
    [IO.Compression.ZipFile]::ExtractToDirectory($build, $source)
    # Omit the SDK, build tools and documentation screenshots from the runtime ZIP.
    & git -C $root archive --format=zip "--output=$archive" $commit -- @allowed
    if ($LASTEXITCODE -ne 0) { throw 'Cannot archive the runtime files.' }
    $options=@{}
    if ($Standalone) { $options.StandalonePayload=$archive }
    & (Join-Path $source 'windows\build.ps1') @options | Out-Null
    $zip = [IO.Compression.ZipFile]::Open($archive, 'Update')
    try {
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
            $zip, (Join-Path $source 'Token Atlas.exe'), 'Token Atlas.exe'
        ) | Out-Null
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
            $zip, (Join-Path $source 'windows\QuickStart.txt'), 'QuickStart.txt'
        ) | Out-Null
    } finally {
        $zip.Dispose()
    }
    $packages=@($archive)
    if ($Standalone) {
        $packages+=Join-Path $source 'Token-Atlas-windows-x64.exe'
        # Sign only the clean build, using the signing script from the same commit.
        $signature = & (Join-Path $source 'windows\sign-update.ps1')
        if ($signature) { $packages+=$signature }
    }
    New-Item -ItemType Directory -Path $dist -Force | Out-Null
    $folder = Get-Item -LiteralPath $dist -Force
    if ($folder.FullName -ne [IO.Path]::GetFullPath($dist) -or
        ($folder.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Unexpected release directory.' }
    $outputs = @('Token-Atlas-windows.zip','SHA256SUMS.txt')
    if ($Standalone) { $outputs+='Token-Atlas-windows-x64.exe','Token-Atlas-windows-x64.exe.sig' }
    foreach ($name in $outputs) {
        $path = Join-Path $dist $name
        if (Test-Path -LiteralPath $path) {
            $file = Get-Item -LiteralPath $path -Force
            if ($file.PSIsContainer -or $file.LinkType -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
                throw "Unexpected release file: $path"
            }
        }
    }
    # Don't associate a new build with a previous build's signature, even if the
    # publisher key is unavailable or copying the release files fails partway.
    $priorSignature = Join-Path $dist 'Token-Atlas-windows-x64.exe.sig'
    if ($Standalone -and (Test-Path -LiteralPath $priorSignature)) { Remove-Item -LiteralPath $priorSignature }
    $sums=foreach ($item in $packages) {
        Copy-Item -LiteralPath $item -Destination $dist -Force
        $hash=(Get-FileHash -LiteralPath $item -Algorithm SHA256).Hash.ToLowerInvariant()
        "$hash  $([IO.Path]::GetFileName($item))"
    }
    $sums | Set-Content -LiteralPath (Join-Path $dist 'SHA256SUMS.txt') -Encoding Ascii
    Get-ChildItem -LiteralPath $dist -File | Select-Object Name,Length
} finally {
    $resolved = (Resolve-Path -LiteralPath $work).Path
    if ($resolved -eq [IO.Path]::GetFullPath($work)) {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
