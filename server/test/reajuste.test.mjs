// Reajuste de salário combinado para um mês futuro: a previsão usa o valor novo só a partir do mês dele, o bônus
// usa o bruto do mês em que é pago, o reajuste vira o valor da receita quando o mês chega e uma parcela sazonal
// pode valer só num ano (ex.: o 13º). Dados sintéticos. Rodar: node server/test/rodar.mjs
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
const mes = (k) => U.addMonths(m0, k);
const perto = (a, b) => Math.abs(a - b) < 0.01;

/* ---------- a previsão usa o valor novo só do mês do reajuste em diante ---------- */
st().incomes = [
  { id: "s", name: "Salário (líquido)", kind: "cash", amount: 4000, grossAmount: 5000, day: 27, earmark: null, reajuste: { desde: mes(1), amount: 4400, grossAmount: 5750 } },
  { id: "x", name: "Extra", kind: "cash", amount: 100, day: 15, earmark: null },
];
st().debts = []; st().installments = []; st().seasonal = {};
confere("mês atual: o salário de hoje", perto(F.cashFlow(mes(0)).disposable, 4100), F.cashFlow(mes(0)).disposable);
confere("mês do reajuste e os seguintes: o valor novo", perto(F.cashFlow(mes(1)).disposable, 4500) && perto(F.cashFlow(mes(6)).disposable, 4500), F.cashFlow(mes(1)).disposable + " / " + F.cashFlow(mes(6)).disposable);
confere("renda de 12 meses: 1 mês antigo + 11 novos", perto(F.annualIncomeEstimate().salario, 4100 + 11 * 4500), F.annualIncomeEstimate().salario);
const hoje = mes(0) + "-01";
const entraSal = F.restanteDoMes(hoje).entra.find((e) => e.label === "Salário (líquido)");
confere("o que ainda entra no mês atual: o salário de hoje", entraSal && perto(entraSal.valor, 4000), JSON.stringify(entraSal));
confere("calendário do mês seguinte: o salário novo", perto(F.monthEvents(mes(1)).find((e) => e.title === "Salário (líquido)").amount, 4400));

/* ---------- Bônus: o bruto do mês em que é pago ---------- */
st().seasonal.bonus = { mes: mes(3), ativo: true };
confere("Bônus depois do reajuste: o bruto novo", perto(F.bonusInfo().valor, 5750), F.bonusInfo().valor);
st().seasonal.bonus = { mes: mes(0), ativo: true };
confere("Bônus antes do reajuste: o bruto de hoje", perto(F.bonusInfo().valor, 5000), F.bonusInfo().valor);

/* ---------- quando o mês chega, o reajuste vira o valor da receita ---------- */
const foto = JSON.stringify(st()); // importData troca o estado da loja: as duas cópias partem daqui
const comReajuste = (desde) => {
  const s = JSON.parse(foto);
  s.incomes[0].reajuste = { desde, amount: 4400, grossAmount: 5750 };
  return App.store.importData(s);
};
const chegou = comReajuste(mes(0)).incomes[0];
confere("mês chegou: amount e bruto novos, e o reajuste sai", chegou.amount === 4400 && chegou.grossAmount === 5750 && !chegou.reajuste, JSON.stringify(chegou));
const futuro = comReajuste(mes(2)).incomes[0];
confere("mês ainda não chegou: nada muda", futuro.amount === 4000 && futuro.grossAmount === 5000 && futuro.reajuste && futuro.reajuste.desde === mes(2), JSON.stringify(futuro));

/* ---------- parcela sazonal que vale só num ano ---------- */
App.store.reset();
const ano = Number(m0.slice(0, 4));
st().seasonal = { decimoTerceiro: { label: "13º salário", total: 6000, parcelas: [{ month: 3, valor: 3000 }, { month: 12, valor: 1800 }, { mes: ano + "-12", valor: 2500 }] } };
const decDe = (ym) => (F.seasonalForMonth(ym).items.find((i) => i.type === "13") || { amount: 0 }).amount;
confere("dezembro deste ano: o valor só dele", perto(decDe(ano + "-12"), 2500), decDe(ano + "-12"));
confere("dezembro do ano que vem: o valor de todo ano", perto(decDe(ano + 1 + "-12"), 1800), decDe(ano + 1 + "-12"));
confere("março: o valor de todo ano", perto(decDe(ano + 1 + "-03"), 3000));
confere("sem parcela no mês: nada", decDe(ano + 1 + "-07") === 0);
// a PLR (sem "mes") continua igual
st().seasonal.plr = { label: "PLR", total: 2000, parcelas: [{ month: 9, valor: 1000 }, { month: 2, valor: 1000 }] };
confere("PLR sem parcela de um ano só: igual a antes", perto(F.seasonalForMonth(ano + 1 + "-09").items.find((i) => i.type === "plr").amount, 1000));

console.log(falhas ? `\n${falhas} falha(s)` : "\nok");
process.exitCode = falhas ? 1 : 0;
