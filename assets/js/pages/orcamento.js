/* =========================================================================
 * pages/orcamento.js  —  Gastos › Orçamento
 * Um limite por categoria (cartão + conta) e o quanto já foi gasto no mês,
 * com o ritmo até o fim do mês. Substitui as antigas despesas fixas e
 * variáveis: os gastos reais vêm do Open Finance e do PDF da Porto. Aqui
 * também fica o "gasto previsto pela conta" que entra na sobra do mês.
 * ========================================================================= */
(function () {
  "use strict";
  const UI = App.UI, C = App.C, E = UI.el, F = App.Finance, U = App.util;

  App._orc = App._orc || { mes: "atual" };

  const tom = (pct) => (pct >= 1 ? "danger" : pct >= 0.85 ? "warn" : "success");
  const mesNome = (ym) => U.monthLong(ym).split(" de ")[0].toLowerCase();

  function salvar(msg) {
    App.store.save();
    App.refresh();
    if (msg) UI.toast(msg);
  }

  // histórico da categoria nos 3 meses fechados anteriores
  function historico(cat) {
    const ref = U.currentMonth();
    return [1, 2, 3].map((k) => { const ym = U.addMonths(ref, -k); return { ym, valor: F.spendByCategory(ym)[cat] || 0 }; });
  }

  function editarLimite(cat) {
    const s = App.store.state;
    s.budgets = s.budgets || {};
    const h = historico(cat);
    const sug = F.budgetSuggestion(cat);
    C.formModal({
      title: "Limite de " + cat,
      fields: [{ name: "limite", label: "Limite por mês (R$)", type: "money", full: true,
        hint: h.map((x) => mesNome(x.ym) + ": " + UI.money(x.valor)).join(" · ") + (sug ? " · sugestão: " + UI.money(sug) : "") + ". Deixe 0 para tirar o limite." }],
      values: { limite: s.budgets[cat] || sug || 0 },
      onSave: (v) => {
        if (v.limite > 0) s.budgets[cat] = U.round2(v.limite);
        else delete s.budgets[cat];
        salvar(v.limite > 0 ? "Limite de " + cat + ": " + UI.money(v.limite) + " por mês." : "Limite de " + cat + " removido.");
      },
    });
  }

  function sugerirTodos() {
    const s = App.store.state;
    s.budgets = s.budgets || {};
    const ref = U.currentMonth();
    const cats = new Set();
    [1, 2, 3].forEach((k) => Object.keys(F.spendByCategory(U.addMonths(ref, -k))).forEach((c) => cats.add(c)));
    const novos = [...cats].filter((c) => !(s.budgets[c] > 0)).map((c) => ({ c, v: F.budgetSuggestion(c) })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
    if (!novos.length) return UI.toast("Todas as categorias com gasto já têm limite.");
    UI.modal({
      title: "Sugerir limites pelo histórico",
      content: E("div", null,
        E("p", { class: "muted", style: "margin-bottom:10px" }, "Para cada categoria sem limite, o valor do meio dos 3 últimos meses, arredondado para cima. Dá para ajustar depois tocando na categoria."),
        novos.map((x) => { const i = App.Cat.info(x.c); return E("div", { class: "info-row" }, E("span", { text: i.icone + " " + x.c }), E("strong", { text: UI.money(x.v) })); })),
      buttons: [
        { label: "Cancelar", variant: "ghost" },
        { label: "Usar estes limites", variant: "primary", onClick: () => { novos.forEach((x) => (s.budgets[x.c] = x.v)); salvar(novos.length + " limites definidos."); } },
      ],
    });
  }

  // Automático (padrão): a mediana real dos últimos 6 meses; fixo: o valor que ele digitar
  function editarGastoConta() {
    const s = App.store.state;
    const mediana = F.accountSpendMedian();
    C.formModal({
      title: "Gasto previsto pela conta",
      fields: [
        { name: "modo", label: "Como prever", type: "select", full: true, options: [
          { value: "auto", label: mediana != null ? "Automático: mediana dos últimos 6 meses (" + UI.money(mediana) + ")" : "Automático (ainda sem 3 meses de histórico: usa o valor fixo)" },
          { value: "fixo", label: "Valor fixo (o que eu definir abaixo)" }] },
        { name: "valor", label: "Valor fixo por mês (R$)", type: "money", full: true,
          hint: "Só vale no modo fixo. Débito, Pix e boletos de consumo (sem cartão, transferências, investimentos e dívidas). Entra na sobra prevista do mês e nas projeções." }],
      values: { modo: s.settings.gastoContaAuto === true ? "auto" : "fixo", valor: F.accountSpendFixo() },
      onSave: (v) => {
        s.settings.gastoContaAuto = v.modo === "auto";
        s.settings.gastoConta = U.round2(Math.max(0, v.valor));
        salvar("Gasto previsto pela conta: " + UI.money(F.accountSpend()) + " por mês (" + (s.settings.gastoContaAuto && mediana != null ? "automático" : "fixo") + ").");
      },
    });
  }

  App.pages = App.pages || {};
  App.pages.orcamento = function () {
    const f = App._orc;
    const ref = U.currentMonth();
    const ym = f.mes === "anterior" ? U.addMonths(ref, -1) : ref;
    const st = F.budgetStatus(ym);
    const comLimite = st.itens.filter((i) => i.limite);
    const semLimite = st.itens.filter((i) => !i.limite && i.gasto > 0);
    const sobra = U.round2(st.totalLimite - st.totalGastoComLimite);
    const ritmo = U.round2(comLimite.reduce((s, i) => s + i.ritmo, 0));

    const filtros = E("div", { class: "filters" },
      C.chips([{ valor: "atual", rotulo: "Este mês" }, { valor: "anterior", rotulo: "Mês passado" }], f.mes, (v) => { f.mes = v; App.refresh(); }),
      E("div", { style: "flex:1" }),
      C.btn("Sugerir limites", sugerirTodos, "ghost", "sparkles"));

    const pctGeral = st.totalLimite ? st.totalGastoComLimite / st.totalLimite : 0;
    const hero = E("div", { class: "hero-grid" },
      C.kpi({
        feature: true, label: "Orçamento de " + mesNome(ym), value: st.totalLimite ? UI.money(st.totalGastoComLimite) : "Sem limites ainda",
        sub: st.totalLimite ? "de " + UI.money(st.totalLimite) + " planejados · " + (sobra >= 0 ? "sobram " + UI.money(sobra) : "passou " + UI.money(-sobra)) + (st.atual && st.diasRestantes ? " · faltam " + st.diasRestantes + " dias" : "") : "Toque em \"Sugerir limites\" ou numa categoria abaixo.",
        extra: st.totalLimite ? E("span", { class: "badge", style: "--tone:var(--" + tom(pctGeral) + ")", text: Math.round(pctGeral * 100) + "%" }) : null,
      }),
      st.atual && st.totalLimite
        ? C.kpi({ label: "No ritmo atual", value: UI.money(ritmo), sub: ritmo > st.totalLimite ? "passaria " + UI.money(ritmo - st.totalLimite) + " do planejado" : "dentro do planejado" })
        : C.kpi({ label: "Gasto total de " + mesNome(ym), value: UI.money(st.totalGasto), sub: "cartão + conta, só consumo" }),
      (() => {
        const auto = App.store.state.settings.gastoContaAuto === true && F.accountSpendMedian() != null;
        const gap = F.accountSpendGap();
        return C.kpi({ label: "Gasto previsto pela conta", value: UI.money(F.accountSpend()) + "/mês",
          sub: (auto ? "automático: mediana dos últimos 6 meses" : gap ? "fixo · o real é " + UI.money(gap.mediana) + ": toque para ajustar" : "valor fixo") + " · entra na sobra do mês", onClick: editarGastoConta });
      })());

    const linha = (i) => {
      const info = App.Cat.info(i.categoria);
      if (!i.limite) {
        return C.row({ icone: info.icone, cor: info.cor, titulo: i.categoria, sub: "sem limite · toque para definir", valor: UI.money(i.gasto), onClick: () => editarLimite(i.categoria) });
      }
      const pct = i.pct;
      const t = tom(pct);
      const detalhe = (i.restante >= 0 ? "sobram " + UI.money(i.restante) : "passou " + UI.money(-i.restante)) + (st.atual && i.gasto > 0 ? " · no ritmo: " + UI.money(i.ritmo) : "");
      return E("div", { class: "orc-item clickable", role: "button", tabindex: "0", onclick: () => editarLimite(i.categoria) },
        E("div", { class: "orc-top" },
          E("span", { class: "orc-nome" }, E("span", { class: "row-ic sm", style: "--cat:" + info.cor, text: info.icone }), i.categoria),
          E("span", { class: "orc-val" }, E("strong", { text: UI.money(i.gasto) }), E("span", { class: "muted", text: " de " + UI.money(i.limite) }))),
        E("div", { class: "progress" }, E("div", { class: "progress-bar tone-" + t, style: "width:" + Math.min(100, pct * 100).toFixed(0) + "%" })),
        E("div", { class: "orc-sub muted" }, E("span", { text: detalhe }), E("span", { class: "orc-pct", style: "color:var(--" + t + ")", text: Math.round(pct * 100) + "%" })));
    };

    const categorias = C.card({ title: "Por categoria" },
      E("p", { class: "card-sub" }, "Cartão e conta juntos, só o que é consumo. Toque numa categoria para mudar o limite. Se algum lançamento estiver na categoria errada, troque no Extrato."),
      comLimite.length ? E("div", { class: "orc-list" }, comLimite.map(linha)) : null,
      semLimite.length ? E("div", { style: comLimite.length ? "margin-top:14px" : "" }, comLimite.length ? E("div", { class: "day-head" }, E("span", { text: "Sem limite" })) : null, E("div", { class: "list" }, semLimite.map(linha))) : null,
      !comLimite.length && !semLimite.length ? C.empty("Nenhum gasto neste mês ainda.", "pie") : null);

    // histórico do que sai pela conta, para escolher o gasto previsto
    const meses = [6, 5, 4, 3, 2, 1].map((k) => U.addMonths(ref, -k));
    const conta = meses.map((m) => ({ m, v: F.accountSpendIn(m) }));
    const mediana = F.accountSpendMedian();
    const automatico = App.store.state.settings.gastoContaAuto === true && mediana != null;
    const defasada = F.accountSpendGap();
    const contaCard = C.card({ title: "O que sai pela conta", actions: C.linkBtn("Mudar previsão", editarGastoConta) },
      E("p", { class: "card-sub" }, "Débito, Pix e boletos de consumo nos últimos 6 meses. A previsão de " + UI.money(F.accountSpend()) + "/mês entra na sobra do Início" +
        (automatico ? ": é a mediana destes meses e se ajusta sozinha a cada mês que fecha." : mediana != null ? "; a mediana real é " + UI.money(mediana) + "." : ".") +
        " Pix que não são gasto (para você mesmo, família, reembolsos) devem ir para \"Transferências\" no Extrato; gastos marcados como atípicos ficam de fora. Toque num mês para ver os lançamentos."),
      defasada ? E("p", { class: "classif-aviso" }, "A previsão fixa (" + UI.money(defasada.fixo) + ") está " + UI.money(Math.abs(defasada.dif)) + (defasada.dif > 0 ? " abaixo" : " acima") + " do que saiu de verdade. ",
        C.linkBtn("Usar a mediana automaticamente", () => { App.store.state.settings.gastoContaAuto = true; salvar("Gasto previsto pela conta agora é automático: " + UI.money(F.accountSpend()) + " por mês."); })) : null,
      // cada mês abre o Extrato daquele mês, só consumo pela conta: a soma de lá bate com a barra
      C.hbars(conta.map((x) => ({ nome: U.monthLong(x.m), valor: x.v, cor: "var(--brand)", onClick: () => App.Extrato.abrir({ tipo: "conta", periodo: "12m", mes: x.m, direcao: "saidas", soConsumo: true }) }))));

    const rec = F.recurringCharges("tudo");
    const recCard = rec.length
      ? C.card({ title: "Cobranças que se repetem" },
          E("p", { class: "card-sub" }, "Achadas no extrato: cerca de " + UI.money(rec.reduce((a, r) => a + r.valor, 0)) + " por mês. Era isto que as despesas fixas tentavam listar à mão."),
          E("div", { class: "list" }, rec.slice(0, 8).map((r) => { const info = App.Cat.info(r.categoria); return C.row({ icone: info.icone, cor: info.cor, titulo: r.titulo, sub: "todo dia ~" + r.dia + " · " + (r.conta ? "conta" : "cartão"), valor: UI.money(r.valor), valorSub: "/mês" }); })))
      : null;

    const node = E("div", { class: "page" },
      C.pageHeader("Orçamento", "Quanto gastar por categoria no mês."),
      filtros, hero,
      E("div", { class: "grid main-side" }, E("div", null, categorias), E("div", null, contaCard, recCard)));
    return { node };
  };
})();
