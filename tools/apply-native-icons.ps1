Add-Type -AssemblyName System.Drawing
$root = Split-Path -Parent $PSScriptRoot
foreach ($flavor in @("buyer", "restaurant", "rider")) {
  $project = Join-Path $root "mobile\apps\$flavor"
  $source = if ($flavor -eq "rider") { Join-Path $root "rider\icon-512.png" } else { Join-Path $root "app-icons\$flavor-512.png" }
  $icon = [System.Drawing.Image]::FromFile($source)
  try {
    function Save-JovickIcon([string]$target, [int]$width, [int]$height, [bool]$adaptive = $false) {
      $bitmap = [System.Drawing.Bitmap]::new($width, $height)
      $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
      $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      if ($adaptive) { $graphics.Clear([System.Drawing.Color]::Transparent) }
      else { $graphics.Clear([System.Drawing.ColorTranslator]::FromHtml("#51271f")) }
      $size = if ($adaptive) { [int]($width * 0.62) } else { [Math]::Min($width, $height) }
      $graphics.DrawImage($icon, [int](($width - $size) / 2), [int](($height - $size) / 2), $size, $size)
      $stream = [System.IO.MemoryStream]::new()
      $bitmap.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
      [System.IO.File]::WriteAllBytes($target, $stream.ToArray())
      $stream.Dispose(); $graphics.Dispose(); $bitmap.Dispose()
    }
    $ios = Join-Path $project "ios\App\App\Assets.xcassets"
    Save-JovickIcon (Join-Path $ios "AppIcon.appiconset\AppIcon-512@2x.png") 1024 1024
    $res = Join-Path $project "android\app\src\main\res"
    foreach ($folder in Get-ChildItem -LiteralPath $res -Directory -Filter "mipmap-*") {
      foreach ($file in Get-ChildItem -LiteralPath $folder.FullName -File -Filter "*.png") {
        $old = [System.Drawing.Image]::FromFile($file.FullName)
        $width = $old.Width; $height = $old.Height; $old.Dispose()
        Save-JovickIcon $file.FullName $width $height ($file.Name -like "*foreground*")
      }
    }
    foreach ($file in Get-ChildItem -LiteralPath $res -Recurse -File -Filter "splash.png") {
      $old = [System.Drawing.Image]::FromFile($file.FullName)
      $width = $old.Width; $height = $old.Height; $old.Dispose()
      Save-JovickIcon $file.FullName $width $height $true
    }
    [System.IO.File]::WriteAllText((Join-Path $res "values\ic_launcher_background.xml"),
      '<?xml version="1.0" encoding="utf-8"?><resources><color name="ic_launcher_background">#51271f</color></resources>')
    foreach ($file in Get-ChildItem -LiteralPath (Join-Path $ios "Splash.imageset") -File -Filter "*.png") {
      $old = [System.Drawing.Image]::FromFile($file.FullName)
      $width = $old.Width; $height = $old.Height; $old.Dispose()
      Save-JovickIcon $file.FullName $width $height $true
    }
  } finally { $icon.Dispose() }
}
