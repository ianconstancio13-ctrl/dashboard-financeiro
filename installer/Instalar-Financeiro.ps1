# =====================================================================
#  Instalar-Financeiro.ps1
#  Instalador do Dashboard Financeiro para Windows (modo offline).
#
#  O que faz:
#   1. Cria a pasta  Documentos\Dashboard Financeiro  (com subpastas app e backups)
#   2. Copia o aplicativo para Documentos\Dashboard Financeiro\app
#   3. Salva as configuracoes em Documentos\Dashboard Financeiro\config.json
#   4. Cria um atalho na Area de Trabalho que abre o app no navegador padrao
#
#  Uso (clique direito > Executar com PowerShell), ou:
#     powershell -ExecutionPolicy Bypass -File Instalar-Financeiro.ps1
#
#  Para apontar para um app publicado (ex.: Vercel):
#     powershell -ExecutionPolicy Bypass -File Instalar-Financeiro.ps1 -Url "https://seu-app.vercel.app"
# =====================================================================
param([string]$Url = "")

$ErrorActionPreference = "Stop"

Write-Host ""
Write-Host "  Instalando o Dashboard Financeiro" -ForegroundColor Magenta
Write-Host "  ============================================="

# --- Origem (pasta do app = pasta-pai do instalador) ---
$appSource = Split-Path $PSScriptRoot -Parent

# --- Destino em Documentos\Dashboard Financeiro ---
$docs   = [Environment]::GetFolderPath("MyDocuments")
$base   = Join-Path $docs "Dashboard Financeiro"
$appDir = Join-Path $base "app"
$bkpDir = Join-Path $base "backups"

New-Item -ItemType Directory -Force -Path $base, $appDir, $bkpDir | Out-Null
Write-Host "  [1/4] Pasta criada: $base" -ForegroundColor Green

# --- Copia o app ---
Copy-Item (Join-Path $appSource "index.html") $appDir -Force
Copy-Item (Join-Path $appSource "assets") $appDir -Recurse -Force
if (Test-Path (Join-Path $appSource "serve.ps1")) {
  Copy-Item (Join-Path $appSource "serve.ps1") $appDir -Force
}
Write-Host "  [2/4] Aplicativo copiado para: $appDir" -ForegroundColor Green

# --- Define a URL do atalho ---
if ([string]::IsNullOrWhiteSpace($Url)) {
  $indexPath = Join-Path $appDir "index.html"
  $Url = "file:///" + ($indexPath -replace "\\", "/")
  $modo = "arquivo local"
} else {
  $modo = "site publicado"
}

# --- Salva config.json ---
$config = [ordered]@{
  url         = $Url
  appPath     = $appDir
  backups     = $bkpDir
  modo        = $modo
  installedAt = (Get-Date).ToString("yyyy-MM-dd HH:mm")
} | ConvertTo-Json
Set-Content -Path (Join-Path $base "config.json") -Value $config -Encoding UTF8
Write-Host "  [3/4] Configuracoes salvas em config.json ($modo)" -ForegroundColor Green

# --- Cria atalho .url na Area de Trabalho (abre no navegador padrao) ---
$desktop = [Environment]::GetFolderPath("Desktop")
$shortcut = Join-Path $desktop "Dashboard Financeiro.url"
$lines = "[InternetShortcut]", "URL=$Url", "IconIndex=0"
Set-Content -Path $shortcut -Value $lines -Encoding ASCII
Write-Host "  [4/4] Atalho criado na Area de Trabalho" -ForegroundColor Green

Write-Host ""
Write-Host "  Instalacao concluida!" -ForegroundColor Magenta
Write-Host "  - Clique 2x em 'Dashboard Financeiro' na Area de Trabalho."
Write-Host "  - Backups recomendados em: $bkpDir"
if ($modo -eq "arquivo local") {
  Write-Host ""
  Write-Host "  Dica: para guardar os dados em um banco (SQLite) com backup, use o Abrir-Financeiro.cmd" -ForegroundColor Yellow
  Write-Host "        na pasta do projeto (precisa do Node.js)." -ForegroundColor Yellow
}
Write-Host ""
