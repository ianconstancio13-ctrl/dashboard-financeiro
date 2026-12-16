/* =========================================================================
 * ia/ollama.js — Assistente com IA local (Ollama rodando neste PC)
 * O servidor só repassa a conversa para o Ollama em 127.0.0.1: nada sai do computador.
 * Quem calcula os números é o app (as "ferramentas" rodam no navegador, com o finance.js);
 * o modelo escolhe qual ferramenta pedir e escreve a resposta.
 * OLLAMA_MODELO troca o modelo (padrão qwen3.5:4b). OLLAMA_URL só vale se for deste PC.
 * ========================================================================= */

const PADRAO_URL = "http://127.0.0.1:11434";
export const MODELO = (process.env.OLLAMA_MODELO || "qwen3.5:4b").trim();

function urlLocal(valor) {
  try {
    const u = new URL(valor);
    if (["127.0.0.1", "localhost", "[::1]"].includes(u.hostname)) return u.origin;
  } catch {}
  return PADRAO_URL;
}
export const OLLAMA_URL = urlLocal(process.env.OLLAMA_URL || PADRAO_URL);

const PAPEIS = new Set(["system", "user", "assistant", "tool"]);
const MAX_MSGS = 40;
const MAX_TEXTO = 24000;

// Só passa adiante o formato que o Ollama espera (sem campos extras vindos do navegador)
export function limparMensagens(lista) {
  if (!Array.isArray(lista) || !lista.length) throw new Error("conversa vazia");
  return lista.slice(-MAX_MSGS).map((m) => {
    if (!m || !PAPEIS.has(m.role)) throw new Error("mensagem inválida");
    const out = { role: m.role, content: String(m.content == null ? "" : m.content).slice(0, MAX_TEXTO) };
    if (m.role === "tool" && m.tool_name) out.tool_name = String(m.tool_name).slice(0, 64);
    if (m.role === "assistant" && Array.isArray(m.tool_calls) && m.tool_calls.length) {
      out.tool_calls = m.tool_calls.slice(0, 8).map((c) => ({
        function: { name: String((c.function && c.function.name) || "").slice(0, 64), arguments: (c.function && typeof c.function.arguments === "object" && c.function.arguments) || {} },
      }));
    }
    return out;
  });
}

export function limparFerramentas(lista) {
  if (!Array.isArray(lista)) return undefined;
  const out = lista.slice(0, 24).filter((t) => t && t.type === "function" && t.function && t.function.name);
  return out.length ? out : undefined;
}

// Corpo do POST /api/chat do Ollama. aquecer = só carrega o modelo na memória (conversa vazia).
// O qwen3.5 só reaproveita o que já processou quando a conversa nova CONTINUA a anterior
// (não "volta" até um começo em comum), então não adianta pré-processar as instruções.
export function montarPedido({ messages, tools, aquecer }) {
  if (aquecer) return { model: MODELO, messages: [], stream: false, keep_alive: "15m" };
  return {
    model: MODELO,
    messages: limparMensagens(messages),
    tools: limparFerramentas(tools),
    stream: true,
    think: false, // respostas diretas: neste PC, "pensar" antes de responder custa minutos
    keep_alive: "15m",
    options: { num_ctx: 8192, temperature: 0.2 },
  };
}

async function pegar(caminho, ms) {
  const r = await fetch(OLLAMA_URL + caminho, { signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}

const mesmoModelo = (nome) => nome === MODELO || nome === MODELO + ":latest";

export async function status() {
  try {
    const [v, tags, ps] = await Promise.all([pegar("/api/version", 2500), pegar("/api/tags", 2500), pegar("/api/ps", 2500).catch(() => ({ models: [] }))]);
    return {
      ok: true,
      versao: v.version,
      modelo: MODELO,
      instalado: (tags.models || []).some((m) => mesmoModelo(m.name)),
      carregado: (ps.models || []).some((m) => mesmoModelo(m.name)),
    };
  } catch {
    return { ok: false, modelo: MODELO, erro: "O Ollama não está rodando neste PC. Abra o Ollama (menu Iniciar) e tente de novo." };
  }
}

// Mensagem do Ollama -> texto para o usuário
export function erroAmigavel(status, texto) {
  let msg = texto || "";
  try { msg = JSON.parse(texto).error || msg; } catch {}
  if (status === 404 || /not found/i.test(msg)) return `O modelo ${MODELO} não está instalado. No terminal: ollama pull ${MODELO}`;
  if (/memory|memória/i.test(msg)) return "Faltou memória para carregar o modelo. Feche alguns programas e tente de novo.";
  return "O Ollama recusou o pedido: " + String(msg).slice(0, 200);
}

/* Repassa a conversa e devolve a resposta do Ollama ao navegador em pedaços (NDJSON),
 * para o texto aparecer enquanto o modelo escreve. Se o usuário fechar a tela, para o modelo. */
export async function conversar(req, res) {
  let corpo;
  try {
    corpo = montarPedido(req.body || {});
  } catch (e) {
    return res.status(400).json({ error: e.message });
  }
  const ctrl = new AbortController();
  res.on("close", () => { if (!res.writableFinished) ctrl.abort(); });
  let r;
  try {
    r = await fetch(OLLAMA_URL + "/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo), signal: ctrl.signal });
  } catch {
    if (ctrl.signal.aborted) return;
    return res.status(503).json({ error: "O Ollama não está rodando neste PC. Abra o Ollama (menu Iniciar) e tente de novo." });
  }
  if (!r.ok) return res.status(502).json({ error: erroAmigavel(r.status, await r.text().catch(() => "")) });
  if (!corpo.stream) return res.json(await r.json());
  res.set({ "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" });
  res.flushHeaders();
  try {
    for await (const pedaco of r.body) res.write(pedaco);
  } catch {
    // O usuário parou a resposta ou fechou a tela
  }
  res.end();
}
