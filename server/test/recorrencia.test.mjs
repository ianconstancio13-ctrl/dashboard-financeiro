// Categoria x recorrência: a categoria diz o tipo do gasto (IA e ferramentas digitais, Entretenimento digital,
// Marketing e publicidade...); a recorrência diz se ele se repete, só com indício de cobrança periódica. A escolha
// dele vale só para o lançamento, ou para os próximos se marcar; o que ele já tinha escolhido não muda sozinho
// (vira sugestão na lista de revisão). Dados sintéticos. Rodar: node server/test/rodar.mjs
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
App.UI = { el() {}, money: (v) => "R$ " + Number(v).toFixed(2), toast() {}, clear: (x) => x, cssVar: () => "" };
App.C = {};
vm.runInThisContext(fs.readFileSync(path.join(JS, "import.js"), "utf8"), { filename: "import.js" });
vm.runInThisContext(fs.readFileSync(path.join(JS, "pages/extrato.js"), "utf8"), { filename: "extrato.js" });
App.store._pushNow = async () => {};
App.store._schedulePush = () => {};
App.store.reset();
const U = App.util, F = App.Finance, R = App.Recorrencia, I = App.Import, Cat = App.Cat;
const st = () => App.store.state;

/* ---------- categorias novas e o tipo pelo nome ---------- */
const novas = ["IA e ferramentas digitais", "Entretenimento digital", "Marketing e publicidade"];
confere("as três categorias novas existem, com ícone próprio", novas.every((c) => Cat.nomes().includes(c) && Cat.info(c).icone !== Cat.info("Outros").icone));
confere("anúncio no LinkedIn: Marketing e publicidade (servidor antigo mandava Assinaturas)", I.refinar("Assinaturas", "LINKEDIN *PROMO TESTE", "Digital services") === "Marketing e publicidade");
confere("anúncio no LinkedIn com o servidor novo (Serviços): Marketing e publicidade", I.refinar("Serviços", "LINKEDIN *PROMO TESTE", "Digital services") === "Marketing e publicidade");
confere("créditos da Anthropic (o banco diz Electronics): IA e ferramentas digitais", I.refinar("Eletrônicos", "ANTHROPIC TESTE", "Electronics") === "IA e ferramentas digitais");
confere("plano do Claude pela loja do Google (o banco diz Internet): IA e ferramentas digitais", I.refinar("Contas", "GOOGLE CLAUDE TESTE", "Internet") === "IA e ferramentas digitais");
confere("Pix para a loja de jogos (o banco diz transferência): Entretenimento digital", I.refinar("Transferências", "Transferência enviada pelo Pix|STEAM JOGOS TESTE", "Transfers") === "Entretenimento digital");
confere("streaming continua em Assinaturas", I.refinar("Assinaturas", "SPOTIFY TESTE", "Music streaming") === "Assinaturas");
confere("serviço digital sem tipo conhecido não vira assinatura: Serviços", I.refinar("Assinaturas", "LOJA DE APP XYZ", "Digital services") === "Serviços" && I.refinar("Serviços", "LOJA DE APP XYZ", "Digital services") === "Serviços");
confere("academia e Pix no crédito ficam como estão", I.refinar("Saúde", "ACADEMIA TESTE", "Gyms and fitness centers") === "Saúde" && I.refinar("Pix no crédito", "STEAM JOGOS TESTE", "Transfers") === "Pix no crédito");
confere("sem categoria do banco, pelo nome", I.categorize("LINKEDIN ADS") === "Marketing e publicidade" && I.categorize("NETFLIX TESTE") === "Assinaturas" && I.categorize("CHATGPT TESTE") === "IA e ferramentas digitais" && I.categorize("Pix enviado Fulana de Tal") === "Transferências");

/* ---------- dados: meses relativos a hoje ---------- */
const m0 = U.currentMonth();
const mes = (k) => U.addMonths(m0, k);
const iso = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const hoje = iso(new Date());
const daqui = (dias) => { const d = new Date(); d.setDate(d.getDate() + dias); return iso(d); };
const tx = (id, date, title, amount, extra) => Object.assign({ id, date, title, amount, card: "Cartão Teste", category: "Serviços", source: "pluggy" }, extra);
const dados = () => [
  // plano mensal: 4 meses seguidos, mesmo valor
  ...[-3, -2, -1, 0].map((k, i) => tx("pl" + i, mes(k) + "-01", "PLANO MENSAL TESTE", 45, { category: "IA e ferramentas digitais" })),
  // créditos comprados quando precisa: valores diferentes
  tx("cr1", mes(-2) + "-03", "CREDITOS TESTE", 20), tx("cr2", mes(-2) + "-19", "CREDITOS TESTE", 150), tx("cr3", mes(-1) + "-07", "CREDITOS TESTE", 45), tx("cr4", mes(0) + "-01", "CREDITOS TESTE", 90),
  // duas cobranças com um mês de intervalo e o mesmo valor
  tx("dm1", mes(-2) + "-10", "APP NOVO TESTE", 18), tx("dm2", mes(-1) + "-10", "APP NOVO TESTE", 18),
  // anual: duas cobranças com um ano de intervalo
  tx("an1", mes(-12) + "-01", "ANUIDADE APP TESTE", 99), tx("an2", mes(0) + "-01", "ANUIDADE APP TESTE", 99),
  // uma cobrança só, em Assinaturas: a categoria não torna recorrente
  tx("um1", mes(-1) + "-15", "ANUNCIO UNICO TESTE", 50, { category: "Assinaturas" }),
  // mesmo valor em meses soltos (padaria)
  tx("pd1", mes(-10) + "-05", "PADARIA TESTE", 15), tx("pd2", mes(-5) + "-05", "PADARIA TESTE", 15), tx("pd3", mes(-1) + "-05", "PADARIA TESTE", 15),
  // várias por mês
  ...[1, 3, 8, 12, 20, 25].map((d, i) => tx("vp" + i, mes(i < 3 ? -1 : 0) + "-" + String(Math.min(d, 28)).padStart(2, "0"), "CORRIDA TESTE", 20)),
  // parcela
  tx("pa1", mes(-1) + "-02", "LOJA TESTE 2/5", 100, { parcela: "2/5", dataCompra: mes(-2) + "-02" }),
  // transferência entre contas: fora da recorrência
  tx("te1", mes(-1) + "-02", "TRANSF CONTA PROPRIA", 300, { category: "Transferência entre contas" }),
];
const s0 = st();
s0.transactions = dados(); s0.installments = []; s0.categoryRules = { porId: {}, porNome: {} }; s0.recurrenceRules = undefined;
R.limpar(); App.Classif.limpar();
const pega = (id) => st().transactions.find((t) => t.id === id);
const rec = (id) => R.de(pega(id));

/* ---------- recorrência pelo indício de cobrança ---------- */
confere("plano cobrado todo mês com o mesmo valor: recorrente", rec("pl3").tipo === "recorrente" && /meses/.test(rec("pl3").motivo) && rec("pl3").origem === "auto", JSON.stringify(rec("pl3")));
confere("créditos com valores diferentes: avulsa", rec("cr4").tipo === "avulsa" && /valores mudam/.test(rec("cr4").motivo), rec("cr4").motivo);
confere("duas cobranças com um mês de intervalo e o mesmo valor: recorrente (indício)", rec("dm2").tipo === "recorrente" && /mensal/.test(rec("dm2").motivo));
confere("duas cobranças com um ano de intervalo: recorrente (anual)", rec("an2").tipo === "recorrente" && /anual/.test(rec("an2").motivo));
confere("uma cobrança só, mesmo em Assinaturas: avulsa (a categoria não é prova de que se repete)", rec("um1").tipo === "avulsa" && /uma cobrança/.test(rec("um1").motivo));
confere("mesmo valor em meses soltos: avulsa", rec("pd3").tipo === "avulsa" && /intervalo/.test(rec("pd3").motivo), rec("pd3").motivo);
confere("várias cobranças no mês: avulsa", rec("vp5").tipo === "avulsa", rec("vp5").motivo);
confere("parcela: compra parcelada, não recorrência", rec("pa1").tipo === "parcelada");
confere("transferência entre contas fica fora", !R.aplica(pega("te1")) && R.aplica(pega("pl0")));
pega("pl1").category = "Entretenimento digital"; R.limpar();
confere("trocar a categoria não muda a recorrência", rec("pl1").tipo === "recorrente");

/* ---------- a escolha do usuário ---------- */
R.marcar(pega("pl3"), "avulsa");
confere("marcar avulsa vale só para o lançamento", rec("pl3").tipo === "avulsa" && rec("pl3").origem === "voce" && rec("pl2").tipo === "recorrente" && rec("pl2").origem === "auto");
confere("a categoria não muda ao marcar a recorrência", pega("pl3").category === "IA e ferramentas digitais");
R.marcar(pega("pl3"), null);
confere("voltar para o automático", rec("pl3").tipo === "recorrente" && rec("pl3").origem === "auto" && !st().recurrenceRules.porId.pl3);
R.marcar(pega("um1"), "recorrente", { futuras: true });
st().transactions.push(tx("um2", daqui(5), "ANUNCIO UNICO TESTE", 50, { category: "Assinaturas" }));
st().transactions.push(tx("um0", mes(-3) + "-15", "ANUNCIO UNICO TESTE", 70, { category: "Assinaturas" }));
R.limpar();
confere("com os próximos marcados: o novo segue a escolha", rec("um2").tipo === "recorrente" && rec("um2").origem === "regra");
confere("os que já existiam não mudam", rec("um0").origem === "auto");
R.marcar(pega("um1"), null, { futuras: true });
confere("tirar a escolha dos próximos também", rec("um2").origem === "auto" && !st().recurrenceRules.futuras[Cat.chave("ANUNCIO UNICO TESTE")]);
st().transactions = st().transactions.filter((t) => t.id !== "um2" && t.id !== "um0"); R.limpar();

/* ---------- cobranças recorrentes de Gastos respeitam a escolha ---------- */
const titulos = () => F.recurringCharges("tudo").map((r) => r.titulo);
confere("plano mensal aparece nas cobranças recorrentes", titulos().includes("PLANO MENSAL TESTE"));
R.marcar(pega("pl3"), "avulsa");
confere("marcado avulsa no mais recente: sai das cobranças recorrentes", !titulos().includes("PLANO MENSAL TESTE"));
R.marcar(pega("pl3"), null);
R.marcar(pega("dm2"), "recorrente");
confere("marcado recorrente: entra mesmo com só dois meses", titulos().includes("APP NOVO TESTE"));
R.marcar(pega("dm2"), null);

/* ---------- o mesmo serviço com nomes de cobrança diferentes ---------- */
// antes a lista agrupava pela descrição exata: dois nomes, dois meses cada, e a assinatura sumia
st().transactions.push(
  tx("mu1", mes(-3) + "-07", "EBW*MUSICA TESTE", 21.9), tx("mu2", mes(-2) + "-07", "EBW*MUSICA TESTE", 21.9),
  tx("mu3", mes(-1) + "-07", "Dm *MUSICA TESTE", 21.9), tx("mu4", mes(0) + "-01", "Compra no débito via NuPay|Dm *MUSICA TESTE", 21.9, { card: "Banco Conta" }));
R.limpar();
const musica = F.recurringCharges("tudo").filter((r) => /MUSICA TESTE/.test(r.titulo));
confere("cobranças recorrentes: uma linha por estabelecimento, com os meses somados", musica.length === 1 && musica[0].meses === 4 && musica[0].valor === 21.9, JSON.stringify(musica));
confere("e o lançamento com o outro nome de cobrança também é recorrente", rec("mu3").tipo === "recorrente" && rec("mu1").tipo === "recorrente");
R.marcar(pega("mu1"), "avulsa", { futuras: true });
st().transactions.push(tx("mu5", daqui(6), "Ebn *MUSICA TESTE", 21.9));
R.limpar();
confere("a regra dos próximos vale pelo estabelecimento, mesmo com outro nome de cobrança", rec("mu5").tipo === "avulsa" && rec("mu5").origem === "regra" && rec("mu3").origem === "auto");
R.marcar(pega("mu1"), null, { futuras: true });
st().transactions = st().transactions.filter((t) => !/^mu\d$/.test(t.id)); R.limpar();

/* ---------- filtro do Extrato ---------- */
const base = { tipo: "tudo", periodo: "tudo", conta: "", categoria: "", classif: "", direcao: "todos", busca: "", mes: "", diaSemana: null, soConsumo: false, forma: "", recorrencia: "" };
const filtrar = (f) => App.Extrato.filtrar(F.transactions(), Object.assign({}, base, f));
const rs = filtrar({ recorrencia: "recorrente" }), av = filtrar({ recorrencia: "avulsa" });
confere("filtro só recorrentes e só avulsas, sem parcela nem transferência entre contas", rs.length > 0 && rs.every((t) => R.de(t).tipo === "recorrente") && av.every((t) => R.de(t).tipo === "avulsa") && !rs.concat(av).some((t) => t.id === "pa1" || t.id === "te1"));

/* ---------- confiança da categoria: sobre o tipo, não sobre repetir ---------- */
st().transactions.push(tx("li1", mes(-1) + "-20", "LINKEDIN *PROMO TESTE", 50, { category: "Marketing e publicidade", categoriaBanco: "Digital services" }));
st().transactions.push(tx("ap1", mes(-1) + "-21", "LOJA DE APP XYZ", 30, { category: "Serviços", categoriaBanco: "Digital services" }));
App.Classif.limpar(); R.limpar();
const cLi = App.Classif.confianca(pega("li1")), cAp = App.Classif.confianca(pega("ap1"));
confere("anúncio no LinkedIn em Marketing: confiança alta pelo nome", cLi.nivel === "alta", JSON.stringify(cLi));
confere("serviço digital sem tipo: confiança média (o banco só diz que é digital)", cAp.nivel === "media", JSON.stringify(cAp));
confere("a confiança não fala em repetir nem em assinatura", !cLi.fatores.concat(cAp.fatores).some((x) => /recorr|repet|assinatura/i.test(x.texto)));

/* ---------- o que já estava guardado: automático muda, o escolhido vira sugestão ---------- */
const guardados = () => [
  tx("g1", mes(-1) + "-02", "LINKEDIN *PROMO TESTE", 50, { category: "Assinaturas", categoriaBanco: "Digital services" }),
  tx("g2", mes(-1) + "-03", "LOJA DE APP XYZ", 30, { category: "Assinaturas", categoriaBanco: "Digital services" }),
  tx("g3", mes(-1) + "-04", "SPOTIFY TESTE", 21.9, { category: "Assinaturas", categoriaBanco: "Music streaming" }),
  tx("g4", mes(-1) + "-05", "ANTHROPIC TESTE", 37, { category: "Assinaturas", categoriaBanco: "Electronics", catAuto: "Assinaturas" }),
  tx("g5", mes(0) + "-01", "ANTHROPIC TESTE", 110, { category: "Assinaturas", categoriaBanco: "Digital services", catAuto: "Assinaturas" }),
  tx("g6", mes(-1) + "-06", "Pix enviado Fulana de Tal", 80, { category: "Assinaturas", categoriaBanco: "Transfer - PIX" }),
  tx("g7", mes(-1) + "-07", "Transferência enviada pelo Pix|EMPRESA EXEMPLO LTDA", 40, { category: "Assinaturas", categoriaBanco: "Transfers" }),
  tx("g8", mes(-1) + "-08", "ACADEMIA TESTE", 120, { category: "Assinaturas", categoriaBanco: "Gyms and fitness centers" }),
  tx("g10", mes(-1) + "-09", "NINTENDO TESTE", 35, { category: "Assinaturas", categoriaBanco: "Shopping" }),
  // plano mensal de IA (três meses, mesmo valor): pode ficar em Assinaturas, não vira sugestão
  ...[-2, -1, 0].map((k, i) => tx("gp" + i, mes(k) + "-01", "CHATGPT PLANO TESTE", 95, { category: "Assinaturas", categoriaBanco: "Digital services" })),
];
const s1 = st();
s1.transactions = guardados();
s1.categoryRules = { porId: { g4: "Assinaturas", g5: "Assinaturas", g6: "Assinaturas", g7: "Assinaturas", g8: "Assinaturas", g10: "Assinaturas", gp0: "Assinaturas", gp1: "Assinaturas", gp2: "Assinaturas" }, porNome: {},
  futuras: { [Cat.chave("ANTHROPIC TESTE")]: { categoria: "Assinaturas", desde: mes(-6) + "-01", vistos: [] }, [Cat.chave("NINTENDO TESTE")]: { categoria: "Assinaturas", desde: mes(-6) + "-01", vistos: [] } } };
s1.categoryAudit = null; s1.categoryReviews = {};
const antes = JSON.stringify(s1.categoryRules);
const n1 = I.recategorizarDigitais(s1);
const cat = (id) => pega(id).category;
confere("automático: LinkedIn sai de Assinaturas para Marketing e publicidade", cat("g1") === "Marketing e publicidade");
confere("automático: serviço digital sem tipo sai de Assinaturas para Serviços", cat("g2") === "Serviços");
confere("automático: streaming continua em Assinaturas", cat("g3") === "Assinaturas");
confere("o que você escolheu não muda sozinho", ["g4", "g5", "g6", "g7", "g8"].every((id) => cat(id) === "Assinaturas") && JSON.stringify(s1.categoryRules) === antes);
confere("o que o app sugeria acompanha a lógica nova (taxa de acerto)", pega("g4").catAuto === "IA e ferramentas digitais");
const grupos = s1.categoryAudit.grupos;
const gIA = grupos.find((g) => g.para === "IA e ferramentas digitais");
confere("vira sugestão: créditos da Anthropic em IA e ferramentas digitais, alta, com a sua regra dos próximos", gIA && gIA.ids.sort().join(",") === "g4,g5" && gIA.nivel === "alta" && gIA.futuras === true);
confere("Pix para pessoa não vira sugestão", !grupos.some((g) => g.ids.includes("g6")));
confere("Pix para empresa e academia não viram sugestão", !grupos.some((g) => g.ids.includes("g7") || g.ids.includes("g8")));
confere("plano mensal de IA que você deixou em Assinaturas não vira sugestão (pode ser assinatura)", !grupos.some((g) => g.ids.includes("gp0") || g.ids.includes("gp2")));
confere("só uma vez", n1 > 0 && I.recategorizarDigitais(s1) === 0 && s1.categoryAudit.grupos.length === grupos.length);
App.Classif.limpar();
const sug = App.Classif.sugestao(pega("g4"));
confere("a sugestão aparece no lançamento, sem mudar nada", sug && sug.categoria === "IA e ferramentas digitais" && cat("g4") === "Assinaturas");
const g = App.Classif.gruposDeSugestao().find((x) => x.para === "IA e ferramentas digitais");
const mudou = App.Classif.decidir(g, "IA e ferramentas digitais");
st().transactions.push(tx("g9", daqui(3), "ANTHROPIC TESTE", 55, { category: "Assinaturas" }));
App.Cat.aplicarRegras(st().transactions);
confere("confirmar na lista: muda os lançamentos e a regra dos próximos", mudou === 2 && cat("g4") === "IA e ferramentas digitais" && cat("g5") === "IA e ferramentas digitais" && cat("g9") === "IA e ferramentas digitais");
App.Classif.limpar();
confere("depois de decidir, a sugestão some", !App.Classif.sugestao(pega("g4")));
const gOf = App.Classif.gruposDeSugestao().find((x) => x.itens.some((t) => t.id === "g10"));
App.Classif.decidir(gOf, "Entretenimento digital", { futuras: false });
st().transactions.push(tx("g11", daqui(4), "NINTENDO TESTE", 40, { category: "Shopping" }));
App.Cat.aplicarRegras(st().transactions);
confere("sem marcar \"também as próximas\": muda a linha e os próximos seguem a regra de hoje", cat("g10") === "Entretenimento digital" && cat("g11") === "Assinaturas");

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
