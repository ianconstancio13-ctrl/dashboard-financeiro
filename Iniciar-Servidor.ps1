# =====================================================================
#  Iniciar-Servidor.ps1
#  Inicia o app em MODO SERVIDOR (Node + Express + SQLite) e abre o
#  navegador em http://localhost:3200/  (dados salvos no servidor).
#
#  Uso: duplo clique em Abrir-Financeiro.cmd (nesta mesma pasta).
#  Duplo clique neste .ps1 so abre o Bloco de Notas, e o PowerShell do
#  Windows bloqueia scripts digitados no terminal (politica Restricted).
#  Alternativa: clique direito > Executar com PowerShell.
# =====================================================================
param([int]$Port = 3200, [switch]$SemNavegador)

# Nome da janela (o atalho do inicio automatico abre o PowerShell direto, sem o .cmd que dava o nome)
try { $Host.UI.RawUI.WindowTitle = "Dashboard Financeiro - servidor" } catch {}

# Recarrega o PATH (caso o Node tenha sido instalado depois deste terminal)
$env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User")
$env:PORT = "$Port"
$url = "http://localhost:$Port/"

# Mostra o erro e espera o Enter, para a janela nao fechar antes de dar para ler
function Pausar([string]$msg) {
  Write-Host ""
  Write-Host $msg -ForegroundColor Red
  Read-Host "Pressione Enter para fechar"
}

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Pausar "Node.js nao encontrado no PATH. Instale em https://nodejs.org e rode de novo."
  exit 1
}

# Porta em uso: se for o proprio Financeiro, so abre o navegador
if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) {
  $jaRodando = $false
  try { $jaRodando = [bool](Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/health" -TimeoutSec 3).ok } catch {}
  if ($jaRodando) {
    Write-Host "O Financeiro ja esta rodando em $url" -ForegroundColor Green
    if (-not $SemNavegador) { Start-Process $url }
    exit 0
  }
  Pausar "A porta $Port esta ocupada por outro programa. Feche esse programa e tente de novo."
  exit 1
}

$serverDir = Join-Path $PSScriptRoot "server"
$serverJs  = Join-Path $serverDir "src\server.js"

if (-not (Test-Path (Join-Path $serverDir "node_modules"))) {
  Write-Host "Instalando dependencias (apenas na primeira vez)..." -ForegroundColor Yellow
  npm install --prefix $serverDir --no-fund --no-audit
}

Write-Host ""
Write-Host "  Iniciando Financeiro em $url" -ForegroundColor Green
Write-Host "  (feche esta janela para parar o servidor)"
Write-Host ""

# Abre o navegador assim que o servidor responder (em segundo plano)
if (-not $SemNavegador) {
  Start-Job -ScriptBlock {
    param($porta, $u)
    for ($i = 0; $i -lt 40; $i++) {
      try { if ((Invoke-RestMethod -Uri "http://127.0.0.1:$porta/api/health" -TimeoutSec 1).ok) { Start-Process $u; return } } catch {}
      Start-Sleep -Milliseconds 500
    }
  } -ArgumentList $Port, $url | Out-Null
}

# Roda o servidor (bloqueia ate fechar)
node $serverJs

# 0 = parou normal; -1073741510 = Ctrl+C
if ($LASTEXITCODE -ne 0 -and $LASTEXITCODE -ne -1073741510) {
  Pausar "O servidor parou com erro (codigo $LASTEXITCODE). A mensagem acima diz o motivo."
  exit $LASTEXITCODE
}
