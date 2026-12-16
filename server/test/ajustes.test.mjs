// Bônus só no cenário otimista (um salário bruto, uma vez), gasto previsto pela conta automático (mediana real)
// com aviso quando o valor fixo fica longe, compra pendente x lançada nos prints da Porto, o dia de hoje local e
// gráficos de linha clicáveis. Dados sintéticos. Rodar: node server/test/rodar.mjs
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

let falhas = 0;
const confere = (n, c, d = "") => { console.log(`${c ? "PASSOU" : "FALHOU"}  ${n}${!c && d ? "  -> " + d : ""}`); if (!c) falhas++; };

const JS = fileURLToPath(new URL("../../assets/js/", import.meta.url));
global.window = global;
global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
global.document = { addEventListener() {} };
const carregar = (f) => vm.runInThisContext(fs.readFileSync(path.join(JS, f), "utf8"), { filename: f });
["data.js", "categorias.js", "nomes.js", "finance.js", "features.js", "classificacao.js", "recorrencia.js"].forEach(carregar);
const App = global.App;
App.UI = { el() {}, money: (v) => "R$ " + Number(v).toFixed(2), moneyShort: String, toast() {}, clear: (x) => x, cssVar: () => "" };
App.C = {};
["import.js", "import-porto.js", "charts.js"].forEach(carregar);
App.store._pushNow = async () => {};
App.store._schedulePush = () => {};
App.store.reset();
const F = App.Finance, U = App.util;
const st = () => App.store.state;
const m0 = U.currentMonth();
const mes = (k) => U.addMonths(m0, k);

/* ---------- Bônus: um salário bruto, uma vez, só no cenário otimista ---------- */
st().incomes = [{ id: "s1", name: "Salário (líquido)", kind: "cash", amount: 4000, grossAmount: 5200, earmark: null }];
st().seasonal = {};
const ANO = Number(m0.slice(0, 4)) + 1, FEV = ANO + "-02"; // sem configuração, o bônus é esperado em fevereiro do ano que vem
const itens = (ym) => F.scenarioMonthlyItems(ym).filter((i) => i.type === "bonus");
App._scenario = "realista";
confere("Bônus fica fora do cenário realista", itens(FEV).length === 0);
App._scenario = "conservador";
confere("e fora do conservador", itens(FEV).length === 0);
App._scenario = "otimista";
confere("no otimista: um salário bruto em fevereiro do ano que vem", itens(FEV).length === 1 && itens(FEV)[0].amount === 5200, JSON.stringify(itens(FEV)));
confere("uma vez só: nada no fevereiro seguinte nem nos outros meses", itens(ANO + 1 + "-02").length === 0 && itens(ANO + "-03").length === 0 && itens(ANO + "-01").length === 0);
confere("no otimista não entra bônus em dezembro: o único extra é o bônus", [ANO - 1, ANO, ANO + 1].map((a) => a + "-12").every((m) => F.scenarioMonthlyItems(m).length === 0 && F.scenarioMonthlyExtra(m) === 0));
const info = F.bonusInfo();
confere("bonusInfo: ativo, fevereiro do ano que vem, pelo bruto", info.ativo && info.mes === FEV && info.valor === 5200 && info.bruto === 5200 && !info.proprio);
// o mês e o valor que ele definir (ex.: o líquido); dentro do horizonte, entra no fluxo e nos eventos
const alvo = mes(3);
st().seasonal.bonus = { mes: alvo, valor: 4100, ativo: true };
confere("mês e valor definidos por ele", itens(alvo).length === 1 && itens(alvo)[0].amount === 4100 && itens(FEV).length === (alvo === FEV ? 1 : 0) && F.bonusInfo().proprio);
const linhaOti = F.futureCashFlow(18).find((p) => p.month === alvo);
const eventos = (F.financialTimeline(18).find((x) => x.month === alvo) || { events: [] }).events;
App._scenario = "realista";
const linhaReal = F.futureCashFlow(18).find((p) => p.month === alvo);
confere("entra no resultado do mês só no otimista", linhaOti.scenarioItems.some((i) => i.type === "bonus") && U.round2(linhaOti.savings - linhaReal.savings) === 4100 && linhaReal.scenarioExtra === 0, linhaOti.savings + " x " + linhaReal.savings);
confere("aparece nos eventos do mês", eventos.some((e) => /Bônus/.test(e.label) && e.amount === 4100));
App._scenario = "otimista";
st().seasonal.bonus = { mes: alvo, valor: 0, ativo: true };
confere("valor 0: volta a ser o salário bruto", itens(alvo)[0].amount === 5200);
st().seasonal.bonus = { mes: alvo, valor: 0, ativo: false };
confere("desligado: não entra em cenário nenhum", itens(alvo).length === 0);
App._scenario = undefined;

/* ---------- gasto previsto pela conta: automático pela mediana, aviso no fixo ---------- */
const tx = (id, date, title, amount, extra) => Object.assign({ id, date, title, amount, card: "Banco Conta", category: "Alimentação", source: "pluggy" }, extra);
const seis = [100, 200, 300, 400, 500, 600];
const conta = () => seis.map((v, i) => tx("c" + i, mes(-6 + i) + "-10", "MERCADO TESTE " + i, v))
  .concat([tx("k1", mes(-1) + "-11", "LOJA NO CARTAO", 900, { card: "Cartão Teste" }), tx("t1", mes(-1) + "-12", "TRANSFERENCIA", 5000, { category: "Transferências" }), tx("a1", mes(0) + "-01", "MES ATUAL", 9999)]);
st().transactions = conta();
st().settings.gastoConta = 50;
delete st().settings.gastoContaAuto;
confere("mediana dos 6 meses fechados (só consumo pela conta)", F.accountSpendMedian() === 350, String(F.accountSpendMedian()));
st().atipicos = { c5: { em: "2026-12-15" } };
confere("gasto atípico não entra na previsão da conta, e a marcação vale na hora", F.accountSpendMedian() === 250, String(F.accountSpendMedian()));
st().atipicos = {};
confere("desmarcado, volta a contar", F.accountSpendMedian() === 350, String(F.accountSpendMedian()));
confere("sem o automático: vale o valor fixo", F.accountSpend() === 50 && F.accountSpendFixo() === 50);
const gap = F.accountSpendGap();
confere("fixo longe do real: aviso com a diferença", gap && gap.fixo === 50 && gap.mediana === 350 && gap.dif === 300);
confere("o aviso aparece nos pontos de atenção", F.anomalies().some((a) => /Previsão de gasto pela conta/.test(a.title)));
st().settings.gastoContaAuto = true;
confere("automático: a previsão é a mediana real, sem aviso", F.accountSpend() === 350 && F.accountSpendGap() === null && !F.anomalies().some((a) => /Previsão de gasto pela conta/.test(a.title)));
st().settings.gastoConta = 340; st().settings.gastoContaAuto = false;
confere("fixo perto do real: sem aviso", F.accountSpendGap() === null && F.accountSpend() === 340);
st().transactions = conta().filter((t) => !["c0", "c1", "c2", "c3"].includes(t.id));
st().settings.gastoContaAuto = true; st().settings.gastoConta = 50;
confere("menos de 3 meses de histórico: fica o fixo, mesmo no automático", F.accountSpendMedian() === null && F.accountSpend() === 50);
const copia = JSON.parse(JSON.stringify(st())); delete copia.settings.gastoContaAuto;
confere("quem ainda não escolheu passa para o automático ao abrir o app", App.store.importData(copia).settings.gastoContaAuto === true);
const copia2 = JSON.parse(JSON.stringify(st())); copia2.settings.gastoContaAuto = false;
confere("quem escolheu o fixo continua no fixo", App.store.importData(copia2).settings.gastoContaAuto === false);

/* ---------- prints da Porto: a mesma compra pendente e lançada ---------- */
const P = "Porto Seguro";
const pr = (id, title, amount, extra) => Object.assign({ id, date: "2026-11-04", title, amount, card: P, category: "Saúde", source: "porto-print", fatura: "2026-11" }, extra);
const prints = () => [
  pr("p-pend", "PG LOJA EXEMPLO", 41.15, { pending: true, parcela: "4/6", dataCompra: "2026-08-04" }),
  pr("p-lanc", "PG lOJA EXEMPLO", 41.1, { parcela: "4/6", dataCompra: "2026-08-04" }),
  pr("p-so", "MERCADO TESTE", 120, { pending: true }),
  pr("p-v1", "PADARIA TESTE", 20, { pending: true }), pr("p-v2", "PADARIA TESTE", 35),
  pr("p-f1", "POSTO TESTE", 100, { pending: true }), pr("p-f2", "POSTO TESTE", 100.2, { fatura: "2026-12" }),
  pr("p-n1", "FARMACIA ALFA", 50, { pending: true }), pr("p-n2", "LIVRARIA BETA", 50),
];
const s2 = st();
s2.transactions = prints();
const soma = (lista) => Math.round(lista.filter((t) => t.fatura === "2026-11" && t.amount > 0).reduce((a, t) => a + t.amount, 0) * 100) / 100;
s2.cards = [{ id: "cp", name: P, invoices: [{ month: "2026-11", amount: soma(s2.transactions), source: "porto-print", estimated: true }] }];
s2.categoryRules = { porId: { "p-pend": "Compras" }, porNome: {} };
s2.nameRules = { porId: { "p-pend": { nome: "Remédio" } }, porCompra: [] };
const tirou = App.ImportPorto.limparPendentesRepetidas(s2);
const ids = () => st().transactions.map((t) => t.id);
confere("a pendente sai quando a mesma compra já está lançada (centavos e letras diferentes)", tirou === 1 && !ids().includes("p-pend") && ids().includes("p-lanc"), ids().join(","));
confere("o que ele escolheu na pendente passa para a lançada", s2.categoryRules.porId["p-lanc"] === "Compras" && !s2.categoryRules.porId["p-pend"] && s2.nameRules.porId["p-lanc"].nome === "Remédio");
confere("pendente sem par, valor diferente, outra fatura ou outra loja: ficam", ["p-so", "p-v1", "p-v2", "p-f1", "p-f2", "p-n1", "p-n2"].every((id) => ids().includes(id)));
confere("a fatura que era a soma das compras é refeita", s2.cards[0].invoices[0].amount === soma(st().transactions) && Math.abs(soma(st().transactions) - (soma(prints()) - 41.15)) < 0.001, String(s2.cards[0].invoices[0].amount));
confere("rodar de novo não tira mais nada", App.ImportPorto.limparPendentesRepetidas(st()) === 0);
s2.transactions = prints(); s2.cards[0].invoices[0].amount = 999.99; // total lido no app da Porto: não é a soma
App.ImportPorto.limparPendentesRepetidas(s2);
confere("fatura com o total do app da Porto não é mexida", s2.cards[0].invoices[0].amount === 999.99);
const M = App.ImportPorto.mesmaCompraAjustada;
confere("mesma compra: parcela igual, até R$ 0,50 ou 2%, até 3 dias, começo do nome igual",
  M({ data: "2026-11-04", valor: 41.15, parcela: "4/6", titulo: "PG LOJA EXEMPLO" }, { data: "2026-11-05", valor: 41.1, parcela: "4/6", titulo: "pg loja exemplo ltda" }) &&
  !M({ data: "2026-11-04", valor: 41.15, parcela: "4/6", titulo: "PG LOJA EXEMPLO" }, { data: "2026-11-04", valor: 41.1, parcela: "5/6", titulo: "PG LOJA EXEMPLO" }) &&
  !M({ data: "2026-11-04", valor: 41.15, titulo: "PG LOJA EXEMPLO" }, { data: "2026-11-09", valor: 41.15, titulo: "PG LOJA EXEMPLO" }));

/* ---------- parcela escrita só no nome ("PA/03", sem o "3 de 4") ---------- */
const az = (id, title, fatura, source, extra) => Object.assign({ id, date: "2026-08-28", title, amount: 300.5, card: P, category: "Veículo", source, fatura }, extra);
const seguro = () => [
  az("a1", "SEGURO TESTE PA/01 BZ", "2026-09", "porto-pdf"),
  az("a2", "SEGURO TESTE PA/02 BZ", "2026-10", "porto-pdf"),
  az("a3", "SEGURO TESTE PA/03 BZ", "2026-11", "porto-print"),
  az("a3p", "SEGURO TESTE", "2026-11", "porto-print", { date: "2026-10-28", dataCompra: "2026-08-28", dataLancamento: "2026-10-21", parcela: "3/4", pending: true }),
  az("b1", "OUTRA LOJA PA/02 BZ", "2026-11", "porto-print", { amount: 50 }),
];
const estadoSeguro = (x) => {
  x.transactions = seguro();
  x.cards = [{ id: "cp", name: P, closeDay: 21, dueDay: 28, invoices: [{ month: "2026-11", amount: soma(seguro()), source: "porto-print", estimated: true }] }];
  x.installments = [{ id: "pl", name: "SEGURO TESTE", total: 4, value: 300.5, firstMonth: "2026-09", card: P, source: "porto-print", category: "Veículo" }];
  x.categoryRules = { porId: { a3p: "Serviços" }, porNome: {} };
  return x;
};
const s3 = estadoSeguro(st());
const mudou3 = App.ImportPorto.limparPendentesRepetidas(s3);
const pg = (id) => st().transactions.find((t) => t.id === id);
confere("PA/01, PA/02 e PA/03 viram parcelas 1/4, 2/4 e 3/4", pg("a1").parcela === "1/4" && pg("a2").parcela === "2/4" && pg("a3").parcela === "3/4");
confere("a versão pendente da mesma parcela sai, ficando a lançada", !pg("a3p") && Boolean(pg("a3")) && mudou3 === 4, String(mudou3));
confere("o que ele escolheu na pendente passa para a lançada", s3.categoryRules.porId.a3 === "Serviços" && !s3.categoryRules.porId.a3p);
confere("sem outra parcela nem plano não dá para saber o total: fica como está", !pg("b1").parcela);
confere("a fatura em aberto é refeita sem a repetida", s3.cards[0].invoices[0].amount === soma(st().transactions) && Math.abs(soma(st().transactions) - (soma(seguro()) - 300.5)) < 0.001);
F.normalizarDatasDeParcelas(st().transactions, st().cards);
confere("cada parcela no mês da sua fatura (fecha dia 21: dia 28 cai no mês anterior)", pg("a1").date === "2026-08-28" && pg("a2").date === "2026-09-28" && pg("a3").date === "2026-10-28", [pg("a1").date, pg("a2").date, pg("a3").date].join(" "));
confere("a data que o banco mandou fica guardada", pg("a2").dataLancamento === "2026-08-28" && pg("a2").dataCompra === "2026-08-28");
App.ImportPorto.planosDosPrints();
const planosSeg = st().installments.filter((i) => /SEGURO TESTE/.test(i.name));
confere("um plano só, com o nome limpo", planosSeg.length === 1 && planosSeg[0].name === "SEGURO TESTE" && planosSeg[0].total === 4 && planosSeg[0].firstMonth === "2026-09", JSON.stringify(planosSeg));
App.Finance._totaisCache = {};
confere("as três são a mesma compra, com o total certo", F.totalDaCompra(pg("a3")) === 1202 && F.agruparCompras(["a1", "a2", "a3"].map(pg)).length === 1, String(F.totalDaCompra(pg("a3"))));
confere("rodar de novo não muda nada", App.ImportPorto.limparPendentesRepetidas(st()) === 0 && F.normalizarDatasDeParcelas(st().transactions, st().cards) === 0);
confere("a próxima parcela já sabe o total pelas irmãs", App.ImportPorto.parcelaDoNome(st(), "SEGURO TESTE PA/04 BZ", 300.5) === "4/4");
confere("valor diferente não é a mesma compra", App.ImportPorto.parcelaDoNome(st(), "SEGURO TESTE PA/04 BZ", 900) === null);
// estado guardado antes da correção: abrir o app (migrate) resolve sozinho
const velho = estadoSeguro(JSON.parse(JSON.stringify(st())));
const aberto = App.store.importData(velho);
const doAberto = (id) => aberto.transactions.find((t) => t.id === id);
confere("ao abrir o app, o estado antigo é corrigido", !doAberto("a3p") && doAberto("a3").parcela === "3/4" && doAberto("a3").date === "2026-10-28" && doAberto("a2").date === "2026-09-28");

/* ---------- desconto de juros da antecipação (crédito numa parcela) ---------- */
const an = (id, title, amount, parcela, extra) => Object.assign({ id, date: "2026-10-27", title, amount, card: P, category: "Saúde", source: "porto-pdf", fatura: "2026-11", parcela }, extra);
const antecipacao = () => [
  an("c4", "CLINICA TESTE", 200, "4/10", { category: "Saúde" }), an("c5", "CLINICA TESTE", 200, "5/10", { category: "Saúde" }),
  an("d4", "CLINICA TESTE", -5.4, "4/10", { category: "Outros" }), an("d5", "CLINICA TESTE", -5.4, "5/10", { category: "Outros" }),
  an("e1", "CURSO TESTE", 120, "6/6", { category: "Educação" }), an("e2", "CURSO TESTE", -0.8, "6/6", { category: "Outros" }),
  an("f1", "OUTRA LOJA", -5, "3/4", { category: "Outros", fatura: "2026-12" }), // crédito sem cobrança na fatura: só a categoria
  an("g1", "LOJA TESTE", -3, "2/3", { category: "Compras" }), an("g2", "LOJA TESTE", 100, "2/3", { category: "Compras" }),
];
const s4 = st();
s4.transactions = antecipacao(); s4.reimbursements = []; s4.installments = [];
s4.categoryRules = { porId: { g1: "Compras" }, porNome: {} }; // este o usuário escolheu: a categoria não muda
const n4 = App.ImportPorto.descontosDeAntecipacao(s4);
const c4 = (id) => st().transactions.find((t) => t.id === id);
const liga = (id) => st().reimbursements.filter((r) => r.refundId === id);
confere("o crédito em parcela vira Tarifas e juros", ["d4", "d5", "e2", "f1"].every((id) => c4(id).category === "Tarifas e juros"));
confere("o que ele escolheu na categoria não muda", c4("g1").category === "Compras");
confere("cada crédito abate a cobrança da mesma parcela, na mesma fatura", liga("d4").length === 1 && liga("d4")[0].expenseId === "c4" && liga("d5")[0].expenseId === "c5" && liga("e2")[0].expenseId === "e1" && liga("g1")[0].expenseId === "g2");
confere("sem cobrança na fatura: sem vínculo", liga("f1").length === 0);
F._totaisCache = {};
confere("o gasto da cobrança fica líquido (200 − 5,40) e o crédito não vira gasto", F.consumptionAmount(c4("c4")) === 194.6 && F.consumptionAmount(c4("e1")) === 119.2 && F.consumptionAmount(c4("d4")) === 0);
confere("crédito não tem \"total da compra\"; a cobrança continua com o dela", F.totalDaCompra(c4("d4")) === null && F.totalDaCompra(c4("c4")) !== null);
const antes4 = JSON.stringify(st().reimbursements);
confere("idempotente: rodar de novo não repete vínculo nem muda nada", App.ImportPorto.descontosDeAntecipacao(st()) === 0 && JSON.stringify(st().reimbursements) === antes4 && n4 > 0);
// a importação já nasce certa: PDF novo com o crédito
const fatura = { mes: "2026-12", fechamento: "2026-12-21", vencimento: "2026-12-28", total: 100, minimo: 10, compras: 100, cartoes: [{ final: "9911" }], conferencia: { ok: true }, resumo: {}, limite: null, planos: [],
  lancamentos: [{ data: "2026-11-27", dataCompra: "2026-11-27", titulo: "CLINICA TESTE", valor: 50, parcela: "2/4", final: "9911", tipo: "compra" }, { data: "2026-11-27", dataCompra: "2026-11-27", titulo: "CLINICA TESTE", valor: -1.25, parcela: "2/4", final: "9911", tipo: "compra" }] };
const s5 = st(); s5.transactions = []; s5.cards = [{ id: "cp", name: P, closeDay: 21, dueDay: 28, invoices: [] }]; s5.installments = [];
App.ImportPorto.aplicar(fatura, { planos: false });
const novo = st().transactions.find((t) => t.amount < 0);
confere("importando o PDF, o crédito em parcela já entra como Tarifas e juros", novo && novo.category === "Tarifas e juros" && st().transactions.find((t) => t.amount > 0).category !== "Tarifas e juros");

/* ---------- o dia de hoje é o daqui ---------- */
confere("23h30 ainda é hoje (toISOString daria o dia seguinte no Brasil)", U.hoje(new Date(2026, 10, 9, 23, 30)) === "2026-11-09" && /^\d{4}-\d{2}-\d{2}$/.test(U.hoje()));

/* ---------- gráfico de linha clicável ---------- */
let config = null, clicado = null;
global.Chart = class { constructor(ctx, c) { config = c; } destroy() {} };
const canvas = { id: "ch-linha", height: 200, getContext: () => ({ createLinearGradient: () => ({ addColorStop() {} }) }) };
App.Charts.line(canvas, ["jan", "fev", "mar"], [{ label: "Saldo", data: [1, 2, 3], fill: true }], { aoClicar: (i) => { clicado = i; }, dicaClique: "Toque para ver o mês" });
config.options.onClick({}, [{ index: 1 }], { getElementsAtEventForMode: () => [] });
await Promise.resolve(); // a ação roda depois que o Chart.js termina o clique
confere("tocar num ponto do gráfico de linha chama com o mês", clicado === 1 && config.options.plugins.tooltip.callbacks.footer() === "Toque para ver o mês" && !("aoClicar" in config.options));
App.Charts.line(canvas, ["jan"], [{ label: "Saldo", data: [1] }]);
confere("gráfico de linha sem toque continua como antes", !config.options.onClick && typeof config.options.plugins.tooltip.callbacks.label === "function");

/* ---------- plano dos prints x plano do PDF com centavos de diferença ---------- */
{
  const s5 = st();
  s5.transactions = [
    { id: "q1", date: "2026-11-28", title: "SEGURO EXEMPLO", amount: 300.48, card: P, category: "Veículo", source: "porto-print", fatura: "2026-12", parcela: "4/4", dataCompra: "2026-08-28" },
    { id: "q2", date: "2026-12-04", title: "FARMACIA EXEMPLO", amount: 50.6, card: P, category: "Saúde", source: "porto-print", fatura: "2026-12", parcela: "5/6", dataCompra: "2026-08-04" },
    { id: "q3", date: "2026-11-27", title: "LOJA NOVA EXEMPLO", amount: 120, card: P, category: "Compras", source: "porto-print", fatura: "2026-12", parcela: "1/10" },
  ];
  s5.installments = [
    { id: "pdf1", name: "SEGURO EXEMPLO", total: 4, value: 300.5, firstMonth: "2026-09", card: P, source: "porto-pdf", category: "Veículo" },
    { id: "pdf2", name: "FARMACIA EXEMPLO", total: 6, value: 50.55, firstMonth: "2026-08", card: P, source: "porto-pdf", category: "Saúde" },
  ];
  App.ImportPorto.planosDosPrints();
  const dosPrints = st().installments.filter((i) => i.source === "porto-print");
  confere("parcela do print com centavos de diferença do PDF não vira plano em dobro", dosPrints.length === 1 && dosPrints[0].name === "LOJA NOVA EXEMPLO" && dosPrints[0].firstMonth === "2026-12", JSON.stringify(dosPrints));
  s5.installments.push({ id: "pdf3", name: "OUTRA COMPRA", total: 4, value: 400, firstMonth: "2026-09", card: P, source: "porto-pdf", category: "Compras" });
  s5.transactions.push({ id: "q4", date: "2026-11-28", title: "OUTRA COMPRA 2", amount: 250, card: P, category: "Compras", source: "porto-print", fatura: "2026-12", parcela: "4/4" });
  App.ImportPorto.planosDosPrints();
  confere("valor bem diferente, mesmo mês e mesmo nº de parcelas: continua sendo outra compra", st().installments.filter((i) => i.source === "porto-print").length === 2);
}
/* ---------- parcela sem marca no print, deduzida do plano do PDF ---------- */
{
  const s7 = st();
  s7.transactions = [
    { id: "t1", date: "2026-12-24", title: "TAXA EXEMPLO MENSAL", amount: 20, card: P, category: "Tarifas e juros", source: "porto-print", fatura: "2027-01", final: "9911" },
    { id: "t2", date: "2026-12-26", title: "LOJA SEM PLANO", amount: 20, card: P, category: "Compras", source: "porto-print", fatura: "2027-01", final: "9911" },
  ];
  s7.installments = [{ id: "pt", name: "TAXA EXEMPLO MENSAL", total: 12, value: 20, firstMonth: "2026-10", card: P, source: "porto-pdf", category: "Tarifas e juros" }];
  App.ImportPorto.limparPendentesRepetidas(s7);
  const t7 = (id) => st().transactions.find((t) => t.id === id);
  confere("taxa sem 'Parcela k de N' no print ganha a parcela pelo plano do PDF; compra sem plano fica como está", t7("t1").parcela === "4/12" && !t7("t2").parcela, JSON.stringify([t7("t1").parcela, t7("t2").parcela]));
  confere("rodar de novo não muda nada", App.ImportPorto.limparPendentesRepetidas(st()) === 0);
}
/* ---------- PLR com pagamento de um mês só ---------- */
{
  const s6 = st();
  s6.seasonal = s6.seasonal || {};
  const ano = Number(m0.slice(0, 4)) + 1;
  s6.seasonal.plr = { label: "PLR", total: 300, parcelas: [{ month: 9, valor: 120 }, { month: 2, valor: 180 }, { mes: ano + "-02", valor: 100, nota: "proporcional" }] };
  const plrDe = (ym) => (F.seasonalForMonth(ym).items.find((i) => i.type === "plr") || {}).amount || 0;
  confere("PLR: o pagamento de um mês só vale naquele mês e os outros anos seguem a previsão", plrDe(ano + "-02") === 100 && plrDe(ano + 1 + "-02") === 180 && plrDe(ano + "-09") === 120, [plrDe(ano + "-02"), plrDe(ano + 1 + "-02"), plrDe(ano + "-09")].join(" "));
}

/* ---------- parcelas adiantadas e estorno da compra inteira na Porto ---------- */
{
  const s8 = st();
  const t = (id, title, amount, parcela, extra) => Object.assign({ id, date: "2026-11-27", title, amount, card: P, category: "Hospedagem", source: "porto-print", fatura: "2026-12", parcela }, extra);
  s8.parcelasAdiantadas = []; s8.reimbursements = [];
  s8.installments = [
    { id: "ph", name: "HOSPEDAGEM FICTICIA", total: 6, value: 100.04, firstMonth: "2026-12", card: P, source: "porto-print", category: "Hospedagem" },
    { id: "pf", name: "FARMACIA FICTICIA", total: 4, value: 50, firstMonth: "2026-10", card: P, source: "porto-pdf", category: "Saúde" },
    { id: "pa1", name: "ACADEMIA FICTICIA", total: 10, value: 80, firstMonth: "2026-10", card: P, source: "porto-pdf", category: "Saúde" },
    { id: "pa2", name: "ACADEMIA FICTICIA", total: 10, value: 80, firstMonth: "2026-11", card: P, source: "porto-pdf", category: "Saúde" },
  ];
  s8.transactions = [
    t("h1", "HOSPEDAGEM FICTICIA SAO PAULO BR", 100.04, "1/6"), t("h2", "HOSPEDAGEM FICTICIA", 100, "2/6"), t("h3", "HOSPEDAGEM FICTICIA", 100, "3/6"),
    t("h4", "HOSPEDAGEM FICTICIA", 100, "4/6"), t("h5", "HOSPEDAGEM FICTICIA", 100, "5/6"), t("h6", "HOSPEDAGEM FICTICIA", 100, "6/6"),
    t("he", "HOSPEDAGEM FICTICIA SAO PAULO BR", -600.04, undefined),
    t("hd", "HOSPEDAGEM FICTICIA", -1.5, "2/6", { date: "2026-12-14" }),
    t("f3", "FARMACIA FICTICIA SAO PAULO BR", 50, "3/4", { category: "Saúde" }), t("f4", "FARMACIA FICTICIA", 50, "4/4", { category: "Saúde" }),
    t("a2", "ACADEMIA FICTICIA", 80, "2/10", { category: "Saúde" }), t("a3", "ACADEMIA FICTICIA", 80, "3/10", { category: "Saúde" }),
  ];
  const nAd = App.ImportPorto.marcarAdiantadas(s8, "2026-12");
  confere("parcelas seguintes da mesma compra na fatura são adiantadas; duas compras com plano próprio, não", nAd === 6 && s8.parcelasAdiantadas.every((a) => /HOSPEDAGEM|FARMACIA/.test(a.nome)) && App.ImportPorto.marcarAdiantadas(s8, "2026-12") === 0, JSON.stringify(s8.parcelasAdiantadas.map((a) => a.nome + " " + a.k + "/" + a.n)));
  const nEst = App.ImportPorto.vincularEstornos(s8);
  confere("estorno da compra inteira (nome da loja, sem 'Estorno') vincula todas as parcelas", nEst === 6 && ["h1", "h2", "h6"].every((id) => F.consumptionAmount(s8.transactions.find((x) => x.id === id)) === 0) && F.consumptionAmount(s8.transactions.find((x) => x.id === "f3")) === 50, String(nEst));
  App.ImportPorto.planosDosPrints();
  const dosPrints = st().installments.filter((i) => i.source === "porto-print");
  confere("parcela adiantada não vira plano falso nos prints", dosPrints.length === 1 && dosPrints[0].firstMonth === "2026-12", JSON.stringify(dosPrints));
  const plano = (id) => st().installments.find((i) => i.id === id);
  // fatura aberta com a compra devolvida: as parcelas cobradas não "ainda entram" e o gasto do mês não conta o devolvido
  s8.cards = [{ id: "cp8", name: P, closeDay: 21, dueDay: 28, invoices: [
    { month: "2026-11", amount: 0, closeDate: "2026-11-21", dueDate: "2026-11-28" },
    { month: "2026-12", amount: 258.5, estimated: true, source: "porto-print", closeDate: "2026-12-21", dueDate: "2026-12-28" }] }];
  F._projCache = {}; F._comprasCache = {};
  const inv8 = s8.cards[0].invoices[1], pj8 = F.projecaoDaFatura(s8.cards[0], inv8, "2026-12-15");
  confere("fatura aberta: parcela estornada não vira parcela que falta e o gasto desconta o que a loja devolveu", pj8 && pj8.parcelasFaltam === 0 && F.comprasDaFatura(s8.cards[0], inv8) === 258.5, JSON.stringify({ pj: pj8, compras: F.comprasDaFatura(s8.cards[0], inv8) }));
  App.ImportPorto.aplicar({ mes: "2027-01", total: 100, fechamento: "2027-01-21", vencimento: "2027-01-28", compras: 160, resumo: { pagamentos: 260, saldoAnterior: 200 }, cartoes: [], limite: null, planos: [], conferencia: { ok: true },
    lancamentos: [{ data: "2027-01-05", titulo: "LOJA FICTICIA", valor: 160, tipo: "compra" }, { data: "2027-01-06", titulo: "LOJA FICTICIA", valor: -60, tipo: "estorno" }] }, { planos: false });
  const inv1 = st().cards.find((c) => c.name === P).invoices.find((i) => i.month === "2027-01");
  confere("PDF: estorno sai das compras e não vira pagamento adiantado", inv1 && inv1.compras === 100 && inv1.antecipado === 0 && inv1.devolvido === 60, JSON.stringify(inv1));
  confere("os planos terminam na fatura do adiantamento e nada fica para janeiro", F.installmentEnd(plano("ph")) === "2026-12" && !F.installmentActive(plano("ph"), "2027-01") && F.installmentEnd(plano("pf")) === "2026-12" && F.installmentActive(plano("pa1"), "2027-01") && F.installmentActive(plano("pa2"), "2027-01"));
}

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
