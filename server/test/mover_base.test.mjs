// mover_base.js com uma base sintética: recusas e caminho feliz (pasta temporária).
// Rodar: node server/test/rodar.mjs
import { createRequire } from "node:module";
import { spawnSync, spawn } from "node:child_process";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const Database = createRequire(import.meta.url)("better-sqlite3");
const SCRIPT = fileURLToPath(new URL("../scripts/mover_base.js", import.meta.url));
const T = fs.mkdtempSync(path.join(os.tmpdir(), "fin-mover-"));
const ORIG = path.join(T, "origem", "financeiro.db");
const DADOS = path.join(T, "dados");
const PORTA = 59995;
let falhas = 0;
const confere = (n, c, d = "") => { console.log(`${c ? "PASSOU" : "FALHOU"}  ${n}${!c && d ? "  -> " + d : ""}`); if (!c) falhas++; };

function criarOrigem() {
  fs.rmSync(path.join(T, "origem"), { recursive: true, force: true });
  fs.mkdirSync(path.join(T, "origem"), { recursive: true });
  const db = new Database(ORIG);
  db.pragma("journal_mode = WAL");
  db.exec("CREATE TABLE app_state (user_id TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at TEXT NOT NULL); CREATE TABLE state_backups (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, data TEXT NOT NULL, created_at TEXT NOT NULL);");
  db.prepare("INSERT INTO app_state VALUES ('default', ?, '2026-01-01T00:00:00.000Z')").run(JSON.stringify({ sintetico: true, n: 42 }));
  for (let i = 0; i < 3; i++) db.prepare("INSERT INTO state_backups (user_id, data, created_at) VALUES ('default', ?, ?)").run(`{"b":${i}}`, `2026-01-0${i + 1}T00:00:00.000Z`);
  db.close();
}
const env = { ...process.env, ORIGEM_DB: ORIG, FINANCEIRO_DADOS: DADOS, PORT: String(PORTA) };
delete env.DB_PATH;
const rodar = () => spawnSync(process.execPath, [SCRIPT], { env, encoding: "utf8" });
const origemIntacta = () => fs.existsSync(ORIG);

// destino ja existe -> recusa sem mexer em nada
criarOrigem();
fs.mkdirSync(DADOS, { recursive: true });
fs.writeFileSync(path.join(DADOS, "financeiro.db"), "qualquer coisa");
let r = rodar();
confere("destino ja existe -> recusa (exit 1)", r.status === 1 && r.stdout.includes("ja existe uma base"), r.stdout);
confere("destino ja existe -> origem intacta", origemIntacta());
confere("destino ja existe -> destino nao foi tocado", fs.readFileSync(path.join(DADOS, "financeiro.db"), "utf8") === "qualquer coisa");
fs.rmSync(path.join(DADOS, "financeiro.db"));

// servidor rodando -> recusa
const srv = http.createServer((q, s) => { s.setHeader("content-type", "application/json"); s.end('{"ok":true}'); });
await new Promise((ok) => srv.listen(PORTA, "127.0.0.1", ok));
r = await new Promise((ok) => { const c = spawn(process.execPath, [SCRIPT], { env }); let o = ""; c.stdout.on("data", (d) => (o += d)); c.on("close", (status) => ok({ status, stdout: o })); });
srv.close();
confere("servidor rodando -> recusa (exit 1)", r.status === 1 && r.stdout.includes("o servidor esta rodando"), r.stdout);
confere("servidor rodando -> origem intacta e sem destino", origemIntacta() && !fs.existsSync(path.join(DADOS, "financeiro.db")));

// caminho feliz
r = rodar();
confere("move a base (exit 0)", r.status === 0 && r.stdout.includes("[ok] pronto"), r.stdout + r.stderr);
const db = new Database(path.join(DADOS, "financeiro.db"), { readonly: true });
const est = db.prepare("SELECT data, updated_at FROM app_state").get();
const nb = db.prepare("SELECT count(*) AS n FROM state_backups").get().n;
db.close();
confere("conteudo igual no destino", est.data === JSON.stringify({ sintetico: true, n: 42 }) && est.updated_at === "2026-01-01T00:00:00.000Z" && nb === 3);
confere("origem removida e copia crua no backup", !origemIntacta() && fs.readdirSync(path.join(DADOS, "backup")).length === 1);
r = rodar();
confere("rodar de novo: nada a mover (exit 0)", r.status === 0 && r.stdout.includes("nada a mover"), r.stdout);

fs.rmSync(T, { recursive: true, force: true });
console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTODOS OS TESTES PASSARAM");
process.exitCode = falhas ? 1 : 0;
