/* =========================================================================
 * pages/planejamento.js  —  Fluxo de caixa futuro
 *
 * ========================================================================= */
(function () {
  "use strict";
  const UI = App.UI,
    C = App.C,
    E = UI.el,
    F = App.Finance,
    U = App.util;

  const MESES_FLUXO = 18;
  const clampDay = (v) => Math.max(1, Math.min(28, parseInt(v, 10) || 1));

  App.pages = App.pages || {};
  App.pages.planejamento = function () {
    const data = F.futureCashFlow(MESES_FLUXO);
    const temCarimbo = data.some((p) => (p.earmarked || 0) > 0);

    const rows = data.map((p) => [
      U.monthLong(p.month),
      E("span", { class: "num pos", text: UI.money(p.disposable) }),
      E("span", { class: "num neg", text: UI.money(p.outflow) }),
      // o que compõe o extra fica à mostra (antes só no "title", que não aparece no celular): PLR, 13º,
      // FGTS e, no cenário otimista, o bônus
      (() => {
        const itens = (p.seasonalItems || []).concat(p.scenarioItems || []);
        const total = p.seasonal + (p.scenarioExtra || 0);
        return E("span", { class: "num " + (total > 0 ? "pos" : "muted") },
          total > 0 ? "+ " + UI.money(total) : "—",
          total > 0 ? E("small", { class: "extra-itens", text: itens.map((it) => it.label.replace(" (pagamento único)", "") + " " + UI.money(it.amount)).join(" + ") }) : null);
      })(),
      E("span", { class: "num " + (p.savings >= 0 ? "pos" : "neg"), text: UI.money(p.savings) }),
      temCarimbo ? E("span", { class: "num " + ((p.earmarked || 0) > 0 ? "neg" : "muted"), text: (p.earmarked || 0) > 0 ? "− " + UI.money(p.earmarked) : "—" }) : null,
      E("strong", { class: "num " + (p.contas >= 0 ? "pos" : "neg"), text: UI.money(p.contas) }),
    ].filter((c) => c !== null));
    const colunas = ["Mês", "Renda disp.", "Gastos", "Extra", "Resultado do mês"].concat(temCarimbo ? ["Carimbado p/ metas"] : [], ["Nas contas no fim do mês"]);

    const node = E(
      "div",
      { class: "page" },
      C.pageHeader("Planejamento", "Projeção de caixa dos próximos meses."),
      cenarioSelector(),
      eventosCard(),
      faturasCard(),
      C.chartBox("Nas contas no fim de cada mês", "ch-flow", 260, "Dinheiro previsto nas contas nos próximos " + MESES_FLUXO + " meses (inclui PLR, 13º e FGTS; sem capitalização e renda fixa). Toque num mês para ver a conta."),
      C.card(
        { title: "Fluxo de caixa futuro (" + MESES_FLUXO + " meses)" },
        E("p", { class: "card-sub" }, "Resultado do mês = renda − gastos do mês (cartões pelas compras, parcelas, dívidas, Pix e débito) + extras. Nas contas = saldo das contas hoje, mais o que ainda entra e sai: no mês atual só conta o que falta acontecer, nos seguintes soma o resultado de cada mês."),
        C.table(colunas, rows)
      )
    );

    function onMount() {
      App.Charts.line(UI.qs("#ch-flow"), data.map((p) => U.monthLabel(p.month)), [{ label: "Nas contas", data: data.map((p) => p.contas), fill: true }],
        { aoClicar: (i) => C.fluxoDoMes(data[i]), dicaClique: "Toque para ver a conta do mês" });
    }

    return { node, onMount };
  };

  /* ---------- Cenários probabilísticos ---------- */
  function cenarioSelector() {
    const cur = App._scenario || "realista";
    const bonus = F.bonusInfo();
    const opts = [
      { k: "conservador", lbl: "Conservador", desc: "sem PLR/FGTS" },
      { k: "realista", lbl: "Realista", desc: "motor atual" },
      { k: "otimista", lbl: "Otimista", desc: bonus.ativo && bonus.valor > 0 ? "Bônus de " + UI.money(bonus.valor) + " em " + U.monthLabel(bonus.mes) : "sem bônus (desligado em Renda)" },
    ];
    return C.card({ title: "Simular cenário" },
      E("p", { class: "card-sub" }, "Recalcula as projeções (fluxo de caixa, dinheiro livre, patrimônio futuro) sem alterar seus dados reais. A escolha vale enquanto o app estiver aberto: ao reabrir, volta para o realista." +
        (cur === "otimista" && bonus.ativo && bonus.valor > 0 ? " O bônus aparece em " + U.monthLong(bonus.mes) + ", na coluna Extra e nos eventos." : "")),
      E("div", { class: "tabs scenario-tabs" }, opts.map((o) =>
        E("button", { class: "tab " + (cur === o.k ? "active" : ""), onclick: () => { App._scenario = o.k; App.refresh(); } },
          E("strong", { text: o.lbl }), E("span", { class: "scenario-desc", text: o.desc }))))
    );
  }

  /* ---------- Central de eventos financeiros ---------- */
  function eventosCard() {
    const tl = F.financialTimeline(MESES_FLUXO);
    if (!tl.length) return null;
    const rows = tl.map((m) =>
      E("div", { class: "evt-month" },
        E("div", { class: "evt-mlabel", text: U.monthLong(m.month) }),
        E("div", { class: "evt-list" }, m.events.map((e) =>
          E("div", { class: "evt-item evt-" + e.kind },
            E("span", { text: e.icon + "  " + e.label }),
            e.amount ? E("strong", { class: "num pos", text: "+ " + UI.money(e.amount) }) : E("span", { class: "muted", text: "" })
          )))
      )
    );
    return C.card({ title: "Central de eventos financeiros" }, E("p", { class: "card-sub" }, "Recebimentos sazonais e quitações de dívidas ao longo dos próximos meses."), E("div", { class: "evt-timeline" }, rows));
  }

  /* ---------- Override manual de fechamento/vencimento por cartão ---------- */
  function faturasCard() {
    const rows = F.cards().map((c) => {
      const defClose = 3;
      const defDue = 10;
      const close = E("input", { class: "input day-inp", type: "number", min: "1", max: "28", value: String(c.closeDay || defClose) });
      const due = E("input", { class: "input day-inp", type: "number", min: "1", max: "28", value: String(c.dueDay || defDue) });
      close.addEventListener("change", () => { c.closeDay = clampDay(close.value); App.store.save(); UI.toast("Fechamento de " + c.name + " salvo."); });
      due.addEventListener("change", () => { c.dueDay = clampDay(due.value); App.store.save(); App.refresh(); });
      return E("div", { class: "info-row" },
        E("span", { text: c.name }),
        E("div", { class: "day-fields" }, E("span", { class: "muted", text: "Fecha dia" }), close, E("span", { class: "muted", text: "Vence dia" }), due)
      );
    });
    return C.card(
      { title: "Faturas — fechamento e vencimento" },
      E("p", { class: "card-sub" }, "Ajuste manualmente o dia de fechamento e de vencimento de cada cartão. Usado nos vencimentos do Início e nas previsões."),
      rows.length ? E("div", null, rows) : E("p", { class: "muted", text: "Nenhum cartão." })
    );
  }
})();
