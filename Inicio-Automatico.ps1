# =====================================================================
#  Inicio-Automatico.ps1
#  Liga ou desliga o inicio do servidor do Financeiro junto com o Windows.
#
#  Ligar:    duplo clique em  Ligar-inicio-automatico.cmd
#  Desligar: duplo clique em  Desligar-inicio-automatico.cmd
#
#  O que faz: cria (ou apaga) UM atalho na pasta "Inicializar" do seu
#  usuario do Windows. Ao entrar no Windows, o atalho abre o servidor numa
#  janela minimizada, sem abrir o navegador. Nao mexe em mais nada do
#  sistema e nao precisa de administrador. Para parar o servidor, feche a
#  janela "Dashboard Financeiro - servidor" na barra de tarefas, como hoje.
# =====================================================================
param([switch]$Desligar)

$pastaInicializar = [Environment]::GetFolderPath("Startup")
$atalho = Join-Path $pastaInicializar "Dashboard Financeiro (servidor).lnk"
$script = Join-Path $PSScriptRoot "Iniciar-Servidor.ps1"

if ($Desligar) {
  if (Test-Path $atalho) {
    Remove-Item $atalho -Confirm:$false
    Write-Host "Inicio automatico DESLIGADO: o atalho foi apagado." -ForegroundColor Yellow
  } else {
    Write-Host "O inicio automatico ja estava desligado." -ForegroundColor Yellow
  }
} else {
  if (-not (Test-Path $script)) {
    Write-Host "Nao achei o Iniciar-Servidor.ps1 nesta pasta." -ForegroundColor Red
  } else {
    $shell = New-Object -ComObject WScript.Shell
    $lnk = $shell.CreateShortcut($atalho)
    $lnk.TargetPath = (Get-Command powershell.exe).Source
    $lnk.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$script`" -SemNavegador"
    $lnk.WorkingDirectory = $PSScriptRoot
    $lnk.WindowStyle = 7   # minimizada
    $lnk.Description = "Servidor do Financeiro (sincroniza o Open Finance e atende o celular)"
    $lnk.Save()
    Write-Host "Inicio automatico LIGADO." -ForegroundColor Green
    Write-Host "A partir do proximo login no Windows, o servidor abre sozinho, minimizado."
    Write-Host "Atalho criado em: $atalho"
    Write-Host "Para o servidor rodar agora, use o Abrir-Financeiro.cmd."
    Write-Host "Se voce mudar a pasta do Financeiro de lugar, rode este arquivo de novo."
  }
}
Write-Host ""
Read-Host "Pressione Enter para fechar"
