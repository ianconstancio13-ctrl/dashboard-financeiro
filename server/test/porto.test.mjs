// Leitor do PDF da fatura Porto (lerTextoFaturaPorto), com texto sintético no
// mesmo layout do PDF. Rodar: node server/test/rodar.mjs
import { lerTextoFaturaPorto, lerPdfFaturaPorto } from "../src/porto/fatura-pdf.js";

let falhas = 0;
const confere = (n, c, d = "") => { console.log(`${c ? "PASSOU" : "FALHOU"}  ${n}${!c && d ? "  -> " + d : ""}`); if (!c) falhas++; };

// Fatura fictícia: fecha 21/01/2027, vence 28/01/2027. Saldo anterior 500, pagamentos e
// créditos 620 (Pix de 600 + estorno de 20), compras 1.000 -> total 880. Cartões 111 e 222.
const TEXTO = `TITULAR FICTICIO
Cartão 0000 00** **** *111
Esta fatura vence em
28/01/2027
O valor total é
R$ 880,00
Pagamento mínimo de
R$ 60,00
Limite total de crédito R$ 5.000,00
-- 1 of 5 --
Resumo
da fatura
Saldo fatura anterior R$ 500,00
Pagamento/créditos (-) R$ 620,00
Saldo financiado (+) R$ 0,00
Encargos de rotativo (+) R$ 0,00
Encargos de compras parceladas (+) R$ 0,00
Despesas/débitos (+) R$ 1.000,00
Saldo R$ 880,00
Saldo convertido em reais R$ 0,00
Total de despesas parceladas: próximas faturas
Fevereiro R$ 150,00
Março R$ 100,00
Demais faturas R$ 50,00
Total de despesas parceladas a vencer R$ 300,00
Previsão de fechamento da próxima fatura 21/02/2027
Limites de crédito Crediário R$ 0,00
Limite total R$ 5.000,00
Utilizado R$ 1.200,00
Disponível R$ 3.800,00 Juros e encargos
Lançamentos: compras e saques
TITULAR FICTICIO (final *111)
Data Estabelecimento Valor em R$
15/11 LOJA ALFA 03/05 SAO PAULO B 100,00
22/12 ANUIDADE TESTE 02/12 10,00
28/12 PAGAMENTO PIX -600,00
30/12 MERCADO BETA SAO PAULO BR 290,00
05/01 FARMACIA GAMA 01/02 OSASCO BR 50,00
10/01 ESTORNO LOJA -20,00
12/01 PADARIA DELTA CIDADE NOVA BR 20,00
TITULAR FICTICIO (final *111) 470,00
Lançamentos: compras e saques
TITULAR FICTICIO (final *222)
Data Estabelecimento Valor em R$
20/12 SERVICO EPSILON SAO PAULO BR 530,00
TITULAR FICTICIO (final *222) 530,00
-- 4 of 5 --
Data do Documento Nr do Documento Espécie
21/01/2027 0000 00** **** *111 DV N 21/01/2027
Nome do Pagador/CPF/CNPJ/Endereço/Cidade/UF/CEP
TITULAR FICTICIO CPF: 00011122233
RUA FICTICIA 123 BAIRRO TESTE
`;
// compras (positivos): 100 + 10 + 290 + 50 + 20 + 530 = 1.000; créditos: -600 (Pix) e -20 (estorno)

const f = lerTextoFaturaPorto(TEXTO);
confere("datas: mes do fechamento, fechamento, vencimento e proximo", f.mes === "2027-01" && f.fechamento === "2027-01-21" && f.vencimento === "2027-01-28" && f.proximoFechamento === "2027-02-21", JSON.stringify([f.mes, f.fechamento, f.vencimento]));
confere("total, minimo e limites", f.total === 880 && f.minimo === 60 && f.limite.total === 5000 && f.limite.utilizado === 1200 && f.limite.disponivel === 3800, JSON.stringify([f.total, f.minimo, f.limite]));
confere("resumo", f.resumo.saldoAnterior === 500 && f.resumo.pagamentos === 620 && f.resumo.despesas === 1000 && f.resumo.encargos === 0, JSON.stringify(f.resumo));
confere("lancamentos dos dois cartoes", f.lancamentos.length === 8 && f.lancamentos.filter((l) => l.final === "222").length === 1, String(f.lancamentos.length));
const L = Object.fromEntries(f.lancamentos.map((l) => [l.titulo, l]));
confere("parcela: titulo sem cidade, k/N e data no ciclo (compra em nov/26)", L["LOJA ALFA"] && L["LOJA ALFA"].parcela === "3/5" && L["LOJA ALFA"].dataCompra === "2026-11-15" && L["LOJA ALFA"].data === "2026-12-21", JSON.stringify(L["LOJA ALFA"]));
confere("1a parcela fica na data da compra", L["FARMACIA GAMA"] && L["FARMACIA GAMA"].data === "2027-01-05" && L["FARMACIA GAMA"].parcela === "1/2");
confere("sem parcela: cidade e pais tirados do titulo", L["MERCADO BETA"] && L["SERVICO EPSILON"] && L["MERCADO BETA"].data === "2026-12-30", Object.keys(L).join(" | "));
confere("cidade desconhecida: tira so o pais", Boolean(L["PADARIA DELTA CIDADE NOVA"]));
confere("tipos: pagamento, estorno, tarifa e compra", L["PAGAMENTO PIX"].tipo === "pagamento" && L["ESTORNO LOJA"].tipo === "estorno" && L["ANUIDADE TESTE"].tipo === "tarifa" && L["MERCADO BETA"].tipo === "compra");
confere("conferencias batem", f.conferencia.ok && f.conferencia.cartoes && f.conferencia.despesas && f.conferencia.pagamentos && f.conferencia.total, JSON.stringify(f.conferencia));
confere("planos: so os parcelados, com 1o mes", f.planos.length === 3 && f.planos.find((p) => p.nome === "LOJA ALFA").primeiroMes === "2026-11" && f.planos.find((p) => p.nome === "FARMACIA GAMA").primeiroMes === "2027-01", JSON.stringify(f.planos));
confere("parcelas futuras informadas pela Porto", f.parcelasFuturas.meses.length === 2 && f.parcelasFuturas.demais === 50 && f.parcelasFuturas.total === 300);
const json = JSON.stringify(f);
confere("nome, CPF e endereco nunca saem", !/TITULAR|FICTICIO|00011122233|CPF|RUA FICTICIA/.test(json));

// conta que nao fecha: pagamentos informados diferentes dos lancados
const g = lerTextoFaturaPorto(TEXTO.replace("Pagamento/créditos (-) R$ 620,00", "Pagamento/créditos (-) R$ 600,00"));
confere("conferencia acusa resumo que nao bate", g.conferencia.pagamentos === false && g.conferencia.total === false && g.conferencia.ok === false, JSON.stringify(g.conferencia));

// Layout de BOLETO do site (cartaoweb/GerarBoletoPDF, out/2026), com valores fictícios: vence
// 28/02/2027; saldo anterior 1.000; pagamentos 1.500 (1.000 + 500); compras 900 (700 no final 1111,
// 200 no final 2222) -> 1.000 − 1.500 + 900 = 400. O resumo imprime "Despesas" errado (mostra o saldo).
const BOLETO = `CENTRAL DE ATENDIMENTO PORTO SEGURO
TITULAR FICTICIO
0000 00** **** 1111
CARTÃO Nº
28/02/2027
VENCIMENTO
PAGAMENTO TOTAL\tPAGAMENTO MÍNIMO
20,00 400,00
Saldo da fatura anterior 1.000,00
Pagamentos/Créditos (-) 1.500,00
Encargos (-) 0,00
Despesas/Debitos (+) 400,00
Saldo 400,00
DEMONSTRATIVO DE DESPESAS
Dia/Mês Descrição R$\tUS$
DESPESAS NO BRASIL
TITULAR FICTICIO - NR.1111: R$ 700,00
10/02/2 MERCADO BETA SAO 100,00
15/01/2 PAGAMENTO PIX -1.000,00
05/12/2 LOJA ALFA 03/05 SAO PAULO 300,00
18/02/2 PADARIA DELTA Sao Paulo BR 300,00
20/02/2 PAGAMENTO PIX -500,00
TITULAR FICTICIO - NR.2222: R$ 200,00
01/02/2 FARMACIA GAMA 01/02 OSASCO 200,00
DESPESAS NO EXTERIOR
R$\tUS$
Total Nacional
Total no Exterior
-600,00
LIMITE DE SAQUE\tLIMITE DE CRÉDITO
5.000,00 500,00
Total desta fatura: R$ 400,00
Portador: TITULAR FICTICIO - CPF: 000.111.222-33`;
const b = lerTextoFaturaPorto(BOLETO);
confere("boleto: reconhece o layout, vencimento, total e mínimo", b.layout === "boleto" && b.vencimento === "2027-02-28" && b.total === 400 && b.minimo === 20, JSON.stringify([b.layout, b.vencimento, b.total, b.minimo]));
confere("boleto: fechamento 7 dias antes do vencimento (mês da fatura)", b.fechamento === "2027-02-21" && b.mes === "2027-02", b.fechamento);
const B = Object.fromEntries(b.lancamentos.map((l) => [l.titulo + "|" + l.valor, l]));
confere("boleto: ano cortado ('10/02/2') e cidade tirada do título", B["MERCADO BETA|100"] && B["MERCADO BETA|100"].dataCompra === "2027-02-10" && B["PADARIA DELTA|300"], Object.keys(B).join(" | "));
confere("boleto: compra de dezembro é do ano anterior; parcela 3/5 no ciclo", B["LOJA ALFA|300"] && B["LOJA ALFA|300"].dataCompra === "2026-12-05" && B["LOJA ALFA|300"].parcela === "3/5" && B["LOJA ALFA|300"].data === "2027-01-21", JSON.stringify(B["LOJA ALFA|300"]));
confere("boleto: lançamentos por cartão (final) e pagamentos", b.cartoes.length === 2 && b.cartoes.every((c) => c.bate) && B["FARMACIA GAMA|200"].final === "2222" && b.pagos === 1500, JSON.stringify(b.cartoes));
confere("boleto: 'Despesas' impresso errado é trocado pela soma das compras e as conferências batem", b.resumo.despesas === 900 && b.resumo.despesasImpressa === 400 && b.conferencia.ok && b.conferencia.pagamentos, JSON.stringify([b.resumo, b.conferencia]));
confere("boleto: limite de crédito é o maior dos dois", b.limite.total === 5000);
confere("boleto: nome, CPF e endereço nunca saem", !/TITULAR|FICTICIO|000\.111|CPF/.test(JSON.stringify(b)));
const bRuim = lerTextoFaturaPorto(BOLETO.replace("Pagamentos/Créditos (-) 1.500,00", "Pagamentos/Créditos (-) 1.400,00"));
confere("boleto: conta que não fecha é acusada", bRuim.conferencia.ok === false && bRuim.conferencia.pagamentos === false, JSON.stringify(bRuim.conferencia));

let erro = null;
try { lerTextoFaturaPorto("Fatura de outro banco\nTotal R$ 10,00"); } catch (e) { erro = e.message; }
confere("texto que nao e fatura Porto da erro claro", /não parece uma fatura/.test(erro || ""), erro);
erro = null;
try { await lerPdfFaturaPorto(Buffer.from("nao sou pdf")); } catch (e) { erro = e.message; }
confere("arquivo que nao e PDF e recusado", /não é um PDF/.test(erro || ""), erro);

console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTODOS OS TESTES PASSARAM");
process.exitCode = falhas ? 1 : 0;
