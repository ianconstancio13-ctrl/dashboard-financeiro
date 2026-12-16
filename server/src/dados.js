/* =========================================================================
 * dados.js — Pasta local dos dados reais (base do app, cópia da Pluggy, .env)
 *
 * Fica FORA do OneDrive de propósito: Documentos e Área de Trabalho
 * sincronizam com a nuvem. Padrão: C:\Users\<voce>\dashboard-financeiro-dados.
 * Para usar outra pasta, defina a variável de ambiente FINANCEIRO_DADOS.
 * ========================================================================= */
import os from "node:os";
import path from "node:path";

export const DADOS_DIR = process.env.FINANCEIRO_DADOS || path.join(os.homedir(), "dashboard-financeiro-dados");
