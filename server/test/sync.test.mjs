// sync_pluggy.js em várias rodadas contra uma Pluggy simulada (dados sintéticos, pasta temporária).
// Rodar: node server/test/rodar.mjs
import http from "node:http";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../scripts/sync_pluggy.js", import.meta.url));
const Database = createRequire(import.meta.url)("better-sqlite3");
const T = fs.mkdtempSync(path.join(os.tmpdir(), "fin-sync-"));
const DADOS = path.join(T, "dados");
const DB = path.join(DADOS, "pluggy.db");
const SEGREDO = "SEGREDO-SINTETICO-XYZ";
const CPF = "CPF-SINTETICO-12345";
const A = "aaaaaaaa-0000-4000-8000-00000000000a"; // saudável
const B = "bbbbbbbb-0000-4000-8000-00000000000b"; // começa com problema
let falhas = 0;
const confere = (n, c, d = "") => { console.log(`${c ? "PASSOU" : "FALHOU"}  ${n}${!c && d ? "  -> " + d : ""}`); if (!c) falhas++; };

const tx = (id, date, amount, desc, extra = {}) => ({ id, date, description: desc, amount, currencyCode: "BRL", type: amount < 0 ? "DEBIT" : "CREDIT", status: "POSTED", category: "Sintetica", categoryId: "01", operationType: "PIX", providerId: null, paymentData: { receiver: { name: "Loja Sintetica", documentNumber: { type: "CPF", value: CPF } }, payer: { name: "Pagador Sintetico", documentNumber: { type: "CPF", value: CPF } } }, ...extra });
// estado da Pluggy simulada (muda entre rodadas)
const P = {
  itens: {
    [A]: { id: A, status: "UPDATED", executionStatus: "SUCCESS", lastUpdatedAt: "2026-10-01T10:00:00.000Z", consentExpiresAt: "2027-10-01T00:00:00.000Z", connector: { id: 200, name: "MeuPluggy" } },
    [B]: { id: B, status: "OUTDATED", executionStatus: "ERROR", lastUpdatedAt: "2026-09-01T10:00:00.000Z", connector: { id: 200, name: "MeuPluggy" }, error: { code: "X" } },
  },
  contas: {
    [A]: [
      { id: "c-banco", itemId: A, type: "BANK", subtype: "CHECKING_ACCOUNT", name: "Nu Pagamentos S.A.", number: "000123-4", balance: 10, currencyCode: "BRL" },
      { id: "c-cartao", itemId: A, type: "CREDIT", subtype: "CREDIT_CARD", name: "cartao-sintetico", number: "0000 1234", balance: 20, currencyCode: "BRL", creditData: { creditLimit: 100, availableCreditLimit: 80, balanceCloseDate: "2026-10-21", balanceDueDate: "2026-10-29", minimumPayment: 5 } },
    ],
    [B]: [{ id: "c-b", itemId: B, type: "BANK", subtype: "CHECKING_ACCOUNT", name: "Banco Bradesco", number: "1", balance: 1, currencyCode: "BRL" }],
  },
  tx: {
    "c-banco": [tx("t1", "2026-03-05T02:30:00.000Z", -10, "Mercado Um", { status: "PENDING" }), tx("t2", "2026-04-10T15:00:00.000Z", -20, "Padaria  Dois"), tx("t3", "2026-05-10T15:00:00.000Z", 30, "Pix recebido")],
    "c-cartao": [tx("k1", "2026-09-20T03:00:00.000Z", 99, "Loja Parcelada", { status: "PENDING", creditCardMetadata: { installmentNumber: 2, totalInstallments: 10, purchaseDate: "2026-08-20T03:00:00.000Z", billId: "f1" } }), tx("k2", "2026-09-21T03:00:00.000Z", -50, "Pagamento recebido"),
      // compra internacional: amount em US$, amountInAccountCurrency em R$
      tx("k3", "2026-09-26T15:00:00.000Z", 20.25, "Padaria Exterior", { currencyCode: "USD", amountInAccountCurrency: 101.25 }),
      tx("k4", "2026-09-27T15:00:00.000Z", 10, "Sem Conversao", { currencyCode: "EUR" })],
    "c-b": [tx("b1", "2026-09-02T12:00:00.000Z", -5, "Tarifa")],
  },
  faturas: { "c-cartao": [{ id: "f1", dueDate: "2026-10-29", billClosingDate: "2026-10-21", totalAmount: 99, minimumPaymentAmount: 9 }, { id: "f0", dueDate: "2026-09-29", billClosingDate: "2026-09-21", totalAmount: 50 }] },
  inv: { [A]: [{ id: "i1", type: "FIXED_INCOME", subtype: "CDB", name: "CDB Sintetico", balance: 100, amount: 101, date: "2026-09-30" }, { id: "i2", type: "FIXED_INCOME", subtype: "LCI", name: "LCI Sintetica", balance: 50, amount: 50 }] },
};
const pag = (lista, page, size) => ({ total: lista.length, totalPages: Math.max(1, Math.ceil(lista.length / size)), page, results: lista.slice((page - 1) * size, page * size) });
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  const send = (c, o) => { res.writeHead(c, { "Content-Type": "application/json" }); res.end(JSON.stringify(o)); };
  if (req.method === "POST" && u.pathname === "/auth") { let b = ""; req.on("data", (d) => (b += d)); req.on("end", () => send(JSON.parse(b).clientSecret === SEGREDO ? 200 : 401, { apiKey: "k" })); return; }
  if (req.method !== "GET" || req.headers["x-api-key"] !== "k") return send(403, { code: 403 });
  const page = Number(u.searchParams.get("page") || 1);
  let m;
  if ((m = u.pathname.match(/^\/items\/([^/]+)$/))) return P.itens[m[1]] ? send(200, P.itens[m[1]]) : send(404, { code: 404 });
  if (u.pathname === "/accounts") return send(200, pag(P.contas[u.searchParams.get("itemId")] || [], page, 1));
  if (u.pathname === "/v2/transactions") { // 2 por página, cursor = índice
    const lista = P.tx[u.searchParams.get("accountId")] || [];
    const ini = Number(u.searchParams.get("after") || 0);
    const next = ini + 2 < lista.length ? `?accountId=${u.searchParams.get("accountId")}&after=${ini + 2}` : null;
    return send(200, { results: lista.slice(ini, ini + 2), next });
  }
  if (u.pathname === "/bills") return send(200, pag(P.faturas[u.searchParams.get("accountId")] || [], page, 1));
  if (u.pathname === "/investments") return send(200, pag(P.inv[u.searchParams.get("itemId")] || [], page, 500));
  send(404, { code: 404 });
});
await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
const BASE = `http://127.0.0.1:${srv.address().port}`;

fs.mkdirSync(DADOS, { recursive: true });
fs.writeFileSync(path.join(DADOS, ".env"), `PLUGGY_CLIENT_ID=id\nPLUGGY_CLIENT_SECRET=${SEGREDO}\nPLUGGY_ITEM_IDS=${A},${B}\n`);
const rodar = (...extra) => new Promise((ok) => {
  const env = { ...process.env, FINANCEIRO_DADOS: DADOS };
  for (const k of Object.keys(env)) if (k.toUpperCase().startsWith("PLUGGY_")) delete env[k];
  const c = spawn(process.execPath, [SCRIPT, "--base-url", BASE, ...extra], { env });
  let o = ""; c.stdout.on("data", (d) => (o += d)); c.stderr.on("data", (d) => (o += "[stderr]" + d)); c.on("close", (code) => ok({ code, out: o }));
});
const q = (sql, ...p) => { const db = new Database(DB, { readonly: true }); try { return db.prepare(sql).all(...p); } finally { db.close(); } };
const txRow = (id) => q("SELECT * FROM transacoes WHERE id = ?", id)[0];

// --- rodada 1: A saudável, B com problema
let r = await rodar();
confere("R1 exit 1 (B com problema)", r.code === 1, r.out);
confere("R1 A atualizado com contagens", /Nubank \(id termina em 00000a\): atualizado/.test(r.out) && r.out.includes("7 novos"), r.out);
confere("R1 compra internacional gravada em reais com o valor original", txRow("k3").valor === 101.25 && txRow("k3").valor_original === 20.25 && txRow("k3").moeda === "USD" && txRow("k3").impressao.includes("101.25"));
confere("R1 moeda estrangeira sem conversao: aviso e valor original", txRow("k4").valor === 10 && txRow("k4").valor_original === 10 && /1 lancamento\(s\) em moeda estrangeira sem valor em reais/.test(r.out), r.out);
confere("R1 compra em real nao ganha valor original", txRow("k1").valor_original === null);
confere("R1 B com problema e intocado", /com problema/.test(r.out) && q("SELECT count(*) n FROM contas WHERE item_id = ?", B)[0].n === 0 && q("SELECT count(*) n FROM transacoes WHERE item_id = ?", B)[0].n === 0);
confere("R1 status do B registrado mesmo assim", q("SELECT status FROM itens WHERE id = ?", B)[0].status === "OUTDATED");
confere("R1 lancamentos: 3 conta + 4 cartao (cursor)", q("SELECT count(*) n FROM transacoes")[0].n === 7);
confere("R1 dia em Sao Paulo (02h30 UTC do dia 5 = dia 4)", txRow("t1").dia === "2026-03-04", txRow("t1").dia);
confere("R1 parcela do cartao guardada", txRow("k1").parcela === 2 && txRow("k1").parcelas === 10 && txRow("k1").fatura_id === "f1");
confere("R1 contraparte so com nome", txRow("t2").contraparte === "Loja Sintetica" && txRow("t3").contraparte === "Pagador Sintetico");
confere("R1 impressao normaliza espacos", txRow("t2").impressao === "c-banco|2026-04-10|-20.00|padaria dois", txRow("t2").impressao);
confere("R1 conta: so 4 ultimos digitos + dados do cartao", q("SELECT final FROM contas WHERE id='c-cartao'")[0].final === "1234" && q("SELECT limite_disponivel FROM contas WHERE id='c-cartao'")[0].limite_disponivel === 80);
confere("R1 faturas (2 paginas) e investimentos", q("SELECT count(*) n FROM faturas")[0].n === 2 && q("SELECT count(*) n FROM investimentos")[0].n === 2);
const bytes = fs.readFileSync(DB).toString("latin1") + (fs.existsSync(DB + "-wal") ? fs.readFileSync(DB + "-wal").toString("latin1") : "");
confere("R1 nenhum CPF/documento gravado", !bytes.includes(CPF));
confere("R1 nada de valor/descricao/segredo na saida", !/Mercado Um|Padaria|99|SEGREDO/.test(r.out.replace(/\d+ (novos|alterados|reativados|marcados)/g, "")), r.out);
confere("R1 execucao registrada (ok=0)", q("SELECT ok FROM execucoes ORDER BY id DESC LIMIT 1")[0].ok === 0);

// --- rodada 2: nada mudou
r = await rodar();
confere("R2 A sem novidade, com o nome do banco", /Nubank \(id termina em 00000a\): sem novidade/.test(r.out), r.out);

// --- rodada 3: B saudável; em A: t2 some, t3 troca de id, t4 nova, t1 vira POSTED, i2 sai
P.itens[B] = { ...P.itens[B], status: "UPDATED", executionStatus: "SUCCESS", error: null, lastUpdatedAt: "2026-10-02T10:00:00.000Z" };
P.itens[A].lastUpdatedAt = "2026-10-02T10:00:00.000Z";
P.tx["c-banco"] = [tx("t1", "2026-03-05T02:30:00.000Z", -10, "Mercado Um"), tx("t3b", "2026-05-10T15:00:00.000Z", 30, "Pix recebido"), tx("t4", "2026-06-01T15:00:00.000Z", -7, "Cafe")];
P.inv[A] = [P.inv[A][0]];
r = await rodar();
confere("R3 exit 0 com os dois bancos", r.code === 0 && /Bradesco .*atualizado/.test(r.out), r.out);
confere("R3 t2 sumiu: marcada como removida, nao apagada", txRow("t2") && txRow("t2").removida_em);
confere("R3 id trocado: t3 removida, t3b nova com a mesma impressao", txRow("t3").removida_em && !txRow("t3b").removida_em && txRow("t3").impressao === txRow("t3b").impressao);
confere("R3 t1 PENDING -> POSTED (alterada)", txRow("t1").status === "POSTED" && /1 alterados/.test(r.out), r.out);
confere("R3 i2 marcado como saiu", q("SELECT removido_em FROM investimentos WHERE id='i2'")[0].removido_em !== null);
confere("R3 B gravado agora", q("SELECT count(*) n FROM transacoes WHERE item_id = ?", B)[0].n === 1);
confere("R3 execucao ok=1", q("SELECT ok FROM execucoes ORDER BY id DESC LIMIT 1")[0].ok === 1);

// --- rodada 4: a exclusão de t2 é revertida pela Pluggy
P.itens[A].lastUpdatedAt = "2026-10-03T10:00:00.000Z";
P.tx["c-banco"].push(tx("t2", "2026-04-10T15:00:00.000Z", -20, "Padaria  Dois"));
r = await rodar();
confere("R4 t2 voltou: reativada", !txRow("t2").removida_em && /1 reativados/.test(r.out), r.out);

// --- rodada 5: resposta vazia (falha de coleta) não marca nada como removido
P.itens[A].lastUpdatedAt = "2026-10-04T10:00:00.000Z";
const salvo = P.tx["c-banco"]; P.tx["c-banco"] = [];
r = await rodar();
confere("R5 vazio nao remove nada", q("SELECT count(*) n FROM transacoes WHERE conta_id='c-banco' AND removida_em IS NULL")[0].n === 4);

// --- rodada 6: janela recente só com t4: o histórico mais antigo fica
P.itens[A].lastUpdatedAt = "2026-10-05T10:00:00.000Z";
P.tx["c-banco"] = [salvo.find((t) => t.id === "t4")];
r = await rodar();
confere("R6 historico anterior a janela continua", !txRow("t1").removida_em && !txRow("t2").removida_em && !txRow("t4").removida_em);

// --- rodada 7: --forcar refaz mesmo sem novidade; banco com problema mantém dados
P.itens[B] = { ...P.itens[B], status: "LOGIN_ERROR", executionStatus: "ERROR" };
P.tx["c-b"] = [];
r = await rodar("--forcar");
confere("R7 --forcar refaz A", /00000a\): atualizado/.test(r.out), r.out);
confere("R7 B com problema: dados antigos mantidos", q("SELECT count(*) n FROM transacoes WHERE item_id = ? AND removida_em IS NULL", B)[0].n === 1 && /com problema/.test(r.out));
confere("R7 sem erros no stderr", !r.out.includes("[stderr]"), r.out);

srv.close();
fs.rmSync(T, { recursive: true, force: true });
console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTODOS OS TESTES PASSARAM");
process.exitCode = falhas ? 1 : 0;
