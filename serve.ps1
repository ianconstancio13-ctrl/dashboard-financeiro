# =============================================================
#  serve.ps1 - Servidor estatico local (sem instalar nada)
#  Uso:  clique direito > Executar com PowerShell
#        ou:  powershell -ExecutionPolicy Bypass -File serve.ps1
#  Abre o app em http://localhost:4321/
# =============================================================
param([int]$Port = 4321, [switch]$NoBrowser)

$root = $PSScriptRoot
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")
try {
  $listener.Start()
} catch {
  Write-Host "Nao foi possivel iniciar na porta $Port. Tente: .\serve.ps1 -Port 5000" -ForegroundColor Red
  exit 1
}

Write-Host ""
Write-Host "  Financeiro Pessoal" -ForegroundColor Magenta
Write-Host "  Servindo: $root"
Write-Host "  URL:      http://localhost:$Port/" -ForegroundColor Green
Write-Host "  (feche esta janela para parar o servidor)"
Write-Host ""

if (-not $NoBrowser) { Start-Process "http://localhost:$Port/" }

$mime = @{
  ".html" = "text/html; charset=utf-8"; ".js" = "text/javascript; charset=utf-8";
  ".css"  = "text/css; charset=utf-8";  ".json" = "application/json; charset=utf-8";
  ".svg"  = "image/svg+xml"; ".png" = "image/png"; ".jpg" = "image/jpeg";
  ".ico"  = "image/x-icon"; ".woff2" = "font/woff2"; ".map" = "application/json"
}

while ($listener.IsListening) {
  try {
    $ctx = $listener.GetContext()
    $rel = [System.Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath)
    if ($rel -eq "/") { $rel = "/index.html" }
    $rel = $rel.TrimStart([char]47)
    $path = Join-Path $root $rel
    if (Test-Path $path -PathType Leaf) {
      $bytes = [System.IO.File]::ReadAllBytes($path)
      $ext = [System.IO.Path]::GetExtension($path).ToLower()
      if ($mime.ContainsKey($ext)) { $ctx.Response.ContentType = $mime[$ext] }
      $ctx.Response.Headers.Add("Cache-Control", "no-cache")
      $ctx.Response.ContentLength64 = $bytes.Length
      $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
    } else {
      $ctx.Response.StatusCode = 404
      $msg = [System.Text.Encoding]::UTF8.GetBytes("404")
      $ctx.Response.OutputStream.Write($msg, 0, $msg.Length)
    }
    $ctx.Response.OutputStream.Close()
  } catch {}
}
