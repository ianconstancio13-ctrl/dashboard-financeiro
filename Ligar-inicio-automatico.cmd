@echo off
rem Liga o inicio do servidor do Financeiro junto com o Windows: de duplo clique neste arquivo.
rem Cria um atalho na pasta Inicializar do seu usuario (veja o Inicio-Automatico.ps1). Para desfazer,
rem use o Desligar-inicio-automatico.cmd.
title Dashboard Financeiro - inicio automatico
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Inicio-Automatico.ps1"
