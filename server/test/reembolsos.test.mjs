// Gasto devolvido: o app sugere a entrada do mesmo valor como reembolso; vinculado, o gasto conta só o que ficou
// no bolso. Dados sintéticos. Rodar: node server/test/rodar.mjs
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
global.App = { UI: { el: () => ({}), money: (v) => "R$ " + Number(v).toFixed(2), icon: () => "", toast() {}, escapeHtml: String }, C: {} };
for (const f of ["data.js", "finance.js", "features.js", "categorias.js", "nomes.js", "classificacao.js", "recorrencia.js", "import.js"]) { // ordem do index.html
  vm.runInThisContext(fs.readFileSync(path.join(JS, f), "utf8"), { filename: f });
}
const App = global.App, F = App.Finance, R = App.Features;
App.store._pushNow = async () => {};
App.store._schedulePush = () => {};
const s = App.store.reset();
s.reimbursements = [];
s.transactions = [
  { id: "g1", date: "2026-12-09", title: "CONSERTO EXEMPLO", amount: 300, card: "Banco Teste Conta", category: "Moradia" },
  { id: "e1", date: "2026-12-09", title: "Pix recebido de familiar", amount: -300, card: "Banco Teste Conta", category: "Transferências" },
  { id: "g2", date: "2026-12-01", title: "LOJA EXEMPLO", amount: 150, card: "Banco Teste Conta", category: "Compras" },
  { id: "e2", date: "2026-12-02", title: "Pix de outra conta sua", amount: -150, card: "Banco Teste Conta", category: "Transferência entre contas" },
  { id: "g3", date: "2026-10-01", title: "OUTRA LOJA", amount: 80, card: "Banco Teste Conta", category: "Compras" },
  { id: "e3", date: "2026-11-20", title: "Pix recebido", amount: -80, card: "Banco Teste Conta", category: "Transferências" },
];
const tx = (id) => s.transactions.find((t) => t.id === id);
const sug = R.sugestaoDeReembolso(tx("g1"));
confere("entrada do mesmo valor no mesmo dia é sugerida como reembolso", sug && sug.id === "e1", JSON.stringify(sug));
confere("transferência entre contas suas não é sugerida", R.sugestaoDeReembolso(tx("g2")) === null);
confere("entrada mais de 30 dias depois não é sugerida", R.sugestaoDeReembolso(tx("g3")) === null);
const r = R.addReimbursement(tx("g1"), sug, 300);
confere("vinculado, o gasto passa a contar zero e some da sugestão", r.ok && F.consumptionAmount(tx("g1")) === 0 && R.sugestaoDeReembolso(tx("g1")) === null, JSON.stringify(r));
confere("entrada que serviria para dois gastos do mesmo valor não é sugerida (ambígua)", (() => {
  s.transactions.push({ id: "g5", date: "2026-12-11", title: "LOJA A", amount: 120, card: "Banco Teste Conta", category: "Compras" },
    { id: "g6", date: "2026-12-12", title: "LOJA B", amount: 120, card: "Banco Teste Conta", category: "Compras" },
    { id: "e5", date: "2026-12-13", title: "Pix recebido", amount: -120, card: "Banco Teste Conta", category: "Transferências" });
  return R.sugestaoDeReembolso(tx("g5")) === null && R.sugestaoDeReembolso(tx("g6")) === null;
})());
confere("resgate de investimento não é sugerido como reembolso", (() => {
  s.transactions.push({ id: "g7", date: "2026-12-14", title: "LOJA C", amount: 777, card: "Banco Teste Conta", category: "Compras" },
    { id: "e7", date: "2026-12-14", title: "Resgate", amount: -777, card: "Banco Teste Conta", category: "Investimentos" });
  return R.sugestaoDeReembolso(tx("g7")) === null;
})());
confere("a mesma entrada não é sugerida para outro gasto igual", (() => { s.transactions.push({ id: "g4", date: "2026-12-10", title: "OUTRO CONSERTO", amount: 300, card: "Banco Teste Conta", category: "Moradia" }); return R.sugestaoDeReembolso(tx("g4")) === null; })());

// gasto como estava numa data: o reembolso só desconta a partir do dia em que a entrada chegou
confere("antes de o reembolso chegar o gasto conta inteiro; depois, só o que ficou no bolso", R.netSpendAte(tx("g1"), "2026-12-08") === 300 && R.netSpendAte(tx("g1"), "2026-12-09") === 0 && R.netSpendAte(tx("g2"), "2026-12-01") === 150);
// reembolso que se repete: a parcela nova da compra devolvida todo mês pela mesma pessoa é vinculada sozinha
{
  const C = "Cartão Teste";
  const parc = (id, k, d) => ({ id, date: d, title: "LOJA PARCELADA", amount: 100, card: C, category: "Eletrônicos", parcela: k + "/4", dataCompra: "2026-07-04" });
  const pix = (id, d, quem) => ({ id, date: d, title: "Transferência Recebida|" + quem, amount: -100, card: "Banco Teste Conta", category: "Transferências" });
  s.transactions.push(parc("p1", 1, "2026-07-04"), parc("p2", 2, "2026-08-04"), parc("p3", 3, "2026-09-04"), parc("p4", 4, "2026-10-04"),
    pix("x1", "2026-07-14", "PESSOA TESTE"), pix("x2", "2026-08-14", "PESSOA TESTE"), pix("x3", "2026-09-14", "PESSOA TESTE"), pix("x4", "2026-10-14", "OUTRA PESSOA"));
  confere("sem nenhuma parcela vinculada antes, nada é vinculado sozinho", R.vincularReembolsosRecorrentes() === 0);
  R.addReimbursement(tx("p1"), tx("x1"), 100);
  const n = R.vincularReembolsosRecorrentes();
  const de = (id) => (R.reimbursements().find((r) => r.expenseId === id) || {}).refundId;
  confere("parcelas seguintes devolvidas pela mesma pessoa são vinculadas sozinhas", n === 2 && de("p2") === "x2" && de("p3") === "x3", JSON.stringify({ n, p2: de("p2"), p3: de("p3") }));
  confere("Pix de outra pessoa não é vinculado sozinho", !de("p4") && R.vincularReembolsosRecorrentes() === 0);
}
// compra parcelada estornada: a parcela cobrada devolvida por "Estorno" encerra o plano; por Pix, não
{
  const C2 = "Cartão Estorno";
  s.installments = (s.installments || []).concat([
    { id: "pe1", name: "HOSPEDAGEM TESTE", total: 6, value: 100, firstMonth: "2026-12", card: C2, category: "Hospedagem" },
    { id: "pe2", name: "LOJA DEVOLVIDA POR PIX", total: 3, value: 50, firstMonth: "2026-12", card: C2, category: "Compras" },
  ]);
  s.transactions.push(
    { id: "h1", date: "2026-12-02", title: "HOSPEDAGEM TESTE 1/6", amount: 100.02, card: C2, category: "Hospedagem", parcela: "1/6", fatura: "2026-12" },
    { id: "h1e", date: "2026-12-13", title: "Estorno de compra", amount: -100.02, card: C2, category: "Compras", fatura: "2026-12" },
    { id: "l1", date: "2026-12-02", title: "LOJA DEVOLVIDA POR PIX 1/3", amount: 50, card: C2, category: "Compras", parcela: "1/3", fatura: "2026-12" },
    { id: "l1p", date: "2026-12-05", title: "Transferência Recebida|PESSOA TESTE", amount: -50, card: "Banco Teste Conta", category: "Transferências" });
  const pe1 = s.installments.find((i) => i.id === "pe1"), pe2 = s.installments.find((i) => i.id === "pe2");
  confere("antes do vínculo, o plano continua até a última parcela", F.installmentActive(pe1, "2027-01") && F.installmentEnd(pe1) === "2027-05");
  R.addReimbursement(tx("h1"), tx("h1e"), 100.02);
  R.addReimbursement(tx("l1"), tx("l1p"), 50);
  confere("estornada: termina na parcela cobrada e não prevê as próximas", !F.installmentActive(pe1, "2027-01") && F.installmentActive(pe1, "2026-12") && F.installmentEnd(pe1) === "2026-12" && F.installmentRemaining(pe1, "2027-01") === 0);
  confere("devolvida por Pix de outra pessoa: o plano continua", F.installmentActive(pe2, "2027-01") && F.installmentEnd(pe2) === "2027-02");
}
// parcela adiantada: o plano termina antes, a parcela entra na fatura do adiantamento e a cópia antiga sai
{
  const C3 = "Cartão Adiantado";
  s.cards = (s.cards || []).concat([{ id: "ca", name: C3, closeDay: 21, dueDay: 28, invoices: [{ month: "2026-12", amount: 100, estimated: true, source: "pluggy" }] }]);
  s.installments = (s.installments || []).concat([{ id: "pa", name: "LOJA ADIANTADA", total: 4, value: 30, firstMonth: "2026-10", card: C3, category: "Compras" }]);
  s.transactions.push(
    { id: "a1", date: "2026-10-05", title: "LOJA ADIANTADA", amount: 30, card: C3, category: "Compras", parcela: "1/4", fatura: "2026-10" },
    { id: "a4v", date: "2027-01-05", title: "LOJA ADIANTADA", amount: 30, card: C3, category: "Compras", parcela: "4/4", fatura: "2027-01", source: "pluggy" });
  s.parcelasAdiantadas = [{ card: C3, nome: "LOJA ADIANTADA", k: 4, n: 4, valor: 30, fatura: "2026-12", data: "2026-12-12", titulo: "LOJA ADIANTADA - Parcela 4/4" }];
  const pa = s.installments.find((i) => i.id === "pa");
  const n1 = F.aplicarParcelasAdiantadas(s);
  const da = (f) => s.transactions.filter((t) => t.card === C3 && t.parcela === "4/4" && t.fatura === f);
  const inv = s.cards.find((c) => c.name === C3).invoices[0];
  confere("parcela adiantada: sai da data antiga e entra na fatura do adiantamento", da("2027-01").length === 0 && da("2026-12").length === 1 && da("2026-12")[0].source === "adiantada", JSON.stringify(s.transactions.filter((t) => t.card === C3)));
  confere("a estimativa da fatura aberta soma a parcela adiantada", inv.amount === 130 && inv.valorBanco === 100, JSON.stringify(inv));
  confere("o plano termina antes e a parcela conta no mês do adiantamento", !F.installmentActive(pa, "2027-01") && F.installmentEnd(pa) === "2026-12" && F.installmentsForMonth("2026-12", C3).total === 60 && F.installmentsForMonth("2027-01", C3).total === 0);
  confere("rodar de novo não muda nada", n1 > 0 && F.aplicarParcelasAdiantadas(s) === 0 && inv.amount === 130);
  // título do banco com mais coisa depois do nome do plano ("... - NuPay - Parcela 4/4"): reconhece e não duplica
  s.parcelasAdiantadas = s.parcelasAdiantadas.concat([{ card: C3, nome: "LOJA ADIANTADA", k: 3, n: 4, valor: 30, fatura: "2026-12", data: "2026-12-12", titulo: "LOJA ADIANTADA - NuPay - Parcela 3/4" }]);
  F.aplicarParcelasAdiantadas(s);
  const n2 = F.aplicarParcelasAdiantadas(s);
  confere("título com '- NuPay -' no meio: a sintética é reconhecida e não duplica", n2 === 0 && s.transactions.filter((t) => t.source === "adiantada" && t.card === C3).length === 2, String(n2));
}
// gasto atípico: marcado, fica fora de Gastos; o valor do lançamento não muda (saldo e previsão iguais)
s.atipicos = { g2: { em: "2026-12-10" } };
confere("gasto atípico: marcado e com o valor intacto", F.ehAtipico(tx("g2")) && !F.ehAtipico(tx("g4")) && F.consumptionAmount(tx("g2")) === 150);
const aberto = App.store.importData(JSON.parse(JSON.stringify(s)));
confere("a marcação de atípico sobrevive ao abrir o app", Boolean(aberto.atipicos && aberto.atipicos.g2 && aberto.atipicos.g2.em === "2026-12-10"));
const semMapa = App.store.importData(Object.assign(JSON.parse(JSON.stringify(s)), { atipicos: undefined }));
confere("estado antigo, sem atípicos: ganha o mapa vazio e nada é atípico", semMapa.atipicos && Object.keys(semMapa.atipicos).length === 0 && !F.ehAtipico(semMapa.transactions.find((t) => t.id === "g2")));

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
