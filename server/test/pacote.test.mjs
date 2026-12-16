// Tradução da cópia local para o formato do app (montarPacote), com base sintética.
// Rodar: node server/test/rodar.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { abrir } from "../src/pluggy/store.js";
import { montarPacote } from "../src/pluggy/pacote.js";

const T = fs.mkdtempSync(path.join(os.tmpdir(), "fin-pacote-"));
let falhas = 0;
const confere = (n, c, d = "") => { console.log(`${c ? "PASSOU" : "FALHOU"}  ${n}${!c && d ? "  -> " + d : ""}`); if (!c) falhas++; };

const db = abrir(path.join(T, "pluggy.db"));
const ins = (tabela, o) => db.prepare(`INSERT INTO ${tabela} (${Object.keys(o).join(",")}) VALUES (${Object.keys(o).map((k) => "@" + k).join(",")})`).run(o);
const tx = (o) => ins("transacoes", { item_id: "N", status: "POSTED", tipo_operacao: "PIX", impressao: o.id, visto_primeiro: "x", visto_ultimo: "x", parcela: null, parcelas: null, fatura_id: null, categoria: null, ...o, data: o.data || o.dia + "T03:00:00.000Z" });
ins("itens", { id: "N", banco: "Nubank", status: "UPDATED", execution_status: "SUCCESS", last_updated_at: "2026-10-06T10:00:00Z", consent_expires_at: "2027-10-07T00:00:00Z", lido_em: "x" });
ins("itens", { id: "I", banco: "Itaú", status: "UPDATED", execution_status: "SUCCESS", lido_em: "x" });
ins("contas", { id: "c-conta", item_id: "N", tipo: "BANK", subtipo: "CHECKING_ACCOUNT", saldo: 10.5 });
ins("contas", { id: "c-cartao", item_id: "N", tipo: "CREDIT", subtipo: "CREDIT_CARD", saldo: 2000, limite: 3000, limite_disponivel: 1000, final: "1234" });
ins("contas", { id: "i-conta", item_id: "I", tipo: "BANK", subtipo: "CHECKING_ACCOUNT", saldo: -400 });
ins("contas", { id: "i-poup", item_id: "I", tipo: "BANK", subtipo: "SAVINGS_ACCOUNT", saldo: 0 });
ins("contas", { id: "i-cartao", item_id: "I", tipo: "CREDIT", subtipo: "CREDIT_CARD", saldo: 0 });
// faturas Nubank: fechamentos dia 21; um vencimento deslocado para o dia 2
for (const [id, fech, venc, total] of [["f6", "2026-04-21", "2026-04-28", 500], ["f7", "2026-05-21", "2026-05-28", 600], ["f8", "2026-06-21", "2026-06-29", 700], ["f1", "2026-08-21", "2026-08-28", 1000], ["f2", "2026-09-21", "2026-10-02", 900]])
  ins("faturas", { id, conta_id: "c-cartao", fechamento: fech, vencimento: venc, total });
ins("faturas", { id: "fi", conta_id: "i-cartao", fechamento: "2026-01-20", vencimento: "2026-01-27", total: 80 });
// conta
tx({ id: "t1", conta_id: "c-conta", dia: "2026-09-10", valor: -50, descricao: "Mercado X", categoria: "Groceries" });
tx({ id: "t2", conta_id: "c-conta", dia: "2026-09-05", valor: 3000, descricao: "Salario", categoria: "Salary" });
tx({ id: "t3", conta_id: "c-conta", dia: "2026-09-28", valor: -900, descricao: "Pagamento de fatura", categoria: "Credit card payment" });
tx({ id: "t4", conta_id: "c-conta", dia: "2026-09-29", valor: -77, descricao: "Coisa nova", categoria: "Categoria Desconhecida" });
tx({ id: "t5", conta_id: "c-conta", dia: "2026-09-27", valor: -300, descricao: "Transferência enviada pelo Pix|PORTOSEG S/A CRED", categoria: "Loans and financing" });
tx({ id: "t6", conta_id: "c-conta", dia: "2026-09-12", valor: -850, descricao: "Parcela Paga | Emprestimo X", categoria: "Loans and financing" });
// débito automático de parcela de financiamento que a Pluggy chamou de "Shopping"; IOF do cheque especial (tarifa)
tx({ id: "t7", conta_id: "c-conta", dia: "2026-09-18", valor: -500, descricao: "PARCELA OPER CREDITO - DOCTO: 123", categoria: "Shopping", tipo_operacao: "OPERACAO_CREDITO", status: "PENDING" });
tx({ id: "t8", conta_id: "c-conta", dia: "2026-09-19", valor: -2.5, descricao: "Pagamento de imposto IOF", categoria: "Tax on financial operations", tipo_operacao: "OPERACAO_CREDITO" });
// Pix no crédito: entra na conta, sai da conta e o cartão cobra (com juros); compra comum pela mesma operação
tx({ id: "px1", conta_id: "c-conta", dia: "2025-12-10", valor: 30, descricao: "Valor adicionado na conta por cartão de crédito | Valor adicionado para PIX no Crédito", categoria: "Transfer - Internal", tipo_operacao: "TRANSFERENCIA_MESMA_INSTITUICAO" });
tx({ id: "px2", conta_id: "c-conta", dia: "2025-12-10", valor: -30, descricao: "Transferência enviada|PESSOA FICTICIA", categoria: "Transfers" });
tx({ id: "px3", conta_id: "c-cartao", dia: "2025-12-10", valor: 31.5, descricao: "PESSOA FICTICIA", categoria: "Transfers", tipo_operacao: "OPERACOES_CREDITO_CONTRATADAS_CARTAO" });
tx({ id: "px4", conta_id: "c-cartao", dia: "2025-12-11", valor: 40, descricao: "LOJA FICTICIA", categoria: "Shopping", tipo_operacao: "OPERACOES_CREDITO_CONTRATADAS_CARTAO" });

tx({ id: "pp0", conta_id: "c-conta", dia: "2025-11-05", valor: 1000, descricao: "Valor adicionado na conta por cartão de crédito | Valor adicionado para PIX no Crédito", categoria: "Transfer - Internal", tipo_operacao: "TRANSFERENCIA_MESMA_INSTITUICAO" });
tx({ id: "pp1", conta_id: "c-cartao", dia: "2025-11-05", valor: 600, descricao: "OUTRA PESSOA", categoria: "Transfer - PIX", tipo_operacao: "OPERACOES_CREDITO_CONTRATADAS_CARTAO", parcela: 1, parcelas: 2, data_compra: "2025-11-05T15:00:00.000Z" });
tx({ id: "pp2", conta_id: "c-cartao", dia: "2025-12-05", valor: 600, descricao: "OUTRA PESSOA", categoria: "Transfer - PIX", tipo_operacao: "OPERACOES_CREDITO_CONTRATADAS_CARTAO", parcela: 2, parcelas: 2, data_compra: "2025-11-05T15:00:00.000Z" });
// sem crédito correspondente na conta: fica inteira
tx({ id: "px5", conta_id: "c-cartao", dia: "2025-12-15", valor: 33, descricao: "SEM PAR", categoria: "Transfers", tipo_operacao: "OPERACOES_CREDITO_CONTRATADAS_CARTAO" });
// Pix no crédito nos formatos em que a Pluggy costuma mandar: uma corrida ("Taxi") à vista; um Pix de 1.200 em
// 3x cuja 2ª e 3ª parcelas vêm como "Parcelamento de Compra" (Shopping, uma delas "3/1"); um de 300 em 3x cuja
// 1ª parcela vem sem número; e um desconto de antecipação (Bank fees), que fica de fora
const PIX_CRED = "Valor adicionado na conta por cartão de crédito | Valor adicionado para PIX no Crédito";
const OP = "OPERACOES_CREDITO_CONTRATADAS_CARTAO";
tx({ id: "pa1", conta_id: "c-conta", dia: "2026-01-10", valor: 60, descricao: PIX_CRED, categoria: "Transfer - Internal", tipo_operacao: "TRANSFERENCIA_MESMA_INSTITUICAO" });
tx({ id: "pa2", conta_id: "c-conta", dia: "2026-01-10", valor: -60, descricao: "Transferência enviada pelo Pix|APP DE CORRIDA", categoria: "Transfers" });
tx({ id: "pa3", conta_id: "c-cartao", dia: "2026-01-10", valor: 63, descricao: "APP DE CORRIDA", categoria: "Taxi and ride-hailing", tipo_operacao: OP });
tx({ id: "pb0", conta_id: "c-conta", dia: "2026-02-15", valor: 1200, descricao: PIX_CRED, categoria: "Transfer - Internal", tipo_operacao: "TRANSFERENCIA_MESMA_INSTITUICAO" });
tx({ id: "pb9", conta_id: "c-conta", dia: "2026-02-15", valor: -1200, descricao: "Transferência enviada|PRESTADOR FICTICIO", categoria: "Transfers" });
tx({ id: "pb1", conta_id: "c-cartao", dia: "2026-02-15", valor: 440, descricao: "PRESTADOR FICTICIO 1/3", categoria: "Transfers", tipo_operacao: OP, parcela: 1, parcelas: 3, data_compra: "2026-02-16" });
tx({ id: "pb2", conta_id: "c-cartao", dia: "2026-02-25", valor: 440, descricao: "Parcelamento de Compra", categoria: "Shopping", tipo_operacao: OP, parcela: 2, parcelas: 3, data_compra: "2026-02-16" });
tx({ id: "pb3", conta_id: "c-cartao", dia: "2026-02-25", valor: 440, descricao: "Parcelamento de Compra", categoria: "Shopping", tipo_operacao: OP, parcela: 3, parcelas: 1, data_compra: "2026-02-16" });
tx({ id: "pc0", conta_id: "c-conta", dia: "2026-02-20", valor: 300, descricao: PIX_CRED, categoria: "Transfer - Internal", tipo_operacao: "TRANSFERENCIA_MESMA_INSTITUICAO" });
tx({ id: "pc9", conta_id: "c-conta", dia: "2026-02-20", valor: -300, descricao: "Transferência enviada|OUTRO PRESTADOR", categoria: "Transfers" });
tx({ id: "pc1", conta_id: "c-cartao", dia: "2026-02-20", valor: 110, descricao: "Parcelamento de Compra", categoria: "Shopping", tipo_operacao: OP });
tx({ id: "pc2", conta_id: "c-cartao", dia: "2026-02-25", valor: 110, descricao: "Parcelamento de Compra 2/3", categoria: "Shopping", tipo_operacao: OP, parcela: 2, parcelas: 3, data_compra: "2026-02-20" });
tx({ id: "pc3", conta_id: "c-cartao", dia: "2026-02-25", valor: 110, descricao: "Parcelamento de Compra 3/3", categoria: "Shopping", tipo_operacao: OP, parcela: 3, parcelas: 3, data_compra: "2026-02-20" });
tx({ id: "pd1", conta_id: "c-cartao", dia: "2026-02-25", valor: -50, descricao: "Desconto de antecipação de pagamento de pix", categoria: "Bank fees", tipo_operacao: OP, parcela: 1, parcelas: 3, data_compra: "2026-02-25" });
// cartão: ciclo aberto 22/09 a 21/10 (hoje = 07/10)
tx({ id: "k1", conta_id: "c-cartao", dia: "2026-09-25", valor: 100, descricao: "Loja Hoje", categoria: "Shopping", status: "PENDING", tipo_operacao: "PAGAMENTO" });
tx({ id: "k2", conta_id: "c-cartao", dia: "2026-09-28", valor: -900, descricao: "Pagamento recebido", categoria: "Credit card payment", status: "PENDING", tipo_operacao: "PAGAMENTO_FATURA" });
// Loja 10x: o banco lista todas as parcelas futuras (como o Nubank)
tx({ id: "k3", conta_id: "c-cartao", dia: "2026-09-15", valor: 50, descricao: "Loja 3/10", categoria: "Electronics", parcela: 3, parcelas: 10, fatura_id: "f2", data_compra: "2026-07-15" });
tx({ id: "k4", conta_id: "c-cartao", dia: "2026-10-15", valor: 50, descricao: "Loja 4/10", categoria: "Electronics", parcela: 4, parcelas: 10, status: "PENDING", data_compra: "2026-07-15" });
tx({ id: "k6", conta_id: "c-cartao", dia: "2026-11-15", valor: 50, descricao: "Loja 5/10", categoria: "Electronics", parcela: 5, parcelas: 10, status: "PENDING", data_compra: "2026-07-15" });
["2026-12-15", "2027-01-15", "2027-02-15", "2027-03-15", "2027-04-15"].forEach((dia, i) =>
  tx({ id: "kl" + (i + 6), conta_id: "c-cartao", dia, valor: 50, descricao: `Loja ${i + 6}/10`, categoria: "Electronics", parcela: i + 6, parcelas: 10, status: "PENDING", data_compra: "2026-07-15" }));
// Fone 3x: 1ª parcela com 1 centavo a mais (mesma compra, um plano só)
tx({ id: "f1x", conta_id: "c-cartao", dia: "2026-09-05", valor: 33.34, descricao: "Fone 1/3", categoria: "Electronics", parcela: 1, parcelas: 3, fatura_id: "f2", data_compra: "2026-09-05" });
tx({ id: "f2x", conta_id: "c-cartao", dia: "2026-10-10", valor: 33.33, descricao: "Fone 2/3", categoria: "Electronics", parcela: 2, parcelas: 3, status: "PENDING", data_compra: "2026-09-05" });
tx({ id: "f3x", conta_id: "c-cartao", dia: "2026-11-10", valor: 33.33, descricao: "Fone 3/3", categoria: "Electronics", parcela: 3, parcelas: 3, status: "PENDING", data_compra: "2026-09-05" });
// Tenis 10x antecipado/quitado: só as 3 primeiras existem, nenhuma futura listada
[["f6", "2026-03-25"], ["f7", "2026-04-25"], ["f8", "2026-05-25"]].forEach(([fat, dia], i) =>
  tx({ id: "tn" + i, conta_id: "c-cartao", dia, valor: 20, descricao: `Tenis ${i + 1}/10`, categoria: "Clothing", parcela: i + 1, parcelas: 10, fatura_id: fat, data_compra: "2026-03-25" }));
tx({ id: "k5", conta_id: "c-cartao", dia: "2026-08-10", valor: 30, descricao: "Antiga 2/2", categoria: "Shopping", parcela: 2, parcelas: 2, fatura_id: "f1" });
tx({ id: "k7", conta_id: "c-cartao", dia: "2026-09-01", valor: 40, descricao: "Some", categoria: "Shopping", removida_em: "2026-10-01" });
// parcela lançada no próprio dia do fechamento (21/09) = fatura aberta; a anterior (5/8) está na fatura de setembro
tx({ id: "k8", conta_id: "c-cartao", dia: "2026-09-21", valor: 25, descricao: "Curso 6/8", categoria: "School", parcela: 6, parcelas: 8, status: "PENDING", data_compra: "2026-05-10" });
tx({ id: "k9", conta_id: "c-cartao", dia: "2026-08-21", valor: 25, descricao: "Curso 5/8", categoria: "School", parcela: 5, parcelas: 8, fatura_id: "f2", data_compra: "2026-05-10" });
tx({ id: "k8b", conta_id: "c-cartao", dia: "2026-10-21", valor: 25, descricao: "Curso 7/8", categoria: "School", parcela: 7, parcelas: 8, status: "PENDING", data_compra: "2026-05-10" });
tx({ id: "k8c", conta_id: "c-cartao", dia: "2026-11-21", valor: 25, descricao: "Curso 8/8", categoria: "School", parcela: 8, parcelas: 8, status: "PENDING", data_compra: "2026-05-10" });
// pagamento antecipado (100 além da fatura de setembro) e a cópia POSTED que a Pluggy repete
tx({ id: "k10", conta_id: "c-cartao", dia: "2026-09-26", valor: -100, descricao: "Pagamento recebido", categoria: "Credit card payment", status: "PENDING", tipo_operacao: "PAGAMENTO_FATURA" });
tx({ id: "k10b", conta_id: "c-cartao", dia: "2026-09-26", valor: -100, descricao: "Pagamento recebido", categoria: "Credit card payment", status: "POSTED", tipo_operacao: "PAGAMENTO_FATURA", fatura_id: "f2" });
tx({ id: "k2b", conta_id: "c-cartao", dia: "2026-09-28", valor: -900, descricao: "Pagamento recebido", categoria: "Credit card payment", status: "POSTED", tipo_operacao: "PAGAMENTO_FATURA", fatura_id: "f2" });
// Itaú inativo
tx({ id: "it1", item_id: "I", conta_id: "i-cartao", dia: "2026-01-11", valor: 80, descricao: "Antiga Itau", categoria: "Shopping" });
tx({ id: "it2", item_id: "I", conta_id: "i-conta", dia: "2026-09-20", valor: -12, descricao: "Tarifa", categoria: "Bank fees" });
// investimentos
ins("investimentos", { id: "v1", item_id: "N", tipo: "FIXED_INCOME", subtipo: "CDB", saldo: 100 });
ins("investimentos", { id: "v2", item_id: "I", tipo: "FIXED_INCOME", subtipo: "CDB", saldo: 50 });
ins("investimentos", { id: "v3", item_id: "N", tipo: "FIXED_INCOME", subtipo: "CDB", saldo: 999, removido_em: "2026-10-01" });
ins("investimentos", { id: "v4", item_id: "N", tipo: "FIXED_INCOME", subtipo: "CDB", saldo: 0 }); // caixinha resgatada

const hoje = new Date("2026-10-07T15:00:00Z");
const p = montarPacote(db, { hoje });
const T_ = Object.fromEntries(p.transacoes.map((t) => [t.id.replace("pluggy-", ""), t]));
confere("rotulos por conta", ["Itaú", "Itaú Conta", "Itaú Poupança", "Nubank", "Nubank Conta"].every((r) => p.rotulos.includes(r)), p.rotulos.join(","));
confere("conta: saida vira gasto positivo", T_.t1.amount === 50 && T_.t1.card === "Nubank Conta" && T_.t1.category === "Alimentação");
confere("conta: salario vira entrada negativa", T_.t2.amount === -3000 && T_.t2.category === "Receitas");
confere("pagamento de fatura reconhecido nos dois lados", T_.t3.category === "Pagamento de fatura" && T_.k2b.category === "Pagamento de fatura" && T_.k2b.amount === -900);
confere("parcela de financiamento debitada (OPERACAO_CREDITO) é empréstimo, não compra", T_.t7.category === "Empréstimos" && T_.t7.amount === 500, T_.t7.category);
confere("IOF do cheque especial (também OPERACAO_CREDITO) continua tarifa", T_.t8.category !== "Empréstimos", T_.t8.category);
// Pix no crédito: o gasto é o Pix da conta (categoria dele); a cobrança no cartão só paga o crédito
confere("Pix no crédito com o Pix na conta: a cobrança fica marcada (não é gasto) e o Pix leva o resumo",
  T_.px3.cobrancaDePix === "pluggy-px2" && T_.px3.category === "Transferência entre contas" && T_.px2.pixNoCredito && T_.px2.pixNoCredito.cartao === "Nubank" &&
  T_.px2.pixNoCredito.parcelas === 1 && T_.px2.pixNoCredito.cobrado === 31.5 && T_.px2.pixNoCredito.juros === 1.5 && T_.px2.pixNoCredito.cobrancas.join() === "pluggy-px3", JSON.stringify([T_.px3, T_.px2]));
const jx = p.transacoes.find((t) => t.id === "pluggy-px3-juros");
confere("Pix no crédito: valor do Pix (o que entrou na conta) + juros à parte em Tarifas e juros, ligados ao Pix", T_.px3.amount === 30 && jx && jx.amount === 1.5 && jx.category === "Tarifas e juros" && jx.card === T_.px3.card && jx.fatura === T_.px3.fatura && jx.jurosDePix === "pluggy-px2" && !jx.cobrancaDePix, JSON.stringify([T_.px3, jx]));
const jp = ["pp1", "pp2"].map((k) => p.transacoes.find((t) => t.id === "pluggy-" + k + "-juros"));
confere("Pix no crédito parcelado: cada parcela leva 1/N do Pix e o resto é juros", T_.pp1.amount === 500 && T_.pp2.amount === 500 && jp.every((j) => j && j.amount === 100 && /Juros do Pix no crédito [12]\/2/.test(j.title)), JSON.stringify([T_.pp1, T_.pp2, jp]));
confere("Pix no crédito sem o Pix na conta (só o crédito): separa os juros e continua gasto ('Pix no crédito')", T_.pp1.category === "Pix no crédito" && !T_.pp1.cobrancaDePix && !jp[0].jurosDePix, JSON.stringify(T_.pp1));
confere("Pix no crédito sem crédito na conta: cobrança inteira, sem juros à parte", T_.px5.amount === 33 && !p.transacoes.some((t) => t.id === "pluggy-px5-juros") && !T_.px5.cobrancaDePix);
const jpa = p.transacoes.find((t) => t.id === "pluggy-pa3-juros");
confere("corrida paga com Pix no crédito (categoria Taxi): reconhecido, juros à parte, Pix com o resumo",
  T_.pa3.amount === 60 && T_.pa3.cobrancaDePix === "pluggy-pa2" && jpa && jpa.amount === 3 && jpa.jurosDePix === "pluggy-pa2" && T_.pa2.pixNoCredito && T_.pa2.pixNoCredito.juros === 3, JSON.stringify([T_.pa3, jpa, T_.pa2]));
const jpb = ["pb1", "pb2", "pb3"].map((k) => p.transacoes.find((t) => t.id === "pluggy-" + k + "-juros"));
confere("Pix de 1.200 em 3x com 'Parcelamento de Compra' (até '3/1'): as 3 parcelas ligadas, 400 cada + juros",
  ["pb1", "pb2", "pb3"].every((k) => T_[k].amount === 400 && T_[k].cobrancaDePix === "pluggy-pb9") && jpb.every((j) => j && j.amount === 40) &&
  T_.pb9.pixNoCredito.parcelas === 3 && T_.pb9.pixNoCredito.cobrado === 1320 && T_.pb9.pixNoCredito.juros === 120, JSON.stringify([T_.pb1, T_.pb2, T_.pb3, T_.pb9]));
confere("Pix de 300 em 3x com a 1ª parcela sem número: as 3 ligadas, 100 cada + 10 de juros",
  ["pc1", "pc2", "pc3"].every((k) => T_[k].amount === 100 && T_[k].cobrancaDePix === "pluggy-pc9") && T_.pc9.pixNoCredito.cobrado === 330 && T_.pc9.pixNoCredito.juros === 30,
  JSON.stringify([T_.pc1, T_.pc2, T_.pc3, T_.pc9.pixNoCredito]));
confere("desconto de antecipação (Bank fees) não entra no par", T_.pd1 && T_.pd1.amount === -50 && !T_.pd1.cobrancaDePix && !p.transacoes.some((t) => t.id === "pluggy-pd1-juros"));
confere("na conta, a entrada do crédito continua transferência e o Pix mantém a categoria do banco", T_.pa1.category === "Transferência entre contas" && T_.pa2.category === "Transferências" && T_.pb9.category === "Transferências");
confere("Pix no crédito: na conta, entrada e Pix continuam transferências (se anulam)", T_.px1.category === "Transferência entre contas" && T_.px2.category === "Transferências" && T_.px1.amount === -30 && T_.px2.amount === 30, JSON.stringify([T_.px1, T_.px2]));
confere("mesma operação com categoria de compra continua compra", T_.px4.category === "Compras", T_.px4.category);
confere("pagamento repetido aparece uma vez so (fica o POSTED)", !T_.k2 && T_.k2b && !T_.k10 && T_.k10b);
confere("categoria desconhecida fica para o app decidir", T_.t4.category === null);
confere("Pix para a administradora do cartao Porto = pagamento de fatura", T_.t5.category === "Pagamento de fatura" && T_.t5.amount === 300, JSON.stringify(T_.t5));
confere("parcela de emprestimo continua Emprestimos", T_.t6.category === "Empréstimos");
confere("cartao: compra positiva, pendente marcada", T_.k1.amount === 100 && T_.k1.pending === true && T_.k1.card === "Nubank");
confere("parcelas futuras fora das estatisticas", !T_.k4 && !T_.k6);
confere("removida fora", !T_.k7);
confere("Itau inativo: lancamentos ficam nas estatisticas", T_.it1 && T_.it1.card === "Itaú" && T_.it2.amount === 12);
confere("so o cartao ativo entra (Nubank)", p.cartoes.length === 1 && p.cartoes[0].nome === "Nubank", JSON.stringify(p.cartoes.map((c) => c.nome)));
const cn = p.cartoes[0];
const fm = Object.fromEntries(cn.faturas.map((f) => [f.month, f]));
confere("fatura pelo mes do fechamento (venc. 02/10 fica em set)", fm["2026-09"].amount === 900 && fm["2026-08"].amount === 1000);
confere("fatura aberta estimada: compras 100 + parcelas 50, 25 (dia do fechamento) e 33,33 - 100 antecipado", fm["2026-10"].estimated === true && fm["2026-10"].amount === 108.33, JSON.stringify(fm["2026-10"]));
confere("pagamento repetido (PENDING + POSTED) conta uma vez", fm["2026-10"].amount !== -791.67);
confere("estimativa diz ate quando vao os dados", fm["2026-10"].asOf === "2026-09-25", fm["2026-10"].asOf);
confere("fatura de cada lancamento: ligacao do banco ou ciclo da data", T_.k3.fatura === "2026-09" && T_.k5.fatura === "2026-08" && T_.k1.fatura === "2026-10" && T_.k8.fatura === "2026-10",
  [T_.k3.fatura, T_.k5.fatura, T_.k1.fatura, T_.k8.fatura].join(","));
confere("pagamento vai para o ciclo da data, mesmo ligado a fatura anterior", T_.k10b.fatura === "2026-10" && T_.k2b.fatura === "2026-10");
confere("lancamento da conta nao tem fatura", T_.t1.fatura === undefined);
confere("parcela k/N no lancamento", T_.k3.parcela === "3/10" && T_.k1.parcela === undefined);
confere("composicao da fatura fechada: compras ligadas, datas e ajuste", fm["2026-09"].compras === 108.34 && fm["2026-09"].pagos === 0 && fm["2026-09"].antecipado === 0 &&
  fm["2026-09"].ajuste === 791.66 && fm["2026-09"].closeDate === "2026-09-21" && fm["2026-09"].dueDate === "2026-10-02", JSON.stringify(fm["2026-09"]));
confere("composicao da fatura aberta: compras - antecipado = estimativa", fm["2026-10"].compras === 208.33 && fm["2026-10"].pagos === 1000 && fm["2026-10"].antecipado === 100 &&
  fm["2026-10"].ajuste === 0 && fm["2026-10"].closeDate === "2026-10-21" && fm["2026-10"].dueDate === "2026-10-28", JSON.stringify(fm["2026-10"]));
confere("primeira fatura da janela nao abate antecipado", fm["2026-04"].antecipado === 0);
const curso = p.parcelas.filter((x) => x.name === "Curso");
confere("parcela do dia do fechamento cai no mesmo plano da anterior (1o mes = mai)", curso.length === 1 && curso[0].firstMonth === "2026-05" && curso[0].total === 8, JSON.stringify(curso));
const fone = p.parcelas.filter((x) => x.name === "Fone");
confere("1a parcela com centavo a mais: um plano so, valor das demais", fone.length === 1 && fone[0].value === 33.33 && fone[0].total === 3 && fone[0].firstMonth === "2026-09", JSON.stringify(fone));
confere("compra antecipada/quitada (sem parcela listada adiante) fora", !p.parcelas.some((x) => x.name === "Tenis"));
confere("roupa (Clothing da Pluggy) vira Roupas", T_.tn0 && T_.tn0.category === "Roupas", T_.tn0 && T_.tn0.category);
confere("a categoria original da Pluggy vai junto (de onde veio a classificação)", T_.tn0 && T_.tn0.categoriaBanco === "Clothing", T_.tn0 && T_.tn0.categoriaBanco);
confere("planos ativos: Loja, Curso e Fone", p.parcelas.length === 3, p.parcelas.map((x) => x.name).join(","));
confere("dia de fechamento 21 e vencimento mais comum 28", cn.closeDay === 21 && cn.dueDay === 28, `${cn.closeDay}/${cn.dueDay}`);
confere("limite disponivel do cartao", cn.limiteDisponivel === 1000 && cn.limite === 3000);
const loja = p.parcelas.find((x) => x.name === "Loja");
confere("parcelamento: plano da Loja com nome limpo, 1o mes = jul", p.parcelas.filter((x) => x.name === "Loja").length === 1 && loja && loja.total === 10 && loja.value === 50 && loja.firstMonth === "2026-07" && loja.category === "Eletrônicos", JSON.stringify(p.parcelas));
confere("plano encerrado fora", !p.parcelas.some((x) => x.name === "Antiga"));
confere("patrimonio: conta com cheque especial e renda fixa sem o removido", p.investimentos.Conta === -389.5 && p.investimentos["Renda fixa"] === 150, JSON.stringify(p.investimentos));
const rf = p.investimentosDetalhe.filter((d) => d.classe === "Renda fixa");
confere("detalhe: cada aplicação da renda fixa com o banco, sem a removida e sem a zerada", rf.length === 2 && rf[0].saldo === 100 && rf[0].banco && rf[1].saldo === 50 && !rf.some((d) => d.saldo === 999 || d.saldo === 0), JSON.stringify(rf));
confere("detalhe: a soma das aplicações bate com o total da classe", Math.round(rf.reduce((s, d) => s + d.saldo, 0) * 100) / 100 === p.investimentos["Renda fixa"]);
confere("detalhe: aplicação zerada só conta na contagem da classe", p.investimentosZerados["Renda fixa"] === 1, JSON.stringify(p.investimentosZerados));
confere("detalhe: contas com o saldo de cada uma (somam o total de Conta)", Math.round(p.investimentosDetalhe.filter((d) => d.classe === "Conta").reduce((s, d) => s + d.saldo, 0) * 100) / 100 === p.investimentos.Conta);
confere("status dos bancos no pacote", p.itens.length === 2 && p.itens.find((i) => i.banco === "Nubank").consentExpiresAt);
confere("versao estavel sem mudanca", montarPacote(db, { hoje }).versao === p.versao);
tx({ id: "t9", conta_id: "c-conta", dia: "2026-10-01", valor: -5, descricao: "Cafe", categoria: "Eating out" });
confere("versao muda com dado novo", montarPacote(db, { hoje }).versao !== p.versao);
const p3 = montarPacote(db, { hoje });
db.prepare("UPDATE itens SET lido_em = 'outro'").run();
confere("so o status lido de novo nao muda a versao", montarPacote(db, { hoje }).versao === p3.versao);

// Nubank: compra em loja (hora da autorização) é lançada no dia seguinte; cobrança do próprio Nubank, no mesmo dia
tx({ id: "z1", conta_id: "c-cartao", dia: "2026-10-01", data: "2026-10-01T15:00:00.001Z", valor: 20, descricao: "Loja Com Hora", categoria: "Shopping", status: "PENDING", tipo_operacao: "PAGAMENTO" });
tx({ id: "z2", conta_id: "c-cartao", dia: "2026-10-02", data: "2026-10-02T20:00:00.001Z", valor: 5, descricao: "Taxa de emissão de NuTag", categoria: "Shopping", status: "PENDING", tipo_operacao: "PAGAMENTO" });
tx({ id: "z4", conta_id: "c-cartao", dia: "2026-10-03", data: "2026-10-03T21:04:15.401Z", valor: 7, descricao: "EBW*Streaming", categoria: "Music streaming", status: "PENDING", tipo_operacao: "PAGAMENTO" });
tx({ id: "z3", conta_id: "c-cartao", dia: "2026-10-20", data: "2026-10-20T15:00:00.001Z", valor: 50, descricao: "Compra Vespera Fechamento", categoria: "Shopping", status: "PENDING", tipo_operacao: "PAGAMENTO" });
const hojeDepois = new Date("2026-10-25T15:00:00Z");
const p4 = montarPacote(db, { hoje: hojeDepois });
const Z = Object.fromEntries(p4.transacoes.map((t) => [t.id.replace("pluggy-", ""), t]));
const fm4 = Object.fromEntries(p4.cartoes[0].faturas.map((f) => [f.month, f]));
confere("compra em loja: o app mostra o dia da compra e guarda o do lançamento (dia seguinte)", Z.z1 && Z.z1.date === "2026-10-01" && Z.z1.dataLancamento === "2026-10-02" && !Z.z1.dataCompra, JSON.stringify(Z.z1));
confere("cobrança do próprio Nubank: mesmo dia, sem lançamento à parte", Z.z2 && Z.z2.date === "2026-10-02" && !Z.z2.dataLancamento && !Z.z2.dataCompra);
confere("cobrança via NuPay (milissegundos reais): mesmo dia", Z.z4 && Z.z4.date === "2026-10-03" && !Z.z4.dataLancamento && !Z.z4.dataCompra, JSON.stringify(Z.z4));
confere("data à meia-noite (já é a de lançamento) não muda", T_.k1.date === "2026-09-25" && !T_.k1.dataLancamento && !T_.k1.dataCompra);
confere("parcela leva a data da compra original (data_compra da Pluggy)", T_.k3.dataCompra === "2026-07-15" && T_.k8.dataCompra === "2026-05-10", JSON.stringify([T_.k3.dataCompra, T_.k8.dataCompra]));
confere("1ª parcela lançada no dia da compra: sem data de compra à parte", !T_.f1x.dataCompra, T_.f1x.dataCompra);
confere("comprou na véspera do fechamento: mostra o dia da compra e vai para a fatura seguinte", Z.z3 && Z.z3.date === "2026-10-20" && Z.z3.dataLancamento === "2026-10-21" && Z.z3.fatura === "2026-11", JSON.stringify(Z.z3));
confere("fatura aberta soma as compras pela data de lançamento", fm4["2026-10"].compras === 240.33, String(fm4["2026-10"].compras));
// parcela 2 em diante não é compra: fica no dia em que é lançada, com a data da compra original
tx({ id: "z5", conta_id: "c-cartao", dia: "2026-10-05", data: "2026-10-05T15:00:00.001Z", valor: 30, descricao: "Loja Parcelada 2/3", categoria: "Shopping", parcela: 2, parcelas: 3, data_compra: "2026-09-05", status: "PENDING", tipo_operacao: "PAGAMENTO" });
const z5 = montarPacote(db, { hoje: hojeDepois }).transacoes.find((t) => t.id === "pluggy-z5");
confere("parcela 2/3 com hora: dia do lançamento, compra original guardada", z5 && z5.date === "2026-10-06" && z5.dataCompra === "2026-09-05" && !z5.dataLancamento, JSON.stringify(z5));

db.close();
fs.rmSync(T, { recursive: true, force: true });
console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTODOS OS TESTES PASSARAM");
process.exitCode = falhas ? 1 : 0;
