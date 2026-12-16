/* =========================================================================
 * pages/relatorios.js  —  Relatórios completos + exportação
 * ========================================================================= */
(function () {
  "use strict";
  const UI = App.UI,
    C = App.C,
    E = UI.el,
    F = App.Finance,
    U = App.util;

  App.pages = App.pages || {};
  App.pages.relatorios = function () {
    const s = App.store.state;

    const exports = E(
      "div",
      { class: "page-actions" },
      C.btn("PDF", () => App.Export.toPDF(), "primary", "download"),
      C.btn("Excel", () => App.Export.toExcel(), "ghost", "download"),
      C.btn("CSV", () => App.Export.toCSV(), "ghost", "download")
    );

    // resumos por IA
    const summaries = C.grid(
      "two",
      C.card({ title: "Resumo do mês (IA)", class: "summary-card" }, E("pre", { class: "ai-text", text: App.AI.monthlySummary() })),
      C.card({ title: "Projeção anual (IA)", class: "summary-card" }, E("pre", { class: "ai-text", text: App.AI.annualSummary() }))
    );

    // receitas
    const inc = F.incomeCash();
    const incRows = s.incomes.map((i) => [i.name, UI.money(i.amount), UI.money(i.amount * 3), UI.money(i.amount * 12)]);
    incRows.push([E("strong", { text: "Total (dinheiro)" }), E("strong", { text: UI.money(inc) }), E("strong", { text: UI.money(inc * 3) }), E("strong", { text: UI.money(inc * 12) })]);
    const receitas = C.card({ title: "Receitas — mensal · trimestral · anual" }, C.table(["Fonte", "Mensal", "Trimestral", "Anual"], incRows));

    // despesas por categoria
    const cats = F.categoryBreakdown();
    const catRows = cats.map((c) => [c.category, UI.money(c.amount), UI.pct(c.amount / F.monthlyOutflow()), UI.money(c.amount * 12)]);
    const despesas = C.card({ title: "Despesas por categoria" }, C.table(["Categoria", "No mês", "%", "Anual"], catRows));

    // saúde financeira
    const h = F.healthScore();
    const scoreRows = h.parts.map((p) => [p.key, p.info, E("span", { class: "stars", text: "★".repeat(Math.round(p.s * 5)).padEnd(5, "☆") }), UI.pct(p.w, 0)]);
    const saude = C.card(
      { title: "Saúde financeira — score " + h.score + "/100 (" + h.label + ")" },
      E("p", { class: "card-sub" }, "Taxa de poupança: " + UI.pct(F.savingsRate()) + " · Comprometimento da renda: " + UI.pct(F.committedRatio())),
      C.table(["Componente", "Situação", "Nota", "Peso"], scoreRows)
    );

    // cartão
    const inv = F.cardInvoices();
    const cardRows = inv.slice().reverse().map((i) => [U.monthLong(i.month), UI.money(i.amount)]);
    const cartao = C.card(
      { title: "Cartão de crédito — evolução" },
      E("p", { class: "card-sub" }, "Média: " + UI.money(F.cardAverage()) + " · Tendência: " + F.cardTrend().dir + " (" + F.cardTrend().pct + "%) · Previsão: " + UI.money(F.cardForecastNext())),
      C.table(["Mês", "Fatura"], cardRows)
    );

    // parcelas
    const ref = F.ref();
    const ativas = s.installments.filter((i) => F.installmentActive(i, ref));
    const encerradas = s.installments.filter((i) => F.installmentNumber(i, ref) > i.total);
    const futuras = s.installments.filter((i) => F.installmentNumber(i, ref) < 1);
    const parcRows = s.installments.map((i) => {
      const n = F.installmentNumber(i, ref);
      const st = n > i.total ? "encerrada" : n < 1 ? "futura" : "ativa";
      return [i.name, U.clamp(n, 1, i.total) + "/" + i.total, UI.money(i.value), U.monthLabel(F.installmentEnd(i)), C.badge(st, st === "ativa" ? "warn" : st === "encerrada" ? "success" : "brand")];
    });
    const parcelas = C.card(
      { title: "Parcelamentos" },
      E("p", { class: "card-sub" }, ativas.length + " ativa(s) · " + encerradas.length + " encerrada(s) · " + futuras.length + " futura(s) · " + UI.money(F.installmentsForMonth(ref).total) + "/mês"),
      C.table(["Item", "Parcela", "Valor", "Término", "Status"], parcRows)
    );

    // patrimônio
    const proj = F.projectNetWorth(12).slice(1);
    const patRows = proj.map((p) => [U.monthLong(p.month), UI.money(p.savings), UI.money(p.invoice), UI.money(p.nw)]);
    const patrimonio = C.card(
      { title: "Patrimônio — projeção 12 meses" },
      C.chartBox ? E("div", { class: "chart-box", style: "height:240px" }, E("canvas", { id: "ch-rel-nw" })) : null,
      C.table(["Mês", "Poupança", "Fatura prevista", "Patrimônio"], patRows)
    );

    const node = E(
      "div",
      { class: "page" },
      C.pageHeader("Relatórios", "Visão completa das suas finanças.", exports),
      summaries,
      C.grid("two", receitas, despesas),
      saude,
      C.grid("two", cartao, parcelas),
      patrimonio
    );

    function onMount() {
      App.Charts.line(UI.qs("#ch-rel-nw"), proj.map((p) => U.monthLabel(p.month)), [{ label: "Patrimônio", data: proj.map((p) => p.nw), fill: true }]);
    }

    return { node, onMount };
  };
})();
