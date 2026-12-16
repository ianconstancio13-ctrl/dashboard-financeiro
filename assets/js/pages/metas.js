/* =========================================================================
 * pages/metas.js  —  Reserva de emergência + Meta de imóvel
 * ========================================================================= */
(function () {
  "use strict";
  const UI = App.UI,
    C = App.C,
    E = UI.el,
    F = App.Finance,
    U = App.util;

  function save(msg) {
    App.store.save();
    App.refresh();
    if (msg) UI.toast(msg);
  }

  App.pages = App.pages || {};
  App.pages.metas = function () {
    const s = App.store.state;
    const tab = App._metasTab || "reserva";
    const setTab = (t) => {
      App._metasTab = t;
      App.refresh();
    };
    const tabs = E(
      "div",
      { class: "tabs" },
      E("button", { class: "tab " + (tab === "reserva" ? "active" : ""), onclick: () => setTab("reserva"), text: "Reserva de emergência" }),
      E("button", { class: "tab " + (tab === "imovel" ? "active" : ""), onclick: () => setTab("imovel"), text: "Meta de imóvel" }),
      E("button", { class: "tab " + (tab === "minhas" ? "active" : ""), onclick: () => setTab("minhas"), text: "Minhas metas" })
    );
    const content = tab === "imovel" ? imovel(s) : tab === "minhas" ? custom(s) : reserva(s);
    const node = E("div", { class: "page" }, C.pageHeader("Metas", "Reserva de emergência e a conquista do seu imóvel."), tabs, content.node);
    return { node, onMount: content.onMount };
  };

  /* ---------- Reserva ---------- */
  function reserva(s) {
    const g = s.goals.emergency;
    const reach = F.monthsToReach(g.target);
    const months = F.emergencyMonthsCovered();
    const runway = App.Features.runway();
    const prazo = reach.reached ? reach.months + " meses (" + U.monthLong(reach.month) + ")" : "mais de 50 anos no ritmo atual";

    const editBtn = C.btn("Editar reserva", () =>
      C.formModal({
        title: "Reserva de emergência",
        fields: [
          { name: "current", label: "Saldo atual da reserva (R$)", type: "money" },
          { name: "target", label: "Meta (R$)", type: "money" },
        ],
        values: { current: g.current, target: g.target },
        onSave: (v) => {
          g.current = v.current;
          g.target = v.target;
          save("Reserva atualizada.");
        },
      }), "ghost", "edit");

    const stats = C.grid(
      "stats",
      C.stat({ label: "Saldo atual", value: UI.money(g.current), sub: "da meta de " + UI.moneyShort(g.target), icon: "shield", tone: "brand" }),
      C.stat({ label: "Faltam", value: UI.money(Math.max(0, g.target - g.current)), sub: UI.pct(g.target ? g.current / g.target : 0) + " concluído", icon: "goals", tone: "warn" }),
      C.stat({ label: "Meses cobertos", value: months.toFixed(1), sub: "ideal: 6 meses", icon: "check", tone: months >= 6 ? "success" : "warn" }),
      C.stat({ label: "Fôlego total", value: runway.monthly ? runway.months.toFixed(1) + " meses" : "—", sub: runway.monthly ? UI.money(runway.assets) + " líquidos ÷ " + UI.money(runway.monthly) + "/mês" : "Cadastre os gastos mensais", icon: "wallet", tone: runway.months >= 6 ? "success" : "info" }),
      C.stat({ label: "Prazo estimado", value: reach.reached ? reach.months + " meses" : "+50 anos", sub: "sobra do mês + PLR, 13º e FGTS", icon: "installments", tone: "default" })
    );

    const progress = C.card(
      { title: "Progresso da reserva", actions: editBtn },
      C.progress(g.current, g.target, { tone: "brand", caption: "Prazo estimado para atingir a meta: " + prazo }),
      E("p", { class: "card-sub", style: "margin-top:14px" }, "Investimentos sugeridos: " + (g.suggested || []).join(" • "))
    );

    // simulador
    const simInput = E("input", { class: "input", type: "number", step: "50", value: Math.max(F.monthlySavings(), 0).toFixed(0) });
    const simRes = E("div", { class: "sim-result", text: "—" });
    const simBtn = C.btn("Simular", () => {
      const val = parseFloat(simInput.value) || 0;
      const extra = val - F.monthlySavings();
      const r = F.monthsToReach(g.target, { extraSavings: extra });
      simRes.textContent = r.reached ? "Você atinge a meta em " + r.months + " meses (" + U.monthLong(r.month) + ")." : "Nesse ritmo, levaria mais de 50 anos. Tente um valor maior.";
    }, "primary");
    const sim = C.card(
      { title: "Simulador: e se eu poupar..." },
      E("div", { class: "sim-row" }, E("label", { class: "field" }, E("span", { class: "field-label", text: "Poupança mensal (R$)" }), simInput), simBtn),
      simRes
    );

    const chart = C.chartBox("Evolução projetada da reserva", "ch-res2", 280, "Considerando rendimento de " + UI.pct(s.settings.assumedAnnualReturn) + " a.a.");

    function onMount() {
      const Ch = App.Charts;
      const r = F.monthlyRate(s.settings.assumedAnnualReturn);
      let bal = g.current;
      const data = [],
        lbl = [];
      const horizon = Math.min(reach.reached ? reach.months + 6 : 60, 120);
      for (let t = 0; t < horizon; t++) {
        // sobra do mês + PLR/13º/FGTS nos meses em que entram
        bal = bal * (1 + r) + Math.max(0, F.monthlySavings()) + F.seasonalForMonth(U.addMonths(F.ref(), t)).total;
        data.push(U.round2(bal));
        lbl.push(U.monthLabel(U.addMonths(F.ref(), t)));
      }
      Ch.line(UI.qs("#ch-res2"), lbl, [
        { label: "Reserva", data: data, fill: true, color: Ch.colors().brand },
        { label: "Meta", data: lbl.map(() => g.target), color: Ch.colors().muted, borderDash: [5, 5] },
      ]);
    }

    return { node: E("div", null, stats, progress, C.grid("two", sim, chart)), onMount };
  }

  /* ---------- Imóvel ---------- */
  function imovel(s) {
    const p = s.goals.property;
    const scenarios = F.propertyScenarios();
    const real = scenarios.find((x) => x.name === "realista");

    const editBtn = C.btn("Editar parâmetros", () =>
      C.formModal({
        title: "Parâmetros do imóvel",
        fields: [
          { name: "location", label: "Bairro", full: true },
          { name: "sizeM2", label: "Tamanho (m²)", type: "number" },
          { name: "target", label: "Valor estimado hoje (R$)", type: "money" },
          { name: "downPaymentPct", label: "Entrada (%)", type: "number", step: "1" },
          { name: "financeAnnualInterest", label: "Juros do financiamento (% a.a.)", type: "number", step: "0.1" },
          { name: "financeTermYears", label: "Prazo do financiamento (anos)", type: "number" },
          { name: "appreciationPct", label: "Valorização do imóvel (% a.a.)", type: "number", step: "0.1" },
          { name: "rendaBruta", label: "Renda bruta mensal (R$, sua ou somada)", type: "money", hint: "O banco olha a renda bruta para aprovar a parcela." },
          { name: "comprometimento", label: "Parcela máxima (% da renda bruta)", type: "number", step: "1" },
        ],
        values: {
          location: p.location,
          sizeM2: p.sizeM2,
          target: p.target,
          downPaymentPct: p.downPaymentPct * 100,
          financeAnnualInterest: p.financeAnnualInterest * 100,
          financeTermYears: p.financeTermYears,
          appreciationPct: p.appreciationPct * 100,
          rendaBruta: real.rendaBruta || "",
          comprometimento: real.comprometimento * 100,
        },
        onSave: (v) => {
          p.location = v.location;
          p.sizeM2 = v.sizeM2;
          p.target = v.target;
          p.downPaymentPct = v.downPaymentPct / 100;
          p.financeAnnualInterest = v.financeAnnualInterest / 100;
          p.financeTermYears = v.financeTermYears;
          p.appreciationPct = v.appreciationPct / 100;
          p.rendaBruta = v.rendaBruta > 0 ? U.round2(v.rendaBruta) : undefined;
          p.comprometimentoMax = v.comprometimento > 0 ? v.comprometimento / 100 : undefined;
          save("Parâmetros salvos.");
        },
      }), "ghost", "edit");

    const stats = C.grid(
      "stats",
      C.stat({ label: "Imóvel-alvo", value: UI.moneyShort(p.target), sub: p.sizeM2 + " m² na " + p.location, icon: "home", tone: "brand" }),
      C.stat({ label: "Idade-alvo", value: s.profile.targetAge + " anos", sub: "em " + real.years + " anos (" + U.monthLabel(F.targetMonth()) + ")", icon: "goals", tone: "default" }),
      C.stat({ label: "Entrada necessária", value: UI.moneyShort(real.entryNeeded), sub: "cenário realista (c/ valorização)", icon: "wallet", tone: "warn" }),
      C.stat({ label: "Poupança necessária", value: UI.money(real.requiredMonthly), sub: "por mês até lá, além da PLR e do 13º", icon: "income", tone: real.requiredMonthly > real.mediaMensal ? "danger" : "success" })
    );

    // Viável = o que você junta cobre a entrada E o banco aprovaria a parcela (até 30% da renda bruta)
    const rows = scenarios.map((sc) => [
      C.badge(sc.name.charAt(0).toUpperCase() + sc.name.slice(1), sc.name === "otimista" ? "success" : sc.name === "conservador" ? "danger" : "brand"),
      UI.money(sc.futureValue),
      UI.money(sc.entryNeeded),
      E("span", { class: "num" }, UI.money(sc.requiredMonthly) + "/mês"),
      E("span", null, UI.money(sc.pricePMT) + "/mês", E("br"), E("small", { class: "muted", text: "pede renda de " + UI.moneyShort(sc.rendaNecessaria) })),
      sc.feasible ? C.badge("viável ✓", "success")
        : !sc.entradaOk ? C.badge("entrada: faltam " + UI.moneyShort(sc.gap), "danger")
        : C.badge(sc.rendaBruta ? "parcela passa de " + UI.pct(sc.comprometimento, 0) + " da renda" : "informe a renda bruta", "danger"),
    ]);

    const table = C.card(
      { title: "Cenários de compra", actions: editBtn },
      E("p", { class: "card-sub" }, "Entrada = " + UI.pct(p.downPaymentPct, 0) + " do valor + ~5% de custos (ITBI/cartório). Financiamento pela Tabela Price a " + UI.pct(p.financeAnnualInterest, 1) + " a.a. por " + p.financeTermYears + " anos. " +
        "O banco costuma aprovar parcela de até " + UI.pct(real.comprometimento, 0) + " da renda bruta" + (real.rendaBruta ? ": com " + UI.money(real.rendaBruta) + ", até " + UI.money(real.maxParcela) + "/mês." : ".")),
      C.table(["Cenário", "Valor futuro", "Entrada", "Poupar", "Financiamento", "Viabilidade"], rows)
    );

    const quando = U.monthLabel(real.targetMonth);
    const diferenca = real.projectedNW - real.entryNeeded;
    const advice = C.card(
      { title: "Plano para o imóvel", class: "advice-card" },
      E("p", null, "Até " + quando + " você deve juntar cerca de " + UI.money(real.projectedNW) + " para a entrada: a sobra média de " + UI.money(real.mediaMensal) + "/mês mais a PLR e o 13º previstos, sem o PGBL (previdência não serve para a entrada). " +
        (real.entradaOk ? "A entrada no cenário realista é de " + UI.money(real.entryNeeded) + ": sobram " + UI.money(diferenca) + "."
          : "A entrada no cenário realista é de " + UI.money(real.entryNeeded) + ": faltam " + UI.money(-diferenca) + " (seria preciso guardar " + UI.money(real.requiredMonthly) + "/mês, além da PLR e do 13º).")),
      E("p", { style: "margin-top:8px" }, !real.rendaBruta ? "Informe a renda bruta em Editar parâmetros para ver se o banco aprovaria a parcela."
        : real.parcelaOk ? "A parcela de " + UI.money(real.pricePMT) + "/mês cabe nos " + UI.pct(real.comprometimento, 0) + " da sua renda bruta (até " + UI.money(real.maxParcela) + ")."
        : "Mas a parcela de " + UI.money(real.pricePMT) + "/mês passa dos " + UI.pct(real.comprometimento, 0) + " da sua renda bruta (até " + UI.money(real.maxParcela) + "): o banco pediria renda de uns " + UI.moneyShort(real.rendaNecessaria) + ", sua ou somada com a de outra pessoa. " +
          "Com a renda de hoje, o banco financiaria até uns " + UI.moneyShort(real.financiavel) + " e, com o que você deve juntar, cabe um imóvel de uns " + UI.moneyShort(real.imovelQueCabeHoje) + " em valores de hoje (" + UI.moneyShort(real.imovelQueCabe) + " em " + quando + ")."),
      E("p", { class: "muted", style: "margin-top:8px" }, "No ritmo de gasto atual (cartões: a fatura aberta e os últimos 30 dias; Pix e débito: o previsto no Orçamento), com a PLR e o 13º de Planejamento › Renda e rendimento de " + UI.pct(real.annualReturn, 0) + " a.a.")
    );

    const chart = C.chartBox("Entrada necessária vs. o que você junta", "ch-imovel", 280, "Por cenário, na idade-alvo (sem o PGBL)");

    function onMount() {
      const Ch = App.Charts;
      Ch.bar(UI.qs("#ch-imovel"), scenarios.map((sc) => sc.name), [
        { label: "Entrada necessária", data: scenarios.map((sc) => sc.entryNeeded), color: Ch.colors().warn },
        { label: "O que você junta", data: scenarios.map((sc) => sc.projectedNW), color: Ch.colors().brand },
      ]);
    }

    return { node: E("div", null, stats, table, C.grid("two", advice, chart)), onMount };
  }

  /* ---------- Minhas metas (N metas + carimbo de PLR/13º/FGTS) — Épico 4 ---------- */
  function custom(s) {
    const goals = s.goals.custom || [];
    const addRow = E("div", { class: "btn-row", style: "margin-bottom:14px" }, C.btn("Nova meta", () => formMeta(s, null), "primary", "plus"));
    const intro = E("p", { class: "card-sub", style: "margin-bottom:10px" }, "Crie metas e vincule (carimbe) sua PLR, 13º ou FGTS. O dinheiro carimbado some do seu “Dinheiro Livre” daquele mês — sem falsa sensação de sobra.");
    const list = goals.length ? E("div", { class: "metas-list" }, goals.map((g) => goalCard(s, g))) : C.empty("Nenhuma meta ainda. Crie a primeira!", "goals");
    return { node: E("div", null, intro, addRow, list), onMount() {} };
  }

  function goalCard(s, g) {
    const alloc = F.goalAllocated(g);
    const pct = g.target ? alloc / g.target : 0;
    const allocList = (g.allocations || []).length
      ? E("div", null, (g.allocations || []).map((a) =>
          E("div", { class: "info-row" },
            E("span", { text: a.label + " · " + U.monthLong(a.month) }),
            E("div", { class: "day-fields" }, E("strong", { class: "num pos", text: UI.money(a.amount) }),
              C.iconBtn("trash", () => { g.allocations = (g.allocations || []).filter((x) => x.id !== a.id); save("Vínculo removido."); }, "Remover", "danger")))))
      : E("p", { class: "muted", text: "Nada vinculado ainda." });

    return C.card(
      { title: g.name, actions: E("div", { class: "card-actions" }, C.iconBtn("edit", () => formMeta(s, g), "Editar"), C.iconBtn("trash", () => delMeta(s, g), "Excluir", "danger")) },
      C.grid("stats",
        C.stat({ label: "Valor alvo", value: UI.money(g.target), sub: "até " + U.monthLong(g.deadline), icon: "goals", tone: "brand" }),
        C.stat({ label: "Carimbado", value: UI.money(alloc), sub: UI.pct(pct) + " da meta", icon: "wallet", tone: alloc >= g.target ? "success" : "warn" }),
        C.stat({ label: "Faltam", value: UI.money(Math.max(0, g.target - alloc)), sub: "para atingir", icon: "installments", tone: "default" })
      ),
      C.progress(alloc, g.target, { tone: alloc >= g.target ? "success" : "brand" }),
      E("p", { class: "card-sub", style: "margin-top:14px" }, "Dinheiro carimbado (PLR / 13º / FGTS):"),
      allocList,
      E("div", { class: "btn-row", style: "margin-top:10px" }, C.btn("Vincular dinheiro", () => vincularModal(s, g), "ghost", "plus"))
    );
  }

  function vincularModal(s, g) {
    const usados = new Set();
    (s.goals.custom || []).forEach((gg) => (gg.allocations || []).forEach((a) => usados.add(a.type + "|" + a.month)));
    const disp = F.seasonalEventsAhead(24).filter((ev) => !usados.has(ev.type + "|" + ev.month));
    if (!disp.length) return UI.toast("Nenhum recebimento sazonal disponível (já carimbou tudo).", "error");
    let modal;
    const list = E("div", { class: "vinc-list" }, disp.map((ev) =>
      E("button", { class: "vinc-item", onclick: () => {
        g.allocations = g.allocations || [];
        g.allocations.push({ id: U.uid(), type: ev.type, month: ev.month, amount: ev.amount, label: ev.label });
        modal.close();
        save("Carimbado: " + ev.label + " de " + U.monthLong(ev.month) + ".");
      } },
        E("span", { text: ev.label + " · " + U.monthLong(ev.month) }),
        E("strong", { class: "num pos", text: UI.money(ev.amount) }))
    ));
    modal = UI.modal({
      title: "Vincular dinheiro a “" + g.name + "”",
      content: E("div", null, E("p", { class: "card-sub" }, "Escolha um recebimento sazonal para carimbar nesta meta. Ele sai do seu “Dinheiro Livre” naquele mês."), list),
      buttons: [{ label: "Fechar", variant: "ghost" }],
    });
  }

  function formMeta(s, g) {
    const months = [];
    for (let t = 0; t < 60; t++) { const ym = U.addMonths(F.ref(), t); months.push({ value: ym, label: U.monthLong(ym) }); }
    C.formModal({
      title: g ? "Editar meta" : "Nova meta",
      fields: [
        { name: "name", label: "Nome da meta", full: true },
        { name: "target", label: "Valor alvo (R$)", type: "money" },
        { name: "deadline", label: "Prazo (mês/ano)", type: "select", options: months },
      ],
      values: g ? { name: g.name, target: g.target, deadline: g.deadline } : { deadline: U.addMonths(F.ref(), 12) },
      onSave: (v) => {
        if (g) { g.name = v.name || g.name; g.target = v.target || 0; g.deadline = v.deadline; }
        else { (s.goals.custom = s.goals.custom || []).push({ id: U.uid(), name: v.name || "Nova meta", target: v.target || 0, deadline: v.deadline, allocations: [] }); }
        save("Meta salva.");
      },
    });
  }

  function delMeta(s, g) {
    UI.confirm('Excluir a meta "' + g.name + '"?', { danger: true, okText: "Excluir" }).then((ok) => {
      if (!ok) return;
      s.goals.custom = (s.goals.custom || []).filter((x) => x.id !== g.id);
      save("Meta excluída.");
    });
  }
})();
