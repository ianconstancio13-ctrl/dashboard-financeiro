// Nome personalizado de um lançamento: só o lançamento renomeado muda (ou as parcelas da mesma compra, se ele
// escolher), o nome do banco fica guardado e o nome sobrevive à atualização do Open Finance e a reabrir o app.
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
global.document = { addEventListener() {} };
for (const f of ["data.js", "categorias.js", "nomes.js", "finance.js", "features.js", "classificacao.js"]) vm.runInThisContext(fs.readFileSync(path.join(JS, f), "utf8"), { filename: f });
const App = global.App;
App.UI = { el() {}, money: (v) => String(v), toast() {} }; App.C = {};
vm.runInThisContext(fs.readFileSync(path.join(JS, "import.js"), "utf8"), { filename: "import.js" });
const setIntervalDeVerdade = global.setInterval;
global.setInterval = () => 0;
vm.runInThisContext(fs.readFileSync(path.join(JS, "import-pluggy.js"), "utf8"), { filename: "import-pluggy.js" });
global.setInterval = setIntervalDeVerdade;
App.store._pushNow = async () => {};
App.store._schedulePush = () => {};
const N = App.Nomes;

const ML = "MercadoLivre*Mercado";
const tx = (id, date, title, amount, extra) => Object.assign({ id, date, title, amount, card: "Cartão", category: "Compras", source: "pluggy" }, extra);
// duas compras parceladas no mesmo dia e na mesma loja (10x e 2x) e duas à vista com a mesma descrição
const compras = () => [
  tx("a1", "2026-01-31", ML + " 1/10", 50.07, { parcela: "1/10" }),
  tx("a2", "2026-02-21", ML + " 2/10", 50, { parcela: "2/10", dataCompra: "2026-01-31" }),
  tx("a3", "2026-03-21", ML + " 3/10", 50, { parcela: "3/10", dataCompra: "2026-01-31" }),
  tx("b1", "2026-01-31", ML + " 1/2", 120, { parcela: "1/2" }),
  tx("b2", "2026-02-21", ML + " 2/2", 120, { parcela: "2/2", dataCompra: "2026-01-31" }),
  tx("c1", "2026-04-01", ML, 300),
  tx("c2", "2026-05-01", ML, 80),
];
App.store.reset();
// o estado do app (importData troca o objeto: sempre o atual)
const st = () => App.store.state;
const limpa = () => { const x = st(); x.transactions = compras(); x.installments = []; x.nameRules = undefined; x.categoryRules = { porId: {}, porNome: {} }; N.limpar(); };
const pega = (id) => App.store.state.transactions.find((t) => t.id === id);
const nome = (id) => N.de(pega(id));

/* ---------- só o lançamento ---------- */
limpa();
const r1 = N.aplicar(pega("c1"), "  Monitor  ", "este");
confere("renomear uma compra: aparece o nome dado", nome("c1") === "Monitor" && r1.escopo === "este" && r1.n === 1);
confere("o nome do banco fica guardado", pega("c1").title === ML && N.original(pega("c1")) === ML);
confere("outra compra com a mesma descrição não muda", nome("c2") === ML && nome("a1") === ML + " 1/10");
confere("a categoria não muda", pega("c1").category === "Compras" && !st().categoryRules.porId.c1);
N.aplicar(pega("a2"), "Suporte do monitor", "este");
confere("parcela renomeada só nela: as outras parcelas da compra não mudam", nome("a2") === "Suporte do monitor 2/10" && nome("a1") === ML + " 1/10" && nome("a3") === ML + " 3/10");

/* ---------- todas as parcelas da mesma compra ---------- */
limpa();
const r2 = N.aplicar(pega("a2"), "Suporte do monitor", "compra");
confere("todas as parcelas da compra ganham o nome", r2.escopo === "compra" && r2.n === 3 && ["a1", "a2", "a3"].every((id) => nome(id) === "Suporte do monitor " + pega(id).parcela), JSON.stringify(r2));
confere("outra compra na mesma loja e no mesmo dia (2x) não muda", nome("b1") === ML + " 1/2" && nome("b2") === ML + " 2/2" && nome("c1") === ML);
confere("o detalhe sabe que o nome é da compra inteira", N.personalizado(pega("a1")).escopo === "compra");
st().transactions.push(tx("a4", "2026-04-21", ML + " 4/10", 50, { parcela: "4/10", dataCompra: "2026-01-31" }));
N.limpar();
confere("a parcela que entra depois já vem com o nome", nome("a4") === "Suporte do monitor 4/10");
N.aplicar(pega("a3"), "Suporte (3ª parcela)", "este");
confere("nome só de uma parcela vale mais que o da compra", nome("a3") === "Suporte (3ª parcela) 3/10" && nome("a2") === "Suporte do monitor 2/10");
N.remover(pega("a3"), "este");
confere("tirar o nome só dela: volta o nome da compra", nome("a3") === "Suporte do monitor 3/10");
N.remover(pega("a1"), "compra");
confere("tirar o nome da compra: todas voltam ao nome do banco", ["a1", "a2", "a3", "a4"].every((id) => nome(id) === pega(id).title));
N.aplicar(pega("c1"), "Monitor", "este");
N.aplicar(pega("c1"), "   ", "este");
confere("salvar o nome vazio tira o nome", nome("c1") === ML && !N.personalizado(pega("c1")));
confere("nome longo é cortado em 80 letras", N.aplicar(pega("c2"), "x".repeat(200), "este") && nome("c2").length === 80);

/* ---------- compras idênticas: não dá para separar ---------- */
limpa();
st().transactions.push(tx("e1", "2026-05-05", "Loja Igual 1/2", 40, { parcela: "1/2" }), tx("e2", "2026-05-05", "Loja Igual 1/2", 40, { parcela: "1/2" }));
N.limpar();
const r3 = N.aplicar(pega("e1"), "Fone", "compra");
confere("compra ambígua: vale só para o lançamento escolhido", r3.escopo === "este" && nome("e1") === "Fone 1/2" && nome("e2") === "Loja Igual 1/2");

/* ---------- o número da parcela continua à vista ---------- */
limpa();
N.aplicar(pega("a2"), "Celular Exemplo", "compra");
confere("parcela renomeada mostra o nome e o número da parcela", nome("a2") === "Celular Exemplo 2/10" && nome("a3") === "Celular Exemplo 3/10");
confere("no campo de edição fica só o nome, sem o número", N.personalizado(pega("a2")).nome === "Celular Exemplo");
N.aplicar(pega("b1"), "Fone 1/2", "este");
confere("nome que já traz o número não fica repetido", nome("b1") === "Fone 1/2");
N.aplicar(pega("c1"), "Monitor", "este");
confere("compra à vista não ganha número", nome("c1") === "Monitor");

/* ---------- busca ---------- */
limpa();
N.aplicar(pega("c1"), "Monitor", "este");
confere("a busca acha pelo nome dado e pelo nome do banco", N.casa(pega("c1"), "monitor") && N.casa(pega("c1"), "mercadolivre") && !N.casa(pega("c2"), "monitor"));

/* ---------- parcelamento (lista de parcelas e Dívidas) ---------- */
limpa();
st().installments = [{ id: "p1", name: ML, total: 10, value: 50, firstMonth: "2026-01", category: "Compras", card: "Cartão" }, { id: "p2", name: ML, total: 2, value: 120, firstMonth: "2026-01", category: "Compras", card: "Cartão" }];
N.aplicar(pega("a2"), "Suporte do monitor", "compra");
confere("o parcelamento da compra aparece com o nome; o da outra compra, não", N.doPlano(st().installments[0]) === "Suporte do monitor" && N.doPlano(st().installments[1]) === ML);
st().installments[0].firstMonth = App.util.addMonths(App.util.currentMonth(), -1); // ainda ativo
confere("em Dívidas, as parcelas do cartão aparecem com o nome", App.Finance.debtPayoffSchedule().items.some((x) => x.name === "Suporte do monitor"), JSON.stringify(App.Finance.debtPayoffSchedule().items.map((x) => x.name)));

/* ---------- Open Finance recria os lançamentos; reabrir o app ---------- */
limpa();
N.aplicar(pega("c1"), "Monitor", "este");
N.aplicar(pega("a2"), "Suporte do monitor", "compra");
const pacote = (lista) => ({ versao: "v" + Math.random(), rotulos: ["Cartão"], cartoesPluggy: ["Cartão"], parcelas: [], investimentos: {}, cartoes: [{ nome: "Cartão", faturas: [], closeDay: 21 }], transacoes: lista });
App.Pluggy.aplicar(pacote(compras().map((t) => Object.assign({}, t, { fatura: "2026-" + t.date.slice(5, 7) }))));
N.limpar();
confere("depois de atualizar pelo Open Finance, os nomes continuam", nome("c1") === "Monitor" && nome("a1") === "Suporte do monitor 1/10" && nome("c2") === ML);
const reaberto = App.store.importData(JSON.parse(JSON.stringify(App.store.state)));
N.limpar();
confere("ao fechar e reabrir o app, os nomes continuam", N.de(reaberto.transactions.find((t) => t.id === "c1")) === "Monitor" && N.de(reaberto.transactions.find((t) => t.id === "a3")) === "Suporte do monitor 3/10");

/* ---------- o banco troca o id (pendente que vira lançado) ---------- */
limpa();
N.aplicar(pega("c1"), "Monitor", "este");
st().transactions = st().transactions.map((t) => (t.id === "c1" ? Object.assign({}, t, { id: "c1-lancado" }) : t));
N.limpar();
confere("o mesmo lançamento com outro id continua com o nome", N.de(pega("c1-lancado")) === "Monitor" && nome("c2") === ML);
st().transactions.push(Object.assign({}, pega("c1-lancado"), { id: "c1-copia" }));
N.limpar();
confere("se dois lançamentos iguais baterem, nenhum ganha o nome (não dá para saber qual)", N.de(pega("c1-lancado")) === ML && N.de(pega("c1-copia")) === ML);

/* ---------- cartão que o usuário não tem mais ---------- */
App.store.reset();
st().cards = []; // o reset traz cartões de exemplo
const doisCartoes = () => ({ versao: "v" + Math.random(), rotulos: ["Cartão", "Velho"], cartoesPluggy: ["Cartão", "Velho"], parcelas: [], investimentos: {},
  cartoes: [{ nome: "Cartão", faturas: [{ month: "2026-10", amount: 100 }], closeDay: 21 }, { nome: "Velho", faturas: [{ month: "2026-10", amount: 50 }], closeDay: 5, limite: 1000 }],
  transacoes: [tx("n1", "2026-10-02", "Loja", 100), tx("v1", "2026-10-03", "Antiga", 50, { card: "Velho" })] });
App.Pluggy.aplicar(doisCartoes());
confere("sem ocultar, os dois cartões existem", st().cards.map((c) => c.name).sort().join() === "Cartão,Velho");
st().settings.cartoesOcultos = ["Velho"];
App.Pluggy.aplicar(doisCartoes());
confere("oculto: o cartão sai e não volta na atualização", st().cards.map((c) => c.name).join() === "Cartão", st().cards.map((c) => c.name).join());
App.Pluggy.aplicar(doisCartoes());
confere("nem na atualização seguinte", !st().cards.some((c) => c.name === "Velho"));
confere("as compras antigas dele continuam nos lançamentos", st().transactions.some((t) => t.id === "v1") && st().transactions.some((t) => t.id === "n1"));
st().settings.cartoesOcultos = [];
App.Pluggy.aplicar(doisCartoes());
confere("tirando da lista, o cartão volta", st().cards.some((c) => c.name === "Velho"));

console.log(falhas ? `\n${falhas} falha(s)` : "\nok");
process.exitCode = falhas ? 1 : 0;
