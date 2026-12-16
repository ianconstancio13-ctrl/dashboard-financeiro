// Transferência (Pix/TED para outra pessoa) fica fora dos gastos até ganhar categoria, e o app deixa isso claro:
// etiqueta na lista, aviso no detalhe, aviso em Gastos e no sino. Dados sintéticos. Rodar: node
// server/test/rodar.mjs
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
// import.js usa App.UI ao carregar: um substituto mínimo da interface (os testes não desenham nada)
global.App = { UI: { el: () => ({}), money: (v) => "R$ " + Number(v).toFixed(2), icon: () => "", toast() {}, escapeHtml: String }, C: {} };
for (const f of ["data.js", "finance.js", "features.js", "categorias.js", "nomes.js", "classificacao.js", "recorrencia.js", "import.js"]) { // ordem do index.html
  vm.runInThisContext(fs.readFileSync(path.join(JS, f), "utf8"), { filename: f });
}
const App = global.App, F = App.Finance, U = App.util;
App.store._pushNow = async () => {};
App.store._schedulePush = () => {};
const s = App.store.reset();
const hoje = U.hoje();
s.transactions = [
  { id: "p1", date: hoje, title: "Transferência enviada pelo Pix", amount: 150, card: "Banco Teste Conta", category: "Transferências" },
  { id: "p2", date: hoje, title: "Transferência recebida pelo Pix", amount: -80, card: "Banco Teste Conta", category: "Transferências" },
  { id: "p3", date: hoje, title: "Pix para conta própria", amount: 300, card: "Banco Teste Conta", category: "Transferência entre contas" },
  { id: "p4", date: hoje, title: "Pix pago", amount: 60, card: "Banco Teste Conta", category: "Serviços" },
];
const [envio, recebido, entreContas, pago] = s.transactions;

confere("Pix de saída em Transferências: fora dos gastos e sinalizado", F.consumptionAmount(envio) === 0 && F.transferenciaForaDosGastos(envio));
confere("Pix recebido: não é sinalizado", !F.transferenciaForaDosGastos(recebido));
confere("Transferência entre contas suas: não é sinalizada (nem conta como gasto)", !F.transferenciaForaDosGastos(entreContas) && F.consumptionAmount(entreContas) === 0);
confere("Pix com categoria de gasto: conta como gasto e não é sinalizado", F.consumptionAmount(pago) === 60 && !F.transferenciaForaDosGastos(pago));
confere("contaComoGasto: Transferências e Pagamento de fatura não; Serviços sim", F.contaComoGasto("Transferências") === false && F.contaComoGasto("Pagamento de fatura") === false && F.contaComoGasto("Serviços") === true);

const aviso = () => F.alerts().find((a) => a.title === "Pix fora dos gastos");
const a1 = aviso();
confere("sino: avisa a transferência do mês que está fora dos gastos", Boolean(a1) && a1.level === "warn" && /^1 transferência/.test(a1.text) && /150/.test(a1.text), a1 && a1.text);
confere("sino: o aviso vem primeiro na lista", F.alerts()[0] && F.alerts()[0].title === "Pix fora dos gastos");

envio.category = "Serviços";
confere("depois de escolher a categoria: entra no gasto e o aviso some", F.consumptionAmount(envio) === 150 && !F.transferenciaForaDosGastos(envio) && !aviso());

envio.category = "Transferências";
envio.date = U.addMonths(U.currentMonth(), -1) + "-15";
confere("transferência de outro mês: não entra no aviso deste mês", !aviso());

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo.");
process.exitCode = falhas ? 1 : 0;
