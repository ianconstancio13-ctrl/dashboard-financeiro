/* =========================================================================
 * pluggy/store.js — Cópia local dos dados da Pluggy (dashboard-financeiro-dados/pluggy.db)
 *
 * A Pluggy pede que as transações sejam copiadas para o sistema de quem
 * consome, não consultadas a cada tela. Esta base acumula o histórico (além
 * dos 12 meses da Pluggy) e NUNCA apaga lançamento: o que some da Pluggy é
 * marcado com removida_em, porque ela apaga e recria transações de cartão
 * perto do fechamento e uma exclusão pode ser revertida depois.
 *
 * Só guarda o que o app usa: da conta, os 4 últimos dígitos; de paymentData,
 * só o nome da contraparte (nada de CPF/CNPJ).
 * ========================================================================= */
import Database from "better-sqlite3";
import path from "node:path";
import fs from "node:fs";
import { DADOS_DIR } from "../dados.js";

export const PLUGGY_DB = process.env.PLUGGY_DB || path.join(DADOS_DIR, "pluggy.db");

const ESQUEMA = `
  CREATE TABLE IF NOT EXISTS itens (
    id                 TEXT PRIMARY KEY,
    banco              TEXT,
    status             TEXT,
    execution_status   TEXT,
    last_updated_at    TEXT,
    consent_expires_at TEXT,
    erro               TEXT,
    lido_em            TEXT,
    sincronizado_ate   TEXT   -- lastUpdatedAt da última cópia completa
  );
  CREATE TABLE IF NOT EXISTS contas (
    id                TEXT PRIMARY KEY,
    item_id           TEXT NOT NULL,
    tipo              TEXT,
    subtipo           TEXT,
    nome              TEXT,
    final             TEXT,   -- 4 últimos dígitos
    saldo             REAL,
    moeda             TEXT,
    limite            REAL,
    limite_disponivel REAL,
    fechamento        TEXT,
    vencimento        TEXT,
    pagamento_minimo  REAL,
    atualizado_em     TEXT
  );
  CREATE TABLE IF NOT EXISTS transacoes (
    id             TEXT PRIMARY KEY,
    conta_id       TEXT NOT NULL,
    item_id        TEXT NOT NULL,
    data           TEXT NOT NULL,  -- como veio (UTC)
    dia            TEXT NOT NULL,  -- AAAA-MM-DD em America/Sao_Paulo
    descricao      TEXT,
    valor          REAL NOT NULL,  -- em reais (moeda da conta), sinal da Pluggy (ver docs/pluggy-notas.md)
    valor_original REAL,           -- compra internacional: valor na moeda original (ex.: US$)
    moeda          TEXT,           -- moeda original da compra
    tipo           TEXT,           -- DEBIT | CREDIT
    status         TEXT,           -- POSTED | PENDING
    categoria      TEXT,
    categoria_id   TEXT,
    tipo_operacao  TEXT,
    parcela        INTEGER,
    parcelas       INTEGER,
    data_compra    TEXT,
    fatura_id      TEXT,
    provider_id    TEXT,
    impressao      TEXT NOT NULL,  -- conta|dia|valor|descrição: reconhece a mesma compra se o id mudar
    contraparte    TEXT,
    visto_primeiro TEXT NOT NULL,
    visto_ultimo   TEXT NOT NULL,
    removida_em    TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_tx_conta_dia ON transacoes(conta_id, dia);
  CREATE INDEX IF NOT EXISTS idx_tx_impressao ON transacoes(impressao);
  CREATE TABLE IF NOT EXISTS faturas (
    id            TEXT PRIMARY KEY,
    conta_id      TEXT NOT NULL,
    vencimento    TEXT,
    fechamento    TEXT,
    total         REAL,
    minimo        REAL,
    moeda         TEXT,
    atualizado_em TEXT
  );
  CREATE TABLE IF NOT EXISTS investimentos (
    id            TEXT PRIMARY KEY,
    item_id       TEXT NOT NULL,
    tipo          TEXT,
    subtipo       TEXT,
    nome          TEXT,
    saldo         REAL,   -- líquido (o que conta para o patrimônio)
    bruto         REAL,
    data          TEXT,
    vencimento    TEXT,
    emissor       TEXT,
    taxa          REAL,
    tipo_taxa     TEXT,
    atualizado_em TEXT,
    removido_em   TEXT
  );
  CREATE TABLE IF NOT EXISTS execucoes (
    id     INTEGER PRIMARY KEY AUTOINCREMENT,
    inicio TEXT NOT NULL,
    fim    TEXT,
    ok     INTEGER NOT NULL DEFAULT 0,
    resumo TEXT              -- JSON só com contagens e avisos
  );
`;

export function abrir(arquivo = PLUGGY_DB) {
  fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  const db = new Database(arquivo);
  db.pragma("journal_mode = WAL");
  db.exec(ESQUEMA);
  // bases criadas nas primeiras versões não têm a coluna do valor original
  if (!db.prepare("PRAGMA table_info(transacoes)").all().some((c) => c.name === "valor_original")) {
    db.exec("ALTER TABLE transacoes ADD COLUMN valor_original REAL");
  }
  return db;
}

// Valor em reais. Compra em outra moeda: a Pluggy manda `amount` na moeda original e `amountInAccountCurrency`
// convertido; o sinal vem do `amount`.
export function valorEmReais(t, moedaConta = "BRL") {
  const estrangeira = t.currencyCode && t.currencyCode !== moedaConta;
  const convertido = t.amountInAccountCurrency;
  if (estrangeira && convertido != null && Number.isFinite(Number(convertido))) {
    return { valor: Math.sign(Number(t.amount) || 1) * Math.abs(Number(convertido)), valorOriginal: Number(t.amount), semConversao: false };
  }
  return { valor: Number(t.amount), valorOriginal: estrangeira ? Number(t.amount) : null, semConversao: Boolean(estrangeira) };
}

/* ---------------- normalização ---------------- */
const FMT_DIA = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });

// Dia no fuso de São Paulo (a Pluggy manda UTC: 00h30 do dia 5 em UTC é dia 4 aqui)
export function diaLocal(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso || "").slice(0, 10) : FMT_DIA.format(d);
}

export function impressao(contaId, dia, valor, descricao) {
  const desc = String(descricao || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  return `${contaId}|${dia}|${Number(valor).toFixed(2)}|${desc}`;
}

// Rótulo do banco a partir dos nomes das contas (no MeuPluggy o conector é sempre "MeuPluggy")
export function rotuloBanco(contas) {
  const nomes = contas.map((c) => `${c.name || ""} ${c.marketingName || ""}`).join(" ");
  if (/nu pagamentos|nubank/i.test(nomes)) return "Nubank";
  if (/ita[uú]/i.test(nomes)) return "Itaú";
  if (/bradesco/i.test(nomes)) return "Bradesco";
  if (/porto/i.test(nomes)) return "Porto Seguro";
  return (contas[0] && contas[0].name) || null;
}

export function linhaTransacao(t, contaId, itemId, moedaConta = "BRL") {
  const dia = diaLocal(t.date);
  const cc = t.creditCardMetadata || {};
  const pd = t.paymentData || {};
  const lado = t.type === "DEBIT" ? pd.receiver : pd.payer;
  const { valor, valorOriginal } = valorEmReais(t, moedaConta);
  return {
    id: t.id, conta_id: contaId, item_id: itemId, data: t.date, dia,
    descricao: t.description ?? null, valor, valor_original: valorOriginal, moeda: t.currencyCode ?? null,
    tipo: t.type ?? null, status: t.status ?? null,
    categoria: t.category ?? null, categoria_id: t.categoryId ?? null,
    tipo_operacao: t.operationType ?? null,
    parcela: cc.installmentNumber ?? null, parcelas: cc.totalInstallments ?? null,
    data_compra: cc.purchaseDate ?? null, fatura_id: cc.billId ?? null,
    provider_id: t.providerId ?? null,
    impressao: impressao(contaId, dia, valor, t.description),
    contraparte: (lado && lado.name) || null,
  };
}

export function linhaConta(c, itemId, agora) {
  const cd = c.creditData || {};
  return {
    id: c.id, item_id: itemId, tipo: c.type ?? null, subtipo: c.subtype ?? null,
    nome: c.marketingName || c.name || null,
    final: c.number ? String(c.number).replace(/\D/g, "").slice(-4) || null : null,
    saldo: c.balance ?? null, moeda: c.currencyCode ?? null,
    limite: cd.creditLimit ?? null, limite_disponivel: cd.availableCreditLimit ?? null,
    fechamento: cd.balanceCloseDate ?? null, vencimento: cd.balanceDueDate ?? null,
    pagamento_minimo: cd.minimumPayment ?? null, atualizado_em: agora,
  };
}

export function linhaFatura(f, contaId, agora) {
  return {
    id: f.id, conta_id: contaId, vencimento: f.dueDate ?? null, fechamento: f.billClosingDate ?? null,
    total: f.totalAmount ?? null, minimo: f.minimumPaymentAmount ?? null,
    moeda: f.totalAmountCurrencyCode || f.currencyCode || null, atualizado_em: agora,
  };
}

export function linhaInvestimento(i, itemId, agora) {
  return {
    id: i.id, item_id: itemId, tipo: i.type ?? null, subtipo: i.subtype ?? null, nome: i.name ?? null,
    saldo: i.balance ?? null, bruto: i.amount ?? null, data: i.date ?? null, vencimento: i.dueDate ?? null,
    emissor: i.issuer ?? null, taxa: i.rate ?? null, tipo_taxa: i.rateType ?? null, atualizado_em: agora,
  };
}

/* ---------------- gravação ---------------- */
export function gravador(db) {
  const st = {
    item: db.prepare(`INSERT INTO itens (id, banco, status, execution_status, last_updated_at, consent_expires_at, erro, lido_em)
      VALUES (@id, @banco, @status, @execution_status, @last_updated_at, @consent_expires_at, @erro, @lido_em)
      ON CONFLICT(id) DO UPDATE SET banco = COALESCE(excluded.banco, itens.banco), status = excluded.status,
        execution_status = excluded.execution_status, last_updated_at = excluded.last_updated_at,
        consent_expires_at = excluded.consent_expires_at, erro = excluded.erro, lido_em = excluded.lido_em`),
    sincronizado: db.prepare("UPDATE itens SET sincronizado_ate = ? WHERE id = ?"),
    conta: db.prepare(`INSERT INTO contas VALUES (@id, @item_id, @tipo, @subtipo, @nome, @final, @saldo, @moeda,
        @limite, @limite_disponivel, @fechamento, @vencimento, @pagamento_minimo, @atualizado_em)
      ON CONFLICT(id) DO UPDATE SET item_id = excluded.item_id, tipo = excluded.tipo, subtipo = excluded.subtipo,
        nome = excluded.nome, final = excluded.final, saldo = excluded.saldo, moeda = excluded.moeda,
        limite = excluded.limite, limite_disponivel = excluded.limite_disponivel, fechamento = excluded.fechamento,
        vencimento = excluded.vencimento, pagamento_minimo = excluded.pagamento_minimo, atualizado_em = excluded.atualizado_em`),
    txAntes: db.prepare("SELECT dia, valor, descricao, status, categoria, removida_em FROM transacoes WHERE id = ?"),
    tx: db.prepare(`INSERT INTO transacoes (id, conta_id, item_id, data, dia, descricao, valor, valor_original, moeda, tipo, status,
        categoria, categoria_id, tipo_operacao, parcela, parcelas, data_compra, fatura_id, provider_id, impressao,
        contraparte, visto_primeiro, visto_ultimo, removida_em)
      VALUES (@id, @conta_id, @item_id, @data, @dia, @descricao, @valor, @valor_original, @moeda, @tipo, @status, @categoria,
        @categoria_id, @tipo_operacao, @parcela, @parcelas, @data_compra, @fatura_id, @provider_id, @impressao,
        @contraparte, @agora, @agora, NULL)
      ON CONFLICT(id) DO UPDATE SET conta_id = excluded.conta_id, item_id = excluded.item_id, data = excluded.data,
        dia = excluded.dia, descricao = excluded.descricao, valor = excluded.valor, valor_original = excluded.valor_original, moeda = excluded.moeda,
        tipo = excluded.tipo, status = excluded.status, categoria = excluded.categoria,
        categoria_id = excluded.categoria_id, tipo_operacao = excluded.tipo_operacao, parcela = excluded.parcela,
        parcelas = excluded.parcelas, data_compra = excluded.data_compra, fatura_id = excluded.fatura_id,
        provider_id = excluded.provider_id, impressao = excluded.impressao, contraparte = excluded.contraparte,
        visto_ultimo = excluded.visto_ultimo, removida_em = NULL`),
    // some da Pluggy dentro do período que ela devolveu: marca, nunca apaga
    marcarRemovidas: db.prepare(`UPDATE transacoes SET removida_em = @agora
      WHERE conta_id = @conta AND removida_em IS NULL AND visto_ultimo < @agora AND dia BETWEEN @de AND @ate`),
    fatura: db.prepare(`INSERT INTO faturas VALUES (@id, @conta_id, @vencimento, @fechamento, @total, @minimo, @moeda, @atualizado_em)
      ON CONFLICT(id) DO UPDATE SET conta_id = excluded.conta_id, vencimento = excluded.vencimento,
        fechamento = excluded.fechamento, total = excluded.total, minimo = excluded.minimo, moeda = excluded.moeda,
        atualizado_em = excluded.atualizado_em`),
    inv: db.prepare(`INSERT INTO investimentos VALUES (@id, @item_id, @tipo, @subtipo, @nome, @saldo, @bruto, @data,
        @vencimento, @emissor, @taxa, @tipo_taxa, @atualizado_em, NULL)
      ON CONFLICT(id) DO UPDATE SET item_id = excluded.item_id, tipo = excluded.tipo, subtipo = excluded.subtipo,
        nome = excluded.nome, saldo = excluded.saldo, bruto = excluded.bruto, data = excluded.data,
        vencimento = excluded.vencimento, emissor = excluded.emissor, taxa = excluded.taxa,
        tipo_taxa = excluded.tipo_taxa, atualizado_em = excluded.atualizado_em, removido_em = NULL`),
    marcarInvRemovidos: db.prepare("UPDATE investimentos SET removido_em = @agora WHERE item_id = @item AND removido_em IS NULL AND atualizado_em < @agora"),
  };

  // Grava tudo de um item numa transação só: se algo falhar, nada daquele banco muda.
  const gravarItem = db.transaction(({ itemId, sincronizadoAte, contas, porConta, faturas, investimentos, reconciliar, agora }) => {
    const n = { contas: 0, novas: 0, alteradas: 0, reativadas: 0, removidas: 0, faturas: 0, investimentos: 0, investimentosRemovidos: 0 };
    for (const c of contas) { st.conta.run(c); n.contas++; }
    for (const { contaId, linhas, completo } of porConta) {
      for (const l of linhas) {
        const antes = st.txAntes.get(l.id);
        if (!antes) n.novas++;
        else if (antes.removida_em) n.reativadas++;
        else if (antes.dia !== l.dia || antes.valor !== l.valor || antes.descricao !== l.descricao || antes.status !== l.status || antes.categoria !== l.categoria) n.alteradas++;
        st.tx.run({ ...l, agora });
      }
      // só reconcilia com a lista completa e não vazia (vazio pode ser falha, não "sem movimento")
      if (reconciliar && completo && linhas.length) {
        const dias = linhas.map((l) => l.dia).sort();
        n.removidas += st.marcarRemovidas.run({ conta: contaId, agora, de: dias[0], ate: dias[dias.length - 1] }).changes;
      }
    }
    for (const f of faturas) { st.fatura.run(f); n.faturas++; }
    for (const i of investimentos) { st.inv.run(i); n.investimentos++; }
    if (investimentos.length) n.investimentosRemovidos = st.marcarInvRemovidos.run({ item: itemId, agora }).changes;
    st.sincronizado.run(sincronizadoAte, itemId);
    return n;
  });

  return {
    registrarItem: (linha) => st.item.run(linha),
    gravarItem,
    itemSalvo: (itemId) => db.prepare("SELECT banco, sincronizado_ate FROM itens WHERE id = ?").get(itemId) || {},
    iniciarExecucao: (inicio) => db.prepare("INSERT INTO execucoes (inicio) VALUES (?)").run(inicio).lastInsertRowid,
    concluirExecucao: (id, ok, resumo) => db.prepare("UPDATE execucoes SET fim = ?, ok = ?, resumo = ? WHERE id = ?").run(new Date().toISOString(), ok ? 1 : 0, JSON.stringify(resumo), id),
  };
}
