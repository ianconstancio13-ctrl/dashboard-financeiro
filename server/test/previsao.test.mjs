// Gasto no cartão para sobra, previsão e nota de saúde (finance.js): conta o que foi COMPRADO na
// fatura, mesmo que já tenha sido pago antes do vencimento. E a nota de saúde é uma só.
// Dados sintéticos. Rodar: node server/test/rodar.mjs
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

let falhas = 0;
const confere = (n, c, d = "") => { console.log(`${c ? "PASSOU" : "FALHOU"}  ${n}${!c && d ? "  -> " + d : ""}`); if (!c) falhas++; };

const JS = fileURLToPath(new URL("../../assets/js/", import.meta.url));
global.window = global;
global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
for (const f of ["data.js", "categorias.js", "finance.js"]) vm.runInThisContext(fs.readFileSync(path.join(JS, f), "utf8"), { filename: f });
const App = global.App, U = App.util, F = App.Finance;
App.store._pushNow = async () => {};
App.store._schedulePush = () => {};
const s = App.store.reset();
const ref = F.ref(), prox = U.addMonths(ref, 1);

s.transactions = [];
s.cards = [
  { id: "a", name: "Cartão A", invoices: [{ month: ref, amount: 1500, antecipado: 1000, compras: 2500, estimated: true }] },
  { id: "b", name: "Cartão B", invoices: [{ month: ref, amount: 600 }] },
];
s.installments = [
  { id: "p1", name: "Compra A", total: 3, value: 800, firstMonth: ref, card: "Cartão A" },
  { id: "p2", name: "Compra B", total: 2, value: 100, firstMonth: ref, card: "Cartão B" },
];
confere("compras da fatura = fatura + o que foi pago adiantado", F.comprasDaFatura(s.cards[0], s.cards[0].invoices[0]) === 2500);
confere("fatura fechada com composição: vale o campo compras (mesmo com antecipado inflado)", F.comprasDaFatura({ name: "N" }, { month: ref, amount: 40, compras: 3000, antecipado: 5000, ajuste: 2040 }) === 3000);
confere("sem composição: fatura + antecipado", F.comprasDaFatura({ name: "P" }, { month: ref, amount: 650, antecipado: 1500 }) === 2150);
confere("fora das parcelas usa as compras", F.baselineCardSpendTotal() === 1700 + 500, F.baselineCardSpendTotal());
confere("mês seguinte: fatura prevista = fora das parcelas + parcelas do mês", F.cashFlow(prox).cardInvoice === 2200 + 900, F.cashFlow(prox).cardInvoice);
confere("mês atual: o gasto no cartão são as compras (pagar adiantado não reduz o gasto)", F.cashFlow(ref).cardInvoice === 3100, F.cashFlow(ref).cardInvoice);
confere("\"quanto falta pagar\" continua sendo a fatura depois dos pagamentos", F.cardsTotalInvoice() === 2100, F.cardsTotalInvoice());
const renda = F.incomeDisposable();
confere("dependência do cartão usa as compras do mês", Math.abs(F.cardDependency().ratio - 3100 / renda) < 1e-9, F.cardDependency().ratio);

// "Quanto deve sobrar no fim do mês": saldo das contas hoje + o que ainda entra − o que ainda sai
s.seasonal = {};
s.incomes = [
  { name: "Salário", amount: 5000, kind: "cash", day: 30 },
  { name: "Aporte", amount: 1000, kind: "cash", day: 25, earmark: "x" },
  { name: "Aporte sem dívida", amount: 350, kind: "cash", day: 26, earmark: "sem-divida" },
  { name: "Bico", amount: 200, kind: "cash", day: 10 },
  { name: "VR", amount: 900, kind: "benefit", day: 28 },
];
s.debts = [
  { id: "d1", name: "Empréstimo", monthly: 500, total: 10, firstMonth: ref, dueDay: 20, earmark: "x", paidBy: "Família" },
  { id: "d2", name: "Outro", monthly: 300, total: 5, firstMonth: ref, dueDay: 8 },
];
s.investments = [{ class: "Conta", amount: 1000 }, { class: "Conta", amount: -200 }, { class: "Renda fixa", amount: 5000 }, { class: "Capitalização", amount: 500, manual: true }];
s.settings.gastoConta = 310;
s.cards[0].invoices[0].dueDate = ref + "-28"; s.cards[0].invoices[0].closeDate = ref + "-21";
s.cards[1].invoices[0].dueDate = ref + "-10";
const hoje = ref + "-15";
const [ano, mesN] = ref.split("-").map(Number), diasMes = new Date(ano, mesN, 0).getDate();
const decorridos = Math.round((new Date(hoje + "T12:00:00") - new Date(U.addMonths(ref, -1) + "-21T12:00:00")) / 864e5);
const resto = U.round2((1700 / decorridos) * 6), contaResto = U.round2((310 * (diasMes - 15)) / diasMes);
const fim = F.sobraFimDoMes(hoje);
confere("nas contas hoje = só contas correntes (sem renda fixa e capitalização; cheque especial conta negativo)", fim.contas === 800, fim.contas);
confere("ainda entra: rendas depois de hoje (aporte só se a dívida dele está ativa; VR fora)", fim.entra.map((x) => x.label).join() === "Salário,Aporte" && fim.totalEntra === 6000, JSON.stringify(fim.entra));
const saiLabels = fim.sai.map((x) => x.label + "=" + x.valor);
confere("ainda sai: dívida depois de hoje, o que falta pagar da fatura, compras até o fechamento e Pix/débito", saiLabels.join() === ["Empréstimo=500", "Fatura Cartão A (o que falta pagar)=1500", "Compras no Cartão A até o fechamento (estimativa)=" + resto, "Pix e débito até o fim do mês (previsto)=" + contaResto].join(), saiLabels.join(" | "));
confere("fatura que já venceu e dívida que já passou não entram", !fim.sai.some((x) => /Cartão B|Outro/.test(x.label)));
confere("deve sobrar = contas + entra − sai", fim.fim === U.round2(800 + 6000 - (500 + 1500 + resto + contaResto)), fim.fim);
const ultimo = F.sobraFimDoMes(ref + "-" + diasMes);
confere("no último dia do mês não falta nada: sobra = contas de hoje", ultimo.totalEntra === 0 && ultimo.totalSai === 0 && ultimo.fim === 800, JSON.stringify([ultimo.entra, ultimo.sai]));
confere("mês de referência que já passou: nada mais acontece", F.restanteDoMes(U.addMonths(ref, 1) + "-02").saldo === 0);
// pagamento da Porto lançado pelos prints, que o banco ainda não mostrou
s.transactions.push({ id: "pp", date: ref + "-14", title: "Pagamento", amount: -700, card: "Porto Teste", source: "porto-print", fatura: ref });
let comPag = F.restanteDoMes(hoje);
confere("pagamento da Porto pelos prints sem saída nas contas: ainda vai sair do saldo", comPag.sai.some((x) => /Pagamento Porto Teste em 14\//.test(x.label) && x.valor === 700), JSON.stringify(comPag.sai.map((x) => x.label)));
s.transactions.push({ id: "bx", date: ref + "-15", title: "Pagamento boleto", amount: 700, card: "Banco Conta" });
comPag = F.restanteDoMes(hoje);
confere("quando a saída aparece no banco, não desconta de novo", !comPag.sai.some((x) => /Pagamento Porto Teste/.test(x.label)));
s.transactions.push({ id: "dc", date: ref + "-14", title: "LOJA TESTE", amount: -5, card: "Porto Teste", source: "porto-print", fatura: ref, parcela: "2/3" }); // desconto de antecipação
confere("desconto ou estorno da loja não é pagamento que ainda vai sair", !F.restanteDoMes(hoje).sai.some((x) => /Pagamento Porto Teste/.test(x.label) && x.valor === 5));
s.transactions.pop();
s.transactions = s.transactions.filter((t) => t.id !== "pp" && t.id !== "bx");
const fc = F.futureCashFlow(2), agora = F.sobraFimDoMes();
confere("fluxo: nas contas no fim do mês atual = deve sobrar; nos seguintes soma o resultado do mês", fc[0].contas === agora.fim && fc[1].contas === U.round2(agora.fim + fc[1].savings), JSON.stringify(fc.map((r) => [r.savings, r.contas])));
confere("fluxo: patrimônio parte de hoje e soma só o que falta no mês atual", fc[0].balance === U.round2(F.netWorth() + agora.saldo));
confere("o resultado do mês continua sendo renda − gastos do mês inteiro", fc[0].savings === F.cashFlow(ref).savings + F.seasonalForMonth(ref).total);
const pn = F.projectNetWorth(1), pw = F.projectWealth(1);
confere("projeções de patrimônio também partem de hoje", Math.abs(pn[1].nw - (F.netWorth() * (1 + F.monthlyRate(s.settings.assumedAnnualReturn)) + agora.saldo)) < 0.01 && Math.abs(pw[0].assets - pn[1].nw) < 0.01, JSON.stringify([pn[1], pw[0]]));
confere("vencimento: dueDate do banco; sem ela, dia do cartão (mês seguinte se vence antes de fechar)", F.vencimentoFatura({ name: "X", dueDay: 28, closeDay: 21 }, { month: ref }) === ref + "-28" && F.vencimentoFatura({ name: "Y", dueDay: 5, closeDay: 25 }, { month: ref }) === U.addMonths(ref, 1) + "-05" && F.vencimentoFatura({ name: "Z" }, { month: ref, dueDate: "2030-01-02" }) === "2030-01-02");

// Fatura fechada paga antes do vencimento: não sai de novo da sobra, não entra no "falta pagar" e as
// parcelas dela deixam de ser dívida. Cartão N tem a composição do banco (pagos no ciclo seguinte);
// a Porto Q, não: vale o Pix "PORTOSEG" que saiu das contas depois do fechamento (ou os prints).
const guardado = [s.cards, s.transactions, s.installments];
s.cards = [
  { id: "n", name: "Cartão N", invoices: [{ month: ref, amount: 500, closeDate: ref + "-10", dueDate: ref + "-20" }, { month: prox, amount: 300, estimated: true, pagos: 500, compras: 300 }] },
  { id: "q", name: "Porto Q", closeDay: 10, invoices: [{ month: ref, amount: 400, closeDate: ref + "-10", dueDate: ref + "-20" }] },
];
s.installments = [
  { id: "i1", name: "Parcelado N", total: 4, value: 100, firstMonth: ref, card: "Cartão N" },
  { id: "i2", name: "Parcelado Q", total: 2, value: 50, firstMonth: U.addMonths(ref, -1), card: "Porto Q" },
];
s.transactions = [
  { id: "x1", date: ref + "-09", title: "Transferência enviada pelo Pix|PORTOSEG S/A C", amount: 999, card: "Banco Conta", category: "Pagamento de fatura" },
  { id: "x2", date: ref + "-12", title: "Transferência enviada pelo Pix|PORTOSEG S/A C", amount: 150, card: "Banco Conta", category: "Pagamento de fatura" },
];
const [cn, pq] = s.cards;
confere("fechada e paga no ciclo seguinte: falta 0", F.faltaPagarFatura(cn, cn.invoices[0]) === 0 && F.faturaDoMesPaga(cn));
confere("Porto: Pix pela conta depois do fechamento abate (o de antes do fechamento não)", F.faltaPagarFatura(pq, pq.invoices[0]) === 250 && !F.faturaDoMesPaga(pq), F.faltaPagarFatura(pq, pq.invoices[0]));
const r1 = F.restanteDoMes(hoje);
confere("sobra: a paga não sai de novo; a paga em parte sai pelo que falta", !r1.sai.some((x) => /Cartão N/.test(x.label)) && r1.sai.some((x) => x.label === "Fatura Porto Q (o que falta pagar)" && x.valor === 250), JSON.stringify(r1.sai.map((x) => x.label + "=" + x.valor)));
confere("falta pagar das faturas do mês: só o resto da Porto", F.cardsTotalInvoice() === 250, F.cardsTotalInvoice());
let parc = F.debtPayoffSchedule().all.filter((x) => x.group === "Parcelas do cartão");
confere("parcela do mês em fatura paga não é dívida; na não paga, continua", parc.find((x) => x.id === "i1").remaining === 3 && parc.find((x) => x.id === "i2").remaining === 1, JSON.stringify(parc.map((x) => [x.id, x.remaining])));
s.transactions.push({ id: "x3", date: ref + "-12", title: "Pagamento", amount: -150, card: "Porto Q", fatura: prox, source: "porto-print", category: "Pagamento de fatura" });
confere("o mesmo pagamento nos prints e no extrato da conta conta uma vez só", F.faltaPagarFatura(pq, pq.invoices[0]) === 250, F.faltaPagarFatura(pq, pq.invoices[0]));
s.transactions.push({ id: "x4", date: ref + "-14", title: "Pagamento de Pix QR Code PORTOSEG S/A CREDITO", amount: 250, card: "Outro Conta", category: "Pagamento de fatura" });
parc = F.debtPayoffSchedule().all.filter((x) => x.group === "Parcelas do cartão");
confere("Porto quitada: a última parcela estava nela e a compra sai das dívidas", F.faturaDoMesPaga(pq) && parc.find((x) => x.id === "i2").done && F.debtPayoffSchedule().items.every((x) => x.id !== "i2"));
const soDividas = F.debts().reduce((t, d) => t + F.debtRemaining(d, ref) * d.monthly, 0);
confere("saldo das dívidas hoje sem as parcelas já pagas", U.round2(F.debtTimeline(1)[0].balance - soDividas) === 300, F.debtTimeline(1)[0].balance - soDividas);
s.installments.push({ id: "i3", name: "Curso", total: 24, value: 10, firstMonth: prox, card: "Cartão N" });
confere("compra com a 1ª parcela na próxima fatura já entra inteira no saldo de hoje (igual ao total da tela)", U.round2(F.debtTimeline(1)[0].balance - soDividas) === 540 && F.debtTimeline(1)[0].balance === F.debtPayoffSchedule().totalRemaining, [F.debtTimeline(1)[0].balance, F.debtPayoffSchedule().totalRemaining].join(" x "));
[s.cards, s.transactions, s.installments] = guardado;

s.cards.push({ id: "p", name: "Porto Teste", invoices: [{ month: ref, amount: 650, estimated: true, source: "porto-print" }] });
s.transactions = [
  { id: "t1", date: ref + "-05", title: "Loja X", amount: 1500, card: "Porto Teste", fatura: ref, source: "porto-print" },
  { id: "t2", date: ref + "-08", title: "Loja Y", amount: 1150, card: "Porto Teste", fatura: ref, source: "porto-print" },
  { id: "t3", date: ref + "-10", title: "Pagamento", amount: -2000, card: "Porto Teste", fatura: ref, source: "porto-print" },
  { id: "t4", date: ref + "-09", title: "Outra fatura", amount: 999, card: "Porto Teste", fatura: prox, source: "porto-print" },
];
confere("fatura aberta sem o campo antecipado: soma das compras ligadas a ela", F.comprasDaFatura(s.cards[2], s.cards[2].invoices[0]) === 2650, F.comprasDaFatura(s.cards[2], s.cards[2].invoices[0]));
s.cards[2].invoices[0].estimated = false;
confere("fatura fechada: vale o valor da fatura", F.comprasDaFatura(s.cards[2], s.cards[2].invoices[0]) === 650);
s.cards.pop();

s.cards[0].invoices[0].antecipado = 0;
s.cards[0].invoices[0].amount = 2500;
confere("sem pagamento adiantado, igual a antes (fatura − parcelas)", F.baselineCardSpendTotal() === 1700 + 500, F.baselineCardSpendTotal());
s.installments.push({ id: "p3", name: "Grande", total: 2, value: 900, firstMonth: ref, card: "Cartão B" });
confere("parcelas maiores que a fatura de um cartão não descontam o gasto do outro", F.baselineCardSpendTotal() === 1700, F.baselineCardSpendTotal());

s.cards = [{ id: "c", name: "Cartão C", invoices: [{ month: U.addMonths(ref, -1), amount: 400 }, { month: U.addMonths(ref, -2), amount: 400 }] }];
s.installments = [];
confere("cartão sem fatura no mês usa a previsão do app", F.baselineCardSpendTotal() === F.cardLatestFor(s.cards[0]).amount && F.cardLatestFor(s.cards[0]).forecast === true);

// Nota de saúde: uma só
const h = F.healthScore(), fs4 = F.financialScore();
confere("nota de saúde única: healthScore repassa a de 4 pilares", h.score === fs4.score && h.label === fs4.label && h.parts.length === 4 && h.parts[0].key === fs4.pillars[0].key && h.parts[0].w === fs4.pillars[0].weight, JSON.stringify(h));
s.investments = [{ class: "Capitalização", amount: 500 }, { class: "Capitalização", amount: 500 }, { class: "Renda fixa", amount: 30 }];
const div = F.financialScore().pillars.find((p) => /Liquidez/.test(p.key));
confere("diversificação conta classes, não itens (2 títulos de capitalização = 1 classe)", /^2 classe/.test(div.info), div.info);

// Aporte que vai direto para um bem: patrimônio cresce, contas não
s.investments.push({ class: "Previdência", name: "PGBL", amount: 150, manual: true, aporteMensal: 150 });
const pg = s.investments[s.investments.length - 1];
pg.aporteMensal = 0;
const semAporte = F.futureCashFlow(3), notaSem = F.financialScore().pillars.find((p) => /poupança/.test(p.key)).info;
pg.aporteMensal = 150;
const comAporte = F.futureCashFlow(3), notaCom = F.financialScore().pillars.find((p) => /poupança/.test(p.key)).info;
confere("aporte direto num bem: contas iguais; patrimônio +1 aporte por mês a partir do próximo", F.aportesMensais() === 150 && comAporte.every((r, i) => r.contas === semAporte[i].contas) && comAporte[0].balance === semAporte[0].balance && Math.abs(comAporte[1].balance - semAporte[1].balance - 150) < 0.01 && Math.abs(comAporte[2].balance - semAporte[2].balance - 300) < 0.01, JSON.stringify([semAporte.map((r) => r.balance), comAporte.map((r) => r.balance)]));
confere("aporte direto num bem conta como poupança na nota de saúde", notaCom !== notaSem, notaSem + " -> " + notaCom);

// Fatura aberta no começo do ciclo: projeta até o fechamento com as parcelas que faltam lançar e o à vista no
// ritmo do ciclo + 30 dias.
const guardado2 = [s.cards, s.transactions, s.installments, s.settings.referenceMonth];
s.settings.referenceMonth = "2026-10";
s.cards = [{ id: "pj", name: "Cartão P", closeDay: 21, dueDay: 28, invoices: [
  { month: "2026-09", amount: 900, closeDate: "2026-09-21", dueDate: "2026-09-28" },
  { month: "2026-10", amount: 350, estimated: true, closeDate: "2026-10-21", dueDate: "2026-10-28" }] }];
s.installments = [
  { id: "ia", name: "Loja", total: 3, value: 50, firstMonth: "2026-09", card: "Cartão P" },
  { id: "ib", name: "Novo", total: 2, value: 80, firstMonth: "2026-10", card: "Cartão P" },
];
const txP = [
  { id: "v1", date: "2026-09-10", title: "Mercado", amount: 600, card: "Cartão P", fatura: "2026-09", category: "Alimentação", source: "pluggy" },
  { id: "v2", date: "2026-09-25", title: "Loja X", amount: 200, card: "Cartão P", fatura: "2026-10", category: "Compras", source: "pluggy" },
  { id: "v3", date: "2026-10-05", title: "Loja Y", amount: 100, card: "Cartão P", fatura: "2026-10", category: "Compras", source: "pluggy" },
  { id: "v4", date: "2026-09-21", title: "Loja 2/3", amount: 50, card: "Cartão P", fatura: "2026-10", parcela: "2/3", category: "Compras", source: "pluggy" },
  { id: "v5", date: "2026-10-02", title: "Pagamento recebido", amount: -300, card: "Cartão P", fatura: "2026-10", category: "Pagamento de fatura", source: "pluggy" },
];
s.transactions = txP.map((t) => Object.assign({}, t));
const cp = s.cards[0], abertaP = cp.invoices[1];
confere("ritmo à vista = compras sem parcela dos últimos 30 dias do cartão", F.ritmoAvista(cp) === 900, F.ritmoAvista(cp));
const pj = F.projecaoDaFatura(cp, abertaP, "2026-10-11");
confere("fatura aberta projetada: lançado + parcelas que faltam + à vista dos dias que faltam (20 de 30 dias: metade do ritmo de cada)", pj && pj.lancado === 350 && pj.parcelasFaltam === 80 && pj.avistaFalta === 200 && pj.total === 630, JSON.stringify(pj));
confere("gasto do mês no cartão e ritmo dos meses seguintes usam a projeção", F.cardsMonthSpend("2026-10-11") === 630 && F.baselineCardSpendTotal("2026-10-11") === 500, [F.cardsMonthSpend("2026-10-11"), F.baselineCardSpendTotal("2026-10-11")].join(" "));
const rP = F.restanteDoMes("2026-10-11").sai.map((x) => x.label + "=" + x.valor);
confere("sobra: a fatura aberta sai com as parcelas que ainda entram e as compras até o fechamento", ["Fatura Cartão P (o que falta pagar)=350", "Parcelas que ainda entram na fatura Cartão P=80", "Compras no Cartão P até o fechamento (estimativa)=200"].every((x) => rP.includes(x)), rP.join(" | "));
s.transactions = txP.map((t) => Object.assign({}, t, { source: "porto-print" }));
const pj2 = F.projecaoDaFatura(cp, abertaP, "2026-10-11");
confere("prints (chegam atrasados): os dias sem dado contam como dias que faltam", pj2 && pj2.avistaFalta === 416, JSON.stringify(pj2));
// parcela lançada com centavos a menos que o plano (a última costuma vir assim): não sobra parcela de centavos
s.installments = [{ id: "ia", name: "Loja", total: 3, value: 50.3, firstMonth: "2026-09", card: "Cartão P" }];
s.transactions = txP.map((t) => Object.assign({}, t));
const pj3 = F.projecaoDaFatura(cp, abertaP, "2026-10-12");
confere("centavos de diferença entre o plano e a parcela lançada não viram parcela que falta", pj3 && pj3.parcelasFaltam === 0, JSON.stringify(pj3));
[s.cards, s.transactions, s.installments, s.settings.referenceMonth] = guardado2;

// Imóvel: o que você junta conta PLR e 13º e deixa o PGBL de fora; viável também exige que o banco
// aprove a parcela (até 30% da renda bruta).
s.profile.birthYear = new Date().getFullYear() - 20; s.profile.targetAge = 23;
s.goals.property = Object.assign({}, s.goals.property, { target: 300000, downPaymentPct: 0.2, financeAnnualInterest: 0.11, financeTermYears: 30, appreciationPct: 0.06, rendaBruta: 6000 });
s.investments = [{ class: "Conta", amount: 2000 }];
const semPgbl = F.propertyScenario("realista");
s.investments.push({ class: "Previdência", name: "PGBL", amount: 10000, manual: true, aporteMensal: 500 });
const comPgbl = F.propertyScenario("realista");
confere("PGBL não entra no dinheiro para a entrada", Math.abs(comPgbl.projectedNW - semPgbl.projectedNW) < 0.01, [semPgbl.projectedNW, comPgbl.projectedNW].join(" x "));
s.seasonal = { plr: { label: "PLR", total: 20000, parcelas: [{ month: 2, valor: 10000 }, { month: 9, valor: 10000 }] } };
const comPlr = F.propertyScenario("realista");
confere("PLR entra no que você junta e reduz a poupança mensal necessária", comPlr.sazonalFV > 0 && comPlr.projectedNW > comPgbl.projectedNW + 50000 && comPlr.requiredMonthly < comPgbl.requiredMonthly, JSON.stringify([comPlr.sazonalFV, comPlr.requiredMonthly, comPgbl.requiredMonthly]));
confere("parcela acima de 30% da renda bruta: não é viável e mostra a renda necessária", comPlr.maxParcela === 1800 && comPlr.pricePMT > 1800 && !comPlr.parcelaOk && !comPlr.feasible && Math.abs(comPlr.rendaNecessaria - comPlr.pricePMT / 0.3) < 0.02, JSON.stringify([comPlr.pricePMT, comPlr.maxParcela, comPlr.rendaNecessaria]));
const cabe = Math.min((comPlr.projectedNW + comPlr.financiavel) / 1.05, comPlr.projectedNW / 0.25);
confere("imóvel que cabe: financiamento até a parcela máxima + o que você junta (entrada e custos)", Math.abs(comPlr.imovelQueCabe - cabe) < 0.02 && Math.abs(comPlr.financiavel * (comPlr.pricePMT / comPlr.financed) - 1800) < 0.05, JSON.stringify([comPlr.imovelQueCabe, cabe, comPlr.financiavel]));
s.goals.property.rendaBruta = 9000;
const rico = F.propertyScenario("realista");
confere("com renda que comporta a parcela, viável = entrada coberta", rico.parcelaOk && rico.feasible === rico.entradaOk);

console.log(falhas ? `\n${falhas} falha(s)` : "\nok");
process.exitCode = falhas ? 1 : 0;
