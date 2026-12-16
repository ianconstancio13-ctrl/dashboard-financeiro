/* =========================================================================
 * db.js — Camada de dados (SQLite via better-sqlite3)
 *
 * Guarda o "estado" do app como um documento JSON por usuário, com uma
 * tabela de backups automáticos. É um repositório isolado: para migrar
 * para PostgreSQL, basta reimplementar `repo` usando `pg` (TEXT -> JSONB)
 * e o resto da API não muda.
 * ========================================================================= */
import Database from "better-sqlite3";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";
import { DADOS_DIR } from "./dados.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// A base fica na pasta de dados, fora do OneDrive (ver dados.js).
export const DB_PATH = process.env.DB_PATH || path.join(DADOS_DIR, "financeiro.db");
// Onde a base ficava nas primeiras versões (dentro do projeto)
export const DB_ANTIGO = path.join(__dirname, "..", "data", "financeiro.db");

// Nunca criar uma base vazia se a antiga ainda não foi movida: o app trocaria
// os dados reais pelos de exemplo.
if (!process.env.DB_PATH && !fs.existsSync(DB_PATH) && fs.existsSync(DB_ANTIGO)) {
  console.error("\n  A base do app ainda esta na pasta antiga:\n  " + DB_ANTIGO);
  console.error("  Mova para " + DB_PATH + " com:  node server\\scripts\\mover_base.js\n");
  process.exit(1);
}
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL");

db.exec(`
  CREATE TABLE IF NOT EXISTS app_state (
    user_id    TEXT PRIMARY KEY,
    data       TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS state_backups (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    TEXT NOT NULL,
    data       TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_backups_user ON state_backups(user_id, id);
`);

const KEEP_BACKUPS = 30;

const stmts = {
  get: db.prepare("SELECT data, updated_at FROM app_state WHERE user_id = ?"),
  upsert: db.prepare(`
    INSERT INTO app_state (user_id, data, updated_at) VALUES (@user, @data, @now)
    ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at
  `),
  del: db.prepare("DELETE FROM app_state WHERE user_id = ?"),
  addBackup: db.prepare("INSERT INTO state_backups (user_id, data, created_at) VALUES (?, ?, ?)"),
  prune: db.prepare(`
    DELETE FROM state_backups
    WHERE user_id = ? AND id NOT IN (
      SELECT id FROM state_backups WHERE user_id = ? ORDER BY id DESC LIMIT ?
    )
  `),
  listBackups: db.prepare("SELECT id, created_at, length(data) AS size FROM state_backups WHERE user_id = ? ORDER BY id DESC"),
  getBackup: db.prepare("SELECT data, created_at FROM state_backups WHERE user_id = ? AND id = ?"),
};

// salva estado + cria snapshot de backup, em uma transação. Com baseUpdatedAt, só grava se
// ninguém salvou depois (outro aparelho com dados mais novos): senão devolve o conflito.
const saveTx = db.transaction((userId, json, now, baseUpdatedAt) => {
  if (baseUpdatedAt !== undefined) {
    const atual = stmts.get.get(userId);
    if (atual && atual.updated_at !== baseUpdatedAt) return { conflict: true, updatedAt: atual.updated_at };
  }
  stmts.upsert.run({ user: userId, data: json, now });
  stmts.addBackup.run(userId, json, now);
  stmts.prune.run(userId, userId, KEEP_BACKUPS);
  return { updatedAt: now };
});

export const repo = {
  getState(userId) {
    const row = stmts.get.get(userId);
    return row ? { state: JSON.parse(row.data), updatedAt: row.updated_at } : { state: null, updatedAt: null };
  },
  saveState(userId, dataObj, baseUpdatedAt) {
    return saveTx(userId, JSON.stringify(dataObj), new Date().toISOString(), baseUpdatedAt);
  },
  deleteState(userId) {
    stmts.del.run(userId);
  },
  listBackups(userId) {
    return stmts.listBackups.all(userId);
  },
  getBackup(userId, id) {
    const row = stmts.getBackup.get(userId, id);
    return row ? { state: JSON.parse(row.data), createdAt: row.created_at } : null;
  },
};

export default db;
