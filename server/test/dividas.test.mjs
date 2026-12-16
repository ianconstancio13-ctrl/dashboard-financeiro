// Parcelas pagas achadas no extrato (finance.js, debtPaid). Dados sintéticos.
// Rodar: node server/test/rodar.mjs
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
const App = global.App, F = App.Finance;
App.store._pushNow = async () => {};
App.store._schedulePush = () => {};
const s = App.store.reset();

const d = { id: "d", name: "Financiamento", monthly: 1000, total: 12, firstMonth: "2026-03", dueDay: 18, pagamentos: { conta: "Banco Conta", busca: "CONTRATO 0001" } };
s.debts = [d];
s.transactions = [
  { id: "a", date: "2026-08-14", title: "BX.ANT.FINANC/EMP - CONTRATO 0001 PARC 006/012", amount: 990, card: "Banco Conta" },
  { id: "b", date: "2026-09-09", title: "BX.ANT.FINANC/EMP - CONTRATO 0001 PARC 007/012", amount: 990, card: "Banco Conta" },
  { id: "c", date: "2026-10-19", title: "PARCELA OPER CREDITO - DOCTO: 000123", amount: 1000, card: "Banco Conta", pending: true },
  { id: "x", date: "2026-10-19", title: "CONTRATO 0001 PARC 007/012", amount: 990, card: "Outra Conta" },
];
confere("só o texto do contrato: vale o maior número de parcela (7)", F.debtPaid(d) === 7, F.debtPaid(d));
d.pagamentos.busca = "CONTRATO 0001; PARCELA OPER CREDITO";
F._pagosCache = {};
confere("com a alternativa do débito automático: 7 + 1 pago depois = 8", F.debtPaid(d) === 8, F.debtPaid(d));
confere("antes do débito automático continua 7", F.debtPaid(d, "2026-10-19") === 7, F.debtPaid(d, "2026-10-19"));
s.transactions.push({ id: "e", date: "2026-11-18", title: "BX.ANT.FINANC/EMP - CONTRATO 0001 PARC 009/012", amount: 990, card: "Banco Conta" });
F._pagosCache = {};
confere("número escrito depois volta a mandar (9)", F.debtPaid(d) === 9, F.debtPaid(d));
s.transactions = [
  { id: "f", date: "2026-10-10", title: "Parcela Paga | Contrato A", amount: 850, card: "Banco Conta" },
  { id: "g", date: "2026-09-10", title: "Parcela Paga | Contrato A", amount: 850, card: "Banco Conta" },
  { id: "h", date: "2026-09-24", title: "Parcela Paga | Contrato B", amount: 700, card: "Banco Conta" },
];
d.pagamentos.busca = "Parcela Paga | Contrato A";
F._pagosCache = {};
confere("texto com ' | ' no meio (Nubank) continua um texto só: não conta parcela de outro empréstimo", F.debtPaid(d) === 2, F.debtPaid(d));

// Últimas parcelas adiantadas: pagou a 1ª e adiantou as 4 últimas no mesmo dia; no extrato o
// adiantamento é um pagamento só. A sequência conta a partir do dia seguinte, com 1 paga antes.
s.settings.referenceMonth = "2026-10";
const e = { id: "e", name: "Empréstimo", monthly: 500, total: 12, firstMonth: "2026-11", dueDay: 16, adiantadasDoFim: 4,
  pagamentos: { conta: "Banco Conta", busca: "Parcela Paga | Viagem", desde: "2026-10-28", antes: 1 } };
s.debts = [e];
s.installments = [];
s.transactions = [
  { id: "p1", date: "2026-10-27", title: "Parcela Paga | Viagem", amount: 480, card: "Banco Conta" },
  { id: "p2", date: "2026-10-27", title: "Parcela Paga | Viagem", amount: 1000, card: "Banco Conta" },
];
F._pagosCache = {};
confere("a 1ª + as 4 últimas = 5 de 12 pagas", F.debtPaid(e) === 5, F.debtPaid(e));
confere("faltam 7 (da 2ª à 8ª)", F.debtRemaining(e) === 7, F.debtRemaining(e));
confere("termina 4 meses antes", F.debtEnd(e) === "2027-06", F.debtEnd(e));
confere("próxima é a 2ª, em dez", F.debtNext(e).numero === 2 && F.debtNext(e).mes === "2026-12", JSON.stringify(F.debtNext(e)));
const vence = ["2026-11", "2026-12", "2027-06", "2027-07", "2027-10"].map((ym) => F.debtActive(e, ym));
confere("nada vence em nov (1ª paga) nem depois de jun (adiantadas)", vence.join() === "false,true,true,false,false", vence.join());
confere("quita em jun", F.payoffsInMonth("2027-06").some((x) => x.name === "Empréstimo") && !F.payoffsInMonth("2027-10").some((x) => x.name === "Empréstimo"));
confere("saldo da dívida = 7 parcelas", F.debtTimeline(1)[0].balance === 3500, F.debtTimeline(1)[0].balance);
s.transactions.push({ id: "p3", date: "2026-12-10", title: "Parcela Paga | Viagem", amount: 500, card: "Banco Conta" });
F._pagosCache = {};
confere("pagamento depois da data entra na sequência: 6 pagas, próxima a 3ª", F.debtPaid(e) === 6 && F.debtNext(e).numero === 3, F.debtPaid(e) + " " + JSON.stringify(F.debtNext(e)));

console.log(falhas ? `\n${falhas} falha(s)` : "\nok");
process.exitCode = falhas ? 1 : 0;
