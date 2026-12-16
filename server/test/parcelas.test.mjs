// Data das parcelas: a 2ª parcela em diante fica no dia da compra, dentro do ciclo da fatura em que foi cobrada, e
// não muda quando o banco troca a data ao fechar a fatura. Fatura, valores e previsão não mudam. Dados sintéticos.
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
for (const f of ["data.js", "categorias.js", "finance.js", "features.js", "classificacao.js"]) vm.runInThisContext(fs.readFileSync(path.join(JS, f), "utf8"), { filename: f });
const App = global.App;
App.UI = { el() {}, money: (v) => String(v), toast() {} }; App.C = {}; // as telas não rodam aqui
global.document = { addEventListener() {} }; // import-pluggy.js escuta a volta para a aba
vm.runInThisContext(fs.readFileSync(path.join(JS, "import.js"), "utf8"), { filename: "import.js" });
const setIntervalDeVerdade = global.setInterval;
global.setInterval = () => 0; // import-pluggy.js confere a Pluggy a cada 30 min: aqui o teste precisa terminar
vm.runInThisContext(fs.readFileSync(path.join(JS, "import-pluggy.js"), "utf8"), { filename: "import-pluggy.js" });
global.setInterval = setIntervalDeVerdade;
App.store._pushNow = async () => {};
App.store._schedulePush = () => {};
const F = App.Finance, U = App.util;

const CARTAO = { id: "c1", name: "Cartão X", closeDay: 21, invoices: [] };
const tx = (id, date, extra) => Object.assign({ id, date, title: "Loja Celular", amount: 100, card: "Cartão X", category: "Eletrônicos", source: "pluggy" }, extra);
const novo = (lista) => { const s = App.store.reset(); s.cards = [JSON.parse(JSON.stringify(CARTAO))]; s.installments = []; s.transactions = lista; return s; };

/* ---------- a regra ---------- */
const c = CARTAO;
confere("compra no dia 4: parcela da fatura de novembro em 04/11", F.dataDaParcela(tx("a", "2026-09-21", { parcela: "4/10", dataCompra: "2026-07-04", fatura: "2026-11" }), c) === "2026-11-04");
confere("compra no dia 26 (depois do fechamento): fica no mês anterior ao da fatura, dentro do ciclo", F.dataDaParcela(tx("b", "2026-10-21", { parcela: "3/5", dataCompra: "2026-08-26", fatura: "2026-11" }), c) === "2026-10-26");
confere("compra no próprio dia do fechamento: já é do ciclo seguinte", F.dataDaParcela(tx("c", "2026-07-21", { parcela: "2/3", dataCompra: "2026-06-21", fatura: "2026-08" }), c) === "2026-07-21");
confere("dia 31 em mês curto: último dia do mês", F.dataDaParcela(tx("d", "2026-02-21", { parcela: "2/4", dataCompra: "2026-01-31", fatura: "2026-03" }), c) === "2026-02-28");
confere("1ª parcela, sem data da compra, sem fatura ou sem cartão: não mexe", F.dataDaParcela(tx("e", "2026-07-04", { parcela: "1/10", fatura: "2026-07" }), c) === null &&
  F.dataDaParcela(tx("f", "2026-09-21", { parcela: "4/10", fatura: "2026-10" }), c) === null &&
  F.dataDaParcela(tx("g", "2026-09-21", { parcela: "4/10", dataCompra: "2026-07-04" }), c) === null &&
  F.dataDaParcela(tx("h", "2026-09-21", { parcela: "4/10", dataCompra: "2026-07-04", fatura: "2026-10" }), null) === null);
confere("à vista: não mexe", F.dataDaParcela(tx("i", "2026-10-02", { fatura: "2026-10" }), c) === null);

/* ---------- normalizar: guarda a data do banco, não muda fatura nem valor, idempotente ---------- */
const lista = () => [
  tx("p1", "2026-07-04", { parcela: "1/10", fatura: "2026-07", dataLancamento: "2026-07-05" }),
  tx("p4", "2026-09-21", { parcela: "4/10", dataCompra: "2026-07-04", fatura: "2026-10" }), // lançada: o banco pôs no dia 21
  tx("p5", "2026-11-04", { parcela: "5/10", dataCompra: "2026-07-04", fatura: "2026-11", pending: true }), // aberta: no dia da compra
  tx("v1", "2026-10-02", { title: "Cinema", amount: 30, category: "Lazer", fatura: "2026-10", dataLancamento: "2026-10-03" }),
];
let s = novo(lista());
const n1 = F.normalizarDatasDeParcelas(s.transactions, s.cards);
const pega = (id) => App.store.state.transactions.find((t) => t.id === id);
confere("parcela lançada vai para o dia da compra, no mês da fatura", n1 === 1 && pega("p4").date === "2026-10-04", JSON.stringify(pega("p4")));
confere("a data do banco fica guardada", pega("p4").dataLancamento === "2026-09-21");
confere("fatura, valor e data da compra não mudam", pega("p4").fatura === "2026-10" && pega("p4").amount === 100 && pega("p4").dataCompra === "2026-07-04" && F.faturaDe(pega("p4"), s.cards[0]) === "2026-10");
confere("parcela da fatura aberta já está no dia da compra: não muda", pega("p5").date === "2026-11-04" && !pega("p5").dataLancamento);
confere("1ª parcela e à vista não mudam", pega("p1").date === "2026-07-04" && pega("p1").dataLancamento === "2026-07-05" && pega("v1").date === "2026-10-02");
confere("rodar de novo não muda nada", F.normalizarDatasDeParcelas(s.transactions, s.cards) === 0 && pega("p4").date === "2026-10-04" && pega("p4").dataLancamento === "2026-09-21");
confere("as parcelas da mesma compra caem sempre no mesmo dia do mês", ["p4", "p5"].every((id) => pega(id).date.slice(8) === "04"));
confere("parte da compra: a separação em Gastos (compra do mês x anterior) não muda", F.formaDoGasto(pega("p4"), "2026-10-01") === "parcela-antiga" && F.formaDoGasto(pega("p1"), "2026-07-01") === "parcela-nova");

/* ---------- o banco troca a data quando a fatura fecha: no app, a parcela fica onde estava ---------- */
const pacote = (data, pendente) => ({
  versao: "v-" + data, rotulos: ["Cartão X"], cartoesPluggy: ["Cartão X"], parcelas: [], investimentos: {},
  cartoes: [{ nome: "Cartão X", faturas: [], closeDay: 21 }],
  transacoes: [Object.assign(tx("p5", data, { parcela: "5/10", dataCompra: "2026-07-04", fatura: "2026-11" }), pendente ? { pending: true } : {})],
});
s = novo([]);
App.Pluggy.aplicar(pacote("2026-11-04", true)); // aberta: o banco manda no dia da compra
const antesDeFechar = pega("p5").date;
App.Pluggy.aplicar(pacote("2026-10-21", false)); // fechada: o banco muda para o fechamento anterior
const depoisDeFechar = pega("p5");
confere("a mesma parcela fica no mesmo dia antes e depois de a fatura fechar", antesDeFechar === "2026-11-04" && depoisDeFechar.date === "2026-11-04", antesDeFechar + " -> " + depoisDeFechar.date);
confere("depois de fechar, a data do banco fica guardada e a fatura continua a mesma", depoisDeFechar.dataLancamento === "2026-10-21" && depoisDeFechar.fatura === "2026-11");

/* ---------- estado salvo antes desta versão: corrigido ao carregar, sem mexer em categoria ---------- */
const antigo = JSON.parse(JSON.stringify(App.store.state));
antigo.cards = [JSON.parse(JSON.stringify(CARTAO))];
antigo.transactions = lista();
antigo.transactions[1].category = "Compras";
antigo.categoryRules = { porId: { p4: "Compras" }, porNome: {} };
const carregado = App.store.importData(antigo);
const p4 = carregado.transactions.find((t) => t.id === "p4");
confere("ao carregar um estado antigo, a parcela vai para o dia da compra", p4.date === "2026-10-04" && p4.dataLancamento === "2026-09-21", JSON.stringify(p4));
confere("categoria escolhida à mão continua", p4.category === "Compras" && App.Classif.status(p4).confirmada);

/* ---------- parcela de um dia que ainda não chegou: na fatura sim, nos gastos só no dia ---------- */
const hojeD = new Date();
const hoje = hojeD.getFullYear() + "-" + String(hojeD.getMonth() + 1).padStart(2, "0") + "-" + String(hojeD.getDate()).padStart(2, "0");
const mesFuturo = U.addMonths(U.currentMonth(), 2); // dia 5 desse mês: sempre depois de hoje
s = novo([
  tx("f1", "2026-01-21", { parcela: "3/6", dataCompra: "2026-01-05", fatura: mesFuturo, title: "Loja Futura", category: "Compras" }),
  tx("f2", hoje, { title: "Padaria", amount: 20, category: "Alimentação", fatura: U.currentMonth() }),
]);
F.normalizarDatasDeParcelas(s.transactions, s.cards);
const f1 = pega("f1");
confere("parcela no futuro fica marcada como prevista", f1.date === mesFuturo + "-05" && F.prevista(f1) && !F.jaAconteceu(f1) && !F.prevista(pega("f2")), JSON.stringify(f1));
confere("prevista fica fora dos gastos do mês e das estatísticas", !F.spendByCategory(mesFuturo).Compras && F.transactionStats().count === 1);
confere("mas continua na fatura", F.transactions().filter((t) => F.faturaDe(t, s.cards[0]) === mesFuturo).length === 1);
f1.date = hoje;
confere("no dia dela, entra nos gastos", !F.prevista(f1) && F.transactionStats().count === 2);

/* ---------- previsão: o ritmo e a projeção da fatura aberta não mudam com a data nova ---------- */
const MES = U.currentMonth();
const cicloIni = U.addMonths(MES, -1) + "-21";
const estadoPrevisao = () => {
  const st = novo([
    tx("r1", hoje, { title: "Mercado", amount: 80, category: "Alimentação", fatura: MES }),
    tx("r2", cicloIni, { parcela: "2/3", dataCompra: U.addMonths(MES, -1) + "-28", fatura: MES, title: "Loja Y", amount: 60 }),
    tx("r3", cicloIni, { parcela: "4/5", dataCompra: U.addMonths(MES, -3) + "-20", fatura: MES, title: "Loja Z", amount: 40 }),
  ]);
  st.cards[0].invoices = [{ month: MES, amount: 180, estimated: true, closeDate: MES + "-21" }];
  st.installments = [{ id: "i1", name: "Loja Y", total: 3, value: 60, firstMonth: U.addMonths(MES, -1), card: "Cartão X", category: "Compras" }];
  return st;
};
let st = estadoPrevisao();
F._projCache = {}; F._comprasCache = {};
const ritmoAntes = F.ritmoAvista(st.cards[0]);
const projAntes = JSON.stringify(F.projecaoDaFatura(st.cards[0], st.cards[0].invoices[0], hoje));
st = estadoPrevisao();
F.normalizarDatasDeParcelas(st.transactions, st.cards);
F._projCache = {}; F._comprasCache = {};
confere("ritmo das compras à vista: igual com a data nova", F.ritmoAvista(st.cards[0]) === ritmoAntes, ritmoAntes + " x " + F.ritmoAvista(st.cards[0]));
confere("projeção da fatura aberta: igual com a data nova", JSON.stringify(F.projecaoDaFatura(st.cards[0], st.cards[0].invoices[0], hoje)) === projAntes, projAntes);
confere("faturas e o que falta pagar: iguais", F.faltaPagarFatura(st.cards[0], st.cards[0].invoices[0]) === 180 && F.comprasDaFatura(st.cards[0], st.cards[0].invoices[0]) === 180);

/* ---------- valor total da compra parcelada ---------- */
const compra = (id, k, data, valor, extra) => tx(id, data, Object.assign({ title: "Loja Total " + k + "/10", amount: valor, parcela: k + "/10", fatura: data.slice(0, 7) }, extra));
novo([
  compra("t1", 1, "2026-01-10", 50.07),
  compra("t2", 2, "2026-02-10", 50, { dataCompra: "2026-01-10" }),
  compra("t3", 3, "2026-03-10", 50, { dataCompra: "2026-01-10" }),
  tx("t9", "2026-03-15", { title: "Avulsa", amount: 80 }),
]);
F._totaisCache = {};
confere("total = parcelas que já entraram + as que faltam pelo valor da última", F.totalDaCompra(pega("t2")) === 500.07 && F.totalDaCompra(pega("t1")) === 500.07, String(F.totalDaCompra(pega("t2"))));
confere("compra à vista não tem total de parcelas", F.totalDaCompra(pega("t9")) === null);
novo([compra("u3", 3, "2026-03-10", 50, { dataCompra: "2025-12-31" }), compra("u4", 4, "2026-04-10", 50, { dataCompra: "2025-12-31" })]);
F._totaisCache = {};
confere("parcelas antigas que não vieram no extrato contam pelo valor da parcela", F.totalDaCompra(pega("u4")) === 500, String(F.totalDaCompra(pega("u4"))));
novo([compra("v1", 1, "2026-05-05", 40), compra("v2", 1, "2026-05-05", 40)]);
F._totaisCache = {};
confere("duas compras iguais: valor da parcela × nº de parcelas, sem somar as duas", F.totalDaCompra(pega("v1")) === 400, String(F.totalDaCompra(pega("v1"))));

console.log(falhas ? `\n${falhas} falha(s)` : "\nok");
process.exitCode = falhas ? 1 : 0;
