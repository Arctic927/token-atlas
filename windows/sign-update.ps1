# Invoked from the temporary source archive by package.ps1. The named key is
# provisioned separately in the publisher's Windows user key store. Local
# contributors can build and run the standalone EXE without that key.
$ErrorActionPreference = 'Stop'
$keyName = 'Token Atlas Release Signing P256 v1'
if (-not [Security.Cryptography.CngKey]::Exists($keyName)) {
    Write-Warning 'Publisher key unavailable. Skipping the detached update signature for this local build.'
    return
}

$source = Split-Path -Parent $PSScriptRoot
$exe = Get-Item -LiteralPath (Join-Path $source 'Token-Atlas-windows-x64.exe')
$version = (Get-Content -LiteralPath (Join-Path $source 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$' -or $exe.VersionInfo.FileVersion -ne "$version.0" -or
    $exe.VersionInfo.OriginalFilename -cne $exe.Name -or $exe.LinkType -or $exe.PSIsContainer) {
    throw 'The standalone EXE does not match the committed version.'
}
$updates = Get-Content -LiteralPath (Join-Path $source 'lib\updates.mjs') -Raw -Encoding UTF8
if ($updates -cnotmatch "(?m)^export const publisher\s*=\s*'([A-Za-z0-9+/=]+)';") {
    throw 'Missing update verification key in the committed source.'
}
$expected = $Matches[1]
$key = [Security.Cryptography.CngKey]::Open($keyName)
try {
    # Windows PowerShell 5.1 lacks ExportSubjectPublicKeyInfo. A CNG P-256
    # public blob has an 8-byte header followed by the uncompressed X and Y
    # coordinates. The DER prefix includes the curve identifier and 04 marker.
    $blob = $key.Export([Security.Cryptography.CngKeyBlobFormat]::EccPublicBlob)
    if ($blob.Length -ne 72 -or [Text.Encoding]::ASCII.GetString($blob,0,4) -cne 'ECS1' -or
        ('MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE' + [Convert]::ToBase64String($blob,8,64)) -cne $expected) {
        throw 'This publisher key does not match the committed update verification key.'
    }
    $signer = [Security.Cryptography.ECDsaCng]::new($key)
    try {
        $hash = (Get-FileHash -LiteralPath $exe.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
        $size = $exe.Length.ToString([Globalization.CultureInfo]::InvariantCulture)
        $message = [Text.Encoding]::UTF8.GetBytes("Token Atlas Windows x64`n$version`n$size`n$hash")
        $algorithm = [Security.Cryptography.HashAlgorithmName]::SHA256
        $signature = $signer.SignData($message,$algorithm)
        if ($signature.Length -ne 64 -or -not $signer.VerifyData($message,$signature,$algorithm)) {
            throw 'Invalid P-256 update signature.'
        }
        $path = $exe.FullName + '.sig'
        [IO.File]::WriteAllBytes($path,$signature)
        $path
    } finally { $signer.Dispose() }
} finally { $key.Dispose() }
