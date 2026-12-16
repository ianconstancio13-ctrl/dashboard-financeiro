==========================================================
  DASHBOARD FINANCEIRO  |  Instalador Windows (modo offline)
==========================================================

COMO INSTALAR
-------------
1. Clique com o botao DIREITO em "Instalar-Financeiro.ps1"
2. Escolha "Executar com PowerShell"
3. Pronto! Sera criado:
   - A pasta:  Documentos\Dashboard Financeiro  (com app e backups)
   - O atalho: "Dashboard Financeiro" na Area de Trabalho

Para abrir o app: clique 2x no atalho da Area de Trabalho.
Ele abre no seu navegador padrao.

(Se aparecer um aviso de seguranca do Windows sobre executar
 scripts, e normal por ser um .ps1 local. Voce pode tambem
 rodar pelo PowerShell:
   powershell -ExecutionPolicy Bypass -File Instalar-Financeiro.ps1 )

APONTAR PARA UM SITE PUBLICADO (VERCEL)
---------------------------------------
Se voce publicou so o frontend (sem dados) em um site, rode:

   powershell -ExecutionPolicy Bypass -File Atualizar-URL.ps1 -Url "https://seu-app.vercel.app"

Isso atualiza o atalho para abrir o site. Pode rodar de novo
sempre que a URL mudar.

ONDE FICAM OS DADOS
-------------------
Os dados ficam no proprio navegador. Faca backups pela tela
"Configuracoes > Baixar backup (.json)" e guarde em:
   Documentos\Dashboard Financeiro\backups
==========================================================
