// Pix no crédito no app: não é categoria, é a forma de pagamento. O gasto é o Pix da conta (na categoria dele),
// uma vez só; a cobrança no cartão não conta como gasto, mas entra na fatura; os juros contam em Tarifas e juros;
// a previsão da conta não conta o Pix pago com o cartão. Dados sintéticos. Rodar: node server/test/rodar.mjs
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
for (const f of ["data.js", "categorias.js", "nomes.js", "finance.js", "features.js", "classificacao.js", "recorrencia.js"]) vm.runInThisContext(fs.readFileSync(path.join(JS, f), "utf8"), { filename: f });
const App = global.App;
App.UI = { el() {}, money: (v) => String(v), moneyShort: String, toast() {}, clear: (x) => x, cssVar: () => "" };
App.C = {};
App.store._pushNow = async () => {};
App.store._schedulePush = () => {};
App.store.reset();
const F = App.Finance, U = App.util;
const st = () => App.store.state;
const m0 = U.currentMonth();
const dia = (d) => m0 + "-" + String(d).padStart(2, "0");
const perto = (a, b) => Math.abs(a - b) < 0.01;

// Uma compra comum no cartão e um débito na conta
const base = () => [
  { id: "pix1", date: dia(2), title: "Transferência enviada|PRESTADOR", amount: 1200, card: "Banco Conta", category: "Serviços", source: "pluggy",
    pixNoCredito: { cartao: "Banco", parcelas: 3, cobrado: 1320, juros: 120, cobrancas: ["c1", "c2", "c3"] } },
  { id: "e1", date: dia(2), title: "Valor adicionado na conta por cartão de crédito | Valor adicionado para PIX no Crédito", amount: -1200, card: "Banco Conta", category: "Transferência entre contas", source: "pluggy" },
  { id: "c1", date: dia(2), title: "PRESTADOR 1/3", amount: 400, card: "Banco", category: "Transferência entre contas", parcela: "1/3", fatura: m0, source: "pluggy", cobrancaDePix: "pix1" },
  { id: "c1-juros", date: dia(2), title: "Juros do Pix no crédito 1/3", amount: 40, card: "Banco", category: "Tarifas e juros", parcela: "1/3", fatura: m0, source: "pluggy", jurosDePix: "pix1" },
  { id: "pix2", date: dia(3), title: "Transferência enviada pelo Pix|APP DE CORRIDA", amount: 60, card: "Banco Conta", category: "Transporte", source: "pluggy",
    pixNoCredito: { cartao: "Banco", parcelas: 1, cobrado: 63, juros: 3, cobrancas: ["c4"] } },
  { id: "e2", date: dia(3), title: "Valor adicionado na conta por cartão de crédito | Valor adicionado para PIX no Crédito", amount: -60, card: "Banco Conta", category: "Transferência entre contas", source: "pluggy" },
  { id: "c4", date: dia(3), title: "APP DE CORRIDA", amount: 60, card: "Banco", category: "Transferência entre contas", fatura: m0, source: "pluggy", cobrancaDePix: "pix2" },
  { id: "c4-juros", date: dia(3), title: "Juros do Pix no crédito", amount: 3, card: "Banco", category: "Tarifas e juros", fatura: m0, source: "pluggy", jurosDePix: "pix2" },
  { id: "k1", date: dia(4), title: "LOJA", amount: 100, card: "Banco", category: "Compras", fatura: m0, source: "pluggy" },
  { id: "d1", date: dia(4), title: "Compra no débito|PADARIA", amount: 50, card: "Banco Conta", category: "Alimentação", source: "pluggy" },
];
st().transactions = base();
st().cards = [{ id: "cb", name: "Banco", bank: "Banco", closeDay: 28, dueDay: 5, invoices: [] }];
st().installments = [];
st().reimbursements = [];
const T = (id) => st().transactions.find((t) => t.id === id);

confere("o Pix da conta é o gasto, na categoria dele", F.isConsumo(T("pix1")) && F.consumptionAmount(T("pix1")) === 1200 && F.isConsumo(T("pix2")));
confere("a cobrança no cartão não é gasto", !F.isConsumo(T("c1")) && !F.isConsumo(T("c4")) && F.consumptionAmount(T("c1")) === 0);
confere("nem se uma regra der categoria de gasto a ela", !F.isConsumo(Object.assign({}, T("c1"), { category: "Serviços" })));
confere("os juros contam (Tarifas e juros)", F.isConsumo(T("c1-juros")) && F.isConsumo(T("c4-juros")));
const cat = F.spendByCategory(m0);
confere("gasto do mês por categoria: cada Pix uma vez só + juros + o resto",
  perto(cat["Serviços"], 1200) && perto(cat["Transporte"], 60) && perto(cat["Tarifas e juros"], 43) && perto(cat["Compras"], 100) && perto(cat["Alimentação"], 50) && !cat["Transferência entre contas"],
  JSON.stringify(cat));
const total = Object.values(cat).reduce((a, b) => a + b, 0);
confere("total do mês sem dobrar: 1.200 + 60 + 43 de juros + 100 + 50", perto(total, 1453), String(total));
// previsão: o Pix pago com crédito conta como gasto pela conta (é Pix); o ritmo do cartão não conta a cobrança
// dele (senão contaria duas vezes), mas conta os juros, que só existem no cartão
confere("previsão pela conta conta os Pix (inclusive os pagos com crédito) e o débito", perto(F.accountSpendIn(m0), 1200 + 60 + 50), String(F.accountSpendIn(m0)));
confere("na fatura: a cobrança entra (naFatura) pelo valor cheio, como uma compra", F.naFatura(T("c4")) && F.valorNaFatura(T("c4")) === 60 && F.naFatura(T("k1")) && F.valorNaFatura(T("k1")) === 100);
confere("ritmo do cartão: a compra e os juros, sem a cobrança do Pix (já está na previsão da conta)", perto(F.ritmoAvista(st().cards[0]), 100 + 3), String(F.ritmoAvista(st().cards[0])));
// projeção da fatura aberta: a parcela 1/3 do Pix já lançada é descontada do plano (não sobra "parcela a lançar")
st().installments = [{ id: "pl", name: "PRESTADOR", total: 3, value: 440, firstMonth: m0, card: "Banco", category: "Pix no crédito", source: "pluggy" }];
st().cards[0].invoices = [{ month: m0, amount: 900, estimated: true, closeDate: dia(28) }];
const proj = F.projecaoDaFatura(st().cards[0], st().cards[0].invoices[0], dia(10));
confere("projeção da fatura: parcela do Pix no crédito já lançada (400 + 40 de juros) não é contada de novo", proj && perto(proj.parcelasFaltam, 0), JSON.stringify(proj));
st().installments = [];
// pagamento de fatura continua fora de tudo
st().transactions.push({ id: "pf", date: dia(5), title: "Pagamento de fatura", amount: 200, card: "Banco Conta", category: "Pagamento de fatura", source: "pluggy" });
confere("pagamento de fatura continua fora do gasto e da fatura", !F.isConsumo(T("pf")) && !F.naFatura(T("pf")));
// sem a marca (pacote antigo): tudo como antes
App.store.reset();
st().transactions = base().map((t) => { const x = Object.assign({}, t); delete x.cobrancaDePix; delete x.pixNoCredito; delete x.jurosDePix; if (x.id === "c1" || x.id === "c4") x.category = "Pix no crédito"; return x; });
confere("sem a marca (pacote antigo): a cobrança 'Pix no crédito' continua gasto", F.isConsumo(T("c4")) && F.isConsumo(T("pix2")));

console.log(falhas ? `\n${falhas} falha(s)` : "\nok");
process.exitCode = falhas ? 1 : 0;
