Add-Type -AssemblyName System.Drawing

$outDir = Join-Path $PSScriptRoot "..\public\icons"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

function New-AppIcon {
  param(
    [int]$Size,
    [string]$FileName,
    [double]$CircleRatio
  )

  $bmp = New-Object System.Drawing.Bitmap($Size, $Size)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAlias

  $bg = [System.Drawing.ColorTranslator]::FromHtml("#b45309")
  $g.Clear($bg)

  $white = [System.Drawing.Brushes]::White
  $diameter = [int]($Size * $CircleRatio)
  $offset = [int](($Size - $diameter) / 2)
  $g.FillEllipse($white, $offset, $offset, $diameter, $diameter)

  $fontSize = [int]($Size * 0.24)
  $font = [System.Drawing.Font]::new(
    "Segoe UI",
    [float]$fontSize,
    [System.Drawing.FontStyle]::Bold,
    [System.Drawing.GraphicsUnit]::Pixel
  )
  $brush = [System.Drawing.SolidBrush]::new($bg)
  $format = New-Object System.Drawing.StringFormat
  $format.Alignment = [System.Drawing.StringAlignment]::Center
  $format.LineAlignment = [System.Drawing.StringAlignment]::Center
  $rect = [System.Drawing.RectangleF]::new(0, 0, [float]$Size, [float]$Size)
  $g.DrawString("CT", $font, $brush, $rect, $format)

  $path = Join-Path $outDir $FileName
  $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)

  $g.Dispose()
  $bmp.Dispose()
  $font.Dispose()
  $brush.Dispose()

  Write-Host "Wrote $path"
}

New-AppIcon -Size 192 -FileName "icon-192.png" -CircleRatio 0.68
New-AppIcon -Size 512 -FileName "icon-512.png" -CircleRatio 0.68
New-AppIcon -Size 512 -FileName "icon-maskable-512.png" -CircleRatio 0.54
New-AppIcon -Size 180 -FileName "apple-touch-icon.png" -CircleRatio 0.68
