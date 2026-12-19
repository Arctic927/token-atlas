param([string]$StandalonePayload)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$cache = Join-Path $root '.local'
$work = Join-Path $cache 'native'
New-Item -ItemType Directory -Path $work -Force | Out-Null

# Use the x64 MSVC toolchain and Windows SDK from Visual Studio / Build Tools.
$vswhere = Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Microsoft Visual Studio\Installer\vswhere.exe'
if (-not (Test-Path -LiteralPath $vswhere)) { throw 'Install VS 2022 Build Tools with Desktop development with C++.' }
$vs = & $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
if (-not $vs) { throw 'MSVC x64 tools are missing.' }
& (Join-Path $vs 'Common7\Tools\Launch-VsDevShell.ps1') -SkipAutomaticLocation -Arch amd64 -HostArch amd64 | Out-Null
if (-not (Get-Command rc.exe -ErrorAction SilentlyContinue)) { throw 'Install the Windows 10 or 11 SDK.' }

# Only the static WebView2 loader is linked. The installed Evergreen runtime renders the UI.
$version = '1.0.4402.50'
$expected = 'CE932A5FC2E49A050839434EEC3D31F8FF0B7CB8E2FFCC79CB541B256F4B1F2B'
$package = $env:TOKEN_ATLAS_WEBVIEW2_PACKAGE
if (-not $package) {
    $package = Join-Path $cache "Microsoft.Web.WebView2.$version.nupkg"
    if (-not (Test-Path -LiteralPath $package)) {
        $url = "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg"
        & curl.exe --fail --silent --show-error --max-time 120 --output "$package.part" $url
        if ($LASTEXITCODE -ne 0) { throw 'Failed to download the Microsoft.Web.WebView2 SDK from NuGet.' }
        Move-Item -LiteralPath "$package.part" -Destination $package
    }
}
$package = (Resolve-Path -LiteralPath $package).Path
if ((Get-FileHash -LiteralPath $package -Algorithm SHA256).Hash -ne $expected) {
    throw "Unexpected SDK checksum. Please verify Microsoft.Web.WebView2 $version at $package."
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::OpenRead($package)
try {
    foreach ($file in 'include/WebView2.h','include/WebView2EnvironmentOptions.h','x64/WebView2LoaderStatic.lib') {
        $entry = $zip.GetEntry("build/native/$file")
        [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, (Join-Path $work $entry.Name), $true)
    }
} finally {
    $zip.Dispose()
}

$iconPath = Join-Path $work 'Atlas.ico'
Add-Type -AssemblyName System.Drawing
$bmp = [System.Drawing.Bitmap]::new(128,128)
$graphics = [System.Drawing.Graphics]::FromImage($bmp)
$graphics.SmoothingMode = 'AntiAlias'
$colors = @('', '#b6d2ff', '#6b9eff', '#b6d2ff', '#6b9eff', '#1764ef', '#1764ef', '#1764ef', '#1764ef')
$mobile = [System.Drawing.Bitmap]::new(512,512)
$touch = [System.Drawing.Graphics]::FromImage($mobile)
$touch.Clear([System.Drawing.Color]::White)
$touch.SmoothingMode = 'AntiAlias'
$touch.TranslateTransform(64,64)
$touch.ScaleTransform(3,3)
for ($i = 1; $i -lt 9; $i++) {
    $x = 4 + 42 * ($i % 3)
    $y = 4 + 42 * [Math]::Floor($i / 3)
    $shape = [System.Drawing.Drawing2D.GraphicsPath]::new()
    $shape.AddArc($x, $y, 14, 14, 180, 90)
    $shape.AddArc(($x + 22), $y, 14, 14, 270, 90)
    $shape.AddArc(($x + 22), ($y + 22), 14, 14, 0, 90)
    $shape.AddArc($x, ($y + 22), 14, 14, 90, 90)
    $shape.CloseFigure()
    $brush = [System.Drawing.SolidBrush]::new([System.Drawing.ColorTranslator]::FromHtml($colors[$i]))
    $graphics.FillPath($brush, $shape)
    $touch.FillPath($brush, $shape)
    $brush.Dispose()
    $shape.Dispose()
}
$mobile.Save((Join-Path $root 'web\icon.png'), [System.Drawing.Imaging.ImageFormat]::Png)
$touch.Dispose()
$mobile.Dispose()
$png = [System.IO.MemoryStream]::new()
$bmp.Save($png, [System.Drawing.Imaging.ImageFormat]::Png)
$graphics.Dispose()
$bmp.Dispose()
$file = [System.IO.BinaryWriter]::new([System.IO.File]::Create($iconPath))
$file.Write([byte[]]@(0,0,1,0,1,0,128,128,0,0,1,0,32,0))
$file.Write([int]$png.Length)
$file.Write([int]22)
$file.Write($png.ToArray())
$file.Dispose()
$png.Dispose()
Push-Location -LiteralPath $PSScriptRoot
try {
  $targets=@('Token Atlas.exe')
  if ($StandalonePayload) {
    & (Join-Path $PSScriptRoot 'pack-runtime.ps1') -Work $work -AppZip $StandalonePayload
    $targets+='Token-Atlas-windows-x64.exe'
  }
  foreach ($filename in $targets) {
    $target=Join-Path $root $filename
    $defines=@()
    if ($filename -ne 'Token Atlas.exe') { $defines=@('/DATLAS_STANDALONE') }
    & rc.exe /nologo @defines /i $work /fo "$work\Atlas.res" Atlas.rc
    if ($LASTEXITCODE -ne 0) { throw "Resource compiler returned $LASTEXITCODE" }
    & cl.exe /nologo /std:c++17 /utf-8 /EHsc /O1 /MT /guard:cf /DNDEBUG /DUNICODE /D_UNICODE `
        @defines /I $work "/Fo$work\Launcher.obj" "/Fe$work\Atlas.exe" Launcher.cpp `
        /link /SUBSYSTEM:WINDOWS /MANIFEST:NO /OPT:REF /OPT:ICF /GUARD:CF `
        "$work\Atlas.res" "$work\WebView2LoaderStatic.lib" ole32.lib shell32.lib shlwapi.lib `
        user32.lib advapi32.lib gdi32.lib dwmapi.lib winhttp.lib version.lib comctl32.lib ws2_32.lib comdlg32.lib
    if ($LASTEXITCODE -ne 0) { throw "Compiler returned $LASTEXITCODE" }
    Copy-Item -LiteralPath "$work\Atlas.exe" -Destination $target -Force
    Get-Item -LiteralPath $target | Select-Object Name, Length
  }
} finally {
    Pop-Location
}
