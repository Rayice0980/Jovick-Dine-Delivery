Add-Type -AssemblyName System.Drawing
$root = Split-Path -Parent $PSScriptRoot
$directory = Join-Path $root "app-icons"
[System.IO.Directory]::CreateDirectory($directory) | Out-Null
foreach ($kind in @("buyer", "restaurant")) {
  foreach ($size in @(192, 512)) {
    $bitmap = [System.Drawing.Bitmap]::new($size, $size)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $graphics.ScaleTransform($size / 192.0, $size / 192.0)
    $graphics.Clear([System.Drawing.ColorTranslator]::FromHtml("#51271f"))
    $pen = [System.Drawing.Pen]::new([System.Drawing.ColorTranslator]::FromHtml("#f2c98f"), 8)
    $pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
    if ($kind -eq "buyer") {
      $graphics.DrawEllipse($pen, 45, 45, 102, 102)
      $graphics.DrawEllipse($pen, 64, 64, 64, 64)
    } else {
      $graphics.DrawLine($pen, 43, 82, 96, 44)
      $graphics.DrawLine($pen, 96, 44, 149, 82)
      $graphics.DrawRectangle($pen, 53, 85, 86, 61)
      $graphics.DrawRectangle($pen, 85, 111, 22, 35)
    }
    $bitmap.Save((Join-Path $directory "$kind-$size.png"), [System.Drawing.Imaging.ImageFormat]::Png)
    $pen.Dispose(); $graphics.Dispose(); $bitmap.Dispose()
  }
}
