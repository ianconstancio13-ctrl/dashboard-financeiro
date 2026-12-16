/* =========================================================================
 * pages/saude.js — Score de saúde financeira (0–100) com o que fazer em cada pilar
 * ========================================================================= */
(function () {
  "use strict";
  const UI = App.UI, C = App.C, E = UI.el, F = App.Finance;

  const corDoScore = (s) => (s >= 75 ? "var(--success)" : s >= 55 ? "var(--brand)" : s >= 35 ? "var(--warn)" : "var(--danger)");

  // dica prática por pilar (só quando o pilar está abaixo de 80%)
  function dica(p) {
    if (p.score >= 80) return "Muito bom. É só manter.";
    switch (p.key) {
      case "Reserva de emergência":
        return "Meta: 6 meses de gastos, cerca de " + UI.money(6 * F.monthlyOutflow()) + ", numa aplicação com resgate imediato. Informe o valor em Patrimônio.";
      case "Endividamento":
        return "O ideal é parcelas e dívidas abaixo de 30% da renda. Usar PLR, 13º ou FGTS para antecipar parcelas acelera.";
      case "Capacidade de poupança":
        return "Tente guardar 15% ou mais da renda todo mês. A aba Gastos mostra onde dá para cortar.";
      default:
        return "Distribua o que você tem entre mais tipos de ativo (renda fixa, ações, previdência) e mantenha uma parte com liquidez.";
    }
  }

  App.pages = App.pages || {};
  App.pages.saude = function () {
    const sc = F.financialScore();
    const cor = corDoScore(sc.score);

    const principal = E("div", { class: "score-main" },
      E("div", { class: "muted", text: "Seu score" }),
      E("div", { class: "score-big", style: "color:" + cor }, String(sc.score), E("span", { text: "/100" })),
      E("div", { class: "score-grade", style: "color:" + cor, text: sc.label }),
      E("div", { class: "score-scale" }, E("div", { class: "score-marker", style: "left:" + sc.score + "%" })),
      E("div", { class: "score-ticks" }, ["Crítico", "Atenção", "Bom", "Excelente"].map((t) => E("span", { text: t }))));

    const pilares = E("div", { class: "pillar-grid" }, sc.pillars.map((p) =>
      E("div", { class: "pillar-card" },
        E("div", { class: "pillar-head" }, E("span", { class: "pillar-name", text: p.key }), E("span", { class: "pillar-weight", text: "peso " + Math.round(p.weight * 100) + "%" })),
        E("div", { class: "pillar-val", style: "color:" + corDoScore(p.score), text: p.score + "%" }),
        E("div", { class: "progress" }, E("div", { class: "progress-bar", style: "width:" + p.score + "%;background:" + corDoScore(p.score) })),
        E("div", { class: "pillar-info", text: p.info }),
        E("div", { class: "pillar-tip", text: dica(p) }))));

    const node = E("div", { class: "page" },
      C.pageHeader("Saúde financeira", "Como está a sua vida financeira, de 0 a 100."),
      C.card({ title: "Score de saúde financeira" }, E("div", { class: "score-hero" }, principal, pilares)),
      E("p", { class: "muted disclaimer" }, "O score combina reserva de emergência (30%), endividamento (30%), capacidade de poupança (20%) e liquidez/diversificação (20%).")
    );
    return { node };
  };
})();
