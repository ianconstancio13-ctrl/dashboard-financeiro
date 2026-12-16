// Escopo da troca de categoria (categorias.js) e classificação de cada lançamento (classificacao.js):
// trocar uma compra não mexe em outra da mesma loja, sugestão só vale confirmada, confiança é por regras
// e a taxa de acerto vem só do que foi revisado. Dados sintéticos. Rodar: node server/test/rodar.mjs
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

let falhas = 0;
const confere = (n, c, d = "") => { console.log(`${c ? "PASSOU" : "FALHOU"}  ${n}${!c && d ? "  -> " + d : ""}`); if (!c) falhas++; };

const JS = fileURLToPath(new URL("../../assets/js/", import.meta.url));
global.window = global;
global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
for (const f of ["data.js", "categorias.js", "finance.js", "classificacao.js"]) vm.runInThisContext(fs.readFileSync(path.join(JS, f), "utf8"), { filename: f });
const App = global.App;
App.UI = { el() {} }; App.C = {}; // import.js só usa na tela
vm.runInThisContext(fs.readFileSync(path.join(JS, "import.js"), "utf8"), { filename: "import.js" });
App.store._pushNow = async () => {};
App.store._schedulePush = () => {};
const Cat = App.Cat, Cl = App.Classif;

const s = App.store.reset();
s.installments = [];
const ML = "Mercadolivre*Loja";
const tx = (id, date, title, amount, extra) => Object.assign({ id, date, title, amount, card: "Cartão", category: "Compras", source: "pluggy" }, extra);
// duas compras parceladas no mesmo dia e na mesma loja (10x e 2x) e uma à vista
const compras = () => [
  tx("a1", "2026-01-31", ML + " 1/10", 50.07, { parcela: "1/10" }),
  tx("a2", "2026-02-21", ML + " 2/10", 50, { parcela: "2/10", dataCompra: "2026-01-31" }),
  tx("a3", "2026-03-21", "MERCADOLIVRE*LOJA 3/10", 50, { parcela: "3/10", dataCompra: "2026-01-31" }),
  tx("b1", "2026-01-31", ML + " 1/2", 120, { parcela: "1/2" }),
  tx("b2", "2026-02-21", ML + " 2/2", 120, { parcela: "2/2", dataCompra: "2026-01-31" }),
  tx("c1", "2026-04-01", ML, 300),
];
const cat = (id) => s.transactions.find((t) => t.id === id).category;
const pega = (id) => s.transactions.find((t) => t.id === id);
const limpa = () => { s.transactions = compras(); s.categoryRules = { porId: {}, porNome: {} }; s.categoryReviews = {}; s.installments = []; Cl.limpar(); };

// identidade da compra
limpa();
const g = Cat.parcelasDaCompra(pega("a2"));
confere("mesma compra: as parcelas juntas, mesmo com centavos a mais na 1ª e descrição em outra caixa", g && g.itens.map((x) => x.id).join() === "a1,a2,a3", g && g.itens.map((x) => x.id).join());
confere("mesma loja, mesmo dia, outro nº de parcelas: é outra compra", Cat.parcelasDaCompra(pega("b1")).itens.map((x) => x.id).join() === "b1,b2");
confere("compra à vista não tem parcelas", Cat.parcelasDaCompra(pega("c1")) === null);
confere("descrição agrupa por compra: 3 compras, 6 lançamentos", Cat.grupos(Cat.chave(ML)).length === 3);

// critério 1: só este lançamento
Cat.aplicar(pega("a2"), "Eletrônicos", { escopo: "este" });
confere("trocar só um lançamento: as parcelas da mesma compra e as outras compras não mudam", cat("a2") === "Eletrônicos" && cat("a1") === "Compras" && cat("b1") === "Compras" && cat("c1") === "Compras");
// critério 2: parcelas da mesma compra
limpa();
const alteradas = Cat.aplicar(pega("a2"), "Eletrônicos", { escopo: "compra" });
confere("todas as parcelas da compra mudam; a outra compra e a à vista, não", alteradas.length === 3 && cat("a1") === "Eletrônicos" && cat("a3") === "Eletrônicos" && cat("b1") === "Compras" && cat("b2") === "Compras" && cat("c1") === "Compras", s.transactions.map((t) => t.category).join());
confere("nenhuma regra por descrição foi criada", Object.keys(s.categoryRules.porNome).length === 0 && !s.categoryRules.futuras);
s.transactions.push(tx("a4", "2026-04-21", ML + " 4/10", 50, { parcela: "4/10", dataCompra: "2026-01-31" }), tx("d1", "2026-04-21", ML + " 1/10", 50.07, { parcela: "1/10" }));
Cat.aplicarRegras(s.transactions);
confere("a parcela que entra depois segue a compra; outra compra de 10x na loja, não", cat("a4") === "Eletrônicos" && cat("d1") === "Compras");
// o Open Finance troca todos os lançamentos a cada atualização
s.transactions = compras();
Cat.aplicarRegras(s.transactions, (t) => t.source === "pluggy");
confere("depois de atualizar pelo Open Finance a escolha continua", cat("a2") === "Eletrônicos" && cat("b2") === "Compras" && pega("a2").catAuto === "Compras");

// compras idênticas: não dá para separar
limpa();
s.transactions.push(tx("e1", "2026-05-05", "Loja Igual 1/2", 40, { parcela: "1/2" }), tx("e2", "2026-05-05", "Loja Igual 1/2", 40, { parcela: "1/2" }));
const amb = Cat.parcelasDaCompra(pega("e1"));
confere("duas compras idênticas: marcada como ambígua", amb && amb.ambigua);
const soUma = Cat.aplicar(pega("e1"), "Lazer", { escopo: "compra" });
confere("ambígua: aplica só ao lançamento escolhido", soUma.length === 1 && cat("e1") === "Lazer" && cat("e2") === "Compras");

// mesma descrição, com o que ficou marcado na prévia
limpa();
const b = Cat.aplicar(pega("a1"), "Eletrônicos", { escopo: "descricao", ids: ["b1", "b2"] });
confere("mesma descrição: só o marcado na prévia e o próprio lançamento", b.length === 5 && cat("a3") === "Eletrônicos" && cat("b2") === "Eletrônicos" && cat("c1") === "Compras", s.transactions.map((t) => t.category).join());
confere("uma revisão por compra", Object.keys(s.categoryReviews).length === 2, Object.keys(s.categoryReviews).join());

// compras futuras: só as novas; o que estava fora da prévia não muda
limpa();
Cat.aplicar(pega("c1"), "Lazer", { escopo: "este", futuras: true });
s.transactions.push(tx("n1", "2099-01-01", ML, 10), tx("n2", "2099-01-02", ML + " 1/2", 10, { parcela: "1/2" }));
Cat.aplicarRegras(s.transactions);
confere("regra de compras futuras pega as novas e não as antigas fora da prévia", cat("n1") === "Lazer" && cat("n2") === "Lazer" && cat("a1") === "Compras" && cat("b2") === "Compras", s.transactions.map((t) => t.category).join());
s.transactions.push(tx("n3", "2099-02-01", ML + " 2/5", 10, { parcela: "2/5", dataCompra: "2020-01-01" }));
Cat.aplicarRegras(s.transactions);
confere("parcela nova de compra antiga não é compra futura", cat("n3") === "Compras");

// prioridade e regras antigas (Mercado Livre inteiro numa regra só)
limpa();
s.categoryRules.porNome[Cat.chave(ML)] = "Eletrônicos";
Cat.aplicarRegras(s.transactions, (t) => t.source === "pluggy");
confere("regra antiga continua valendo (dados preservados)", s.transactions.every((t) => t.category === "Eletrônicos") && pega("a1").catAuto === "Compras");
Cat.aplicar(pega("c1"), "Lazer", { escopo: "este" });
Cat.aplicar(pega("b1"), "Roupas", { escopo: "compra" });
confere("com regra antiga: trocar uma compra não mexe nas outras", cat("c1") === "Lazer" && cat("b2") === "Roupas" && cat("a1") === "Eletrônicos");
Cat.aplicarRegras(s.transactions);
confere("lançamento e compra vencem a regra por descrição", cat("c1") === "Lazer" && cat("b1") === "Roupas" && cat("a3") === "Eletrônicos");
const rem = Cat.removerRegraDescricao(Cat.chave(ML));
confere("remover a regra: voltam para a categoria automática; os confirmados ficam", rem.voltaram === 3 && cat("a1") === "Compras" && cat("c1") === "Lazer" && cat("b2") === "Roupas", JSON.stringify(rem));
limpa();
Cat.aplicarRegras(s.transactions);
confere("sem regras, nenhuma categoria muda", s.transactions.every((t) => t.category === "Compras" && t.catAuto === undefined));

// parcelamento acompanha a compra
limpa();
s.installments = [{ id: "pa", name: ML, total: 10, value: 50, firstMonth: "2026-02", category: "Compras", card: "Cartão" }, { id: "pb", name: ML, total: 2, value: 120, firstMonth: "2026-02", category: "Compras", card: "Cartão" }];
Cat.aplicar(pega("a2"), "Eletrônicos", { escopo: "compra" });
confere("plano da compra muda; o da outra compra, não", s.installments[0].category === "Eletrônicos" && s.installments[1].category === "Compras");
s.installments = [{ id: "pa2", name: ML, total: 10, value: 50, firstMonth: "2026-02", category: "Compras", card: "Cartão" }];
Cat.aplicarRegrasPlanos(s.installments);
confere("plano refeito pela atualização mantém a escolha", s.installments[0].category === "Eletrônicos");

// status e sugestões de hospedagem
limpa();
const V = (id, title, banco, extra) => tx(id, "2026-05-20", title, 200, Object.assign({ category: "Viagens", categoriaBanco: banco }, extra));
s.transactions = [V("v1", "Airbnb * Abc1", "Accomodation"), V("v2", "Pousada Sol", "Accomodation"), V("v3", "HOTEL AZUL LTDA", "Accomodation"), V("v4", "Qwrt", "Accomodation"), V("v5", "Sao Paulo", "Accomodation"), V("v6", "Companhia Aerea", "Airport and airlines")];
confere("automática aparece como sugestão, não como confirmada", !Cl.status(pega("v1")).confirmada);
confere("Airbnb fica em Viagens, sem sugestão", Cl.sugestao(pega("v1")) === null);
const sm = Cl.sugestao(pega("v2")), sa = Cl.sugestao(pega("v4"));
confere("pousada e hotel no nome: sugestão clara de Hospedagem", sm && sm.categoria === "Hospedagem" && sm.clara && Cl.sugestao(pega("v3")).clara);
confere("nome ambíguo: sugestão não clara, a confirmar", sa && sa.categoria === "Hospedagem" && !sa.clara && sa.nivel === "baixa");
confere("categoria do banco que não é hospedagem: sem sugestão", Cl.sugestao(pega("v6")) === null);
confere("sugestão não muda o lançamento sozinha", s.transactions.every((t) => t.category === "Viagens"));
confere("lista de sugestões para revisar", Cl.sugestoes().length === 4, Cl.sugestoes().length);
Cat.aplicar(pega("v2"), "Hospedagem", { escopo: "este" });
Cat.aplicar(pega("v5"), "Viagens", { escopo: "este" }); // "manter como está"
confere("depois de confirmar: fica confirmada e sai das sugestões", cat("v2") === "Hospedagem" && Cl.status(pega("v2")).confirmada && Cl.sugestao(pega("v2")) === null && Cl.status(pega("v5")).confirmada && Cl.sugestao(pega("v5")) === null && Cl.sugestoes().length === 2);
s.transactions.forEach((t) => { if (t.id === "v2") { t.category = "Viagens"; delete t.catAuto; } });
Cat.aplicarRegras(s.transactions, (t) => t.source === "pluggy");
confere("categoria definida à mão não é substituída pela automática", cat("v2") === "Hospedagem");
confere("Hospedagem existe e Viagens continua", Cat.nomes().includes("Hospedagem") && Cat.nomes().includes("Viagens") && Cat.info("Hospedagem").icone === "🏨");

// confiança estimada: nível por regras, com os fatores, nunca percentual
limpa();
s.transactions = [
  tx("f1", "2026-05-01", "Restaurante Bom Prato", 30, { category: "Alimentação", categoriaBanco: "Eating out" }),
  tx("f2", "2026-05-01", ML, 30, { category: "Compras", categoriaBanco: "Online shopping" }),
  tx("f3", "2026-05-01", "Xyzw", 30, { category: "Serviços", categoriaBanco: "Dentist" }),
  tx("f4", "2026-05-01", "Sem Pista Nenhuma", 30, { category: "Outros" }),
  tx("f5", "2026-05-01", "Centauro Loja", 30, { category: "Roupas", categoriaBanco: "Sports goods" }),
  V("f6", "Xpto", "Accomodation"),
  tx("f7", "2026-05-01", "Compra debito Sao Paulo 4", 30, { category: "Compras", categoriaBanco: "Shopping" }),
];
const nivel = (id) => Cl.confianca(pega(id)).nivel;
confere("banco com categoria específica: alta", nivel("f1") === "alta", nivel("f1"));
confere("marketplace com categoria ampla: baixa", nivel("f2") === "baixa", nivel("f2"));
confere("descrição curta: cai um nível", nivel("f3") === "media", nivel("f3"));
confere("sem nenhuma indicação: baixa", nivel("f4") === "baixa");
confere("nome ambíguo com sugestão de hospedagem: baixa", nivel("f6") === "baixa", nivel("f6"));
confere("descrição genérica com categoria ampla: baixa", nivel("f7") === "baixa", nivel("f7"));
const conf = Cl.confianca(pega("f2"));
confere("mostra os fatores e nunca um percentual", conf.fatores.length >= 2 && /Marketplace/.test(conf.fatores.map((x) => x.texto).join()) && !/%/.test(JSON.stringify(s.transactions.map((t) => Cl.confianca(t)))));
Cat.aplicar(pega("f1"), "Alimentação", { escopo: "este" });
confere("confirmada não tem nível de confiança", Cl.confianca(pega("f1")).nivel === null && Cl.status(pega("f1")).rotulo === "Confirmada por você");
s.transactions.push(tx("f8", "2026-06-01", "Padaria Boa Vista", 10, { category: "Compras", categoriaBanco: "Groceries" }), tx("f9", "2026-06-02", "Padaria Boa Vista", 11, { category: "Compras", categoriaBanco: "Groceries" }));
Cat.aplicar(pega("f8"), "Alimentação", { escopo: "este" });
Cl.limpar();
const f9 = Cl.confianca(pega("f9"));
confere("você escolheu outra categoria nesta descrição: a confiança cai e o fator aparece", f9.nivel === "baixa" && /Você escolheu Alimentação/.test(f9.fatores.map((x) => x.texto).join()), JSON.stringify(f9));

// taxa de acerto observada: só o revisado, com quantidade e período
limpa();
s.transactions = [];
for (let i = 1; i <= 12; i++) s.transactions.push(tx("r" + i, "2026-0" + (i % 9 + 1) + "-10", "Loja " + "abcdefghijkl"[i - 1].repeat(6), 10, { category: "Viagens" }));
const vazio = Cl.confiabilidade("Viagens");
confere("sem revisões: não há taxa", vazio.revisados === 0 && vazio.taxa === null && /Ainda não há histórico/.test(Cl.textoHistorico(vazio)));
for (let i = 1; i <= 4; i++) Cat.aplicar(pega("r" + i), "Viagens", { escopo: "este" });
const pouco = Cl.confiabilidade("Viagens");
confere("poucas revisões: avisa que não há histórico suficiente e não mostra percentual", pouco.revisados === 4 && !pouco.suficiente && pouco.taxa === null && /histórico suficiente: 4 revisado/.test(Cl.textoHistorico(pouco)) && !/%/.test(Cl.textoHistorico(pouco)), Cl.textoHistorico(pouco));
for (let i = 5; i <= 8; i++) Cat.aplicar(pega("r" + i), "Viagens", { escopo: "este" });
Cat.aplicar(pega("r9"), "Hospedagem", { escopo: "este" });
Cat.aplicar(pega("r10"), "Hospedagem", { escopo: "este" });
const obs = Cl.confiabilidade("Viagens");
confere("taxa = certos entre os revisados, com quantidade e período", obs.revisados === 10 && obs.certos === 8 && obs.taxa === 0.8 && /8 de 10 revisados estavam certos \(80%\), lançamentos de jan\/26 a set\/26/.test(Cl.textoHistorico(obs)), Cl.textoHistorico(obs));
confere("correção conta contra a categoria sugerida, não a favor da escolhida", Cl.confiabilidade("Hospedagem").revisados === 0);
Cat.aplicar(pega("r9"), "Viagens", { escopo: "este" });
confere("rever o mesmo lançamento substitui a revisão anterior", Cl.confiabilidade("Viagens").certos === 9 && Cl.confiabilidade("Viagens").revisados === 10);
const linha = Cl.confiabilidades().find((c) => c.categoria === "Viagens");
confere("resumo por categoria: lançamentos, confirmados e sugestões", linha.lancamentos === 11 && linha.confirmados === 9 && linha.sugestoes === 2, JSON.stringify(linha));

// revisão manual (state.categoryAudit): só sugere; cada decisão tira o lançamento da lista
limpa();
s.transactions = [
  tx("q1", "2026-05-01", "Posto Bom", 100, { category: "Compras", categoriaBanco: "Shopping" }),
  tx("q2", "2026-05-02", "Debito Posto Bom", 50, { category: "Compras", categoriaBanco: "Shopping" }),
  tx("q3", "2026-05-03", "Cartao Cafe", 30, { category: "Transferências", categoriaBanco: "Transfers" }),
  tx("q4", "2026-05-03", "Loja Xis 1/3", 60, { parcela: "1/3" }),
  tx("q5", "2026-06-03", "Loja Xis 2/3", 60, { parcela: "2/3", dataCompra: "2026-05-03" }),
  tx("q6", "2026-05-04", "Pessoa Tal", 900, { category: "Educação", categoriaBanco: "School" }),
  tx("q7", "2026-05-05", "Assinatura Boa", 20, { category: "Eletrônicos", categoriaBanco: "Digital services" }),
  tx("q8", "2026-05-06", "Mercado Certo", 40, { category: "Alimentação", categoriaBanco: "Groceries" }),
  tx("q9", "2026-05-07", "Salario Empresa", -5000, { category: "Transferências", categoriaBanco: "Transfers" }),
];
Cat.aplicar(pega("q7"), "Eletrônicos", { escopo: "este" }); // ele já confirmou esta
s.categoryAudit = {
  em: "2026-11-03", descricoes: 9, lancamentos: 9, grupos: [
    { titulo: "Posto", para: "Transporte", nivel: "alta", motivo: "É posto.", futuras: true, ids: ["q1", "q2"] },
    { titulo: "Café no cartão", para: "Alimentação", nivel: "alta", motivo: "É compra, estava fora dos gastos.", futuras: true, ids: ["q3"] },
    { titulo: "Loja Xis", para: "Eletrônicos", nivel: "media", motivo: "Parece eletrônico.", ids: ["q4", "q5"] },
    { titulo: "Pessoa Tal", para: null, nivel: "baixa", motivo: "Só você sabe.", ids: ["q6"] },
    { titulo: "Assinatura Boa", para: "Assinaturas", nivel: "media", motivo: "Parece assinatura.", ids: ["q7"] },
    { titulo: "Já está certo", para: "Alimentação", nivel: "alta", motivo: "x", ids: ["q8"] },
    { titulo: "Salário", para: "Receitas", nivel: "alta", motivo: "É salário.", ids: ["q9"] },
  ],
};
Cl.limpar();
const antesCat = s.transactions.map((t) => t.category).join();
confere("a revisão só sugere: nenhuma categoria muda sozinha", s.transactions.map((t) => t.category).join() === antesCat && !pega("q1").catAuto);
Cat.aplicarRegras(s.transactions, (t) => t.source === "pluggy");
confere("nem depois de atualizar pelo Open Finance", s.transactions.map((t) => t.category).join() === antesCat);
const sq1 = Cl.sugestao(pega("q1"));
confere("sugestão da revisão: destino, certeza e motivo; alta vem marcada", sq1.categoria === "Transporte" && sq1.clara && sq1.nivel === "alta" && sq1.motivo === "É posto.");
confere("provável não vem marcada", Cl.sugestao(pega("q4")).clara === false);
confere("lançamento fora dos gastos também pode ser sugerido", Cl.sugestao(pega("q3")).categoria === "Alimentação" && Cl.sugestao(pega("q9")).categoria === "Receitas");
confere("sem destino: só ele sabe, a sugestão não aponta categoria", Cl.sugestao(pega("q6")).categoria === null);
confere("já está na categoria sugerida: nada a sugerir", Cl.sugestao(pega("q8")) === null);
confere("confirmada por ele pode ser questionada, sem mudar nada", Cl.sugestao(pega("q7")).categoria === "Assinaturas" && Cl.status(pega("q7")).confirmada && cat("q7") === "Eletrônicos");
const cq1 = Cl.confianca(pega("q1"));
confere("categoria questionada na revisão: confiança baixa, com o motivo", cq1.nivel === "baixa" && /Revisão de 03\/11\/2026: É posto\./.test(cq1.fatores[0].texto));
const gs = Cl.gruposDeSugestao();
confere("uma linha por grupo da revisão, as mais certas primeiro", gs.length === 6 && gs[0].nivel === "alta" && gs[gs.length - 1].nivel === "baixa" && gs.find((g) => g.titulo === "Posto").itens.length === 2, gs.map((g) => g.titulo).join());
const linhaDe = (titulo) => Cl.gruposDeSugestao().find((g) => g.titulo === titulo);
const nPosto = Cl.decidir(linhaDe("Posto"), "Transporte");
confere("decidir uma linha: muda só os lançamentos dela, mesmo com descrições diferentes", nPosto === 2 && cat("q1") === "Transporte" && cat("q2") === "Transporte" && cat("q3") === "Transferências" && cat("q4") === "Compras");
confere("decidido: fica confirmado e sai da lista", Cl.status(pega("q1")).confirmada && Cl.sugestao(pega("q1")) === null && !linhaDe("Posto") && !s.categoryAudit.grupos.some((g) => g.titulo === "Posto"));
confere("a escolha fica registrada, mas fora da taxa de acerto: a lista só tem o que parecia errado", s.categoryReviews.q1.sugerida === "Compras" && s.categoryReviews.q1.escolhida === "Transporte" && s.categoryReviews.q1.origem === "lista" && Cl.confiabilidade("Compras").revisados === 0);
confere("efeito nos gastos: tira ao ir para o que não é gasto, soma ao voltar, e nada entre categorias de gasto", Cl.efeitoNosGastos([pega("q2")], "Transferências") === 0 - 50 && Cl.efeitoNosGastos([pega("q3")], "Alimentação") === 30 && Cl.efeitoNosGastos([pega("q2")], "Lazer") === 0 && Cl.efeitoNosGastos([pega("q9")], "Receitas") === 0 && Cl.efeitoNosGastos([pega("q2")], null) === 0);
confere("a regra de compras novas vem junto, para cada descrição", s.categoryRules.futuras[Cat.chave("Posto Bom")].categoria === "Transporte" && s.categoryRules.futuras[Cat.chave("Debito Posto Bom")].categoria === "Transporte");
s.transactions.push(tx("q10", "2099-01-01", "Posto Bom", 70, { category: "Compras" }));
Cat.aplicarRegras(s.transactions);
confere("compra nova da mesma descrição segue a decisão", cat("q10") === "Transporte");
Cl.decidir(linhaDe("Café no cartão"), "Lazer");
confere("trocou o destino: vale o escolhido, sem regra para compras novas", cat("q3") === "Lazer" && !s.categoryRules.futuras[Cat.chave("Cartao Cafe")]);
Cl.decidir(linhaDe("Loja Xis"), "Eletrônicos");
s.transactions.push(tx("q11", "2026-07-03", "Loja Xis 3/3", 60, { parcela: "3/3", dataCompra: "2026-05-03" }));
Cat.aplicarRegras(s.transactions);
confere("compra parcelada: as parcelas juntas, inclusive a que ainda vai entrar", cat("q4") === "Eletrônicos" && cat("q5") === "Eletrônicos" && cat("q11") === "Eletrônicos");
Cl.decidir(linhaDe("Pessoa Tal"), null);
confere("manter como está: confirma a categoria atual e sai da lista", cat("q6") === "Educação" && Cl.status(pega("q6")).confirmada && !linhaDe("Pessoa Tal"));
Cat.aplicar(pega("q9"), "Receitas", { escopo: "este" });
confere("decidir no detalhe do lançamento também tira da lista", !linhaDe("Salário") && Cl.sugestao(pega("q9")) === null);
Cl.decidir(linhaDe("Assinatura Boa"), "Assinaturas");
confere("categoria confirmada só muda se ele aceitar", cat("q7") === "Assinaturas" && s.categoryRules.porId.q7 === "Assinaturas");
confere("lista vazia depois de tudo decidido", Cl.gruposDeSugestao().length === 0, JSON.stringify(s.categoryAudit.grupos.map((g) => g.titulo)));

// grau de cada categoria: a bolinha
limpa();
const montar = (categoria, n, nivelBaixo) => { for (let i = 0; i < n; i++) s.transactions.push(tx(categoria + i, "2026-05-0" + (i % 9 + 1), (nivelBaixo ? "Xy" : "Restaurante Numero ") + " " + "abcdefghijklmnopqrst"[i], 10, { category: categoria, categoriaBanco: nivelBaixo ? undefined : "Eating out" })); };
s.transactions = [];
montar("Alimentação", 12);
Cl.limpar();
const gVerde = Cl.categoria("Alimentação");
confere("quase tudo com confiança alta: verde, estimada, com as contagens", gVerde.nivel === "alta" && gVerde.base === "estimada" && /12 de 12 lançamentos confirmados ou com confiança alta/.test(gVerde.texto), JSON.stringify(gVerde));
confere("estimativa não mostra percentual", !/%/.test(gVerde.texto));
s.transactions = [];
montar("Outros", 5);
Cl.limpar();
confere("categoria sem indicação: vermelha", Cl.categoria("Outros").nivel === "baixa" && /5 com confiança baixa/.test(Cl.categoria("Outros").texto));
s.transactions = [];
for (let i = 0; i < 6; i++) s.transactions.push(tx("m" + i, "2026-05-01", "Nome Loja Comprida " + "abcdef"[i], 10, { category: "Compras", categoriaBanco: "Shopping" }));
Cl.limpar();
confere("categoria do banco ampla: amarela", Cl.categoria("Compras").nivel === "media", JSON.stringify(Cl.categoria("Compras")));
confere("categoria sem lançamentos: sem grau", Cl.categoria("Lazer") === null);
limpa();
s.transactions = [];
montar("Saúde", 8);
["Saúde0", "Saúde1", "Saúde2"].forEach((id) => { Cat.aplicar(pega(id), "Compras", { escopo: "este" }); });
Cl.limpar();
const gCorrigida = Cl.categoria("Saúde");
confere("ele corrigiu a maior parte do que revisou: não fica verde e o texto diz por quê", gCorrigida.lancamentos === 5 && gCorrigida.revisados === 3 && gCorrigida.certos === 0 && gCorrigida.nivel === "media" && /você corrigiu 3 de 3 que revisou/.test(gCorrigida.texto), JSON.stringify(gCorrigida));
limpa();
s.transactions = [];
montar("Lazer", 12);
for (let i = 0; i < 10; i++) Cat.aplicar(pega("Lazer" + i), "Lazer", { escopo: "este" });
Cl.limpar();
const gObs = Cl.categoria("Lazer");
confere("com revisões suficientes vale a taxa observada", gObs.base === "observada" && gObs.nivel === "alta" && /10 de 10 revisados estavam certos \(100%\)/.test(gObs.texto), JSON.stringify(gObs));
["Lazer0", "Lazer1", "Lazer2"].forEach((id) => { s.categoryReviews[id].escolhida = "Compras"; });
Cl.limpar();
confere("taxa observada entre 70% e 89%: amarela", Cl.categoria("Lazer").nivel === "media" && Cl.categoria("Lazer").taxa === 0.7);
["Lazer3"].forEach((id) => { s.categoryReviews[id].escolhida = "Compras"; });
Cl.limpar();
confere("taxa observada abaixo de 70%: vermelha", Cl.categoria("Lazer").nivel === "baixa");
confere("as mais fracas primeiro", Cl.confiabilidades()[0].categoria === "Lazer");
const conferidaLinha = pega("Lazer0");
confere("bolinha do lançamento: confirmada conta como alta", Cl.nivelDe(conferidaLinha) === "alta" && Cl.nivelDe(tx("z", "2026-01-01", "Xy", 1, { category: "Outros" })) === "baixa");

// estado antigo: sem porCompra, futuras nem revisões
const antigo = JSON.parse(JSON.stringify(App.store.state));
antigo.categoryRules = { porId: { x1: "Lazer" }, porNome: {} };
delete antigo.categoryReviews;
antigo.transactions = [tx("x1", "2026-01-01", "Cinema", 20, { category: "Lazer" }), tx("x2", "2026-01-01", "Mercado do Bairro", 20, { category: "Alimentação" })];
const migrado = App.store.importData(antigo);
confere("estado antigo carrega igual e o que tinha regra aparece confirmado", migrado.transactions[0].category === "Lazer" && Cl.status(migrado.transactions[0]).confirmada && !Cl.status(migrado.transactions[1]).confirmada && Cl.confiabilidade("Lazer").revisados === 0);
Cat.aplicar(migrado.transactions[1], "Compras", { escopo: "compra" });
confere("escopo de compra num lançamento à vista: só ele", migrado.transactions[1].category === "Compras" && migrado.categoryRules.porId.x2 === "Compras");
const roupa = tx("y1", "2026-01-01", "Zara Loja 1/2", 20, { parcela: "1/2", category: "Compras" });
const st = { categoryRules: { porId: {}, porNome: {}, porCompra: [Object.assign(Cat.compraDe(roupa), { categoria: "Compras" })] }, transactions: [roupa], installments: [] };
confere("escolha por compra também protege da recategorização de Roupas", App.Import.recategorizarRoupas(st) === 0 && roupa.category === "Compras");

console.log(falhas ? `\n${falhas} falha(s)` : "\nok");
process.exitCode = falhas ? 1 : 0;
