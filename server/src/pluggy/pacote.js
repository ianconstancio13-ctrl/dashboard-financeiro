/* =========================================================================
 * pluggy/pacote.js — Traduz a cópia local (pluggy.db) para o formato do app
 *
 * O app aplica o pacote sozinho quando abre (assets/js/import-pluggy.js).
 * Regras (ver docs/pluggy-notas.md):
 * - Sinal: na conta, saída vem negativa; no cartão, compra vem positiva.
 *   No app, gasto é positivo e entrada é negativa.
 * - Fatura do app = mês do FECHAMENTO (o Nubank às vezes vence no dia 2 do
 *   mês seguinte; pelo vencimento haveria mês com duas faturas e mês sem).
 *   Fatura fechada usa o total da Pluggy (inclui parcelamentos de fatura que
 *   não aparecem como compras). A fatura ainda aberta é ESTIMADA: compras e
 *   parcelas do ciclo (do dia do fechamento até a véspera do próximo) menos o
 *   que foi pago além da fatura fechada. Só vai até a última compra que o
 *   banco já mandou para a Pluggy (o Nubank costuma atrasar alguns dias).
 * - Parcelas: cada compra parcelada vira um plano {total, valor, 1º mês}.
 * - Lançamentos com data futura (parcelas a vencer) não entram nas
 *   estatísticas; entram nas parcelas.
 * ========================================================================= */
import crypto from "node:crypto";
import { diaLocal } from "./store.js";

// Categoria da Pluggy -> categoria do app. null = o app decide pela descrição.
const CATEGORIAS = {
  "Transfers": "Transferências", "Transfer - PIX": "Transferências", "Transfer - TED": "Transferências",
  "Same person transfer": "Transferência entre contas", "Transfer - Internal": "Transferência entre contas",
  "Transfer - Bank Slip": "Contas",
  "Credit card payment": "Pagamento de fatura",
  "Automatic investment": "Investimentos", "Investments": "Investimentos",
  "Proceeds interests and dividends": "Rendimentos",
  "Loans and financing": "Empréstimos", "Loans": "Empréstimos", "Financing": "Empréstimos",
  "Interests charged": "Tarifas e juros", "Bank fees": "Tarifas e juros", "Tax on financial operations": "Tarifas e juros", "Taxes": "Tarifas e juros",
  "Salary": "Receitas", "Non-recurring income": "Receitas", "Entrepreneurial activities": "Receitas", "Cashback": "Receitas",
  "Services": "Serviços",
  "Shopping": "Compras", "Online shopping": "Compras", "Bookstore": "Compras", "Houseware": "Compras", "Sports goods": "Compras", "Office supplies": "Compras",
  // Roupas. "Sports goods" fica em Compras (tem equipamento): o app tira Centauro, Nike etc. de Compras pelo nome
  // da loja (App.Import.refinar)
  "Clothing": "Roupas",
  "Electronics": "Eletrônicos",
  // Serviço digital não é assinatura só por ser digital: vai para Serviços e o app acha o tipo pelo nome
  // (App.Import.refinar: IA, Entretenimento digital, Marketing, streaming)
  "Digital services": "Serviços", "Music streaming": "Assinaturas", "Video streaming": "Assinaturas",
  "Taxi and ride-hailing": "Transporte", "Parking": "Transporte", "Gas stations": "Transporte", "Public transportation": "Transporte", "Tolls": "Transporte", "Tolls and in vehicle payment": "Transporte",
  "Vehicle maintenance": "Veículo", "Automotive": "Veículo",
  "Groceries": "Alimentação", "Eating out": "Alimentação", "Food delivery": "Alimentação",
  "Telecommunications": "Contas", "Internet": "Contas", "Mobile": "Contas", "Utilities": "Contas", "Housing": "Moradia", "Rent": "Moradia",
  "Pharmacy": "Saúde", "Healthcare": "Saúde", "Hospital clinics and labs": "Saúde", "Dentist": "Saúde", "Optometry": "Saúde", "Gyms and fitness centers": "Saúde", "Wellness and fitness": "Saúde",
  "School": "Educação", "University": "Educação", "Education": "Educação",
  "Accomodation": "Viagens", "Accommodation": "Viagens", "Airport and airlines": "Viagens", "Travel": "Viagens",
  "Cinema, theater and concerts": "Lazer", "Tickets": "Lazer", "Leisure": "Lazer",
  "Donations": "Doações",
};

// Pix/boleto da conta para a administradora do cartão Porto (fora do Open Finance): a Pluggy
// chama de "Loans and financing", mas é o pagamento da fatura.
const PAGA_FATURA_DE_FORA = /PORTOSEG/i;

// Parcela de empréstimo/financiamento debitada na conta: o banco marca OPERACAO_CREDITO, mas a
// categoria da Pluggy varia (o débito automático "PARCELA OPER CREDITO" pode vir como
// "Shopping" e entraria nos gastos como compra). O IOF do cheque especial
// também vem como OPERACAO_CREDITO e continua sendo tarifa.
const PARCELA_DE_CREDITO = /PARC|EMPR[EÉ]ST|FINANC|CONTRATO/i;

// Pix no crédito (Nubank): o cartão cobra o Pix (operação OPERACOES_CREDITO_CONTRATADAS_CARTAO), mas a Pluggy
// chama de "Transfers"/"Transfer - PIX" e o app tirava dos gastos. É gasto no cartão. Na conta o mesmo valor entra
// ("Valor adicionado... PIX no Crédito") e sai (o Pix): os dois se anulam e continuam como transferência.
const PIX_NO_CREDITO = "OPERACOES_CREDITO_CONTRATADAS_CARTAO";
// data da compra (data_compra da Pluggy vem com hora; só a data já vale como está)
const diaDaCompra = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(String(s)) ? String(s) : diaLocal(s));
const categoriaDoCartao = (tipoConta, operacao, categoria) =>
  tipoConta === "CREDIT" && operacao === PIX_NO_CREDITO && (!categoria || categoria === "Transferências") ? "Pix no crédito" : categoria;

/* Pix no crédito: liga as três pontas da mesma operação.
 * - Cobrança no cartão (ou as parcelas de um Pix parcelado) -> crédito "Valor adicionado ... PIX no
 *   Crédito" na conta: à vista, no dia da cobrança (±1 dia, até 30% a mais); parcelado, no dia da compra
 *   (total das N parcelas, até 60% a mais). Qualquer categoria da Pluggy: "Transfers", as parcelas que
 *   vêm como "Parcelamento de Compra", um Uber (Taxi)... Antes só as "Transfers"
 *   eram reconhecidas, e o resto contava em dobro com o Pix da conta. Descontos e
 *   tarifas (Bank fees) ficam de fora.
 * - Crédito -> o Pix que saiu da mesma conta no mesmo dia (±1), com o mesmo valor.
 * Devolve cobrancas: id da cobrança -> { principal (o Pix; 1/N se parcelado), pix (id do Pix na conta ou
 * null) } e pix: id do Pix na conta -> { cartao (conta do cartão), parcelas, cobrado (todas as parcelas),
 * juros, cobrancas }. Sem crédito correspondente (ex.: antes do começo do extrato da conta), nada muda. */
function parearPixNoCredito(db) {
  const creditos = db.prepare(`SELECT t.id, t.conta_id, t.dia, t.valor FROM transacoes t JOIN contas c ON c.id = t.conta_id
    WHERE c.tipo = 'BANK' AND t.valor > 0 AND t.removida_em IS NULL AND t.descricao LIKE '%PIX no Cr%dito%' ORDER BY t.dia, t.id`).all();
  const todas = db.prepare(`SELECT t.id, t.conta_id, t.dia, t.data_compra, t.valor, t.parcela, t.parcelas, t.descricao FROM transacoes t JOIN contas c ON c.id = t.conta_id
    WHERE c.tipo = 'CREDIT' AND t.valor > 0 AND t.removida_em IS NULL AND t.tipo_operacao = ? AND coalesce(t.categoria, '') <> 'Bank fees'
    ORDER BY t.dia, t.id`).all(PIX_NO_CREDITO);
  const dias = (a, b) => Math.abs((new Date(a + "T12:00:00Z") - new Date(b + "T12:00:00Z")) / 864e5);
  // unidades: cada cobrança à vista, ou as parcelas do mesmo Pix (mesmo dia da compra e mesmo valor)
  const parcelado = (t) => t.parcelas > 1 || /^parcelamento de compra/i.test(t.descricao || "");
  const unidades = todas.filter((t) => !parcelado(t)).map((t) => ({ itens: [t], dia: t.dia, total: t.valor, n: 1, folga: 0.3 }));
  const grupos = new Map();
  for (const t of todas.filter(parcelado)) {
    const k = (t.data_compra ? diaDaCompra(t.data_compra) : t.dia) + "|" + t.valor;
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(t);
  }
  for (const [k, itens] of grupos) {
    const n = Math.max(itens.length, ...itens.map((t) => Number(t.parcelas) || 1), ...itens.map((t) => Number(t.parcela) || 1));
    unidades.push({ itens, dia: k.split("|")[0], total: r2(itens[0].valor * n), n, folga: 0.6 });
  }
  // pares possíveis, do mais provável (mesmo dia, menor diferença) para o menos; cada um usado uma vez
  const pares = [];
  unidades.forEach((u, ui) => creditos.forEach((c, ci) => {
    const d = dias(c.dia, u.dia);
    if (d <= 1 && c.valor <= u.total + 0.001 && u.total - c.valor <= c.valor * u.folga) pares.push({ ui, ci, nota: d * 10 + (u.total - c.valor) / c.valor });
  }));
  pares.sort((a, b) => a.nota - b.nota);
  const usadaU = new Set(), usadoC = new Set(), ligados = [];
  for (const p of pares) {
    if (usadaU.has(p.ui) || usadoC.has(p.ci)) continue;
    usadaU.add(p.ui); usadoC.add(p.ci); ligados.push(p);
  }
  // o Pix que saiu da conta: mesma conta, mesmo valor, de preferência no mesmo dia
  const saidas = db.prepare(`SELECT t.id, t.conta_id, t.dia, t.valor FROM transacoes t JOIN contas c ON c.id = t.conta_id
    WHERE c.tipo = 'BANK' AND t.valor < 0 AND t.removida_em IS NULL AND coalesce(t.descricao, '') NOT LIKE '%PIX no Cr%dito%'
    ORDER BY t.dia, t.id`).all();
  const saidaUsada = new Set();
  const cobrancas = new Map(), pix = new Map();
  ligados.sort((a, b) => creditos[a.ci].dia.localeCompare(creditos[b.ci].dia) || a.ci - b.ci);
  for (const { ui, ci } of ligados) {
    const c = creditos[ci], u = unidades[ui];
    const s = saidas.filter((x) => !saidaUsada.has(x.id) && x.conta_id === c.conta_id && dias(x.dia, c.dia) <= 1 && Math.abs(-x.valor - c.valor) < 0.005)
      .sort((a, b) => dias(a.dia, c.dia) - dias(b.dia, c.dia))[0];
    if (s) saidaUsada.add(s.id);
    const principal = r2(c.valor / u.n);
    u.itens.forEach((t) => cobrancas.set(t.id, { principal, pix: s ? s.id : null }));
    if (s) pix.set(s.id, { cartao: u.itens[0].conta_id, parcelas: u.n, cobrado: u.total, juros: r2(u.total - c.valor), cobrancas: u.itens.map((t) => t.id) });
  }
  return { cobrancas, pix };
}

const r2 = (n) => Math.round(Number(n) * 100) / 100;
const mes = (dia) => dia.slice(0, 7);
function somarMeses(ym, k) {
  const [y, m] = ym.split("-").map(Number);
  const t = y * 12 + (m - 1) + k;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}
function difMeses(a, b) {
  const [ya, ma] = a.split("-").map(Number);
  const [yb, mb] = b.split("-").map(Number);
  return (ya - yb) * 12 + (ma - mb);
}
function diaDoMes(ym, dia) {
  const [y, m] = ym.split("-").map(Number);
  const ultimo = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${ym}-${String(Math.min(dia, ultimo)).padStart(2, "0")}`;
}
// Mês (do fechamento) da fatura em que cai um lançamento do dia `dia`. O próprio
// dia do fechamento já é da fatura seguinte: o Nubank lança ali as parcelas novas.
const mesDaFatura = (dia, diaFech) => (Number(dia.slice(8, 10)) >= diaFech ? somarMeses(mes(dia), 1) : mes(dia));
// O Nubank lança a compra em loja no dia SEGUINTE ao da compra: é essa data que a fatura e o CSV mostram, e é ela
// que decide a fatura (comprou dia 20, lança dia 21 = a próxima). O app mostra o dia da compra e guarda este em
// dataLancamento. Na Pluggy, a compra em loja vem com a hora da autorização terminada em ".001Z"; cobranças do
// próprio Nubank vêm com milissegundos reais e entram no mesmo dia, como tarifas e pagamentos; data à meia-noite
// já é a do lançamento.
const PROPRIO_NUBANK = /nubank|nutag|nupay|nucel/i;
function proximoDia(dia) {
  const d = new Date(dia + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
export function diaDeLancamento(t, conta) {
  if (!conta || conta.tipo !== "CREDIT" || conta.banco !== "Nubank" || t.tipo_operacao !== "PAGAMENTO") return t.dia;
  if (!/\.001Z$/.test(t.data || "") || PROPRIO_NUBANK.test(t.descricao || "")) return t.dia;
  return proximoDia(t.dia);
}
const diaAnterior = (dia) => { const d = new Date(dia + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };

// Valor mais frequente (vencimento cai no dia 2 quando o dia 28 é feriado/fim de semana)
function moda(valores) {
  const n = new Map();
  for (const v of valores) n.set(v, (n.get(v) || 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
}
const limparNome = (d) => String(d || "").replace(/\s*[-–]?\s*\d+\s*\/\s*\d+\s*$/, "").trim() || "(sem descrição)";

function classeInvestimento(i) {
  if (i.tipo === "FIXED_INCOME" || i.tipo === "COE") return "Renda fixa";
  if (i.tipo === "EQUITY" || i.tipo === "ETF") return "Ações";
  if (/PREVID|PGBL|VGBL|RETIRE/i.test(i.subtipo || "")) return "Previdência";
  if (i.tipo === "MUTUAL_FUND") return "Fundos";
  return "Outros";
}

export function montarPacote(db, { hoje = new Date() } = {}) {
  const hojeDia = diaLocal(hoje.toISOString());
  const itens = db.prepare("SELECT * FROM itens ORDER BY banco").all();
  const contas = db.prepare("SELECT c.*, i.banco FROM contas c JOIN itens i ON i.id = c.item_id ORDER BY i.banco, c.tipo, c.subtipo").all();

  // Rótulo de cada conta no app ("Nubank Conta", "Nubank" para o cartão...)
  const rotulos = new Map();
  for (const c of contas) {
    const banco = c.banco || "Banco";
    let r;
    if (c.tipo === "CREDIT") {
      const varios = contas.filter((x) => x.item_id === c.item_id && x.tipo === "CREDIT").length > 1;
      r = varios && c.final ? `${banco} ${c.final}` : banco;
    } else {
      r = `${banco} ${c.subtipo === "SAVINGS_ACCOUNT" ? "Poupança" : "Conta"}`;
    }
    rotulos.set(c.id, r);
  }

  // Em que fatura cai cada lançamento do cartão: vale a ligação do banco (fatura_id);
  // sem ela, e nos pagamentos, o ciclo da data = [fechamento anterior, fechamento).
  const ciclos = new Map();
  for (const c of contas.filter((x) => x.tipo === "CREDIT")) {
    const fech = db.prepare("SELECT id, fechamento FROM faturas WHERE conta_id = ? AND fechamento IS NOT NULL ORDER BY fechamento").all(c.id)
      .map((f) => ({ id: f.id, dia: f.fechamento.slice(0, 10) }));
    if (!fech.length) continue;
    const porId = new Map(fech.map((f) => [f.id, mes(f.dia)]));
    const ultimo = fech[fech.length - 1].dia;
    const diaFech = Number(ultimo.slice(8, 10));
    const aberto = somarMeses(mes(ultimo), 1);
    const proximo = diaDoMes(aberto, diaFech);
    const porData = (dia) => (dia >= proximo ? mesDaFatura(dia, diaFech) : dia >= ultimo ? aberto : mes(fech.find((x) => dia < x.dia).dia));
    ciclos.set(c.id, (t, dia) => (t.tipo_operacao !== "PAGAMENTO_FATURA" && t.fatura_id && porId.get(t.fatura_id)) || porData(dia));
  }

  // Lançamentos para as estatísticas (sem os de data futura). A Pluggy repete o
  // pagamento de fatura como PENDING e POSTED: fica só o POSTED.
  const pagamentoLancado = new Set(db.prepare(`SELECT conta_id, dia, valor FROM transacoes
    WHERE removida_em IS NULL AND status = 'POSTED' AND tipo_operacao = 'PAGAMENTO_FATURA'`).all().map((r) => `${r.conta_id}|${r.dia}|${r.valor}`));
  const transacoes = [];
  const pixCredito = parearPixNoCredito(db);
  for (const t of db.prepare("SELECT * FROM transacoes WHERE removida_em IS NULL AND dia <= ? ORDER BY dia, id").iterate(hojeDia)) {
    const c = contas.find((x) => x.id === t.conta_id);
    if (!c) continue;
    if (t.status === "PENDING" && t.tipo_operacao === "PAGAMENTO_FATURA" && pagamentoLancado.has(`${t.conta_id}|${t.dia}|${t.valor}`)) continue;
    const lancado = diaDeLancamento(t, c);
    // Data que o app mostra: a da compra. A fatura continua pela data de lançamento, que fica em dataLancamento.
    // Parcela 2 em diante não é compra: vale o dia em que ela é lançada.
    const dia = t.parcelas > 1 && t.parcela > 1 ? lancado : t.dia;
    const tx = {
      id: `pluggy-${t.id}`, date: dia, title: t.descricao || "(sem descrição)",
      amount: r2(c.tipo === "BANK" ? -t.valor : t.valor),
      card: rotulos.get(c.id), category: t.valor > 0 ? categoriaDoCartao(c.tipo, t.tipo_operacao, CATEGORIAS[t.categoria] || null) : CATEGORIAS[t.categoria] || null, source: "pluggy",
    };
    if (c.tipo === "BANK" && t.valor < 0 && PAGA_FATURA_DE_FORA.test(t.descricao || "")) tx.category = "Pagamento de fatura";
    else if (c.tipo === "BANK" && t.valor < 0 && t.tipo_operacao === "OPERACAO_CREDITO" && PARCELA_DE_CREDITO.test(t.descricao || "")) tx.category = "Empréstimos";
    if (t.status === "PENDING") tx.pending = true;
    if (t.categoria) tx.categoriaBanco = t.categoria; // a original da Pluggy: de onde veio a classificação (classificacao.js)
    if (lancado !== dia) tx.dataLancamento = lancado; // o dia em que o Nubank lança na fatura
    // Parcela: o dia da compra original (data_compra da Pluggy), para separar em Gastos a parcela de compra feita
    // no período da parcela de compra antiga
    if (t.parcelas > 1 && t.data_compra) {
      const compra = diaDaCompra(t.data_compra);
      if (compra !== dia) tx.dataCompra = compra;
    }
    if (ciclos.has(c.id)) tx.fatura = ciclos.get(c.id)(t, lancado);
    if (t.parcelas > 1 && t.parcela >= 1) tx.parcela = t.parcela + "/" + t.parcelas;
    transacoes.push(tx);
    // Pix no crédito: o gasto é o Pix que saiu da conta (com a categoria dele). No cartão, a cobrança só
    // paga o crédito: fica com o valor do Pix, marcada (cobrancaDePix: não conta como gasto, mas entra na
    // fatura), e os juros viram um lançamento à parte (Tarifas e juros, jurosDePix). O Pix da conta leva o
    // resumo para o detalhe (pixNoCredito). Cobrança sem o Pix na conta: só separa os juros, como antes.
    const pc = pixCredito.cobrancas.get(t.id);
    if (pc) {
      const juros = r2(tx.amount - pc.principal);
      if (juros >= 0.01) {
        tx.amount = pc.principal;
        const j = Object.assign({}, tx, { id: tx.id + "-juros", title: "Juros do Pix no crédito" + (tx.parcela ? " " + tx.parcela : ""), amount: juros, category: "Tarifas e juros" });
        if (pc.pix) j.jurosDePix = `pluggy-${pc.pix}`;
        transacoes.push(j);
      }
      if (pc.pix) { tx.cobrancaDePix = `pluggy-${pc.pix}`; tx.category = "Transferência entre contas"; }
    }
    const px = pixCredito.pix.get(t.id);
    if (px) tx.pixNoCredito = { cartao: rotulos.get(px.cartao) || null, parcelas: px.parcelas, cobrado: px.cobrado, juros: px.juros, cobrancas: px.cobrancas.map((id) => `pluggy-${id}`) };
  }

  // Cartões ativos: faturas, fatura aberta estimada e parcelas
  const cartoes = [];
  const parcelas = [];
  const limiteAtivo = diaLocal(new Date(hoje.getTime() - 70 * 864e5).toISOString());
  for (const c of contas.filter((x) => x.tipo === "CREDIT")) {
    const faturas = db.prepare("SELECT * FROM faturas WHERE conta_id = ? AND fechamento IS NOT NULL ORDER BY fechamento").all(c.id);
    const recente = db.prepare("SELECT max(dia) d FROM transacoes WHERE conta_id = ? AND removida_em IS NULL AND dia <= ?").get(c.id, hojeDia).d;
    const ultima = faturas[faturas.length - 1];
    const ativo = (ultima && ultima.fechamento.slice(0, 10) >= limiteAtivo) || (recente && recente >= limiteAtivo);
    if (!ativo || !ultima) continue;

    const nome = rotulos.get(c.id);
    const recentes = faturas.slice(-6);
    const vencimentos = recentes.filter((f) => f.vencimento).map((f) => Number(f.vencimento.slice(8, 10)));
    const dueDay = vencimentos.length ? moda(vencimentos) : null;

    // Pagamentos num ciclo. A Pluggy repete cada um (PENDING e POSTED): cada dia+valor conta uma vez.
    const pagosEntre = (de, ate) => r2(-(db.prepare(`SELECT sum(valor * n) s FROM (SELECT dia, valor, max(n) n FROM (
        SELECT dia, valor, status, count(*) n FROM transacoes WHERE conta_id = ? AND removida_em IS NULL
          AND tipo_operacao = 'PAGAMENTO_FATURA' AND dia >= ? AND dia < ? GROUP BY dia, valor, status)
      GROUP BY dia, valor)`).get(c.id, de, ate).s || 0));
    // Composição (para o detalhe da fatura no app): compras e encargos ligados a ela, menos o
    // que foi pago além da fatura anterior (o banco abate esse crédito), dá o total. O que
    // sobrar (centavos, ou o começo da janela de dados) fica em "ajuste".
    const porMes = new Map();
    faturas.forEach((f, i) => {
      const fechamento = f.fechamento.slice(0, 10);
      const anterior = faturas[i - 1];
      const compras = r2(db.prepare(`SELECT sum(valor) s FROM transacoes WHERE fatura_id = ? AND removida_em IS NULL
        AND coalesce(tipo_operacao, '') <> 'PAGAMENTO_FATURA'`).get(f.id).s || 0);
      const pagos = pagosEntre(anterior ? anterior.fechamento.slice(0, 10) : "0000-00-00", fechamento);
      const antecipado = anterior ? r2(Math.max(0, pagos - (anterior.total || 0))) : 0;
      const total = r2(f.total || 0);
      porMes.set(mes(fechamento), {
        month: mes(fechamento), amount: total, closeDate: fechamento, dueDate: f.vencimento ? f.vencimento.slice(0, 10) : null,
        compras, pagos, antecipado, ajuste: r2(total - (compras - antecipado)),
      });
    });

    const diaFech = Number(ultima.fechamento.slice(8, 10));
    const fechAnterior = ultima.fechamento.slice(0, 10);
    const mesAberto = somarMeses(mes(fechAnterior), 1);
    if (!porMes.has(mesAberto)) {
      // Ciclo aberto = do dia do último fechamento até a véspera do próximo.
      const proximoFech = diaDoMes(mesAberto, diaFech);
      // pela data de lançamento: a compra da véspera do fechamento já é desta fatura
      const compras = r2(db.prepare(`SELECT * FROM transacoes WHERE conta_id = ? AND removida_em IS NULL AND fatura_id IS NULL
        AND dia >= ? AND dia < ? AND coalesce(tipo_operacao, '') <> 'PAGAMENTO_FATURA'`).all(c.id, diaAnterior(fechAnterior), proximoFech)
        .filter((t) => { const d = diaDeLancamento(t, c); return d >= fechAnterior && d < proximoFech; })
        .reduce((soma, t) => soma + t.valor, 0));
      const pagos = pagosEntre(fechAnterior, proximoFech);
      // O que foi pago além da fatura fechada vira crédito na fatura aberta (como o Nubank mostra)
      const antecipado = r2(Math.max(0, pagos - (ultima.total || 0)));
      const dadosAte = db.prepare(`SELECT max(dia) d FROM transacoes WHERE conta_id = ? AND removida_em IS NULL AND dia <= ?
        AND coalesce(tipo_operacao, '') <> 'PAGAMENTO_FATURA'`).get(c.id, hojeDia).d;
      // vencimento previsto: no mesmo mês do fechamento, ou no seguinte se o dia vem antes
      const dueDate = dueDay ? diaDoMes(dueDay >= diaFech ? mesAberto : somarMeses(mesAberto, 1), dueDay) : null;
      porMes.set(mesAberto, {
        month: mesAberto, amount: r2(compras - antecipado), estimated: true, asOf: dadosAte || null,
        closeDate: proximoFech, dueDate, compras, pagos, antecipado, ajuste: 0,
      });
    }
    cartoes.push({
      nome,
      faturas: [...porMes.values()].sort((a, b) => (a.month < b.month ? -1 : 1)),
      limite: c.limite, limiteDisponivel: c.limite_disponivel,
      closeDay: moda(recentes.map((f) => Number(f.fechamento.slice(8, 10)))),
      dueDay,
      mesAberto,
    });

    // Planos de parcelamento. Uma compra = descrição + data da compra + nº de parcelas
    // (não o valor: a 1ª parcela costuma vir com centavos de diferença). Quando o banco
    // lista as parcelas futuras (o Nubank lista todas), o plano vai só até a última
    // listada: compra antecipada ou quitada sai sozinha. Senão, vale a conta k/N.
    const fechPorFatura = new Map(faturas.map((f) => [f.id, mes(f.fechamento.slice(0, 10))]));
    const listaFuturas = db.prepare(`SELECT count(*) n FROM transacoes WHERE conta_id = ? AND removida_em IS NULL
      AND status = 'PENDING' AND parcelas > 1 AND dia >= ?`).get(c.id, diaDoMes(mesAberto, diaFech)).n > 0;
    const compras = new Map();
    for (const t of db.prepare("SELECT * FROM transacoes WHERE conta_id = ? AND removida_em IS NULL AND parcelas > 1 AND parcela >= 1 AND valor > 0").iterate(c.id)) {
      const mesFatura = (t.fatura_id && fechPorFatura.get(t.fatura_id)) || mesDaFatura(diaDeLancamento(t, c), diaFech);
      const nomePlano = limparNome(t.descricao);
      const chave = [nomePlano.toLowerCase(), String(t.data_compra || "").slice(0, 10), t.parcelas].join("|");
      const g = compras.get(chave) || { name: nomePlano, N: t.parcelas, categoria: t.categoria, operacao: t.tipo_operacao, porMes: new Map(), kPorMes: new Map() };
      g.porMes.set(mesFatura, r2((g.porMes.get(mesFatura) || 0) + t.valor)); // compras iguais no mesmo dia somam
      g.kPorMes.set(mesFatura, Math.min(g.kPorMes.get(mesFatura) || Infinity, t.parcela));
      compras.set(chave, g);
    }
    for (const g of compras.values()) {
      const meses = [...g.porMes.keys()].sort();
      const firstMonth = somarMeses(meses[0], -(g.kPorMes.get(meses[0]) - 1));
      const fim = listaFuturas ? meses[meses.length - 1] : somarMeses(firstMonth, g.N - 1);
      if (fim < mesAberto) continue;
      parcelas.push({
        name: g.name, total: difMeses(fim, firstMonth) + 1, value: moda([...g.porMes.values()]), firstMonth,
        card: nome, category: categoriaDoCartao("CREDIT", g.operacao, CATEGORIAS[g.categoria] || null), source: "pluggy",
      });
    }
  }
  parcelas.sort((a, b) => (a.firstMonth < b.firstMonth ? -1 : a.firstMonth > b.firstMonth ? 1 : a.name.localeCompare(b.name)));

  // Patrimônio: saldo das contas e investimentos por classe, e o detalhe de cada conta e aplicação. Aplicação
  // zerada (caixinha resgatada) não entra no detalhe, só na contagem por classe.
  const investimentos = { Conta: r2(contas.filter((c) => c.tipo === "BANK").reduce((s, c) => s + (c.saldo || 0), 0)) };
  const investimentosDetalhe = contas.filter((c) => c.tipo === "BANK").map((c) => ({
    classe: "Conta", banco: c.banco || null, tipo: c.subtipo === "SAVINGS_ACCOUNT" ? "Poupança" : "Conta corrente", saldo: r2(c.saldo || 0),
  }));
  const investimentosZerados = {};
  for (const i of db.prepare("SELECT v.*, it.banco FROM investimentos v LEFT JOIN itens it ON it.id = v.item_id WHERE v.removido_em IS NULL").all()) {
    const k = classeInvestimento(i);
    investimentos[k] = r2((investimentos[k] || 0) + (i.saldo || 0));
    if (!r2(i.saldo || 0)) { investimentosZerados[k] = (investimentosZerados[k] || 0) + 1; continue; }
    investimentosDetalhe.push({
      classe: k, banco: i.banco || null, tipo: i.subtipo || i.tipo || null, emissor: i.emissor || null,
      saldo: r2(i.saldo || 0), bruto: i.bruto == null ? null : r2(i.bruto), taxa: i.taxa ?? null, indexador: i.tipo_taxa || null,
      vencimento: i.vencimento ? diaLocal(i.vencimento) : null, posicao: i.data ? diaLocal(i.data) : null,
    });
  }
  investimentosDetalhe.sort((a, b) => b.saldo - a.saldo);

  const pacote = {
    disponivel: true,
    rotulos: [...new Set(rotulos.values())],
    cartoesPluggy: contas.filter((c) => c.tipo === "CREDIT").map((c) => rotulos.get(c.id)),
    itens: itens.map((i) => ({
      banco: i.banco, status: i.status, executionStatus: i.execution_status, lastUpdatedAt: i.last_updated_at,
      consentExpiresAt: i.consent_expires_at, erro: i.erro, lidoEm: i.lido_em, final: i.id.slice(-6),
    })),
    transacoes, cartoes, parcelas, investimentos, investimentosDetalhe, investimentosZerados,
  };
  // A versão muda quando o conteúdo muda (o app só reaplica nesse caso)
  const { itens: _ignora, ...conteudo } = pacote;
  pacote.versao = crypto.createHash("sha1").update(JSON.stringify(conteudo)).digest("hex").slice(0, 16);
  pacote.geradoEm = new Date().toISOString();
  return pacote;
}
