/* =========================================================================
 * mover_base.js — Move a base do app para a pasta de dados, fora do OneDrive.
 *
 * De:   server/data/financeiro.db (+ -wal e -shm), dentro do projeto
 * Para: <dashboard-financeiro-dados>/financeiro.db (ver src/dados.js)
 *
 * 1) copia os arquivos originais, do jeito que estão, para
 *    <dashboard-financeiro-dados>/backup/base-antiga-<data>/;
 * 2) junta o -wal na base e grava uma cópia consistente no destino
 *    (backup do próprio SQLite);
 * 3) confere o destino: integridade, mesmas linhas, datas e conteúdo (hash);
 * 4) só então tira os arquivos antigos da pasta do projeto.
 *
 * Feche o servidor antes. Uso:
 *   node server\scripts\mover_base.js
 * Mostra só caminhos, contagens e datas, nunca o conteúdo da base.
 * ========================================================================= */
import Database from "better-sqlite3";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DADOS_DIR } from "../src/dados.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ORIGEM = process.env.ORIGEM_DB || path.join(__dirname, "..", "data", "financeiro.db");
const DESTINO = process.env.DB_PATH || path.join(DADOS_DIR, "financeiro.db");
const SUFIXOS = ["", "-wal", "-shm"];
const log = (s = "") => console.log(s);

// Retrato da base para comparar origem e destino (sem expor conteúdo)
function retrato(db) {
  const estados = db.prepare("SELECT user_id, updated_at, data FROM app_state ORDER BY user_id").all()
    .map((r) => ({ user_id: r.user_id, updated_at: r.updated_at, bytes: r.data.length, hash: crypto.createHash("sha256").update(r.data).digest("hex") }));
  const backups = db.prepare("SELECT count(*) AS n, max(created_at) AS ultimo FROM state_backups").get();
  const hashBackups = crypto.createHash("sha256");
  for (const r of db.prepare("SELECT id, created_at, data FROM state_backups ORDER BY id").iterate()) hashBackups.update(`${r.id}|${r.created_at}|${r.data}\n`);
  return { estados, backups: { ...backups, hash: hashBackups.digest("hex") } };
}

async function servidorRodando() {
  try {
    const r = await fetch(`http://127.0.0.1:${process.env.PORT || 3200}/api/health`, { signal: AbortSignal.timeout(1500) });
    return r.ok;
  } catch {
    return false;
  }
}

async function main() {
  if (!fs.existsSync(ORIGEM)) {
    log(`[ok] nada a mover: nao existe ${ORIGEM}`);
    return 0;
  }
  if (fs.existsSync(DESTINO)) {
    log(`[erro] ja existe uma base em ${DESTINO}; nao vou sobrescrever.`);
    return 1;
  }
  if (await servidorRodando()) {
    log("[erro] o servidor esta rodando: feche a janela dele e rode de novo.");
    return 1;
  }

  // 1) copia crua dos originais, antes de qualquer coisa
  const carimbo = new Date().toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-");
  const pastaBackup = path.join(DADOS_DIR, "backup", `base-antiga-${carimbo}`);
  fs.mkdirSync(pastaBackup, { recursive: true });
  for (const s of SUFIXOS) {
    if (fs.existsSync(ORIGEM + s)) fs.copyFileSync(ORIGEM + s, path.join(pastaBackup, path.basename(ORIGEM) + s));
  }
  log(`1) copia dos arquivos originais: ${pastaBackup}`);

  // 2) junta o -wal na base e grava a copia consistente no destino; 3) confere
  const desfazDestino = () => { for (const s of SUFIXOS) fs.rmSync(DESTINO + s, { force: true }); };
  let antes, depois, integridade;
  try {
    const origem = new Database(ORIGEM, { fileMustExist: true });
    try {
      antes = retrato(origem);
      origem.pragma("wal_checkpoint(TRUNCATE)");
      fs.mkdirSync(path.dirname(DESTINO), { recursive: true });
      await origem.backup(DESTINO);
    } finally {
      origem.close();
    }
    log(`2) base gravada em ${DESTINO}`);

    const destino = new Database(DESTINO, { fileMustExist: true });
    try {
      integridade = destino.pragma("integrity_check", { simple: true });
      depois = retrato(destino);
    } finally {
      destino.close();
    }
  } catch (erro) {
    desfazDestino();
    throw erro;
  }
  if (integridade !== "ok" || JSON.stringify(depois) !== JSON.stringify(antes)) {
    desfazDestino();
    log("[erro] a copia nao confere com a original; desfiz o destino e nao apaguei nada.");
    log(`       integridade: ${integridade}`);
    return 1;
  }
  for (const e of antes.estados) log(`3) conferido: estado "${e.user_id}" salvo em ${e.updated_at} (${e.bytes} bytes, conteudo identico)`);
  log(`   conferido: ${antes.backups.n} backups automaticos (ultimo em ${antes.backups.ultimo}), identicos`);

  // 4) tira a base antiga da pasta do projeto (a copia crua fica no backup)
  for (const s of SUFIXOS) fs.rmSync(ORIGEM + s, { force: true });
  try { fs.rmdirSync(path.dirname(ORIGEM)); } catch {} // remove a pasta se ficou vazia
  log("4) base antiga removida da pasta do projeto (OneDrive).");
  log();
  log("[ok] pronto. Pode abrir o app normalmente.");
  return 0;
}

main().then(
  (codigo) => { process.exitCode = codigo; },
  (erro) => {
    log(`[erro] inesperado: ${(erro && erro.message) || erro}`);
    log("       Os arquivos originais continuam no lugar.");
    process.exitCode = 1;
  }
);
