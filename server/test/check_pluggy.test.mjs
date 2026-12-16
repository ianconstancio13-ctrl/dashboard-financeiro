// check_pluggy.js contra uma Pluggy simulada (dados sintéticos, pasta temporária).
// Rodar: node server/test/rodar.mjs
import http from "node:http";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../scripts/check_pluggy.js", import.meta.url));
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "fin-check-"));

const SEGREDO = "SEGREDO-SINTETICO-123";
const API_KEY = "chave-sintetica-xyz";
const PRIVADOS = ["DESCRICAO-PRIVADA", "1234.56", "NUM-CONTA-PRIVADO", "CPF-PRIVADO", "TEXTO-LIVRE-PRIVADO", SEGREDO, API_KEY];

const OK = "11111111-aaaa-bbbb-cccc-000000000001";
const RUIM = "22222222-aaaa-bbbb-cccc-000000000002";
const SEMREC = "33333333-aaaa-bbbb-cccc-000000000003";
const day = 86400000;
const iso = (ms) => new Date(Date.now() + ms).toISOString();

const tx = (id, date, extra = {}) => ({ id, date, description: "DESCRICAO-PRIVADA", amount: 1234.56, status: "POSTED", ...extra });
const conta = (id, type, subtype) => ({ id, type, subtype, name: "NOME-PRIVADO", number: "NUM-CONTA-PRIVADO", taxNumber: "CPF-PRIVADO", balance: 1234.56 });

const items = {
  [OK]: {
    id: OK, status: "UPDATED", executionStatus: "SUCCESS",
    connector: { id: 200, name: "MeuPluggy", products: ["ACCOUNTS", "CREDIT_CARDS", "TRANSACTIONS", "INVESTMENTS", "IDENTITY"], isSandbox: false },
    products: ["ACCOUNTS", "CREDIT_CARDS", "TRANSACTIONS", "INVESTMENTS"],
    lastUpdatedAt: iso(-1 * day - 3600000), consentExpiresAt: iso(20 * day + 3600000), resourcesCollectedAt: iso(-day),
    hasResourcesPendingAuthorization: true, nextAutoSyncAt: null, error: null, userAction: null,
    statusDetail: { accounts: { isUpdated: true, warnings: [] }, creditCards: { isUpdated: true, warnings: [{ code: "001", message: "TEXTO-LIVRE-PRIVADO" }] } },
  },
  [RUIM]: {
    id: RUIM, status: "OUTDATED", executionStatus: "ERROR",
    connector: { id: 999, name: "Outro", products: ["ACCOUNTS", "LOANS"] }, products: ["ACCOUNTS"],
    lastUpdatedAt: iso(-5 * day - 3600000), consentExpiresAt: iso(-3 * day), resourcesCollectedAt: iso(-day),
    error: { code: "ITEM_NOT_SYNCED", message: "TEXTO-LIVRE-PRIVADO" }, userAction: { type: "X", message: "TEXTO-LIVRE-PRIVADO" },
    statusDetail: { loans: { isUpdated: false, warnings: null } },
  },
  [SEMREC]: {
    id: SEMREC, status: "UPDATED", executionStatus: "SUCCESS",
    connector: { id: 200, name: "MeuPluggy", products: ["ACCOUNTS", "TRANSACTIONS"] }, products: ["ACCOUNTS"],
    lastUpdatedAt: "2026-10-03T12:00:00", consentExpiresAt: "2027-09-01", resourcesCollectedAt: null, hasResourcesPendingAuthorization: null,
  },
};
const contas = { [OK]: [conta("acc-bank", "BANK", "CHECKING_ACCOUNT"), conta("acc-credit", "CREDIT", "CREDIT_CARD")], [RUIM]: [], [SEMREC]: [conta("acc-poup", "BANK", "SAVINGS_ACCOUNT")] };
const cursores = {
  "acc-bank": {
    "": { results: [tx("t1", "2026-07-01T03:00:00.000Z", { category: "Food", providerId: "p1" }), tx("t2", "2026-09-30T15:00:00.000Z", { status: "PENDING" }), tx("t3", "2026-08-10T12:00:00.000Z")], next: "?accountId=acc-bank&after=Q1VSU09SMQ==" },
    "Q1VSU09SMQ==": { results: [tx("t4", "2026-01-05T12:00:00.000Z", { providerId: "p4" }), tx("t5", "2026-02-05T12:00:00.000Z")], next: "?accountId=acc-bank&after=Q1VSU09SMg==" },
    "Q1VSU09SMg==": { results: [tx("t6", "2025-11-02T12:00:00.000Z")], next: null },
  },
  "acc-credit": { "": { results: [tx("c1", "2026-09-20T12:00:00.000Z", { status: "PENDING" }), tx("c2", "2026-09-21T12:00:00.000Z")], next: null } },
  "acc-poup": { "": { results: [], next: null } },
};

const reqs = [];
let primeira429 = true;
const pag = (lista, page, size) => ({ total: lista.length, totalPages: Math.max(1, Math.ceil(lista.length / size)), page, results: lista.slice((page - 1) * size, page * size) });

const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", () => {
    const u = new URL(req.url, "http://x");
    reqs.push({ method: req.method, path: u.pathname, search: u.search, key: req.headers["x-api-key"] || null, raw: req.url });
    const send = (code, obj, headers = {}) => { res.writeHead(code, { "Content-Type": "application/json", ...headers }); res.end(JSON.stringify(obj)); };
    const erro = (code, desc, msg) => send(code, { code, codeDescription: desc, message: msg });

    if (req.method === "POST" && u.pathname === "/auth") {
      const b = JSON.parse(body || "{}");
      return b.clientId === "id-sintetico" && b.clientSecret === SEGREDO ? send(200, { apiKey: API_KEY }) : erro(401, "CLIENT_KEYS_UNAUTHORIZED", "As chaves do cliente sao invalidas");
    }
    if (req.method !== "GET") return erro(405, "METHOD_NOT_ALLOWED", "so GET");
    if (req.headers["x-api-key"] !== API_KEY) return erro(403, "FORBIDDEN", "sem chave");

    const page = Number(u.searchParams.get("page") || 1);
    let m;
    if ((m = u.pathname.match(/^\/items\/([^/]+)$/))) {
      const it = items[decodeURIComponent(m[1])];
      return it ? send(200, it) : erro(404, "ITEM_NOT_FOUND", "Item not found");
    }
    if ((m = u.pathname.match(/^\/items\/([^/]+)\/resources$/))) {
      const id = decodeURIComponent(m[1]);
      const lista = id === OK ? [{ resourceId: "r1", type: "LOAN", status: "PENDING_AUTHORISATION" }, { resourceId: "r2", type: "ACCOUNT", status: "AVAILABLE" }, { resourceId: "r3", type: "CREDIT_CARD_ACCOUNT", status: "AVAILABLE" }] : [];
      return send(200, pag(lista, page, 500));
    }
    if (u.pathname === "/accounts") return send(200, pag(contas[u.searchParams.get("itemId")] || [], page, 1)); // 1 por página: força paginação
    if (u.pathname === "/v2/transactions") {
      if (primeira429) { primeira429 = false; return send(429, { code: 429, codeDescription: "TOO_MANY_REQUESTS", message: "devagar" }, { "Retry-After": "1" }); }
      const c = cursores[u.searchParams.get("accountId")];
      const pg = c && c[u.searchParams.get("after") || ""];
      return pg ? send(200, pg) : erro(400, "BAD_CURSOR", "cursor invalido");
    }
    if (u.pathname === "/bills") {
      const lista = u.searchParams.get("accountId") === "acc-credit" ? [{ id: "b1", totalAmount: 1234.56 }, { id: "b2" }, { id: "b3" }, { id: "b4" }] : [];
      return send(200, pag(lista, page, 2));
    }
    if (u.pathname === "/investments") {
      const id = u.searchParams.get("itemId");
      if (id === RUIM) return erro(500, "INTERNAL", "falha");
      const lista = id === OK ? [{ type: "FIXED_INCOME", balance: 1234.56 }, { type: "MUTUAL_FUND" }, { type: "FIXED_INCOME" }] : [];
      return send(200, pag(lista, page, 500));
    }
    if (u.pathname === "/loans") {
      const id = u.searchParams.get("itemId");
      return send(200, pag(id === RUIM ? [{ kind: "LOAN", payments: { contractOutstandingBalance: 1234.56 } }] : [], page, 500));
    }
    return erro(404, "NOT_FOUND", "rota desconhecida");
  });
});

await new Promise((r) => server.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${server.address().port}`;

function dadosDir(nome, conteudo, encoding = "utf8") {
  const d = path.join(TMP, "dados-" + nome);
  fs.rmSync(d, { recursive: true, force: true });
  fs.mkdirSync(d, { recursive: true });
  if (conteudo !== null) {
    if (encoding === "utf16le-bom") fs.writeFileSync(path.join(d, ".env"), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(conteudo, "utf16le")]));
    else fs.writeFileSync(path.join(d, ".env"), conteudo, "utf8");
  }
  return d;
}

function rodar(args, dir) {
  return new Promise((resolve) => {
    const env = { ...process.env, FINANCEIRO_DADOS: dir };
    for (const k of Object.keys(env)) if (k.toUpperCase().startsWith("PLUGGY_")) delete env[k];
    const child = spawn(process.execPath, [SCRIPT, ...args], { env });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += "[stderr] " + d));
    child.on("close", (code) => resolve({ code, out }));
  });
}

const envOk = (ids) => `# teste\nPLUGGY_CLIENT_ID=id-sintetico\nPLUGGY_CLIENT_SECRET=${SEGREDO}\nPLUGGY_ITEM_IDS=${ids}\n`;
let falhas = 0;
function confere(nome, cond, detalhe = "") {
  console.log(`${cond ? "PASSOU" : "FALHOU"}  ${nome}${!cond && detalhe ? "  -> " + detalhe : ""}`);
  if (!cond) falhas++;
}
const semPrivados = (out, permitir = []) => PRIVADOS.filter((p) => !permitir.includes(p) && out.includes(p));

// A) completo: 4 itens (ok, ruim, sem recursos, inexistente)
let r = await rodar(["--base-url", BASE], dadosDir("a", envOk(`${OK}, ${RUIM},${SEMREC},44444444-aaaa-bbbb-cccc-999999999999`)));
fs.writeFileSync(path.join(TMP, "saida-A.txt"), r.out);
const o = r.out;
confere("A exit 1 (um item inexistente)", r.code === 1, `code=${r.code}`);
confere("A autenticou", o.includes("[ok] credenciais aceitas"));
confere("A item ok: conector MeuPluggy id 200", o.includes("conector: MeuPluggy (id 200)"));
confere("A item ok: 2 contas (paginadas 1 por pagina)", /2\) Item 1 de 4[\s\S]*?contas: 2/.test(o));
confere("A 429 respeitado (aviso + retry)", o.includes("limite de requisicoes atingido; aguardando 1s"));
confere("A cursor seguido: 6 transacoes, periodo certo", o.includes("transacoes: 6, de 2025-11-02 a 2026-09-30 (datas em UTC)"), o.match(/transacoes: .*/)?.[0]);
confere("A pendentes/categoria/providerId", o.includes("pendentes: 1 | com categoria: 1 | com providerId: 2"));
confere("A cartao: 2 transacoes + 4 faturas (2 paginas)", o.includes("transacoes: 2, de 2026-09-20 a 2026-09-21") && o.includes("faturas: 4"));
confere("A investimentos por tipo", o.includes("investimentos: 3 (FIXED_INCOME: 2, MUTUAL_FUND: 1)"));
confere("A consentimento < 30 dias avisado", /faltam 20 dia\(s\)\)[\s\S]*o consentimento expira em 20 dia\(s\)/.test(o));
confere("A statusDetail so com codigo", o.includes("produto creditCards: atualizado=true, avisos: 001"));
confere("A diagnostico: conector sem LOANS", o.includes("o conector deste item nao lista LOANS"));
confere("A diagnostico: PENDING_AUTHORISATION", o.includes("falta voce autorizar no app do banco"));
confere("A recursos lidos", o.includes("recursos do consentimento (lista lida): ACCOUNT=AVAILABLE: 1, CREDIT_CARD_ACCOUNT=AVAILABLE: 1, LOAN=PENDING_AUTHORISATION: 1"));
confere("A item ruim: nao e MeuPluggy", o.includes("este item nao e do conector MeuPluggy"));
confere("A item ruim: EXPIRADO + 5 dias sem atualizar", o.includes("consentimento: EXPIRADO em") && o.includes("sem atualizacao ha 5 dias"));
confere("A item ruim: erro/userAction/statusDetail", o.includes("o item reporta erro: ITEM_NOT_SYNCED") && o.includes("esperando uma acao sua") && o.includes("produto loans: atualizado=false"));
confere("A item ruim: 500 em investimentos vira erro", o.includes("investimentos: [erro] HTTP 500 - INTERNAL - falha"));
confere("A item ruim: emprestimo veio (1) e sem diagnostico", /3\) Item 2 de 4[\s\S]*?emprestimos: 1 \(LOAN: 1\)/.test(o) && !/3\) Item 2 de 4[\s\S]*?por que ele nao veio[\s\S]*?4\) Item 3/.test(o));
confere("A item sem recursos: datas sem fuso", o.includes("ultima atualizacao: 2026-10-03") && o.includes("consentimento expira em: 2027-09-01"));
confere("A item sem recursos: lista nunca lida + diagnostico", o.includes("lista nunca lida para este item") && o.includes("a lista de recursos do consentimento nao esta disponivel"));
confere("A item sem recursos: conta sem transacoes", o.includes("transacoes: 0, sem datas"));
confere("A inexistente: 404 explicado", o.includes("nao consegui ler o item: HTTP 404 - ITEM_NOT_FOUND - Item not found") && o.includes("Confira se o id foi copiado inteiro"));
confere("A resumo 3 de 4 e 1 contrato", o.includes("itens lidos com sucesso: 3 de 4") && o.includes("contratos de credito vindos pela API: 1"));
confere("A nada privado na saida", semPrivados(o).length === 0, semPrivados(o).join(","));
confere("A sem stderr", !o.includes("[stderr]"));
const gets = reqs.filter((q) => q.method !== "POST");
confere("A so POST /auth e GET", reqs.every((q) => (q.method === "POST" && q.path === "/auth") || q.method === "GET"));
confere("A todo GET com X-API-KEY", gets.every((q) => q.key === API_KEY));
confere("A cursor repassado exatamente como veio", reqs.some((q) => q.raw === "/v2/transactions?accountId=acc-bank&after=Q1VSU09SMQ=="));
confere("A paginacao por page=2", reqs.some((q) => q.path === "/accounts" && q.search.includes("page=2")) && reqs.some((q) => q.path === "/bills" && q.search.includes("page=2")));
confere("A uma autenticacao so", reqs.filter((q) => q.path === "/auth").length === 1);

// B) so o item ok, --sem-transacoes
reqs.length = 0;
r = await rodar(["--base-url", BASE, "--sem-transacoes"], dadosDir("b", envOk(OK)));
confere("B exit 0 + mensagem final", r.code === 0 && r.out.includes("[ok] conexao funcionando"), `code=${r.code}`);
confere("B nao contou transacoes", !r.out.includes("transacoes:") && !reqs.some((q) => q.path === "/v2/transactions"));

// C) --mostrar-nomes
r = await rodar(["--base-url", BASE, "--mostrar-nomes", "--sem-transacoes"], dadosDir("c", envOk(OK)));
confere("C nomes aparecem so com a flag", r.out.includes("BANK / CHECKING_ACCOUNT (NOME-PRIVADO)") && semPrivados(r.out).length === 0);

// D) segredo errado
r = await rodar(["--base-url", BASE], dadosDir("d", envOk(OK).replace(SEGREDO, "errado")));
confere("D credencial recusada -> exit 1", r.code === 1 && r.out.includes("a Pluggy recusou as credenciais: HTTP 401 - CLIENT_KEYS_UNAUTHORIZED"), r.out);

// E) sem .env
r = await rodar(["--base-url", BASE], dadosDir("e", null));
confere("E sem .env -> exit 2", r.code === 2 && r.out.includes("nao encontrei o arquivo .env em") && r.out.includes("faltam no .env: PLUGGY_CLIENT_ID, PLUGGY_CLIENT_SECRET"), r.out);

// F) item ids vazio
r = await rodar(["--base-url", BASE], dadosDir("f", envOk("")));
confere("F sem item ids -> exit 2 depois de autenticar", r.code === 2 && r.out.includes("[ok] credenciais aceitas") && r.out.includes("PLUGGY_ITEM_IDS esta vazio"), r.out);

// G) base-url externa recusada
r = await rodar(["--base-url", "https://exemplo.com"], dadosDir("g", envOk(OK)));
confere("G base-url externa -> exit 2", r.code === 2 && r.out.includes("so aceita a URL oficial ou um servidor em localhost"), r.out);

// H) .env em UTF-16 com BOM, com aspas e export
r = await rodar(["--base-url", BASE, "--sem-transacoes"], dadosDir("h", `export PLUGGY_CLIENT_ID="id-sintetico"\r\nPLUGGY_CLIENT_SECRET='${SEGREDO}'\r\nPLUGGY_ITEM_IDS=${OK}\r\n`, "utf16le-bom"));
confere("H .env UTF-16/aspas/export lido", r.code === 0, r.out);

// L) modelo com a linha vazia + linha colada embaixo: vale a ultima
r = await rodar(["--base-url", BASE, "--sem-transacoes"], dadosDir("l", `PLUGGY_CLIENT_ID=\nPLUGGY_CLIENT_SECRET=\nPLUGGY_ITEM_IDS=\n# colado depois:\nPLUGGY_CLIENT_ID=id-sintetico\nPLUGGY_CLIENT_SECRET=${SEGREDO}\n# Itau\nPLUGGY_ITEM_IDS=${OK}\n`));
confere("L chave repetida: vale a ultima", r.code === 0 && r.out.includes("[ok] conexao funcionando"), r.out);

// M) variavel de ambiente continua com prioridade sobre o arquivo
{
  const env = { ...process.env, FINANCEIRO_DADOS: dadosDir("m", envOk(OK)), PLUGGY_CLIENT_SECRET: "errado-do-ambiente" };
  const out = await new Promise((ok) => { const c = spawn(process.execPath, [SCRIPT, "--base-url", BASE, "--sem-transacoes"], { env }); let s = ""; c.stdout.on("data", (d) => (s += d)); c.on("close", (code) => ok({ code, s })); });
  confere("M ambiente tem prioridade sobre o .env", out.code === 1 && out.s.includes("CLIENT_KEYS_UNAUTHORIZED"), out.s);
}

// N) dois ids grudados (sem virgula) e id truncado
r = await rodar(["--base-url", BASE, "--sem-transacoes"], dadosDir("n", envOk(OK + SEMREC + ",11111111-aaaa-bbbb")));
confere("N ids grudados explicados", r.code === 1 && r.out.includes("Parecem 2 ids grudados: falta uma virgula") && r.out.includes("este tem 72"), r.out);
confere("N id truncado explicado", r.out.includes("este tem 18") && r.out.includes("Copie de novo em Demo"), r.out);
confere("N nao chamou a API com id invalido", !reqs.some((q) => q.path.includes("11111111-aaaa-bbbb") && !q.path.includes("cccc")), "");

// I) flag desconhecida
r = await rodar(["--base-url", BASE, "--xyz"], dadosDir("i", envOk(OK)));
confere("I flag desconhecida -> exit 2", r.code === 2 && r.out.includes("[erro]"), r.out);

// J) servidor fora do ar
const livre = await new Promise((ok) => { const s = http.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => ok(p)); }); });
const t0 = Date.now();
r = await rodar(["--base-url", `http://127.0.0.1:${livre}`], dadosDir("j", envOk(OK)));
confere("J rede fora -> exit 1 apos novas tentativas", r.code === 1 && r.out.includes("nao consegui falar com a Pluggy: ECONNREFUSED") && Date.now() - t0 >= 5500, `${Date.now() - t0}ms ` + r.out);

// K) --help
r = await rodar(["--help"], dadosDir("k", null));
confere("K --help -> exit 0", r.code === 0 && r.out.includes("--sem-transacoes"), r.out);

server.close();
fs.rmSync(TMP, { recursive: true, force: true });
console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTODOS OS TESTES PASSARAM");
process.exitCode = falhas ? 1 : 0;
