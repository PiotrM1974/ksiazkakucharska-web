#requires -Version 7.3
param([Parameter(Mandatory)][string]$Source)
$ErrorActionPreference='Stop'
$root=(Resolve-Path "$PSScriptRoot/../docs/assets").Path
$src=(Resolve-Path "$Source/assets").Path
if ($root -eq $src) {throw 'Wybierz katalog źródłowy web-preview.'}
$files=foreach ($dir in 'recipes','steps') {
    New-Item -ItemType Directory -Force "$root/$dir" | Out-Null
    Get-ChildItem -LiteralPath "$src/$dir" -File | Where-Object Extension -match '^\.(jpg|jpeg|png|webp)$'
}
$files | ForEach-Object -Parallel {
  $ErrorActionPreference='Stop'
  Add-Type -AssemblyName System.Drawing
  $header=[IO.File]::OpenRead($_.FullName)
  try {$signature=$header.ReadByte()} finally {$header.Dispose()}
  $name=$_.Name
  if ($signature -eq 82 -and $_.Extension -ne '.webp') { $name=$_.BaseName+'.webp' }
  if ($signature -eq 255 -and $_.Extension -eq '.webp') { $name=$_.BaseName+'.jpg' }
  $dest=Join-Path $using:root ($_.Directory.Name+'/'+$name)
  if ((Test-Path -LiteralPath $dest) -and (Get-Item -LiteralPath $dest).LastWriteTimeUtc -ge $_.LastWriteTimeUtc){return}
  if($signature -ne 255 -or $_.Length -lt 60000) {
    Copy-Item -LiteralPath $_.FullName -Destination $dest -Force
    return
  }
  $image=[Drawing.Image]::FromFile($_.FullName)
  try {
    $scale=[Math]::Min(1.0,1080.0/[Math]::Max($image.Width,$image.Height))
    $bitmap=[Drawing.Bitmap]::new([int]($scale*$image.Width),[int]($scale*$image.Height))
    $graphics=[Drawing.Graphics]::FromImage($bitmap)
    $stream=[IO.MemoryStream]::new()
    $opts=[Drawing.Imaging.EncoderParameters]::new(1)
    try {
      $graphics.InterpolationMode=[Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $graphics.DrawImage($image,0,0,$bitmap.Width,$bitmap.Height)
      $codec=[Drawing.Imaging.ImageCodecInfo]::GetImageEncoders()|Where-Object MimeType -eq 'image/jpeg'
      $opts.Param[0]=[Drawing.Imaging.EncoderParameter]::new([Drawing.Imaging.Encoder]::Quality,[long]79)
      $bitmap.Save($stream,$codec,$opts)
      if($stream.Length -lt $_.Length){[IO.File]::WriteAllBytes($dest,$stream.ToArray())}
      else {Copy-Item -LiteralPath $_.FullName -Destination $dest -Force}
    } finally { $opts.Dispose(); $stream.Dispose(); $graphics.Dispose(); $bitmap.Dispose() }
  } finally { $image.Dispose() }
} -ThrottleLimit 5
Get-ChildItem $root -File -Recurse|Measure-Object -Property Length -Sum|Select-Object Count,Sum
