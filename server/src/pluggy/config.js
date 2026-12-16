/* =========================================================================
 * pluggy/config.js — Credenciais da Pluggy e regras de envio
 *
 * O .env fica na pasta de dados, FORA do OneDrive (ver ../dados.js): ele tem
 * o Client Secret, que dá acesso total aos dados pela API.
 *
 * SEGURANÇA: este módulo lê o .env, mas nunca imprime nem registra valores.
 * ========================================================================= */
import path from "node:path";
import fs from "node:fs";
import { DADOS_DIR } from "../dados.js";

export { DADOS_DIR };
export const URL_OFICIAL = "https://api.pluggy.ai";
export const ENV_PATH = path.join(DADOS_DIR, ".env");

// Lê nas codificações que o Windows costuma gravar: UTF-8 com ou sem BOM
// (Bloco de Notas), UTF-16 (redirecionamento do PowerShell) e ANSI.
export function lerTexto(caminho) {
  const bruto = fs.readFileSync(caminho);
  if (bruto[0] === 0xff && bruto[1] === 0xfe) return new TextDecoder("utf-16le").decode(bruto);
  if (bruto[0] === 0xfe && bruto[1] === 0xff) return new TextDecoder("utf-16be").decode(bruto);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bruto); // já descarta o BOM
  } catch {
    return new TextDecoder("windows-1252").decode(bruto);
  }
}

// Lê um .env simples (CHAVE=valor) num Map, sem mexer em process.env.
// Chave repetida no arquivo: vale a última. null se o arquivo não existe.
export function lerArquivoEnv(caminho = ENV_PATH) {
  if (!fs.existsSync(caminho) || !fs.statSync(caminho).isFile()) return null;
  const valores = new Map();
  for (let linha of lerTexto(caminho).split(/\r\n|\r|\n/)) {
    linha = linha.trim();
    if (!linha || linha.startsWith("#") || !linha.includes("=")) continue;
    const i = linha.indexOf("=");
    let chave = linha.slice(0, i).trim();
    let valor = linha.slice(i + 1).trim();
    if (chave.startsWith("export ")) chave = chave.slice("export ".length).trim();
    if (valor.length >= 2 && valor[0] === valor[valor.length - 1] && (valor[0] === '"' || valor[0] === "'")) {
      valor = valor.slice(1, -1);
    }
    if (chave) valores.set(chave, valor);
  }
  return valores;
}

// As credenciais só podem ir para a Pluggy ou para um servidor de teste local.
export function urlPermitida(baseUrl) {
  if (baseUrl === URL_OFICIAL) return true;
  try {
    const host = new URL(baseUrl).hostname;
    return host === "127.0.0.1" || host === "localhost";
  } catch {
    return false;
  }
}

// Relê o .env a cada chamada (o servidor fica aberto: mudança no arquivo vale
// sem reiniciar). Variável de ambiente definida tem prioridade sobre o arquivo.
export function lerCredenciais() {
  const arquivo = lerArquivoEnv();
  const valor = (k) => String((process.env[k] !== undefined ? process.env[k] : arquivo && arquivo.get(k)) || "").trim();
  return {
    achouEnv: Boolean(arquivo),
    clientId: valor("PLUGGY_CLIENT_ID"),
    clientSecret: valor("PLUGGY_CLIENT_SECRET"),
    itemIds: valor("PLUGGY_ITEM_IDS").split(",").map((s) => s.trim()).filter(Boolean),
  };
}
