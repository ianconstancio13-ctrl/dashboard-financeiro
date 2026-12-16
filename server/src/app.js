/* =========================================================================
 * app.js — Aplicação Express: API REST + serve o frontend (mesma origem)
 * ========================================================================= */
import express from "express";
import { fileURLToPath } from "node:url";
import os from "node:os";
import path from "node:path";
import { repo, DB_PATH } from "./db.js";
import * as pluggy from "./pluggy/servico.js";
import { lerPdfFaturaPorto } from "./porto/fatura-pdf.js";
import { lerImagemPrintPorto } from "./porto/print-ocr.js";
import * as ia from "./ia/ollama.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, "..", "..");
const INDEX = path.join(APP_ROOT, "index.html");

// Só este computador (127.0.0.1): a busca na Pluggy usa as credenciais do .env
const isLoopback = (req) => ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes((req.socket && req.socket.remoteAddress) || "");

const userId = (req) => String(req.get("x-user-id") || req.query.user || "default").slice(0, 64);

/* ---------------- Quem pode chamar a API ----------------
 * O servidor atende a rede de casa (o celular no Wi-Fi), mas a API só responde:
 * - pelo Host deste PC (localhost/nome do PC) ou por um IP de rede privada —
 *   barra "DNS rebinding" (um domínio de fora apontado para este PC);
 * - à própria página (mesma origem), ao localhost nas portas do app (3200 e
 *   4321 do serve.ps1) e às origens de FINANCEIRO_ORIGENS (separadas por
 *   vírgula, ex.: um front publicado). Outros sites e "null" (file://, iframes
 *   isolados) recebem 403, inclusive em POST/PUT/DELETE (CSRF). */
const NOME_PC = os.hostname().toLowerCase();
const PORTAS_LOCAIS = new Set([String(process.env.PORT || 3200), "4321"]);
const ORIGENS_EXTRAS = new Set((process.env.FINANCEIRO_ORIGENS || "").split(",").map((s) => s.trim().replace(/\/+$/, "")).filter(Boolean));

function hostPermitido(host) {
  if (!host) return true; // cliente fora do navegador
  let nome;
  try { nome = new URL("http://" + host).hostname.toLowerCase(); } catch { return false; }
  if (nome === "localhost" || nome === "127.0.0.1" || nome === "[::1]") return true;
  if (nome === NOME_PC || nome === NOME_PC + ".local") return true;
  return /^(10\.\d+|192\.168|172\.(1[6-9]|2\d|3[01]))\.\d+\.\d+$/.test(nome);
}

function origemPermitida(req) {
  const origin = req.get("origin");
  if (!origin) return true; // GET da própria página, ou script local
  if (ORIGENS_EXTRAS.has(origin)) return true;
  let u;
  try { u = new URL(origin); } catch { return false; } // inclui "null"
  if (u.host === String(req.get("host") || "").toLowerCase()) return true; // a própria página (PC ou celular)
  return (u.hostname === "localhost" || u.hostname === "127.0.0.1") && PORTAS_LOCAIS.has(u.port);
}

export function createApp() {
  const app = express();
  app.use("/api", (req, res, next) => {
    if (!hostPermitido(req.get("host")) || !origemPermitida(req)) {
      return res.status(403).json({ error: "acesso não permitido" });
    }
    const origin = req.get("origin");
    if (origin) {
      res.set({
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "GET, PUT, POST, DELETE",
        "Access-Control-Allow-Headers": "Content-Type, x-user-id",
        Vary: "Origin",
      });
    }
    if (req.method === "OPTIONS") return res.sendStatus(204);
    next();
  });
  app.use(express.json({ limit: "5mb" }));

  /* ---------------- API ---------------- */
  app.get("/api/health", (req, res) => {
    res.json({ ok: true, time: new Date().toISOString(), db: path.basename(DB_PATH) });
  });

  app.get("/api/state", (req, res) => {
    res.json(repo.getState(userId(req)));
  });

  app.put("/api/state", (req, res) => {
    const data = req.body && req.body.state ? req.body.state : req.body;
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      return res.status(400).json({ error: "estado inválido" });
    }
    // baseUpdatedAt = versão que o aparelho carregou; sem ele (scripts antigos), grava direto
    const base = req.body && req.body.state && "baseUpdatedAt" in req.body ? req.body.baseUpdatedAt : undefined;
    const r = repo.saveState(userId(req), data, base);
    if (r.conflict) return res.status(409).json({ error: "os dados mudaram em outro aparelho", updatedAt: r.updatedAt });
    res.json({ ok: true, ...r });
  });

  app.delete("/api/state", (req, res) => {
    repo.deleteState(userId(req));
    res.json({ ok: true });
  });

  app.get("/api/backups", (req, res) => {
    res.json(repo.listBackups(userId(req)));
  });

  app.get("/api/backups/:id", (req, res) => {
    const b = repo.getBackup(userId(req), Number(req.params.id));
    if (!b) return res.status(404).json({ error: "backup não encontrado" });
    res.json(b);
  });

  /* ---------------- Open Finance (Pluggy) ---------------- */
  // Pacote que o app aplica sozinho ao abrir (também pelo celular na rede de casa)
  app.get("/api/pluggy/pacote", (req, res) => {
    try {
      res.json(pluggy.pacote());
    } catch (e) {
      console.error("[pluggy] falha ao montar o pacote:", e.message);
      res.status(500).json({ error: "falha ao montar os dados da Pluggy" });
    }
  });

  app.get("/api/pluggy/status", (req, res) => {
    try {
      res.json(pluggy.status());
    } catch (e) {
      console.error("[pluggy] falha ao ler o status:", e.message);
      res.status(500).json({ error: "falha ao ler o status da Pluggy" });
    }
  });

  // Buscar agora: só neste computador (chama a Pluggy com as credenciais do .env)
  app.post("/api/pluggy/sincronizar", async (req, res) => {
    if (!isLoopback(req)) return res.status(403).json({ error: "A busca na Pluggy só pode ser disparada neste computador." });
    res.json(await pluggy.sincronizarAgora());
  });

  /* ---------------- Fatura Porto em PDF ---------------- */
  // Lê o PDF e devolve os dados da fatura. Nada é gravado aqui: o app mostra a prévia e salva só o que o usuário
  // aplicar. Vale na rede de casa (o PDF pode vir do celular).
  app.post("/api/porto/fatura-pdf", express.raw({ type: "application/pdf", limit: "15mb" }), async (req, res) => {
    try {
      res.json(await lerPdfFaturaPorto(req.body));
    } catch (e) {
      res.status(400).json({ error: e.message || "Não consegui ler este PDF." });
    }
  });

  // Prints da fatura ABERTA (antes de ter PDF): OCR do Windows aqui no PC, um por vez.
  // Vale na rede de casa porque os prints são tirados e enviados pelo celular.
  app.post("/api/porto/print", express.raw({ type: ["image/png", "image/jpeg", "image/webp"], limit: "20mb" }), async (req, res) => {
    try {
      res.json(await lerImagemPrintPorto(req.body));
    } catch (e) {
      res.status(400).json({ error: e.message || "Não consegui ler este print." });
    }
  });

  /* ---------------- Assistente com IA local (Ollama neste PC) ---------------- */
  // Vale na rede de casa; o Ollama em si só atende este PC.
  app.get("/api/ia/status", async (req, res) => {
    res.json(await ia.status());
  });
  app.post("/api/ia/chat", (req, res) => ia.conversar(req, res));

  /* ---------------- Frontend (estático) ---------------- */
  // Serve apenas o necessário — a pasta server/ NUNCA é exposta.
  app.use("/assets", express.static(path.join(APP_ROOT, "assets")));
  app.get("/manifest.webmanifest", (req, res) => res.sendFile(path.join(APP_ROOT, "manifest.webmanifest")));
  app.get("/service-worker.js", (req, res) => res.sendFile(path.join(APP_ROOT, "service-worker.js")));
  app.get("/", (req, res) => res.sendFile(INDEX));
  app.get("/index.html", (req, res) => res.sendFile(INDEX));

  // Fallback de navegação (GET não-API) -> index.html
  app.use((req, res, next) => {
    if (req.method === "GET" && !req.path.startsWith("/api")) return res.sendFile(INDEX);
    next();
  });

  return app;
}
