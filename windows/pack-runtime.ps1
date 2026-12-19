# Invoked only when building the standalone Windows executable. Package the two
# reviewed ZIPs, never a working directory or a user's Node installation.
param([Parameter(Mandatory=$true)][string]$AppZip,
      [Parameter(Mandatory=$true)][string]$Work)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$version='24.24.0'
$stem="node-v$version-win-x64"
$expected='97CDE0E6F2BFC44422CDB37EA507CA06F257B8BD70852EE532D44684E46561FC'
$nodeZip=$env:TOKEN_ATLAS_NODE_PACKAGE
if (!$nodeZip) {
    $nodeZip=Join-Path $Work "$stem.zip"
    if (!(Test-Path -LiteralPath $nodeZip)) {
        & curl.exe --fail --silent --show-error --location --max-time 180 --retry 2 --output $nodeZip "https://nodejs.org/dist/v$version/$stem.zip"
        if ($LASTEXITCODE) {throw 'Cannot download the official Node.js Windows runtime.'}
    }
}
if ((Get-FileHash -LiteralPath $nodeZip -Algorithm SHA256).Hash -ne $expected) {
    throw "Unexpected $stem.zip checksum. Check the official Node.js SHASUMS256.txt."
}

# LZMS is part of the Windows Compression API. The EXE needs no third-party
# unpacker. Compression happens offline during the build.
if (!('AtlasCompressor' -as [type])) {
Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
public static class AtlasCompressor {
    [DllImport("cabinet.dll", SetLastError=true)]
    static extern bool CreateCompressor(uint algorithm, IntPtr alloc, out IntPtr handle);
    [DllImport("cabinet.dll", SetLastError=true)]
    static extern bool SetCompressorInformation(IntPtr handle, uint kind, ref uint value, UIntPtr size);
    [DllImport("cabinet.dll", SetLastError=true)]
    static extern bool Compress(IntPtr h, byte[] src, UIntPtr length, [Out] byte[] dst, UIntPtr capacity, out UIntPtr written);
    [DllImport("cabinet.dll")]
    static extern bool CloseCompressor(IntPtr handle);

    public static byte[] Pack(byte[] bytes) {
        IntPtr h;
        if (!CreateCompressor(5,IntPtr.Zero,out h)) throw new Win32Exception();
        try {
            uint block=32*1024*1024;
            if (!SetCompressorInformation(h,1,ref block,(UIntPtr)4)) throw new Win32Exception();
            UIntPtr capacity, used;
            Compress(h,bytes,(UIntPtr)bytes.Length,null,UIntPtr.Zero,out capacity);
            if (capacity == UIntPtr.Zero || capacity.ToUInt64() > Int32.MaxValue) throw new Win32Exception();
            byte[] dst=new byte[(int)capacity.ToUInt32()];
            if (!Compress(h,bytes,(UIntPtr)bytes.Length,dst,capacity,out used)) throw new Win32Exception();
            Array.Resize(ref dst,(int)used.ToUInt32());
            return dst;
        } finally {CloseCompressor(h);}
    }
}
'@
}
function Get-AtlasDigest([byte[]]$Bytes) {
    $sha=[Security.Cryptography.SHA256]::Create()
    try {return [BitConverter]::ToString($sha.ComputeHash($Bytes)).Replace('-','').ToLowerInvariant()}
    finally {$sha.Dispose()}
}
function Write-AtlasGroup([string]$Group,[string]$Archive) {
    $zip=[IO.Compression.ZipFile]::OpenRead($Archive)
    $payload=[IO.MemoryStream]::new()
    $rows=[Collections.Generic.List[string]]::new()
    try {
        foreach ($item in $zip.Entries) {
            if (!$item.Name) {continue}
            $name=$item.FullName
            if ($Group -eq 'runtime') {
                if ($name -notin "$stem/node.exe","$stem/LICENSE") {continue}
                $name=$item.Name
            } elseif ($name -notmatch '^(LICENSE|THIRD-PARTY-NOTICES\.txt|package\.json|server\.mjs|lib/[\w-]+\.mjs|web/[\w-]+\.(js|css|html|webmanifest|png))$') {
                if ($name -eq 'windows/local-icons.ps1') {continue}
                throw "Unexpected standalone file: $name"
            }
            $file=$item.Open()
            $content=[IO.MemoryStream]::new()
            try {
                $file.CopyTo($content)
                $bytes=$content.ToArray()
            } finally {$content.Dispose(); $file.Dispose()}
            $digest=Get-AtlasDigest $bytes
            $rows.Add(('    {{L"{0}",{1},{2},"{3}"}},' -f $name,$payload.Position,$bytes.Length,$digest))
            $payload.Write($bytes,0,$bytes.Length)
        }
        if (($Group -eq 'runtime' -and $rows.Count -ne 2) -or ($Group -eq 'app' -and $rows.Count -lt 10)) {throw "Missing $Group files."}
        $raw=$payload.ToArray()
        $key=(Get-AtlasDigest ([Text.Encoding]::UTF8.GetBytes(($rows -join '|')))).Substring(0,24)
        $bin=Join-Path $Work "$Group.bin"
        [IO.File]::WriteAllBytes($bin,[AtlasCompressor]::Pack($raw))
        Write-Host "$Group $($raw.Length) bytes -> $((Get-Item -LiteralPath $bin).Length) bytes"
        return ('constexpr wchar_t {0}Id[] = L"{1}";' -f $Group,$key),
            ("constexpr File " + $Group + "Files[] = {"),($rows -join [Environment]::NewLine),'};'
    } finally {$payload.Dispose(); $zip.Dispose()}
}
$manifest=@(Write-AtlasGroup 'runtime' $nodeZip) + @(Write-AtlasGroup 'app' $AppZip)
[IO.File]::WriteAllLines((Join-Path $Work 'AtlasFiles.h'),[string[]]$manifest,[Text.Encoding]::ASCII)
