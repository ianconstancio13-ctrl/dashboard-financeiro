/* =========================================================================
 * pluggy/servico.js — A Pluggy dentro do servidor do app
 *
 * - Sincroniza a cópia local quando o servidor sobe e a cada 6 horas enquanto
 *   ele estiver aberto. A Pluggy atualiza 1x por dia; rodadas sem novidade
 *   não baixam nada ("sem novidade"). Sem .env completo, fica desligado.
 * - Monta o pacote que o app aplica sozinho ao abrir.
 * Uma conexão só com o pluggy.db; uma sincronização por vez.
 * ========================================================================= */
import fs from "node:fs";
import { URL_OFICIAL, lerCredenciais } from "./config.js";
import { abrir, PLUGGY_DB } from "./store.js";
import { sincronizar } from "./sync.js";
import { montarPacote } from "./pacote.js";

const SEIS_HORAS = 6 * 60 * 60 * 1000;
let db = null;
let emAndamento = null;

const base = () => db || (db = abrir());

export function pacote() {
  if (!db && !fs.existsSync(PLUGGY_DB)) return { disponivel: false };
  return montarPacote(base());
}

// Situação de cada banco e da última sincronização (só datas, status e contagens)
export function status() {
  if (!db && !fs.existsSync(PLUGGY_DB)) return { disponivel: false, sincronizando: Boolean(emAndamento) };
  const d = base();
  const ultima = d.prepare("SELECT inicio, fim, ok, resumo FROM execucoes WHERE fim IS NOT NULL ORDER BY id DESC LIMIT 1").get();
  const itens = d.prepare("SELECT banco, status, execution_status, last_updated_at, consent_expires_at, erro, lido_em FROM itens ORDER BY banco").all();
  return {
    disponivel: true,
    sincronizando: Boolean(emAndamento),
    itens: itens.map((i) => ({ banco: i.banco, status: i.status, executionStatus: i.execution_status, lastUpdatedAt: i.last_updated_at, consentExpiresAt: i.consent_expires_at, erro: i.erro, lidoEm: i.lido_em })),
    ultima: ultima ? { inicio: ultima.inicio, fim: ultima.fim, ok: Boolean(ultima.ok), resumo: JSON.parse(ultima.resumo || "{}") } : null,
  };
}

export function sincronizarAgora({ forcar = false } = {}) {
  if (emAndamento) return emAndamento;
  const cred = lerCredenciais();
  if (!cred.clientId || !cred.clientSecret || !cred.itemIds.length) {
    return Promise.resolve({ ok: false, erro: "o .env da Pluggy esta incompleto", itens: [] });
  }
  emAndamento = sincronizar(base(), { baseUrl: process.env.PLUGGY_BASE_URL || URL_OFICIAL, ...cred, forcar })
    .catch((erro) => ({ ok: false, erro: (erro && erro.message) || String(erro), itens: [] }))
    .finally(() => { emAndamento = null; });
  return emAndamento;
}

function linhaDeLog(r) {
  if (r.erro && !r.itens.length) return `[pluggy] ${r.erro}`;
  return "[pluggy] " + r.itens.map((i) => `${i.banco || i.item}: ${i.situacao}`).join(" | ");
}

export function iniciarAutomatico({ intervaloMs = SEIS_HORAS, log = console.log } = {}) {
  const cred = lerCredenciais();
  if (!cred.clientId || !cred.clientSecret || !cred.itemIds.length) {
    log("[pluggy] .env incompleto: sincronizacao automatica desligada");
    return;
  }
  const rodar = () => sincronizarAgora().then((r) => log(linhaDeLog(r)));
  rodar();
  const timer = setInterval(rodar, intervaloMs);
  timer.unref();
}
