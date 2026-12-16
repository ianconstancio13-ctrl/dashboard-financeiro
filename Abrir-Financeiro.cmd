@echo off
rem Abre o Financeiro: de duplo clique neste arquivo.
rem Roda o Iniciar-Servidor.ps1 liberando o PowerShell so para ele
rem (o Windows bloqueia scripts .ps1 por padrao). Nao muda nada no sistema.
title Dashboard Financeiro - servidor
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Iniciar-Servidor.ps1"
