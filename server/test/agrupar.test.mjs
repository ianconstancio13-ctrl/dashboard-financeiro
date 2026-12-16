// Extrato: "Agrupar compras iguais" e os filtros que vêm dos gráficos de Gastos. Junta só o que é a mesma compra,
// soma só o período filtrado, não conta nada duas vezes e não muda nenhum dado; tocar num mês ou dia da semana
// abre lançamentos cuja soma bate com a barra. Dados sintéticos. Rodar: node server/test/rodar.mjs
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
for (const f of ["data.js", "categorias.js", "nomes.js", "finance.js", "features.js", "classificacao.js"]) vm.runInThisContext(fs.readFileSync(path.join(JS, f), "utf8"), { filename: f });
const App = global.App;
App.UI = { el() {}, money: (v) => "R$ " + Number(v).toFixed(2), moneyShort: (v) => String(v), toast() {}, clear: (x) => x, cssVar: () => "" };
App.C = {};
vm.runInThisContext(fs.readFileSync(path.join(JS, "pages/extrato.js"), "utf8"), { filename: "extrato.js" });
vm.runInThisContext(fs.readFileSync(path.join(JS, "charts.js"), "utf8"), { filename: "charts.js" });
App.store._pushNow = async () => {};
App.store._schedulePush = () => {};
App.store.reset();
const F = App.Finance, U = App.util, N = App.Nomes;
const st = () => App.store.state;

/* ---------- dados: meses relativos a hoje (dia 01 do mês atual nunca está no futuro) ---------- */
const m0 = U.currentMonth(), m1 = U.addMonths(m0, -1), m2 = U.addMonths(m0, -2);
const iso = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const daqui = (dias) => { const d = new Date(); d.setDate(d.getDate() + dias); return iso(d); };
const futuro = daqui(40), futuro2 = daqui(70);
const CA = "Cartão A", CC = "Banco Conta";
const tx = (id, date, title, amount, extra) => Object.assign({ id, date, title, amount, card: CA, category: "Compras", source: "pluggy" }, extra);
const dados = () => [
  // compra P: 10x, a 1ª com centavos a mais; a 4ª já está na fatura, mas cai num dia que não chegou (prevista)
  tx("p1", m2 + "-05", "LOJA GRANDE 1/10", 100.07, { parcela: "1/10" }),
  tx("p2", m1 + "-05", "LOJA GRANDE 2/10", 100, { parcela: "2/10", dataCompra: m2 + "-05", dataLancamento: m1 + "-20" }),
  tx("p3", m0 + "-01", "LOJA GRANDE 3/10", 100, { parcela: "3/10", dataCompra: m2 + "-05", dataLancamento: m0 + "-01" }),
  tx("p4", futuro, "LOJA GRANDE 4/10", 100, { parcela: "4/10", dataCompra: m2 + "-05", dataLancamento: m0 + "-01" }),
  tx("p5", futuro2, "LOJA GRANDE 5/10", 100, { parcela: "5/10", dataCompra: m2 + "-05", dataLancamento: m0 + "-01" }),
  // compra Q: mesma loja, mesmo dia, outra compra (2x de outro valor)
  tx("q1", m2 + "-05", "LOJA GRANDE 1/2", 300, { parcela: "1/2" }),
  tx("q2", m1 + "-05", "LOJA GRANDE 2/2", 300, { parcela: "2/2", dataCompra: m2 + "-05" }),
  // à vista na mesma loja, e uma assinatura de todo mês: compras diferentes
  tx("v1", m1 + "-10", "LOJA GRANDE", 50),
  tx("v2", m0 + "-01", "LOJA GRANDE", 70),
  tx("s1", m2 + "-15", "STREAMING", 35, { category: "Assinaturas" }),
  tx("s2", m1 + "-15", "STREAMING", 35, { category: "Assinaturas" }),
  // lançamento repetido (o mesmo, duas vezes)
  tx("d1", m1 + "-12", "PADARIA", 15.5, { category: "Alimentação" }),
  tx("d2", m1 + "-12", "PADARIA", 15.5, { category: "Alimentação" }),
  // Compra X: 3x; o banco mudou a descrição da 3ª e não mandou a data da compra; o usuário deu o mesmo nome
  tx("x1", m2 + "-20", "MOVEIS SA 1/3", 200, { parcela: "1/3" }),
  tx("x2", m1 + "-20", "MOVEIS SA 2/3", 200, { parcela: "2/3", dataCompra: m2 + "-20" }),
  tx("x3", m0 + "-01", "MOVEIS S A PARC", 200, { parcela: "3/3" }),
  // mesmo nome dado a compras diferentes: a mesma parcela (2/3) duas vezes, ou valor muito diferente
  tx("y1", m1 + "-03", "PRESENTE LOJA UM", 80, { parcela: "2/3" }),
  tx("z1", m1 + "-03", "PRESENTE LOJA DOIS", 80, { parcela: "2/3" }),
  tx("w1", m1 + "-04", "PRESENTE LOJA TRES", 500, { parcela: "1/3" }),
  // Pix à vista com o mesmo nome em meses diferentes: pagamentos diferentes
  tx("a1", m1 + "-03", "PIX FULANO", 1000, { card: CC, category: "Moradia" }),
  tx("a2", m0 + "-01", "PIX FULANO", 1000, { card: CC, category: "Moradia" }),
  // duas compras idênticas (2x, mesmo dia, mesmo valor): não dá para separar uma da outra
  tx("e1", m2 + "-08", "LOJA DUPLA 1/2", 60, { parcela: "1/2" }),
  tx("e2", m2 + "-08", "LOJA DUPLA 1/2", 60, { parcela: "1/2" }),
  tx("e3", m1 + "-08", "LOJA DUPLA 2/2", 60, { parcela: "2/2", dataCompra: m2 + "-08" }),
  tx("e4", m1 + "-08", "LOJA DUPLA 2/2", 60, { parcela: "2/2", dataCompra: m2 + "-08" }),
  // o que não é consumo e um estorno
  tx("t1", m1 + "-08", "TRANSFERENCIA", 500, { card: CC, category: "Transferências" }),
  tx("f1", m1 + "-09", "PAGAMENTO DE FATURA", 1200, { card: CC, category: "Pagamento de fatura" }),
  tx("r1", m1 + "-11", "ESTORNO LOJA GRANDE", -50),
];
const st0 = st();
st0.transactions = dados(); st0.installments = []; st0.nameRules = undefined; st0.categoryRules = { porId: {}, porNome: {} }; N.limpar();
const pega = (id) => st().transactions.find((t) => t.id === id);
N.aplicar(pega("x2"), "Cadeira", "este");
N.aplicar(pega("x3"), "Cadeira", "este");
["y1", "z1", "w1"].forEach((id) => N.aplicar(pega(id), "Presente", "este"));
["a1", "a2"].forEach((id) => N.aplicar(pega(id), "Aluguel", "este"));

const base = { tipo: "tudo", periodo: "tudo", conta: "", categoria: "", classif: "", direcao: "todos", busca: "", mes: "", diaSemana: null, soConsumo: false, forma: "" };
const filtrar = (f) => App.Extrato.filtrar(F.transactions(), Object.assign({}, base, f));
const ids = (g) => g.itens.map((t) => t.id).sort().join(",");
const grupoCom = (gs, id) => gs.find((g) => g.itens.some((t) => t.id === id));

/* ---------- o que junta e o que não junta ---------- */
const antes = JSON.stringify(st().transactions);
const lista = filtrar({});
const gs = F.agruparCompras(lista);
confere("parcelas da mesma compra viram uma linha", ids(grupoCom(gs, "p2")) === "p1,p2,p3,p4,p5", ids(grupoCom(gs, "p2")));
confere("a soma deixa as parcelas previstas de fora", grupoCom(gs, "p1").soma === 300.07 && grupoCom(gs, "p1").previstas === 2 && grupoCom(gs, "p1").valor === 300.07, JSON.stringify(grupoCom(gs, "p1"), ["soma", "previstas", "valor"]));
confere("outra compra parcelada na mesma loja e no mesmo dia fica separada", ids(grupoCom(gs, "q1")) === "q1,q2");
confere("compras à vista na mesma loja ficam separadas", grupoCom(gs, "v1").itens.length === 1 && grupoCom(gs, "v2").itens.length === 1);
confere("assinatura de todo mês: cada cobrança na sua linha", grupoCom(gs, "s1").itens.length === 1 && grupoCom(gs, "s2").itens.length === 1);
confere("lançamento repetido vira uma linha e é contado como repetido", ids(grupoCom(gs, "d1")) === "d1,d2" && grupoCom(gs, "d1").repetidos === 1 && grupoCom(gs, "d1").soma === 31);
confere("o mesmo nome junta a parcela que o banco descreveu diferente", ids(grupoCom(gs, "x1")) === "x1,x2,x3", ids(grupoCom(gs, "x1")));
confere("o mesmo nome não junta compras com a mesma parcela nem com valor muito diferente", ["y1", "z1", "w1"].every((id) => grupoCom(gs, id).itens.length === 1));
confere("o mesmo nome em pagamentos à vista não junta", grupoCom(gs, "a1").itens.length === 1 && grupoCom(gs, "a2").itens.length === 1);
confere("duas compras idênticas: uma linha, com as repetidas marcadas", ids(grupoCom(gs, "e1")) === "e1,e2,e3,e4" && grupoCom(gs, "e1").repetidos === 2);
confere("estorno não entra na compra", grupoCom(gs, "r1").itens.length === 1);
const contagem = new Map();
gs.forEach((g) => g.itens.forEach((t) => contagem.set(t.id, (contagem.get(t.id) || 0) + 1)));
confere("cada lançamento está em um grupo só", contagem.size === lista.length && [...contagem.values()].every((n) => n === 1));
const somaFeitos = U.round2(lista.filter((t) => F.jaAconteceu(t)).reduce((s, t) => s + t.amount, 0));
confere("a soma dos grupos é a soma da lista: nada contado duas vezes", U.round2(gs.reduce((s, g) => s + g.soma, 0)) === somaFeitos, U.round2(gs.reduce((s, g) => s + g.soma, 0)) + " x " + somaFeitos);
confere("agrupar não muda nenhum dado", JSON.stringify(st().transactions) === antes);
const soPrevistas = F.agruparCompras([pega("p4"), pega("p5")])[0];
confere("grupo só de parcelas previstas mostra o valor delas, fora da soma", soPrevistas.soma === 0 && soPrevistas.valor === 200 && soPrevistas.previstas === 2);

/* ---------- respeita o período ---------- */
const doMes = F.agruparCompras(filtrar({ mes: m1 }));
confere("num mês, a compra mostra só a parcela dele", ids(grupoCom(doMes, "p2")) === "p2" && grupoCom(doMes, "p2").soma === 100);
confere("num mês, o repetido continua junto", ids(grupoCom(doMes, "d1")) === "d1,d2");
const ultimos3 = F.agruparCompras(filtrar({ periodo: "3m" }));
confere("em 3 meses, soma só as parcelas dos 3 meses", grupoCom(ultimos3, "p1").soma === 300.07 && !grupoCom(ultimos3, "p1").itens.some((t) => t.date < m2 + "-01"));

/* ---------- filtros vindos dos gráficos ---------- */
const mes = filtrar({ mes: m1 });
confere("mês escolhido: só lançamentos daquele mês, do mais recente para o mais antigo", mes.length > 0 && mes.every((t) => t.date.startsWith(m1)) && mes.every((t, i) => i === 0 || mes[i - 1].date >= t.date));
const dia = new Date(m1 + "-12T12:00:00").getDay();
const doDia = filtrar({ diaSemana: dia });
const esperado = F.transactions().filter((t) => new Date(t.date + "T12:00:00").getDay() === dia).map((t) => t.id).sort().join(",");
confere("dia da semana: exatamente os lançamentos feitos nesse dia", doDia.map((t) => t.id).sort().join(",") === esperado && doDia.some((t) => t.id === "d1"));
const consumo = filtrar({ soConsumo: true });
confere("só consumo: sem transferência, pagamento de fatura e estorno", !consumo.some((t) => ["t1", "f1", "r1"].includes(t.id)) && consumo.some((t) => t.id === "a1"));
confere("forma: só à vista / só parcelas", filtrar({ forma: "avista" }).every((t) => !t.parcela) && filtrar({ forma: "parcelado" }).every((t) => t.parcela) && filtrar({ forma: "parcelado" }).length > 0);

// a barra de Gastos (consumo do mês com os filtros de lá, sem as previstas) x a soma de "Consumo" do Extrato aberto pelo toque
const barra = (pred) => U.round2(F.transactions().filter((t) => F.isConsumo(t) && F.consumptionAmount(t) > 0 && t.date && F.jaAconteceu(t) && pred(t)).reduce((s, t) => s + F.consumptionAmount(t), 0));
const consumoDoExtrato = (f) => U.round2(filtrar(f).filter((t) => F.jaAconteceu(t) && F.isConsumo(t)).reduce((s, t) => s + F.consumptionAmount(t), 0));
const toque = (extra) => Object.assign({ direcao: "saidas", soConsumo: true }, extra);
const casos = [
  ["mês (tudo)", m1, "tudo", ""], ["mês atual (tudo)", m0, "tudo", ""], ["mês (cartão)", m1, "cartao", ""], ["mês (conta)", m1, "conta", ""],
  ["mês (só parcelas)", m1, "tudo", "parcelado"], ["mês (só à vista)", m2, "tudo", "avista"],
];
casos.forEach(([nome, ym, tipo, forma]) => {
  const b = barra((t) => t.date.startsWith(ym) && (tipo === "tudo" || App.Extrato.tipoDe(t) === tipo) && (!forma || (forma === "avista" ? !t.parcela : Boolean(t.parcela))));
  const e = consumoDoExtrato(toque({ periodo: "12m", mes: ym, tipo, forma }));
  confere("tocar no " + nome + ": a soma do Extrato bate com a barra", b === e && b > 0, b + " x " + e);
});
const de12 = App.Extrato.periodo("12m").de;
for (let d = 0; d < 7; d++) {
  const b = barra((t) => t.date >= de12 && new Date(t.date + "T12:00:00").getDay() === d);
  const e = consumoDoExtrato(toque({ periodo: "12m", diaSemana: d }));
  if (b !== e) confere("tocar no dia " + d + ": a soma do Extrato bate com a barra", false, b + " x " + e);
}
confere("tocar num dia da semana: a soma do Extrato bate com a barra nos 7 dias", true);

/* ---------- abrir o Extrato a partir de um gráfico ---------- */
App.go = () => {};
App._extrato.agrupar = true;
App.Extrato.abrir({ mes: m1, soConsumo: true, direcao: "saidas" });
confere("abrir pelo gráfico guarda o mês e o só consumo", App._extrato.mes === m1 && App._extrato.soConsumo === true && App._extrato.direcao === "saidas");
App.Extrato.abrir({ categoria: "Compras" });
confere("abrir de novo limpa o mês e o dia que vieram do gráfico", App._extrato.mes === "" && App._extrato.diaSemana === null && App._extrato.soConsumo === false && App._extrato.categoria === "Compras");
confere("o agrupar continua como estava", App._extrato.agrupar === true);

/* ---------- gráfico clicável ---------- */
let config = null;
global.Chart = class { constructor(ctx, c) { config = c; } destroy() {} };
const canvas = { id: "ch-teste", getContext: () => ({ createLinearGradient: () => ({ addColorStop() {} }) }) };
let clicado = null;
App.Charts.bar(canvas, ["jan", "fev", "mar"], [{ label: "Consumo", data: [1, 2, 3] }], { plugins: { legend: { display: false } }, aoClicar: (i) => { clicado = i; }, dicaClique: "Toque para ver" });
const o = config.options;
o.onClick({}, [{ index: 2 }], { getElementsAtEventForMode: () => [] });
confere("a ação espera o Chart.js terminar o clique (ela pode redesenhar a tela e destruir o gráfico)", clicado === null);
await Promise.resolve();
confere("tocar numa barra chama com o índice dela", clicado === 2);
o.onClick({}, [], { getElementsAtEventForMode: () => [{ index: 1 }] });
await Promise.resolve();
confere("tocar na coluna (fora da barra) também", clicado === 1);
confere("a legenda some e o tooltip continua em R$, com a dica do toque", o.plugins.legend.display === false && typeof o.plugins.tooltip.callbacks.label === "function" && o.plugins.tooltip.callbacks.footer() === "Toque para ver");
confere("as opções do app não vão para o Chart.js", !("aoClicar" in o) && !("dicaClique" in o));
App.Charts.bar(canvas, ["a"], [{ label: "x", data: [1] }], { plugins: { legend: { display: false } } });
confere("gráfico sem toque continua como antes (sem clique)", !config.options.onClick && typeof config.options.plugins.tooltip.callbacks.label === "function");

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
