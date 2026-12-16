# ===========================================================================
# porto/ocr.ps1 — Lê o texto de uma imagem com o OCR do próprio Windows
# (Windows.Media.Ocr, idioma pt-BR). Nada sai do computador.
# Uso: powershell -NoProfile -ExecutionPolicy Bypass -File ocr.ps1 -Arquivo <imagem>
# Saída (stdout, JSON UTF-8): { largura, altura, linhas: [{ texto, x, y, w, h }] }
# em pixels da imagem original. Print muito alto (rolagem) é lido em faixas.
# ===========================================================================
param([Parameter(Mandatory = $true)][string]$Arquivo)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
  })[0]
function Esperar($operacao, [Type]$tipo) {
  $tarefa = $asTask.MakeGenericMethod($tipo).Invoke($null, @($operacao))
  $null = $tarefa.Wait(-1)
  $tarefa.Result
}
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Foundation, ContentType = WindowsRuntime]

$arq = Esperar ([Windows.Storage.StorageFile]::GetFileFromPathAsync($Arquivo)) ([Windows.Storage.StorageFile])
$fluxo = Esperar ($arq.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
try {
  $dec = Esperar ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($fluxo)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $W = [int]$dec.OrientedPixelWidth; $H = [int]$dec.OrientedPixelHeight
  $motor = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage([Windows.Globalization.Language]::new('pt-BR'))
  if ($null -eq $motor) { throw 'OCR do Windows sem o idioma pt-BR' }
  $max = [int][Windows.Media.Ocr.OcrEngine]::MaxImageDimension

  # escala só pela largura; a altura vira faixas com sobreposição (o print de rolagem é alto)
  $escala = [Math]::Min(1.0, $max / $W)
  $altFaixa = [int][Math]::Floor($max / $escala)
  $sobra = [int][Math]::Min(300, [Math]::Floor($altFaixa / 4))
  $linhas = New-Object System.Collections.ArrayList
  $y0 = 0
  while ($true) {
    $alt = [Math]::Min($altFaixa, $H - $y0)
    $t = New-Object Windows.Graphics.Imaging.BitmapTransform
    $t.ScaledWidth = [uint32][Math]::Max(1, [Math]::Floor($W * $escala))
    $t.ScaledHeight = [uint32][Math]::Max(1, [Math]::Floor($H * $escala))
    $b = New-Object Windows.Graphics.Imaging.BitmapBounds
    $b.X = 0; $b.Y = [uint32][Math]::Floor($y0 * $escala); $b.Width = $t.ScaledWidth
    $b.Height = [uint32][Math]::Max(1, [Math]::Min([Math]::Floor($alt * $escala), $t.ScaledHeight - $b.Y))
    $t.Bounds = $b
    $bmp = Esperar ($dec.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8, [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied, $t,
        [Windows.Graphics.Imaging.ExifOrientationMode]::RespectExifOrientation, [Windows.Graphics.Imaging.ColorManagementMode]::DoNotColorManage)) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $res = Esperar ($motor.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
    foreach ($l in $res.Lines) {
      $rs = @($l.Words | ForEach-Object { $_.BoundingRect })
      $x1 = ($rs | ForEach-Object { $_.X } | Measure-Object -Minimum).Minimum
      $y1 = ($rs | ForEach-Object { $_.Y } | Measure-Object -Minimum).Minimum
      $x2 = ($rs | ForEach-Object { $_.X + $_.Width } | Measure-Object -Maximum).Maximum
      $y2 = ($rs | ForEach-Object { $_.Y + $_.Height } | Measure-Object -Maximum).Maximum
      $null = $linhas.Add([ordered]@{
        texto = $l.Text
        x = [int][Math]::Round($x1 / $escala); y = [int][Math]::Round($y1 / $escala + $y0)
        w = [int][Math]::Round(($x2 - $x1) / $escala); h = [int][Math]::Round(($y2 - $y1) / $escala)
      })
    }
    $bmp.Dispose()
    if ($y0 + $alt -ge $H) { break }
    $y0 = $y0 + $altFaixa - $sobra
  }
  [ordered]@{ largura = $W; altura = $H; linhas = $linhas } | ConvertTo-Json -Depth 4 -Compress
} finally {
  $fluxo.Dispose()
}
