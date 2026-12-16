// Gastos › Visão geral: forma do gasto (à vista, parcela de compra do período, parcela de compra
// anterior) e o valor total parcelado no período (finance.js). Dados sintéticos.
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
const F = global.App.Finance;

const desde = "2026-10-01";
const tx = [
  { id: "a", date: "2026-10-05", title: "Mercado", amount: 100 },
  { id: "b", date: "2026-10-21", title: "Curso", amount: 99, parcela: "1/24" },
  { id: "c", date: "2026-10-21", title: "Loja", amount: 35, parcela: "2/4", dataCompra: "2026-10-16" },
  { id: "d", date: "2026-10-16", title: "Loja", amount: 35, parcela: "1/4", dataCompra: "2026-10-16" },
  { id: "e", date: "2026-10-27", title: "Loja B", amount: 140, parcela: "6/10", dataCompra: "2026-05-27" },
  { id: "g", date: "2026-10-21", title: "Loja C", amount: 350, parcela: "6/18" },
];
const forma = (id) => F.formaDoGasto(tx.find((t) => t.id === id), desde);
confere("sem parcela é à vista", forma("a") === "avista");
confere("1ª parcela lançada no período é compra nova", forma("b") === "parcela-nova");
confere("2ª parcela de compra feita no período (data da compra) é compra nova", forma("c") === "parcela-nova");
confere("parcela de compra de maio é compra anterior", forma("e") === "parcela-antiga");
confere("parcela k>1 sem data da compra conta como anterior", forma("g") === "parcela-antiga");
confere("sem começo de período (todo o histórico): parcelas contam como anteriores", F.formaDoGasto(tx[1], null) === "parcela-antiga");
confere("valor total parcelado no período: 1ª parcela × nº de parcelas das compras novas", F.totalParceladoNoPeriodo(tx, desde) === 2376 + 140, F.totalParceladoNoPeriodo(tx, desde));

console.log(falhas ? `\n${falhas} falha(s)` : "\nok");
process.exitCode = falhas ? 1 : 0;
