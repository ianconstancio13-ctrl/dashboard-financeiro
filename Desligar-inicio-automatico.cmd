@echo off
rem Desliga o inicio do servidor do Financeiro junto com o Windows: de duplo clique neste arquivo.
rem Apaga o atalho da pasta Inicializar do seu usuario (veja o Inicio-Automatico.ps1).
title Dashboard Financeiro - inicio automatico
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Inicio-Automatico.ps1" -Desligar
