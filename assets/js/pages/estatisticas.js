/* =========================================================================
 * pages/estatisticas.js  —  Gastos › Visão geral
 * Consumo real (sem transferências, aplicações, fatura e empréstimos) por
 * período, conta x cartão, categoria, estabelecimento, mês e dia da semana.
 * Tocar numa categoria ou estabelecimento abre o Extrato já filtrado.
 * ========================================================================= */
(function () {
  "use strict";
  const UI = App.UI, C = App.C, E = UI.el, F = App.Finance, U = App.util;

  const WD = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
  const PERIODOS = [{ valor: "mes", rotulo: "Este mês" }, { valor: "mespassado", rotulo: "Mês passado" }, { valor: "3m", rotulo: "3 meses" }, { valor: "12m", rotulo: "12 meses" }];
  // Forma: o total do mês mistura compras à vista com parcelas de compras de meses anteriores. O filtro vale para
  // a página inteira, inclusive a comparação com o período anterior.
  const FORMAS = [["tudo", "À vista + parcelas"], ["avista", "Só à vista"], ["parcelado", "Só parcelas"]];
  App._gastos = App._gastos || { periodo: "mes", tipo: "tudo", forma: "tudo" };

  // Lançamento de consumo que entra na tela com os filtros de conta/cartão e de forma
  // comAtipicos: inclui os gastos marcados como atípicos (para o aviso de quanto ficou fora).
  // ate (AAAA-MM-DD): o gasto como estava nesse dia, só com os reembolsos que já tinham chegado (comparação do mês)
  const liquidoAte = (t, data) => (F.isConsumo(t) ? App.Features.netSpendAte(t, data) : 0);
  function passa(t, f, comAtipicos, ate) {
    return F.isConsumo(t) && (ate ? liquidoAte(t, ate) : F.consumptionAmount(t)) > 0 && t.date && F.jaAconteceu(t) && (comAtipicos || !F.ehAtipico(t)) &&
      (f.tipo === "tudo" || App.Extrato.tipoDe(t) === f.tipo) &&
      (f.forma === "tudo" || (f.forma === "avista" ? !t.parcela : Boolean(t.parcela)));
  }

  function doPeriodo(f, comAtipicos) {
    const { de, ate } = App.Extrato.periodo(f.periodo);
    return F.transactions().filter((t) => passa(t, f, comAtipicos) && (!de || t.date >= de) && (!ate || t.date < ate));
  }

  // Mesmo período, imediatamente antes (para comparar): este mês até hoje x mês passado até o mesmo dia
  function periodoAnterior(periodo) {
    const ref = U.currentMonth();
    const dia = String(new Date().getDate() + 1).padStart(2, "0");
    if (periodo === "mes") return { de: U.addMonths(ref, -1) + "-01", ate: U.addMonths(ref, -1) + "-" + dia };
    if (periodo === "mespassado") return { de: U.addMonths(ref, -2) + "-01", ate: U.addMonths(ref, -1) + "-01" };
    if (periodo === "3m") return { de: U.addMonths(ref, -5) + "-01", ate: U.addMonths(ref, -2) + "-01" };
    return { de: U.addMonths(ref, -23) + "-01", ate: U.addMonths(ref, -11) + "-01" };
  }

  function somaPor(tx, chave) {
    const m = {};
    tx.forEach((t) => {
      const k = chave(t);
      m[k] = m[k] || { nome: k, valor: 0, n: 0 };
      m[k].valor += F.consumptionAmount(t);
      m[k].n++;
    });
    return Object.values(m).map((x) => Object.assign(x, { valor: U.round2(x.valor) })).sort((a, b) => b.valor - a.valor);
  }

  App.pages = App.pages || {};
  App.pages.estatisticas = function () {
    const f = App._gastos;
    f.forma = f.forma || "tudo";
    const set = (k, v) => { f[k] = v; App.refresh(); };
    const tx = doPeriodo(f);
    const total = U.round2(tx.reduce((s, t) => s + F.consumptionAmount(t), 0));
    // Tocar em algo daqui abre o Extrato com os mesmos filtros (só consumo, forma), para a soma de lá bater
    // com a daqui; os filtros aparecem lá, cada um com ✕ para tirar
    const abrir = (filtros) => App.Extrato.abrir(Object.assign({ periodo: f.periodo, tipo: f.tipo, direcao: "saidas", soConsumo: true, forma: f.forma === "tudo" ? "" : f.forma }, filtros));
    const desde = App.Extrato.periodo(f.periodo).de; // começo do período: separa parcela de compra nova x antiga

    // comparação: este mês x mesmo ponto do mês passado (com os mesmos filtros, inclusive a forma)
    let comparacao = null;
    if (f.periodo === "mes") {
      const ref = U.currentMonth(), ant = U.addMonths(ref, -1), dia = String(new Date().getDate()).padStart(2, "0");
      // o mês passado como estava no mesmo dia: só os reembolsos que já tinham chegado até lá
      const corte = ant + "-" + dia;
      const ateHoje = F.transactions().filter((t) => passa(t, f, false, corte) && t.date >= ant + "-01" && t.date <= corte).reduce((s, t) => s + liquidoAte(t, corte), 0);
      if (ateHoje > 0) {
        const pct = Math.round(((total - ateHoje) / ateHoje) * 100);
        comparacao = (pct >= 0 ? "▲ " : "▼ ") + Math.abs(pct) + "% vs. mesmo dia do mês passado (" + UI.money(ateHoje) + ")";
      }
    }
    const meses = f.periodo === "3m" ? 3 : f.periodo === "12m" ? 12 : 1;
    const maior = tx.slice().sort((a, b) => F.consumptionAmount(b) - F.consumptionAmount(a))[0];

    // divisão do total: à vista, parcelas de compras feitas no período e parcelas de compras anteriores
    const porForma = { avista: 0, "parcela-nova": 0, "parcela-antiga": 0 };
    tx.forEach((t) => (porForma[F.formaDoGasto(t, desde)] += F.consumptionAmount(t)));
    const parcelouNoPeriodo = F.totalParceladoNoPeriodo(tx, desde);
    const linhasForma = [];
    if (f.forma === "tudo") linhasForma.push(["À vista", UI.money(porForma.avista)]);
    if (f.forma !== "avista") {
      linhasForma.push(["Parcelas de compras " + (f.periodo === "mes" ? "do mês" : "do período"), UI.money(porForma["parcela-nova"])]);
      linhasForma.push(["Parcelas de compras anteriores", UI.money(porForma["parcela-antiga"])]);
    }
    const rotuloTotal = { tudo: "Você gastou", avista: "Compras à vista", parcelado: "Parcelas cobradas" }[f.forma] + { tudo: "", conta: " na conta", cartao: " no cartão" }[f.tipo];

    // Dois filtros que se combinam, um por linha (lado a lado pareciam um só, de 6 opções): onde pagou
    // e como pagou. Na conta não tem parcela: o segundo fica desligado.
    const naConta = f.tipo === "conta";
    const linha = (rotulo, ...conteudo) => E("div", { class: "filtro-linha" }, E("span", { class: "filtro-rotulo", text: rotulo }), ...conteudo);
    const filtros = E("div", null,
      E("div", { class: "filtros-gastos" },
        linha("Onde pagou",
          E("div", { class: "segmented full" },
            [["tudo", "Tudo"], ["conta", "Conta<span class=\"seg-extra\"> (débito e Pix)</span>"], ["cartao", "Cartão<span class=\"seg-extra\"> de crédito</span>"]].map(([v, r]) =>
              E("button", { class: "seg" + (f.tipo === v ? " active" : ""), html: r, onclick: () => { f.tipo = v; if (v === "conta") f.forma = "tudo"; App.refresh(); } })))),
        linha("Como pagou",
          E("div", { class: "segmented full" + (naConta ? " seg-off" : "") },
            FORMAS.map(([v, r]) => E("button", { class: "seg" + (f.forma === v ? " active" : ""), text: r, disabled: naConta ? "disabled" : null, onclick: () => set("forma", v) }))),
          naConta ? E("span", { class: "muted filtro-dica", text: "na conta não tem parcela" }) : null)),
      E("div", { class: "filters" }, C.chips(PERIODOS, f.periodo, (v) => set("periodo", v))));

    const hero = E("div", { class: "hero-grid" },
      C.kpi({
        feature: true, label: rotuloTotal, value: UI.money(total), lines: linhasForma.length ? linhasForma : null,
        sub: [comparacao || (meses > 1 ? "média de " + UI.money(total / meses) + " por mês" : tx.length + " compras e pagamentos"),
          f.forma !== "avista" && parcelouNoPeriodo > 0 ? "Você parcelou " + UI.money(parcelouNoPeriodo) + " em compras novas (valor total)" : null].filter(Boolean).join(" · "),
        onClick: () => abrir({}),
      }),
      C.kpi({ label: f.forma === "parcelado" ? "Parcelas" : "Compras", value: String(tx.length), sub: tx.length ? (f.forma === "parcelado" ? "parcela média " : "ticket médio ") + UI.money(total / tx.length) : "—" }),
      C.kpi({ label: "Maior gasto", value: maior ? UI.money(F.consumptionAmount(maior)) : "—", sub: maior ? App.Nomes.de(maior) + (maior.parcela && !/\d+\/\d+/.test(App.Nomes.de(maior)) ? " " + maior.parcela : "") + " · " + new Date(maior.date + "T12:00:00").toLocaleDateString("pt-BR") : "", onClick: maior ? () => abrir({ busca: App.Nomes.de(maior) }) : null }));

    // Pix e TED para outras pessoas ainda como "Transferências": ficam fora dos gastos até ganhar categoria.
    // Mostra quanto ficou de fora e leva à lista para classificar.
    const lim = App.Extrato.periodo(f.periodo);
    const fora = f.tipo === "cartao" || f.forma === "parcelado" ? [] : F.transactions().filter((t) => F.transferenciaForaDosGastos(t) && t.date && F.jaAconteceu(t) && (!lim.de || t.date >= lim.de) && (!lim.ate || t.date < lim.ate));
    const avisoFora = fora.length ? E("div", { class: "aviso-gasto" },
      E("div", null,
        E("strong", { text: UI.money(U.round2(fora.reduce((s, t) => s + t.amount, 0))) + " em " + fora.length + (fora.length === 1 ? " transferência ficou fora dos gastos" : " transferências ficaram fora dos gastos") }),
        E("p", { text: "Pix e TED para outras pessoas entram como Transferência e não contam como gasto até você escolher a categoria. Se algum foi um pagamento (serviço, compra, conta), classifique para ele entrar nos números." })),
      C.btn("Revisar", () => App.Extrato.abrir({ periodo: f.periodo, categoria: "Transferências", direcao: "saidas" }), "ghost")) : null;

    // Gasto que parece ter sido devolvido: entrou um valor igual logo depois. Avisa e leva ao detalhe, onde ele
    // vincula com um toque.
    const devolvidos = App.Features.sugestaoDeReembolso ? tx.filter((t) => t.amount >= 100 && App.Features.sugestaoDeReembolso(t)) : [];
    const avisoReembolso = devolvidos.length ? E("div", { class: "aviso-gasto" },
      E("div", null,
        E("strong", { text: devolvidos.length === 1 ? App.Nomes.de(devolvidos[0]) + " (" + UI.money(devolvidos[0].amount) + ") parece ter sido devolvido" : devolvidos.length + " gastos parecem ter sido devolvidos (" + UI.money(U.round2(devolvidos.reduce((s, t) => s + t.amount, 0))) + ")" }),
        E("p", { text: "Entrou na conta um valor igual logo depois. Se foi reembolso, vincule a entrada ao gasto: ele passa a contar só o que ficou no seu bolso (no total, na comparação com o mês passado e no maior gasto)." })),
      C.btn("Revisar", () => App.Extrato.detalhe(devolvidos[0]), "ghost")) : null;
    // Gastos marcados como atípicos no período: ficam fora dos números desta página; diz quanto e quais
    const atipicos = doPeriodo(f, true).filter((t) => F.ehAtipico(t));
    const avisoAtipico = atipicos.length ? E("div", { class: "aviso-gasto" },
      E("div", null,
        E("strong", { text: UI.money(U.round2(atipicos.reduce((s, t) => s + F.consumptionAmount(t), 0))) + (atipicos.length === 1 ? " em 1 gasto atípico ficou fora" : " em " + atipicos.length + " gastos atípicos ficaram fora") + " (" + atipicos.slice(0, 3).map((t) => App.Nomes.de(t)).join(", ") + (atipicos.length > 3 ? "…" : "") + ")" }),
        E("p", { text: "Você marcou como compra fora do comum: não entra no total, na comparação nem nas médias daqui. Continua no extrato, no saldo e na previsão. Para voltar a contar, abra o lançamento." })),
      C.btn("Ver", () => App.Extrato.detalhe(atipicos[0]), "ghost")) : null;

    if (!tx.length) {
      const vazio = { tudo: "Nenhum gasto nesse período. Os lançamentos chegam pelo Open Finance e pelas importações (aba Conexões).", avista: "Nenhuma compra à vista nesse período.", parcelado: "Nenhuma parcela cobrada nesse período." }[f.forma];
      const node = E("div", { class: "page" }, C.pageHeader("Gastos", ""), filtros, hero, avisoFora, avisoAtipico, C.card({}, C.empty(vazio, "pie")));
      return { node };
    }

    /* ---- por categoria, com o período anterior ao lado ---- */
    const cats = somaPor(tx, (t) => t.category || "Outros");
    const ant = periodoAnterior(f.periodo);
    const antes = {};
    // "Este mês": o mês passado como estava no mesmo dia (só os reembolsos que já tinham chegado), como no total
    const corteAnt = f.periodo === "mes" ? U.addMonths(U.currentMonth(), -1) + "-" + String(new Date().getDate()).padStart(2, "0") : null;
    F.transactions().filter((t) => passa(t, f, false, corteAnt) && t.date >= ant.de && t.date < ant.ate)
      .forEach((t) => { const k = t.category || "Outros"; antes[k] = (antes[k] || 0) + (corteAnt ? liquidoAte(t, corteAnt) : F.consumptionAmount(t)); });
    const variacao = (nome, valor) => {
      const a = antes[nome] || 0;
      if (!a) return " · novo";
      const pct = Math.round(((valor - a) / a) * 100);
      return Math.abs(pct) < 3 ? " · =" : " · " + (pct > 0 ? "▲ " : "▼ ") + Math.abs(pct) + "%";
    };
    const rotuloAnt = { mes: "o mês passado até hoje", mespassado: "o mês anterior", "3m": "os 3 meses anteriores", "12m": "os 12 meses anteriores" }[f.periodo];
    const porCategoria = C.card({ title: "Por categoria", actions: C.linkBtn("Ver no extrato", () => abrir({})) },
      E("p", { class: "card-sub" }, "▲▼ = comparado com " + rotuloAnt + ". Toque numa categoria para ver os lançamentos; dentro deles dá para trocar a categoria."),
      C.legendaConfianca(),
      C.hbars(cats.map((c) => {
        const info = App.Cat.info(c.nome);
        return Object.assign({ nome: info.icone + " " + c.nome, valor: c.valor, cor: info.cor, sub: Math.round((c.valor / total) * 100) + "%" + variacao(c.nome, c.valor), onClick: () => abrir({ categoria: c.nome }) }, C.grauCategoria(c.nome));
      })));

    /* ---- assinaturas e cobranças recorrentes (são à vista: some no filtro "Parcelado") ---- */
    const rec = f.forma === "parcelado" ? [] : F.recurringCharges(f.tipo);
    const recCard = rec.length
      ? C.card({ title: "Assinaturas e cobranças recorrentes" },
          E("p", { class: "card-sub" }, "Cerca de " + UI.money(rec.reduce((a, r) => a + r.valor, 0)) + " por mês. O app acha sozinho o que se repete todo mês com valor parecido."),
          E("div", { class: "list" }, rec.slice(0, 10).map((r) => {
            const info = App.Cat.info(r.categoria);
            return C.row({ icone: info.icone, cor: info.cor, titulo: r.titulo, sub: "todo dia ~" + r.dia + " · " + r.meses + " dos últimos 6 meses", valor: UI.money(r.valor), valorSub: "/mês", onClick: () => App.Extrato.abrir({ busca: r.titulo, periodo: "12m", tipo: f.tipo }) });
          })))
      : null;
    const aumentosRecorrentes = App.Features.recurringIncreases();
    const aumentoCard = aumentosRecorrentes.length
      ? C.card({ title: "Aumentos em cobranças recorrentes" },
          E("p", { class: "card-sub" }, "Compara os dois meses mais recentes com os dois anteriores. Confira antes de agir: o valor pode variar por uso."),
          E("div", { class: "list" }, aumentosRecorrentes.slice(0, 6).map((r) => C.row({
            icone: "↗", cor: "var(--warn)", titulo: r.title,
            sub: UI.money(r.before) + " → " + UI.money(r.after) + " · " + r.pct + "% · " + (r.card || ""),
            valor: UI.money(r.delta), valorSub: "a mais/mês",
            onClick: () => App.Extrato.abrir({ busca: r.title, periodo: "12m", tipo: f.tipo }),
          }))))
      : null;

    /* ---- estabelecimentos ---- */
    const lojas = somaPor(tx, (t) => F.normMerchant(t.title));
    const porLoja = C.card({ title: "Onde você mais gastou" },
      E("div", { class: "list" }, lojas.slice(0, 8).map((l, i) => C.row({
        icone: String(i + 1), titulo: l.nome, sub: l.n + (l.n > 1 ? " vezes" : " vez") + " · média " + UI.money(l.valor / l.n),
        valor: UI.money(l.valor), onClick: () => abrir({ busca: l.nome }),
      }))));
    const frequentes = lojas.slice().sort((a, b) => b.n - a.n || b.valor - a.valor).filter((l) => l.n > 1).slice(0, 6);
    const porFrequencia = frequentes.length
      ? C.card({ title: "Onde você mais vai" },
          E("div", { class: "list" }, frequentes.map((l) => C.row({ icone: "🔁", titulo: l.nome, sub: UI.money(l.valor) + " no total", valor: l.n + "x", onClick: () => abrir({ busca: l.nome }) }))))
      : null;

    /* ---- mês a mês (12 meses, independe do período escolhido) ---- */
    const ref = U.currentMonth();
    const ult12 = Array.from({ length: 12 }, (_, i) => U.addMonths(ref, i - 11));
    const porMes = ult12.map((ym) => U.round2(F.transactions().filter((t) => passa(t, f) && t.date.startsWith(ym)).reduce((s, t) => s + F.consumptionAmount(t), 0)));

    /* ---- dia da semana ---- */
    const wd = [0, 0, 0, 0, 0, 0, 0];
    tx.forEach((t) => (wd[new Date(t.date + "T12:00:00").getDay()] += F.consumptionAmount(t)));

    const anomalias = F.anomalies();

    const node = E("div", { class: "page" },
      C.pageHeader("Gastos", ""),
      filtros,
      hero,
      avisoFora,
      avisoReembolso,
      avisoAtipico,
      E("div", { class: "grid main-side" },
        E("div", null, porCategoria, C.chartBox("Mês a mês", "ch-mes", 240, { tudo: "Consumo dos últimos 12 meses", avista: "Compras à vista dos últimos 12 meses", parcelado: "Parcelas cobradas nos últimos 12 meses" }[f.forma] + ". Toque num mês para ver as compras dele.")),
        E("div", null, recCard, aumentoCard, porLoja, porFrequencia, C.chartBox("Por dia da semana", "ch-wd", 200, "Toque num dia para ver os lançamentos feitos nele, no período escolhido."))),
      anomalias.length
        ? C.card({ title: "Pontos de atenção" }, E("ul", { class: "alert-list" }, anomalias.map((a) => E("li", { class: "alert alert-" + a.level }, E("span", { class: "alert-dot" }), E("div", null,
          E("strong", { text: a.title }), E("p", { text: a.text }),
          a.transactionId ? C.linkBtn("Ver lançamento", () => { const t = F.transactions().find((x) => x.id === a.transactionId); if (t) App.Extrato.detalhe(t); }) : null)))))
        : null);

    function onMount() {
      const Ch = App.Charts;
      // barras clicáveis: o mês abre o Extrato daquele mês (o gráfico é de 12 meses: tirar o mês volta
      // para os 12); o dia da semana, os lançamentos desse dia no período escolhido aqui
      Ch.bar(UI.qs("#ch-mes"), ult12.map((ym) => U.monthLabel(ym)), [{ label: "Consumo", data: porMes, color: Ch.colors().brand }],
        { plugins: { legend: { display: false } }, aoClicar: (i) => abrir({ periodo: "12m", mes: ult12[i] }), dicaClique: "Toque para ver as compras do mês" });
      Ch.bar(UI.qs("#ch-wd"), WD, [{ label: "Consumo", data: wd.map((v) => U.round2(v)), color: Ch.colors().brand }],
        { plugins: { legend: { display: false } }, aoClicar: (i) => abrir({ diaSemana: i }), dicaClique: "Toque para ver os lançamentos desse dia" });
    }
    return { node, onMount };
  };
})();
