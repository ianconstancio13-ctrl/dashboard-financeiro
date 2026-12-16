/* =========================================================================
 * porto/fatura-pdf.js — Lê o PDF da fatura do cartão Porto Seguro
 *
 * O cartão Porto não vem pelo Open Finance. O usuário
 * baixa o PDF da fatura no app/site da Porto e importa no app. Daqui sai só o
 * que o app usa: datas, valores, resumo, limites, lançamentos por cartão (final)
 * e parcelas. Nome do titular, CPF, endereço e linha digitável do boleto são
 * ignorados de propósito e nunca saem desta função.
 *
 * Conferências: soma dos lançamentos = total de cada cartão,
 * compras = "Despesas/débitos", pagamentos = "Pagamento/créditos" e
 * saldo anterior − pagamentos + despesas + encargos = total da fatura.
 * ========================================================================= */
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const NUM = "-?\\d{1,3}(?:\\.\\d{3})*,\\d{2}";
const valor = (s) => Number(String(s).replace(/\./g, "").replace(",", "."));
const r2 = (n) => Math.round(n * 100) / 100;
const dataISO = (s) => { const [d, m, y] = s.split("/"); return `${y}-${m}-${d}`; };
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

function somarMeses(ym, k) {
  const [y, m] = ym.split("-").map(Number);
  const t = y * 12 + (m - 1) + k;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}
function diaDoMes(ym, dia) {
  const [y, m] = ym.split("-").map(Number);
  const ultimo = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${ym}-${String(Math.min(dia, ultimo)).padStart(2, "0")}`;
}

// Cidade que a Porto cola no fim do estabelecimento (sem parcela, ela fica no título)
const CIDADES = /\s+(SAO PAULO|SAO PAUL|SAO PAU|SAO PA|SAO|OSASCO|SANTO ANDRE|SANTO AND|SAO BERNARDO(?: DO C\w*)?|SAO CAETANO(?: DO S\w*)?|GUARULHOS|BARUERI|CAMPINAS|DIADEMA|COTIA|CARAPICUIBA|RIO DE JANEIRO|CURITIBA|BELO HORIZONTE)$/i;
export function limparTitulo(t) {
  const semPais = t.replace(/\s+(BR|B)$/, "");
  return (semPais.replace(CIDADES, "") || semPais).trim();
}

function tipoDe(titulo, v) {
  if (v < 0) return /PAGAMENTO/i.test(titulo) ? "pagamento" : "estorno";
  if (/ANUIDADE|\bIOF\b|TARIFA|ENCARGO|JUROS|MULTA|SEGURO PRESTAMISTA/i.test(titulo)) return "tarifa";
  return "compra";
}

/** Texto extraído do PDF -> fatura no formato do app. Lança erro se não for uma fatura Porto. */
export function lerTextoFaturaPorto(texto) {
  const linhas = String(texto || "").split(/\r?\n/).map((l) => l.trim());
  const tudo = linhas.join("\n");
  const achar = (re) => { const m = tudo.match(re); return m ? m[1] : null; };
  const depoisDe = (rotulo, re) => {
    const i = linhas.findIndex((l) => l.startsWith(rotulo));
    if (i < 0) return null;
    for (const l of linhas.slice(i, i + 3)) { const m = l.match(re); if (m) return m[1]; }
    return null;
  };

  const venc = depoisDe("Esta fatura vence em", /(\d{2}\/\d{2}\/\d{4})/);
  const total = depoisDe("O valor total é", new RegExp("R\\$ (" + NUM + ")"));
  if (!venc || !total || !/Lançamentos: compras e saques/.test(tudo)) {
    if (/DEMONSTRATIVO DE DESPESAS/.test(tudo) && /Total desta fatura/.test(tudo)) return lerBoletoPorto(linhas, tudo);
    throw new Error("Este PDF não parece uma fatura do cartão Porto Seguro.");
  }
  const vencimento = dataISO(venc);
  const proxFech = achar(/Previsão de fechamento da próxima fatura (\d{2}\/\d{2}\/\d{4})/);
  // fechamento = "Data do Documento" do boleto; sem ele, um mês antes da próxima previsão
  let fechamento = null;
  const iDoc = linhas.findIndex((l) => l.startsWith("Data do Documento"));
  if (iDoc >= 0) { const m = (linhas[iDoc + 1] || "").match(/^(\d{2}\/\d{2}\/\d{4})/); if (m) fechamento = dataISO(m[1]); }
  if (!fechamento && proxFech) { const p = dataISO(proxFech); fechamento = diaDoMes(somarMeses(p.slice(0, 7), -1), Number(p.slice(8, 10))); }
  if (!fechamento || fechamento > vencimento) throw new Error("Não achei a data de fechamento da fatura.");
  const mes = fechamento.slice(0, 7);
  const inicioCiclo = diaDoMes(somarMeses(mes, -1), Number(fechamento.slice(8, 10)));

  const rs = (rotulo) => { const v = achar(new RegExp(rotulo + " R\\$ (" + NUM + ")")); return v == null ? null : valor(v); };
  const resumo = {
    saldoAnterior: rs("Saldo fatura anterior"),
    pagamentos: rs("Pagamento\\/créditos \\(-\\)"),
    financiado: rs("Saldo financiado \\(\\+\\)") || 0,
    encargos: r2([...tudo.matchAll(new RegExp("Encargos de [^\\n]+? \\(\\+\\) R\\$ (" + NUM + ")", "g"))].reduce((s, m) => s + valor(m[1]), 0)),
    despesas: rs("Despesas\\/débitos \\(\\+\\)"),
    saldo: valor(achar(new RegExp("^Saldo R\\$ (" + NUM + ")$", "m")) || total),
    exterior: rs("Saldo convertido em reais") || 0,
  };
  const iLim = linhas.findIndex((l) => l.startsWith("Limites de crédito"));
  const daqui = (rotulo) => { for (const l of linhas.slice(Math.max(0, iLim))) { const m = l.match(new RegExp("^" + rotulo + " R\\$ (" + NUM + ")")); if (m) return valor(m[1]); } return null; };
  const limite = { total: rs("Limite total de crédito"), utilizado: iLim >= 0 ? daqui("Utilizado") : null, disponivel: iLim >= 0 ? daqui("Disponível") : null };

  // Parcelas a vencer que a própria fatura informa (para conferir os planos)
  const futuras = { meses: [], demais: 0, total: 0 };
  const iFut = linhas.findIndex((l) => l.startsWith("Total de despesas parceladas: próximas faturas"));
  if (iFut >= 0) {
    for (const l of linhas.slice(iFut + 1, iFut + 8)) {
      let m;
      if ((m = l.match(new RegExp("^Total de despesas parceladas a vencer R\\$ (" + NUM + ")")))) { futuras.total = valor(m[1]); break; }
      if ((m = l.match(new RegExp("^Demais faturas R\\$ (" + NUM + ")")))) futuras.demais = valor(m[1]);
      else if ((m = l.match(new RegExp("^(\\S+) R\\$ (" + NUM + ")$"))) && MESES.includes(m[1].toLowerCase())) futuras.meses.push({ nome: m[1], valor: valor(m[2]) });
    }
  }

  // Lançamentos, por cartão (final)
  const cartoes = [];
  const lancamentos = [];
  let atual = null;
  for (const l of linhas) {
    let m;
    if ((m = l.match(new RegExp("\\(final \\*(\\d+)\\) (" + NUM + ")$")))) {
      if (atual && atual.final === m[1]) atual.totalInformado = valor(m[2]);
      atual = null;
      continue;
    }
    if ((m = l.match(/\(final \*(\d+)\)$/))) { atual = { final: m[1], totalInformado: null }; cartoes.push(atual); continue; }
    if (!atual) continue;
    if (!(m = l.match(new RegExp("^(\\d{2})\\/(\\d{2}) (.+) (" + NUM + ")$")))) continue;
    const [, dd, mm, meio, v] = m;
    let ano = Number(fechamento.slice(0, 4));
    if (`${ano}-${mm}-${dd}` > fechamento) ano--;
    const dataCompra = `${ano}-${mm}-${dd}`;
    const p = meio.match(/^(.*?)\s(\d{2})\/(\d{2})(?:\s.*)?$/);
    const parcela = p && Number(p[3]) >= 2 && Number(p[2]) >= 1 && Number(p[2]) <= Number(p[3]) ? { k: Number(p[2]), n: Number(p[3]) } : null;
    const titulo = parcela ? p[1].trim() : limparTitulo(meio);
    const val = valor(v);
    lancamentos.push({
      // parcela 2 em diante entra no ciclo desta fatura (a data impressa é a da compra)
      data: parcela && parcela.k > 1 ? inicioCiclo : dataCompra,
      dataCompra, titulo, valor: val, final: atual.final, tipo: tipoDe(titulo, val),
      parcela: parcela ? `${parcela.k}/${parcela.n}` : null,
    });
  }
  if (!lancamentos.length) throw new Error("Não encontrei lançamentos nesta fatura.");

  // Conferências
  const doCartao = (f) => lancamentos.filter((x) => x.final === f);
  const soma = (xs) => r2(xs.reduce((s, x) => s + x.valor, 0));
  for (const c of cartoes) {
    c.lancamentos = doCartao(c.final).length;
    c.compras = soma(doCartao(c.final).filter((x) => x.valor > 0));
    // a Porto imprime no total do cartão só as despesas (ou o líquido, conforme a fatura)
    c.bate = c.totalInformado != null && (Math.abs(c.compras - c.totalInformado) < 0.01 || Math.abs(soma(doCartao(c.final)) - c.totalInformado) < 0.01);
  }
  const compras = soma(lancamentos.filter((x) => x.valor > 0));
  const pagos = r2(-soma(lancamentos.filter((x) => x.valor < 0)));
  const totalFatura = valor(total);
  const conferencia = {
    cartoes: cartoes.length > 0 && cartoes.every((c) => c.bate),
    despesas: resumo.despesas != null && Math.abs(compras - resumo.despesas) < 0.01,
    pagamentos: resumo.pagamentos != null && Math.abs(pagos - resumo.pagamentos) < 0.01,
    total: resumo.saldoAnterior != null && Math.abs(r2(resumo.saldoAnterior - (resumo.pagamentos || 0) + (resumo.despesas || 0) + resumo.encargos + resumo.financiado + resumo.exterior) - totalFatura) < 0.01,
  };
  // ("próximas faturas" da Porto não é comparável com as parcelas listadas: fica só como informação.)
  conferencia.ok = conferencia.cartoes && conferencia.despesas && conferencia.total;

  // Planos de parcelamento ainda ativos (vistos nesta fatura)
  const planos = lancamentos.filter((x) => x.parcela && x.valor > 0).map((x) => {
    const [k, n] = x.parcela.split("/").map(Number);
    return { nome: x.titulo, k, n, valor: x.valor, final: x.final, dataCompra: x.dataCompra, primeiroMes: somarMeses(mes, -(k - 1)), tipo: x.tipo };
  });

  return {
    banco: "Porto Seguro", mes, fechamento, vencimento, proximoFechamento: proxFech ? dataISO(proxFech) : null,
    total: totalFatura, minimo: (() => { const v = depoisDe("Pagamento mínimo de", new RegExp("R\\$ (" + NUM + ")")); return v == null ? null : valor(v); })(),
    resumo, limite, parcelasFuturas: futuras,
    cartoes: cartoes.map(({ final, totalInformado, lancamentos: n, compras: cp, bate }) => ({ final, total: totalInformado, lancamentos: n, compras: cp, bate })),
    lancamentos, planos, compras, pagos, conferencia,
  };
}

/* Fatura no layout de BOLETO do site (cartaoweb/GerarBoletoPDF), que a Porto às vezes manda no
 * lugar do PDF de sempre: "DEMONSTRATIVO DE DESPESAS" com seções "<titular> - NR.<final>: R$ X", linhas
 * "DD/MM/2 LOJA [NN/NN] [CIDADE] VALOR" (o ano vem cortado), resumo sem rótulo "R$" e a ficha do boleto.
 * Não traz a data de fechamento nem a previsão das próximas: a Porto fecha 7 dias antes do vencimento
 * (dia 21, vence 28). O "Despesas/Debitos" do resumo veio errado nesse layout (mostrou o saldo), por
 * isso a conferência de despesas usa a conta da fatura: saldo anterior − pagamentos + compras + encargos. */
function lerBoletoPorto(linhas, tudo) {
  const achar = (re) => { const m = tudo.match(re); return m ? m[1] : null; };
  const iVenc = linhas.findIndex((l) => l === "VENCIMENTO");
  const venc = iVenc > 0 ? (linhas[iVenc - 1].match(/^(\d{2}\/\d{2}\/\d{4})$/) || [])[1] : null;
  const total = achar(new RegExp("Total desta fatura: R\\$ (" + NUM + ")"));
  if (!venc || !total) throw new Error("Este PDF não parece uma fatura do cartão Porto Seguro.");
  const vencimento = dataISO(venc);
  const fd = new Date(vencimento + "T12:00:00Z");
  fd.setUTCDate(fd.getUTCDate() - 7);
  const fechamento = fd.toISOString().slice(0, 10);
  const mes = fechamento.slice(0, 7);
  const inicioCiclo = diaDoMes(somarMeses(mes, -1), Number(fechamento.slice(8, 10)));
  const totalFatura = valor(total);

  const rot = (rotulo) => { const v = achar(new RegExp("^" + rotulo + " (" + NUM + ")$", "m")); return v == null ? null : valor(v); };
  const resumo = {
    saldoAnterior: rot("Saldo da fatura anterior"),
    pagamentos: rot("Pagamentos\\/Créditos \\(-\\)"),
    financiado: 0,
    encargos: rot("Encargos \\(-\\)") || 0,
    despesas: rot("Despesas\\/Debitos \\(\\+\\)"),
    saldo: rot("Saldo") != null ? rot("Saldo") : totalFatura,
    exterior: 0,
  };
  // "PAGAMENTO TOTAL  PAGAMENTO MÍNIMO" e, na linha de baixo, os dois valores (a ordem varia)
  const iPag = linhas.findIndex((l) => /^PAGAMENTO TOTAL/.test(l));
  const valoresPag = iPag >= 0 ? (linhas[iPag + 1].match(new RegExp(NUM, "g")) || []).map(valor) : [];
  const minimo = valoresPag.find((v) => Math.abs(v - totalFatura) >= 0.01) ?? null;
  // "LIMITE DE SAQUE  LIMITE DE CRÉDITO" e os dois valores: o de crédito é o maior
  const iLim = linhas.findIndex((l) => /^LIMITE DE SAQUE/.test(l));
  const lims = iLim >= 0 ? (linhas[iLim + 1].match(new RegExp(NUM, "g")) || []).map(valor) : [];
  const limite = { total: lims.length ? Math.max(...lims) : null, utilizado: null, disponivel: null };

  const cartoes = [];
  const lancamentos = [];
  let atual = null;
  const iIni = linhas.findIndex((l) => l === "DESPESAS NO BRASIL");
  for (const l of linhas.slice(iIni + 1)) {
    if (/^DESPESAS NO EXTERIOR|^Total Nacional/.test(l)) break;
    let m;
    if ((m = l.match(new RegExp("- NR\\.(\\d+): R\\$ (" + NUM + ")$")))) { atual = { final: m[1], totalInformado: valor(m[2]) }; cartoes.push(atual); continue; }
    if (!atual || !(m = l.match(new RegExp("^(\\d{2})\\/(\\d{2})\\/\\d?\\s+(.+?)\\s+(" + NUM + ")$")))) continue;
    const [, dd, mm, meio, v] = m;
    let ano = Number(fechamento.slice(0, 4));
    if (`${ano}-${mm}-${dd}` > fechamento) ano--;
    const dataCompra = `${ano}-${mm}-${dd}`;
    const p = meio.match(/^(.*?)\s(\d{2})\/(\d{2})(?:\s.*)?$/);
    const parcela = p && Number(p[3]) >= 2 && Number(p[2]) >= 1 && Number(p[2]) <= Number(p[3]) ? { k: Number(p[2]), n: Number(p[3]) } : null;
    const titulo = parcela ? p[1].trim() : limparTitulo(meio);
    const val = valor(v);
    lancamentos.push({
      data: parcela && parcela.k > 1 ? inicioCiclo : dataCompra,
      dataCompra, titulo, valor: val, final: atual.final, tipo: tipoDe(titulo, val),
      parcela: parcela ? `${parcela.k}/${parcela.n}` : null,
    });
  }
  if (!lancamentos.length) throw new Error("Não encontrei lançamentos nesta fatura.");

  const soma = (xs) => r2(xs.reduce((s, x) => s + x.valor, 0));
  for (const c of cartoes) {
    const doCartao = lancamentos.filter((x) => x.final === c.final);
    c.lancamentos = doCartao.length;
    c.compras = soma(doCartao.filter((x) => x.valor > 0));
    c.bate = Math.abs(c.compras - c.totalInformado) < 0.01 || Math.abs(soma(doCartao) - c.totalInformado) < 0.01;
  }
  const compras = soma(lancamentos.filter((x) => x.valor > 0));
  const pagos = r2(-soma(lancamentos.filter((x) => x.valor < 0)));
  const fecha = resumo.saldoAnterior != null && Math.abs(r2(resumo.saldoAnterior - (resumo.pagamentos || 0) + compras + resumo.encargos) - totalFatura) < 0.01;
  if (fecha && (resumo.despesas == null || Math.abs(resumo.despesas - compras) >= 0.01)) { resumo.despesasImpressa = resumo.despesas; resumo.despesas = compras; }
  const conferencia = {
    cartoes: cartoes.length > 0 && cartoes.every((c) => c.bate),
    despesas: fecha,
    pagamentos: resumo.pagamentos != null && Math.abs(pagos - resumo.pagamentos) < 0.01,
    total: fecha,
  };
  conferencia.ok = conferencia.cartoes && conferencia.despesas && conferencia.total;
  const planos = lancamentos.filter((x) => x.parcela && x.valor > 0).map((x) => {
    const [k, n] = x.parcela.split("/").map(Number);
    return { nome: x.titulo, k, n, valor: x.valor, final: x.final, dataCompra: x.dataCompra, primeiroMes: somarMeses(mes, -(k - 1)), tipo: x.tipo };
  });
  return {
    banco: "Porto Seguro", layout: "boleto", mes, fechamento, vencimento, proximoFechamento: null,
    total: totalFatura, minimo, resumo, limite, parcelasFuturas: { meses: [], demais: 0, total: 0 },
    cartoes: cartoes.map(({ final, totalInformado, lancamentos: n, compras: cp, bate }) => ({ final, total: totalInformado, lancamentos: n, compras: cp, bate })),
    lancamentos, planos, compras, pagos, conferencia,
  };
}

/** Buffer do PDF -> fatura (usa pdf-parse; nada é gravado em disco). */
export async function lerPdfFaturaPorto(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 5 || buffer.subarray(0, 5).toString("latin1") !== "%PDF-") throw new Error("O arquivo enviado não é um PDF.");
  const { PDFParse } = require("pdf-parse");
  const parser = new PDFParse({ data: new Uint8Array(buffer) });
  try {
    const r = await parser.getText();
    return lerTextoFaturaPorto(r.text);
  } finally {
    await parser.destroy();
  }
}
