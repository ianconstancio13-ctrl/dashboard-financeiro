// Categoria Roupas (import.js): lojas de roupa e calçado pelo nome, por cima da categoria genérica
// que vem do banco, e a recategorização do que já estava guardado. Dados sintéticos.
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
for (const f of ["data.js", "categorias.js"]) vm.runInThisContext(fs.readFileSync(path.join(JS, f), "utf8"), { filename: f });
const App = global.App;
App.UI = { el() {} }; App.C = {}; // import.js só usa na tela
vm.runInThisContext(fs.readFileSync(path.join(JS, "import.js"), "utf8"), { filename: "import.js" });
App.store._pushNow = async () => {};
App.store._schedulePush = () => {};
const I = App.Import;

const pelaDescricao = { "ZARA BRASIL": "Roupas", "Cea Loja 10": "Roupas", "LOJAS RENNER": "Roupas", "Lupo Loja Exemplo": "Roupas", "Centauro Loja 20": "Roupas",
  "Pagamento de Pix QR Code MODA EXEMPLO": "Roupas", "Pix enviado Marisa Exemplo": "Transferências", "Auto Posto Exemplo": "Transporte", "Decathlon": "Compras" };
const errados = Object.entries(pelaDescricao).filter(([t, c]) => I.categorize(t) !== c).map(([t, c]) => `${t}: ${I.categorize(t)} (esperado ${c})`);
confere("pela descrição: lojas de roupa viram Roupas; Pix para pessoa, posto e Decathlon não", !errados.length, errados.join(" | "));
confere("por cima da categoria genérica do banco (Compras/Outros)", I.refinar("Compras", "Inditex Brasil 1/5") === "Roupas" && I.refinar("Outros", "Riachuelo") === "Roupas");
confere("categoria específica do banco não muda; loja que não é de roupa continua Compras", I.refinar("Alimentação", "Moda Cafe") === "Alimentação" && I.refinar("Transferências", "Pix Lojas Renner") === "Transferências" && I.refinar("Compras", "Amazon") === "Compras");
confere("sem categoria do banco: pela descrição", I.refinar(null, "Hering Store") === "Roupas" && I.refinar(null, "Padaria Sol") === "Alimentação");

const s = App.store.reset();
s.categoryRules = { porId: { b: "Compras" }, porNome: { [App.Cat.chave("Lupo Loja Exemplo")]: "Presentes" } };
s.transactions = [
  { id: "a", date: "2026-10-01", title: "Inditex Brasil 2/5", amount: 10, category: "Compras", card: "Cartão" },
  { id: "b", date: "2026-10-02", title: "Inditex Brasil 3/5", amount: 10, category: "Compras", card: "Cartão" },
  { id: "c", date: "2026-10-03", title: "Lupo Loja Exemplo", amount: 10, category: "Presentes", card: "Cartão" },
  { id: "d", date: "2026-10-04", title: "Amazon", amount: 10, category: "Compras", card: "Cartão" },
  { id: "e", date: "2026-10-05", title: "Estorno Zara", amount: -10, category: "Compras", card: "Cartão" },
];
s.installments = [{ id: "p", name: "INDITEX BRASIL LTDA", total: 2, value: 10, firstMonth: "2026-10", category: "Compras", card: "Cartão" }];
const n = I.recategorizarRoupas(s);
const cat = (id) => s.transactions.find((t) => t.id === id).category;
confere("guardados: loja de roupa em Compras vira Roupas (estorno também); a escolhida à mão fica", n === 3 && cat("a") === "Roupas" && cat("e") === "Roupas" && cat("b") === "Compras" && cat("c") === "Presentes" && cat("d") === "Compras" && s.installments[0].category === "Roupas", JSON.stringify([n, s.transactions.map((t) => t.category), s.installments[0].category]));
confere("rodar de novo não muda nada", I.recategorizarRoupas(s) === 0);
const migrado = App.store.importData(Object.assign(JSON.parse(JSON.stringify(s)), { transactions: [{ id: "f", date: "2026-10-06", title: "C&A Modas", amount: 10, category: "Compras" }] }));
confere("ao carregar os dados (mesma versão), o app recategoriza sem re-semear", migrado.transactions.length === 1 && migrado.transactions[0].category === "Roupas" && migrado.installments[0].category === "Roupas", JSON.stringify(migrado.transactions));
confere("Roupas tem ícone e cor próprios", App.Cat.info("Roupas").icone === "👕" && App.Cat.nomes().includes("Roupas"));

console.log(falhas ? `\n${falhas} falha(s)` : "\nok");
process.exitCode = falhas ? 1 : 0;
