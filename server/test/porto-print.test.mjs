// Leitura dos prints da fatura aberta da Porto (OCR do Windows + posição na tela),
// com dados sintéticos. Rodar: node server/test/rodar.mjs
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { lerPrintPorto, ocrImagem } from "../src/porto/print-ocr.js";

let falhas = 0;
const confere = (n, c, d = "") => { console.log(`${c ? "PASSOU" : "FALHOU"}  ${n}${!c && d ? "  -> " + d : ""}`); if (!c) falhas++; };
const hoje = new Date("2026-10-11T12:00:00");
const L = (texto, x, y, w = 300, h = 30) => ({ texto, x, y, w, h });

// tela de 1440 px no layout do app (lojas e valores inventados)
const ocr = {
  largura: 1440, altura: 3120,
  linhas: [
    L("Gold I Final 9911", 204, 492, 289, 40), L("fatura aberta", 180, 713, 225), L("R$ 1.234,56", 183, 811, 386, 66), L("VENCIMENTO EM 28 OUT", 177, 963, 367, 23),
    L("Cartão 9911", 98, 1206, 249, 37), L("Subtotal", 1196, 1213, 144), L("R$ 1.234,56", 1126, 1273, 216, 37),
    L("18", 101, 1515, 41, 28), L("OUT", 98, 1583, 61, 23), L("PADARIA TESTE ALFA SAO PAULO BR", 254, 1515, 657, 28), L("R$ 23,90", 1183, 1511, 159, 37),
    L("15", 101, 1815, 39, 28), L("OUT", 98, 1883, 61, 23), L("FARMACIA EXEMPLO BETA SAO PAULO", 255, 1815, 694, 28), L("R$ 187,30", 1161, 1811, 182, 37), L("Parcela 1 de 3", 1150, 1900, 193, 24),
    L("12", 101, 2115, 39, 28), L("OUT", 98, 2183, 61, 23), L("MERCADO FICTICIO GAMA OSASCO BR", 255, 2115, 698, 28), L("R$ 412,37", 1161, 2111, 182, 37),
    L("03", 98, 2415, 42, 28), L("AGO", 97, 2483, 66, 23), L("LOJA DEMO DELTA SAO PAULO BR", 255, 2415, 616, 28), L("R$ 150,00", 1161, 2411, 182, 37), L("Parcela 3 de 6", 1150, 2500, 194, 24),
    L("22", 98, 2715, 42, 28), L("SET", 99, 2783, 47, 23), L("Pagamento", 255, 2715, 196, 37), L("Recebemos seu pagamento. Obrigado!", 255, 2779, 682, 39), L("-R$ 980,00", 1144, 2711, 198, 37),
    L("21", 98, 3015, 38, 28), L("SET", 99, 3083, 47, 23), L("POSTO SIMULADO EPSILON SAO PAULO", 255, 3015, 714, 28), L("R$ 460,99", 1161, 3011, 181, 37),
  ],
};
const r = lerPrintPorto(ocr, { hoje });
const I = Object.fromEntries(r.itens.map((i) => [i.titulo, i]));
confere("6 lançamentos, total e vencimento da fatura aberta", r.itens.length === 6 && r.total === 1234.56 && r.vencimento === "2026-10-28" && r.mes === "2026-10", JSON.stringify({ n: r.itens.length, total: r.total, v: r.vencimento, mes: r.mes }));
confere("soma das compras = total (pagamento não entra)", r.soma === 1234.56, String(r.soma));
confere("loja sem a cidade, valor e data", I["PADARIA TESTE ALFA"] && I["PADARIA TESTE ALFA"].valor === 23.9 && I["PADARIA TESTE ALFA"].data === "2026-10-18", Object.keys(I).join(" | "));
confere("parcela 1/3 fica na data da compra", I["FARMACIA EXEMPLO BETA"].parcela === "1/3" && I["FARMACIA EXEMPLO BETA"].data === "2026-10-15");
confere("parcela 3/6 entra no início do ciclo; a data impressa é a da compra", I["LOJA DEMO DELTA"].parcela === "3/6" && I["LOJA DEMO DELTA"].data === "2026-09-21" && I["LOJA DEMO DELTA"].dataCompra === "2026-08-03");
confere("pagamento reconhecido e negativo", I.Pagamento && I.Pagamento.tipo === "pagamento" && I.Pagamento.valor === -980);
confere("final do cartão em cada lançamento", r.itens.every((i) => i.final === "9911"));

// loja e valor juntos na mesma linha, "$" lido como "S", item cortado no fim do print
const r2 = lerPrintPorto({ largura: 1440, altura: 1200, linhas: [
  L("05", 100, 200, 40, 28), L("OUT", 98, 268, 60, 23), L("LOJA JUNTA SAO PAULO BR R$ 10,00", 255, 200, 1090, 30),
  L("06", 100, 500, 40, 28), L("OUT", 98, 568, 60, 23), L("LOJA S TROCADO", 255, 500, 400, 28), L("RS 7,50", 1200, 497, 140, 37),
  L("07", 100, 1150, 40, 28), L("OUT", 98, 1180, 60, 23), L("CORTADA NO FIM", 255, 1150, 300, 28),
] }, { hoje });
const J = Object.fromEntries(r2.itens.map((i) => [i.titulo, i]));
confere("linha com loja + valor é separada", J["LOJA JUNTA"] && J["LOJA JUNTA"].valor === 10, Object.keys(J).join(" | "));
confere("'RS' no lugar de 'R$' ainda vira valor", J["LOJA S TROCADO"] && J["LOJA S TROCADO"].valor === 7.5);
confere("lançamento sem valor (cortado) fica de fora e é contado", r2.cortados === 1 && !J["CORTADA NO FIM"], String(r2.cortados));
confere("sem vencimento no print: fatura pelo ciclo (fecha dia 21)", lerPrintPorto({ largura: 1440, altura: 500, linhas: [] }, { hoje: new Date("2026-10-25T12:00:00") }).mes === "2026-11" && r2.mes === "2026-10");
confere("compra de dezembro lida em janeiro fica no ano anterior", lerPrintPorto({ largura: 1440, altura: 600, linhas: [L("30", 100, 100, 40, 28), L("DEZ", 98, 168, 60, 23), L("LOJA ANO VIRADO", 255, 100, 300, 28), L("R$ 5,00", 1200, 97, 140, 37)] }, { hoje: new Date("2027-01-10T12:00:00") }).itens[0].data === "2026-12-30");

// casos vistos em prints reais (720 px de largura), com lojas e valores inventados
const r3 = lerPrintPorto({ largura: 720, altura: 1560, linhas: [
  L("VISA Gold I Final 0150", 30, 253, 287, 27), L("Cartão OI 50", 46, 361, 129, 17), L("Subtotal", 584, 360, 89, 18), L("R$ 500,00", 532, 393, 142, 24),
  L("Despesas Nacionais", 47, 481, 218, 23), L("R$ 500,00", 532, 482, 142, 24),
  L("11", 56, 588, 22, 21), L("OUT", 46, 625, 46, 16), L("POSTO FICTICIO", 124, 589, 263, 20), L("R$ 100,00", 556, 589, 118, 23), L("pendente", 575, 628, 99, 23),
  L("06", 53, 883, 28, 19), L("OUT", 46, 917, 42, 17), L("LOJA EXEMPLO SAO PAULO R$ 60,00", 125, 882, 549, 24), L("Parcela I de 2", 530, 925, 144, 18),
  L("SET", 46, 1220, 37, 16), L("Pagamento", 119, 1184, 137, 26), L("Recebemos seu pagamento.", 118, 1230, 294, 23), L("Obrigado!", 118, 1260, 101, 23), L("-R$ 900,00", 522, 1209, 152, 25),
  L("22", 51, 1345, 28, 20), L("SET", 46, 1380, 39, 16), L("ANUIDADE TESTE", 120, 1346, 325, 20), L("R$ 40,00", 571, 1345, 103, 24),
  L("o", 348, 1500, 31, 31), L("Android 17", 234, 1527, 71, 11), L("11/10/2026 às 19:29", 381, 1544, 136, 13),
] }, { hoje });
const K = Object.fromEntries(r3.itens.map((i) => [i.titulo, i]));
confere("'Cartão OI 50' lido como final 0150", r3.itens.every((i) => i.final === "0150"), JSON.stringify(r3.itens.map((i) => i.final)));
confere("'Parcela I de 2' grudada na loja: parcela 1/2 e loja limpa", K["LOJA EXEMPLO"] && K["LOJA EXEMPLO"].parcela === "1/2" && K["LOJA EXEMPLO"].valor === 60, Object.keys(K).join(" | "));
confere("compra pendente marcada", K["POSTO FICTICIO"] && K["POSTO FICTICIO"].pendente === true && !K["LOJA EXEMPLO"].pendente);
confere("OCR perdeu o dia do pagamento: entra sem dia, sem engolir a compra de cima", K.Pagamento && K.Pagamento.semDia === true && K.Pagamento.mesCompra === "2026-09" && K.Pagamento.valor === -900 && K["LOJA EXEMPLO"].titulo === "LOJA EXEMPLO");
confere("rodapé e ícone do print não grudam no nome", K["ANUIDADE TESTE"] && K["ANUIDADE TESTE"].tipo === "tarifa", Object.keys(K).join(" | "));
const r4 = lerPrintPorto({ largura: 720, altura: 1560, linhas: [
  L("Cartão de crédito", 39, 189, 473, 45), L("VISA Gold final 9911", 37, 280, 251, 20), L("Sua fatura O", 39, 449, 216, 28), L("Aberta", 603, 455, 63, 15),
  L("R$ 1.500,00", 40, 516, 198, 36), L("Vencimento: 28/10 Alterar", 37, 597, 344, 24), L("Melhor dia de compra: 22/10", 91, 805, 353, 27),
  L("Limite utilizado", 39, 895, 156, 17), L("Disponível", 575, 895, 106, 23), L("R$ 8.000", 40, 943, 97, 21), L("R$ 2.000,00", 543, 943, 138, 23),
  L("Total: R$ 10.000,OO", 37, 1027, 199, 20),
] }, { hoje });
confere("tela 'Cartão de crédito': total da fatura, vencimento e limite", r4.total === 1500 && r4.vencimento === "2026-10-28" && r4.itens.length === 0 &&
  r4.limite && r4.limite.total === 10000 && r4.limite.disponivel === 2000 && r4.limite.utilizado === 8000, JSON.stringify({ t: r4.total, v: r4.vencimento, l: r4.limite }));

let erro = null;
try { await ocrImagem(Buffer.from("isto nao e imagem")); } catch (e) { erro = e.message; }
confere("arquivo que não é imagem é recusado", /não é uma imagem/.test(erro || ""), erro);

// caminho completo no Windows: desenha prints sintéticos (claro e escuro) e lê com o OCR de verdade
if (process.platform === "win32") {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), "fin-print-"));
  const gerador = fileURLToPath(new URL("./print-sintetico.ps1", import.meta.url));
  for (const escuro of [false, true]) {
    const png = path.join(T, escuro ? "escuro.png" : "claro.png");
    spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", gerador, "-Saida", png].concat(escuro ? ["-Escuro"] : []), { windowsHide: true });
    const lido = lerPrintPorto(await ocrImagem(fs.readFileSync(png)), { hoje });
    const nomes = lido.itens.map((i) => i.titulo);
    confere("OCR do Windows, print " + (escuro ? "escuro" : "claro") + ": 6 lançamentos, total lido e soma batendo",
      lido.itens.length === 6 && lido.total === 1234.56 && lido.soma === 1234.56 && nomes.includes("MERCADO FICTICIO GAMA") && lido.itens.every((i) => i.final === "9911"),
      JSON.stringify({ n: lido.itens.length, total: lido.total, soma: lido.soma, nomes }));
  }
  fs.rmSync(T, { recursive: true, force: true });
}

console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTODOS OS TESTES PASSARAM");
process.exitCode = falhas ? 1 : 0;
