/* =========================================================================
 * pages/investimentos.js  —  Patrimônio › Visão geral
 * O que você tem (contas e investimentos do Open Finance + bens lançados à
 * mão, como títulos de capitalização) menos o que você deve, onde está o
 * dinheiro, simulador de independência financeira e patrimônio futuro.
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

  // tipo de bem -> ícone
  const CLASSES = [["Conta", "🏦"], ["Renda fixa", "💵"], ["Capitalização", "🎟️"], ["Fundos", "📊"], ["Ações", "📈"], ["Cripto", "🪙"], ["Previdência", "🛡️"], ["Imóvel", "🏠"], ["Veículo", "🚗"], ["Outros", "📦"]];
  const icone = (classe) => (CLASSES.find((c) => c[0] === classe) || [null, "📦"])[1];
  const LIQUIDEZ = { imediata: "resgate na hora", carencia: "tem carência", longo: "longo prazo" };
  const dataBR = (iso) => (iso ? iso.slice(8, 10) + "/" + iso.slice(5, 7) + "/" + iso.slice(0, 4) : "—");

  App.pages = App.pages || {};
  App.pages.investimentos = function () {
    const s = App.store.state;
    const fire = F.fire();
    const nw = F.netWorth();
    const sched = F.debtPayoffSchedule();
    const deve = sched.totalRemaining;
    const doBolso = F.debtOutOfPocket();
    const temOpenFinance = Boolean(s.bankData && s.bankData.pluggy);

    // bens: os do Open Finance (atualizam sozinhos), os lançados à mão e a reserva
    const bens = F.investments().filter((i) => i.manual || i.amount !== 0);
    const liquido = U.round2(nw - deve);
    const hero = E("div", { class: "hero-grid" },
      C.kpi({
        feature: true, label: "Patrimônio líquido", value: UI.money(liquido),
        lines: [["O que você tem", UI.money(nw)], ["O que você deve", UI.money(deve)]],
        sub: deve > doBolso + 1 ? UI.money(deve - doBolso) + " das dívidas são cobertos por aportes de outras pessoas" : null,
        onClick: () => App.go("dividas"),
      }),
      C.kpi({ label: "O que você tem", value: UI.money(nw), sub: bens.length + " bem(ns) e investimento(s)" + (s.goals.emergency.current > 0 ? " + reserva" : "") }),
      C.kpi({ label: "Renda passiva hoje", value: UI.money(fire.passiveMonthly) + "/mês", sub: "regra dos " + UI.pct(fire.safeWithdrawal, 0) + " ao ano · " + UI.pct(fire.progress, 1) + " do 1º milhão" }));

    const linha = (i) => {
      const auto = !i.manual && temOpenFinance;
      const origem = i.manual ? "lançado por você" + (i.updatedAt ? " em " + dataBR(i.updatedAt) : "") : auto ? "Open Finance (atualiza sozinho)" : "manual";
      return C.row({
        icone: icone(i.class), titulo: i.name,
        sub: [i.class, i.institution, i.aporteMensal > 0 ? "+ " + UI.money(i.aporteMensal) + "/mês" : null, i.liquidez ? LIQUIDEZ[i.liquidez] : null, origem].filter(Boolean).join(" · "),
        valor: (i.amount < 0 ? "− " : "") + UI.money(Math.abs(i.amount)), valorSub: i.amount < 0 ? "no negativo" : null,
        onClick: auto ? () => detalheOpenFinance(s, i) : () => formInv(s, i),
      });
    };
    const reserva = C.row({
      icone: "🛟", titulo: "Reserva de emergência", sub: "meta: 6 meses de gastos · toque para atualizar",
      valor: UI.money(s.goals.emergency.current), onClick: () => editReserva(s),
    });
    const patrimonio = C.card(
      { title: "Seus bens e investimentos", actions: C.btn("Adicionar", () => formInv(s, null), "primary", "plus") },
      E("p", { class: "card-sub" }, "Contas e investimentos dos bancos conectados vêm do Open Finance. O que não vem (título de capitalização, imóvel, carro, previdência de outro banco), lance aqui."),
      E("div", { class: "list" }, bens.map(linha), reserva));

    // onde está o dinheiro (só o que é positivo; conta no negativo entra no total, não vira fatia)
    const classes = F.netWorthByClass().filter((c) => c.amount > 0);
    const totalPos = classes.reduce((a, c) => a + c.amount, 0);
    const onde = classes.length
      ? C.card({ title: "Onde está o seu dinheiro" }, C.hbars(classes.map((c) => ({ nome: icone(c.class) + " " + c.class, valor: c.amount, cor: "var(--brand)", sub: Math.round((c.amount / (totalPos || 1)) * 100) + "%" }))))
      : null;

    // FIRE / independência financeira (simulador interativo)
    const inAporte = E("input", { class: "input", type: "number", step: "100", value: Math.max(F.monthlySavings(), 0).toFixed(0) });
    const inRet = E("input", { class: "input", type: "number", step: "0.5", value: (s.settings.assumedAnnualReturn * 100).toFixed(1) });
    const inMeta = E("input", { class: "input", type: "number", step: "10000", value: s.goals.fire.target });
    const out = E("div", { class: "sim-result", text: "—" });
    const simBtn = C.btn("Simular", () => {
      const aporte = parseFloat(inAporte.value) || 0;
      const ret = (parseFloat(inRet.value) || 0) / 100;
      const meta = parseFloat(inMeta.value) || 0;
      const r = F.monthlyRate(ret);
      let bal = nw, months = 0;
      while (bal < meta && months < 1200) {
        bal = bal * (1 + r) + aporte;
        months++;
      }
      if (bal < meta) out.textContent = "Com esses valores, levaria mais de 100 anos. Aumente o aporte ou a meta.";
      else {
        const when = U.addMonths(F.ref(), months - 1);
        const passive = (meta * ((parseFloat(inRet.value) || 0) / 100 > 0 ? s.goals.fire.safeWithdrawal : 0.04)) / 12;
        out.innerHTML = "🎯 Você atingirá <b>" + UI.money(meta) + "</b> em <b>" + U.monthLong(when) + "</b> (" + (months / 12).toFixed(1) + " anos) — renda passiva de ~" + UI.money(passive) + "/mês.";
      }
    }, "primary");

    const sim = C.card(
      { title: "Simulador de independência financeira" },
      E("p", { class: "card-sub" }, "Patrimônio atual: " + UI.money(nw) + ". Quando você atinge sua meta?"),
      E(
        "div",
        { class: "sim-grid" },
        field("Aporte mensal (R$)", inAporte),
        field("Rentabilidade (% a.a.)", inRet),
        field("Meta (R$)", inMeta)
      ),
      E("div", { style: "margin-top:12px" }, simBtn),
      out,
      E("p", { class: "muted", style: "margin-top:10px" }, fire.coversExpenses ? "✅ Sua renda passiva já cobriria seus gastos mensais!" : "Pela regra dos 4%, você precisa de ~" + UI.money(fire.ruleTarget) + " para viver da renda passiva (cobrir " + UI.money(F.monthlyOutflow()) + "/mês).")
    );

    const evo = C.chartBox("Evolução do patrimônio", "ch-invevo", 280, "Projeção dos próximos 36 meses");

    /* ---- Épico 8: Patrimônio futuro projetado (longo prazo + crossover) ---- */
    const ages = [25, 27, 30, 35].filter((a) => a > F.ageNow());
    const wealthSeries = F.projectWealth(F.monthsUntilAge(Math.max(35, F.ageNow() + 1)) + 2);
    const crossover = F.wealthCrossover(wealthSeries);
    const heroAges = C.grid("stats", ages.map((a) => {
      const v = F.wealthAtAge(a);
      return C.stat({ label: "🏠 Patrimônio aos " + a, value: UI.moneyShort(v), sub: "projeção (" + U.monthLabel(U.addMonths(F.ref(), F.monthsUntilAge(a))) + ")", icon: "goals", tone: v >= 0 ? "success" : "danger" });
    }));
    const crossoverCard = C.card({ class: "advice-card" }, crossover
      ? E("p", null, "✨ ", E("strong", { text: "Crossover do patrimônio: " + U.monthLong(crossover) }), " — mês em que seu patrimônio líquido cruza o zero e fica positivo (ativos superam as dívidas).")
      : E("p", null, "Seu patrimônio líquido ainda não cruza o zero no horizonte projetado. Quitar dívidas e aumentar aportes antecipa esse marco."));
    const wealthChart = C.chartBox("Patrimônio futuro projetado (longo prazo)", "ch-wealth", 300, "Ativos − dívidas, com juros compostos. ⭐ = crossover (vira positivo).");
    const epico8 = E("div", null,
      C.section("Patrimônio futuro"),
      E("p", { class: "muted", style: "margin:-6px 0 12px" }, "Projeção de longo prazo cruzando aportes, juros e quitação das dívidas."),
      heroAges, crossoverCard, wealthChart
    );

    const node = E("div", { class: "page" }, C.pageHeader("Patrimônio", "O que você tem e o que você deve."), hero, E("div", { class: "grid main-side" }, patrimonio, onde), C.grid("two", sim, evo), epico8);

    function onMount() {
      const Ch = App.Charts;
      const proj = F.projectNetWorth(36).slice(1);
      Ch.line(UI.qs("#ch-invevo"), proj.map((p) => U.monthLabel(p.month)), [{ label: "Patrimônio", data: proj.map((p) => p.nw), fill: true }]);

      // Épico 8: patrimônio líquido de longo prazo + marcador de crossover
      const ws = wealthSeries;
      const ds = [
        { label: "Patrimônio líquido", data: ws.map((p) => p.net), fill: true, color: Ch.colors().brand },
        { label: "Zero", data: ws.map(() => 0), color: Ch.colors().muted, borderDash: [5, 5] },
      ];
      const ci = crossover ? ws.findIndex((p) => p.month === crossover) : -1;
      if (ci >= 0) { const mark = ws.map(() => null); mark[ci] = 0; ds.push({ label: "Crossover", data: mark, color: Ch.colors().success, pointRadius: 7, pointHoverRadius: 9, showLine: false }); }
      Ch.line(UI.qs("#ch-wealth"), ws.map((p) => U.monthLabel(p.month)), ds);
    }

    return { node, onMount };
  };

  function field(label, input) {
    return E("label", { class: "field" }, E("span", { class: "field-label", text: label }), input);
  }
  // O que compõe uma classe que vem do Open Finance: cada conta ou aplicação, com taxa, vencimento e o valor
  // líquido (o bruto embaixo quando difere)
  function detalheOpenFinance(s, i) {
    const pl = (s.bankData && s.bankData.pluggy) || {};
    const lista = (pl.investimentos || []).filter((d) => d.classe === i.class);
    const soma = U.round2(lista.reduce((t, d) => t + d.saldo, 0));
    const zerados = (pl.investimentosZerados || {})[i.class] || 0;
    const dinheiro = (v) => (v < 0 ? "− " : "") + UI.money(Math.abs(v));
    const taxaTexto = (d) => (d.taxa == null ? null : d.indexador === "CDI" ? String(d.taxa).replace(".", ",") + "% do CDI" : (d.indexador ? d.indexador + " " : "") + String(d.taxa).replace(".", ",") + "%");
    const corpo = lista.length
      ? E("div", { class: "list detalhe-of" }, lista.map((d) => C.row({
          icone: icone(i.class),
          titulo: (d.tipo || "Aplicação") + (d.banco ? " · " + d.banco : ""),
          sub: [taxaTexto(d), d.vencimento ? "vence em " + dataBR(d.vencimento) : null, d.posicao ? "posição de " + dataBR(d.posicao) : null].filter(Boolean).join(" · "),
          valor: dinheiro(d.saldo),
          valorSub: d.bruto != null && Math.abs(d.bruto - d.saldo) >= 0.01 ? "bruto " + UI.money(d.bruto) : null,
        })))
      : C.empty("O detalhe aparece na próxima atualização do Open Finance.", "coins");
    const resumo = lista.length
      ? lista.length + (lista.length === 1 ? (i.class === "Conta" ? " conta soma " : " aplicação soma ") : (i.class === "Conta" ? " contas somam " : " aplicações somam ")) + dinheiro(soma) + (Math.abs(soma - i.amount) >= 0.01 ? " (na tela: " + dinheiro(i.amount) + ", da última atualização aplicada)" : "") + "."
      : "";
    UI.modal({
      title: i.name,
      content: E("div", null,
        resumo ? E("p", { class: "card-sub", text: resumo }) : null,
        corpo,
        zerados ? E("p", { class: "muted", style: "font-size:12.5px;margin-top:10px", text: zerados + (zerados === 1 ? " aplicação zerada (como uma caixinha resgatada) não aparece." : " aplicações zeradas (como caixinhas resgatadas) não aparecem.") }) : null,
        E("p", { class: "muted", style: "font-size:12.5px;margin-top:8px", text: (i.class === "Conta" ? "Saldo de cada conta" : "Valor líquido: o que você recebe resgatando hoje, já sem IR e IOF; o bruto aparece embaixo quando é diferente") + ". Vem do Open Finance e atualiza sozinho." })),
      buttons: [{ label: "Fechar", variant: "primary" }],
    });
  }

  function formInv(s, item) {
    App.C.formModal({
      title: item ? "Editar bem" : "Novo bem ou investimento",
      fields: [
        { name: "name", label: "Nome", full: true, placeholder: "ex.: Título de capitalização" },
        { name: "class", label: "Tipo", type: "select", options: CLASSES.map(([c, ic]) => ({ value: c, label: ic + " " + c })) },
        { name: "institution", label: "Banco / onde está" },
        { name: "amount", label: "Valor atual (R$)", type: "money" },
        { name: "liquidez", label: "Dá para resgatar quando?", type: "select", options: [{ value: "imediata", label: "Na hora" }, { value: "carencia", label: "Tem carência / prazo" }, { value: "longo", label: "Longo prazo (imóvel, carro, previdência)" }] },
        { name: "aporteMensal", label: "Aporte todo mês sem passar pela conta (R$, opcional)", type: "money" },
        { name: "notes", label: "Observações", type: "textarea", full: true },
      ],
      values: item ? Object.assign({ liquidez: "imediata" }, item) : { class: "Renda fixa", amount: 0, liquidez: "imediata" },
      onSave: (v) => {
        if (!v.name || !v.name.trim()) return UI.toast("Dê um nome para o bem.", "error");
        // AporteMensal: dinheiro que vai direto para o bem todo mês
        const dados = { name: v.name.trim(), class: v.class, institution: (v.institution || "").trim() || undefined, amount: U.round2(v.amount), liquidez: v.liquidez, aporteMensal: v.aporteMensal > 0 ? U.round2(v.aporteMensal) : undefined, notes: (v.notes || "").trim() || undefined, manual: true, updatedAt: U.hoje() };
        if (item) Object.assign(item, dados);
        else s.investments.push(Object.assign({ id: U.uid() }, dados));
        save("Bem salvo.");
      },
      extraButtons: item ? [{ label: "Excluir", variant: "ghost", onClick: () => delInv(s, item) }] : null,
    });
  }
  function delInv(s, item) {
    UI.confirm('Excluir "' + item.name + '"?', { danger: true, okText: "Excluir" }).then((ok) => {
      if (!ok) return;
      const i = s.investments.findIndex((x) => x.id === item.id);
      if (i >= 0) s.investments.splice(i, 1);
      save("Excluído.");
    });
  }
  function editReserva(s) {
    App.C.formModal({
      title: "Reserva de emergência",
      fields: [{ name: "current", label: "Saldo atual da reserva (R$)", type: "money" }],
      values: { current: s.goals.emergency.current },
      onSave: (v) => {
        s.goals.emergency.current = v.current;
        save("Reserva atualizada.");
      },
    });
  }
})();
