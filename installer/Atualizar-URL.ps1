# =====================================================================
#  Atualizar-URL.ps1
#  Atualiza o endereco (URL) que o atalho da Area de Trabalho abre.
#  Use quando publicar o app (Vercel) ou mudar o endereco.
#
#  Uso:
#     powershell -ExecutionPolicy Bypass -File Atualizar-URL.ps1 -Url "https://seu-app.vercel.app"
# =====================================================================
param([Parameter(Mandatory = $true)][string]$Url)

$ErrorActionPreference = "Stop"

$docs = [Environment]::GetFolderPath("MyDocuments")
$base = Join-Path $docs "Dashboard Financeiro"
if (-not (Test-Path $base)) {
  Write-Host "Pasta nao encontrada. Rode primeiro o Instalar-Financeiro.ps1." -ForegroundColor Red
  exit 1
}

# atualiza config.json
$cfgPath = Join-Path $base "config.json"
$cfg = @{}
if (Test-Path $cfgPath) {
  try { $cfg = Get-Content $cfgPath -Raw | ConvertFrom-Json } catch {}
}
$obj = [ordered]@{
  url         = $Url
  appPath     = (Join-Path $base "app")
  backups     = (Join-Path $base "backups")
  modo        = "site publicado"
  installedAt = (Get-Date).ToString("yyyy-MM-dd HH:mm")
}
($obj | ConvertTo-Json) | Set-Content -Path $cfgPath -Encoding UTF8

# reescreve o atalho
$desktop = [Environment]::GetFolderPath("Desktop")
$shortcut = Join-Path $desktop "Dashboard Financeiro.url"
$lines = "[InternetShortcut]", "URL=$Url", "IconIndex=0"
Set-Content -Path $shortcut -Value $lines -Encoding ASCII

Write-Host "Atalho atualizado para: $Url" -ForegroundColor Green
