$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$iconPath = Join-Path $root '.local\Atlas.ico'
New-Item -ItemType Directory -Path (Split-Path $iconPath) -Force | Out-Null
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
$target = Join-Path $root 'Token Atlas.exe'
& $compiler /nologo /target:winexe /optimize+ /codepage:65001 /r:System.Windows.Forms.dll "/win32icon:$iconPath" "/out:$target" (Join-Path $PSScriptRoot 'Launcher.cs')
if ($LASTEXITCODE -ne 0) { throw "Compiler returned $LASTEXITCODE" }
Get-Item -LiteralPath $target | Select-Object Name, Length
