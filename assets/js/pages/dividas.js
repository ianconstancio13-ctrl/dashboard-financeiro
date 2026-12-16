/* =========================================================================
 * pages/dividas.js  —  Cronograma de quitação de dívidas
 * ========================================================================= */
(function () {
  "use strict";
  const UI = App.UI,
    C = App.C,
    E = UI.el,
    F = App.Finance,
    U = App.util;

  App.pages = App.pages || {};
  App.pages.dividas = function () {
    const s = App.store.state;
    const sched = F.debtPayoffSchedule();

    // quanto sai do próprio bolso: parcelas do cartão, dívidas sem aporte e, nas cobertas pelo
    // aporte de outra pessoa, só a diferença quando a parcela é maior que o aporte
    const yours = F.debtOutOfPocket();
    const monthlyNow = U.round2(F.debtsForMonth(F.ref()).total + F.installmentsForMonth(F.ref()).total);

    // progresso geral (valor pago / valor contratado total)
    const totalOrig = sched.items.reduce((a, x) => a + x.total * x.monthly, 0);
    const paidVal = sched.items.reduce((a, x) => a + (x.total - x.remaining) * x.monthly, 0);
    const overallPct = totalOrig ? (paidVal / totalOrig) * 100 : 0;
    const monthsLeft = sched.freeMonth ? Math.max(0, U.monthDiff(sched.freeMonth, F.ref())) : 0;

    /* ---- Timeline de quitação (cronológica) ---- */
    const payoffOrder = sched.items.slice().filter((x) => x.end).sort((a, b) => U.monthIndex(a.end) - U.monthIndex(b.end));
    const timelineCard = C.card(
      { title: "Timeline de quitação" },
      E("p", { class: "card-sub" }, "Quando cada dívida zera, em ordem."),
      E("div", { class: "payoff-tl" }, payoffOrder.map((x) =>
        E("div", { class: "payoff-row" },
          E("span", { class: "payoff-when", text: U.monthLabel(x.end) }),
          E("span", { class: "payoff-what" }, E("strong", { text: x.name }), E("span", { class: "muted", text: " · " + x.institution })),
          E("span", { class: "payoff-val muted", text: UI.money(x.remainingValue) })
        )))
    );

    const hero = E("div", { class: "hero-grid" },
      C.kpi({
        feature: true, label: "Livre de dívidas em", value: sched.freeMonth ? U.monthLong(sched.freeMonth) : "Sem dívidas 🎉",
        extra: E("span", { class: "badge", style: "--tone:var(--success)", text: overallPct.toFixed(0) + "% quitado" }),
        lines: [["Faltam", monthsLeft + " meses"], ["Valor restante", UI.money(sched.totalRemaining)]],
      }),
      C.kpi({ label: "Parcelas deste mês", value: UI.money(monthlyNow), sub: sched.items.length + " dívida(s) e parcelamento(s) ativos" }),
      C.kpi({ label: "Sai do seu bolso", value: UI.money(yours), sub: "do total em aberto; o resto é coberto por aportes" }));

    /* ---- Distribuição: financiamentos um a um, parcelamentos somados por cartão ---- */
    const blocos = {};
    sched.items.forEach((x) => {
      const k = x.group === "Parcelas do cartão" ? "Parcelamentos · " + x.institution : x.name;
      blocos[k] = blocos[k] || { nome: k, valor: 0, n: 0, cartao: x.group === "Parcelas do cartão" };
      blocos[k].valor += x.remainingValue;
      blocos[k].n++;
    });
    const distribuicao = Object.values(blocos).sort((a, b) => b.valor - a.valor);
    const distribuicaoCard = C.card({ title: "Distribuição da dívida" },
      E("p", { class: "card-sub" }, "Quanto falta pagar em cada uma, do maior para o menor."),
      distribuicao.length
        ? C.hbars(distribuicao.map((d) => ({
            nome: (d.cartao ? "💳 " : /empr/i.test(d.nome) ? "🏦 " : "🎓 ") + d.nome, valor: U.round2(d.valor), cor: d.cartao ? "var(--brand)" : "var(--warn)",
            sub: Math.round((d.valor / (sched.totalRemaining || 1)) * 100) + "%" + (d.cartao ? " · " + d.n + " compra(s)" : ""),
          })))
        : C.empty("Nenhuma dívida em aberto.", "check"));

    const finList = sched.items.filter((x) => x.group === "Financiamentos e dívidas");
    const cards = sched.items.filter((x) => x.group === "Parcelas do cartão");

    const groupCard = (title, list, note, actions) =>
      C.card(
        { title: title + " (" + list.length + ")", actions },
        note ? E("p", { class: "card-sub" }, note) : null,
        list.length ? list.map(debtRow) : C.empty("Nada por aqui.", "check")
      );
    const novaDivida = C.btn("Nova dívida", () => formDivida(null), "primary", "plus");
    const debtMode = App._debtPlanMode || "juros";
    const debtOrder = App.Features.debtPlan(debtMode);
    const debtModeSelector = C.chips([
      { valor: "juros", rotulo: "Juros primeiro" },
      { valor: "saldo", rotulo: "Menor saldo" },
    ], debtMode, (value) => { App._debtPlanMode = value; App.refresh(); });
    const debtPriorityCard = C.card({ title: "Estratégia para quitar", actions: debtModeSelector },
      E("p", { class: "card-sub", text: debtMode === "juros"
        ? "Ordena pelas maiores taxas cadastradas. Dívidas sem taxa ficam depois; parcelamentos do cartão entram como sem taxa informada."
        : "Ordena pelo menor valor em aberto para priorizar quitações rápidas." }),
      E("p", { class: "card-sub" }, "A economia é uma estimativa baseada na taxa mensal ou no saldo recente informado pelo banco. Confirme o valor de quitação antes de tomar uma decisão."),
      debtOrder.length
        ? E("div", { class: "list" }, debtOrder.slice(0, 8).map((x, i) => C.row({
            icone: String(i + 1), cor: i === 0 ? "var(--brand)" : null, titulo: x.name,
            sub: x.rate != null ? x.rate.toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + "% a.m. · economia à vista ~" + UI.money(x.savings || 0) : x.savings != null ? "Diferença estimada com saldo bancário recente: " + UI.money(x.savings) : x.debt ? "Taxa não cadastrada · atualize no lápis da dívida" : "Parcelamento de cartão sem taxa cadastrada",
            valor: UI.money(x.remainingValue), valorSub: "em aberto",
          })))
        : C.empty("Nenhuma dívida ativa sob sua responsabilidade.", "check"));

    /* ---- Dados da evolução (compartilhados node/onMount) ---- */
    const N = Math.min(Math.max(sched.freeMonth ? U.monthDiff(sched.freeMonth, F.ref()) + 2 : 12, 6), 36);
    const tl = F.debtTimeline(N);

    // Anotações automáticas de saltos (ex.: entrada do 2º financiamento)
    const annotations = [];
    for (let i = 1; i < tl.length; i++) {
      const delta = U.round2(tl[i].balance - tl[i - 1].balance);
      if (delta > 500) {
        const d = (s.debts || []).find((db) => db.firstMonth === tl[i].month);
        annotations.push({ month: tl[i].month, delta, cause: d ? d.name : "novo lançamento" });
      }
    }
    const annList = annotations.length
      ? E("div", { class: "anno-list" }, annotations.map((a) => E("div", { class: "anno-row" }, E("span", { class: "anno-when", text: U.monthLabel(a.month) }), E("span", null, "📈 +" + UI.money(a.delta) + " — " + a.cause))))
      : E("p", { class: "muted", text: "Sem saltos relevantes no período." });
    const detailDiv = E("div", { class: "debt-detail muted", text: "Clique num mês no gráfico acima para ver as dívidas ativas." });
    const evoDetailCard = C.card({ title: "Detalhe da evolução" }, E("p", { class: "card-sub" }, "Anotações de saltos e detalhe por mês (clique no gráfico)."), annList, E("hr", { class: "sep" }), detailDiv);

    // Heatmap (comprometimento mensal)
    const heat = tl.map((pt) => ({ month: pt.month, load: U.round2(sched.items.filter((x) => U.monthIndex(x.end) >= U.monthIndex(pt.month)).reduce((a, x) => a + x.monthly, 0)) }));
    const maxLoad = Math.max(1, ...heat.map((h) => h.load));
    const heatCard = C.card(
      { title: "Mapa de calor — comprometimento mensal" },
      E("p", { class: "card-sub" }, "Quanto sai em dívidas/parcelas por mês (vermelho = alto, verde = folga)."),
      E("div", { class: "heatmap" }, heat.map((h) => {
        const r = h.load / maxLoad;
        return E("div", { class: "heat-cell", style: "background:hsl(" + Math.round((1 - r) * 120) + ",62%,46%)", title: U.monthLong(h.month) + ": " + UI.money(h.load) },
          E("span", { class: "heat-m", text: U.monthLabel(h.month) }), E("span", { class: "heat-v", text: UI.moneyShort(h.load) }));
      }))
    );

    /* ---- Bloco 5: Simulador de antecipação (LOCAL — só grava ao confirmar) ---- */
    // modelo: paga a carga mensal (heat) + extra; acha o novo mês de quitação. Não toca no estado.
    function simulate(oneTime, monthlyExtra) {
      const total = sched.totalRemaining;
      let paid = Math.min(oneTime, total);
      if (paid >= total) return { months: 0 };
      let m = 0;
      while (m < 600) {
        const load = m < heat.length ? heat[m].load : 0;
        const step = load + monthlyExtra;
        if (step <= 0) return null; // não quita
        paid += step; m++;
        if (paid >= total) break;
      }
      return { months: m };
    }
    const fieldLbl = (label, input) => E("label", { class: "field" }, E("span", { class: "field-label", text: label }), input);
    function simuladorCard() {
      const dx = s.debtExtra || {};
      const oneInp = E("input", { class: "input", type: "number", min: "0", step: "100", value: String(dx.oneTime || 0) });
      const monInp = E("input", { class: "input", type: "number", min: "0", step: "50", value: String(dx.monthly || 0) });
      const out = E("div", { class: "sim-out muted", text: "Informe um aporte e clique em Simular. (Nada é salvo até confirmar.)" });
      const base = simulate(0, 0);
      const run = () => {
        const ot = Math.max(0, parseFloat(oneInp.value) || 0);
        const mo = Math.max(0, parseFloat(monInp.value) || 0);
        const sim = simulate(ot, mo);
        UI.clear(out); out.classList.remove("muted");
        if (!sim) { out.appendChild(E("p", { text: "Com esses valores a dívida não quita — tente um aporte mensal maior." })); return; }
        const ant = base ? Math.max(0, base.months - sim.months) : 0;
        const newFree = sched.freeMonth ? U.addMonths(sched.freeMonth, -ant) : null;
        out.appendChild(E("div", { class: "sim-line" }, E("strong", { text: "Nova quitação: " + (newFree ? U.monthLong(newFree) : "—") })));
        out.appendChild(E("div", { class: "muted", text: "Antecipa em " + ant + " mês(es)" + (ot ? " · " + UI.money(ot) + " único" : "") + (mo ? " · " + UI.money(mo) + "/mês" : "") }));
      };
      const btnSim = C.btn("Simular", run, "primary", "scale");
      const btnConf = C.btn("Confirmar aporte", () => {
        const ot = Math.max(0, parseFloat(oneInp.value) || 0), mo = Math.max(0, parseFloat(monInp.value) || 0);
        if (!ot && !mo) return UI.toast("Informe um aporte primeiro.", "error");
        UI.confirm("Confirmar aporte extra de " + (ot ? UI.money(ot) + " único " : "") + (mo ? UI.money(mo) + "/mês" : "") + "? Isso salva o plano.", { okText: "Confirmar" }).then((ok) => {
          if (!ok) return;
          s.debtExtra = { oneTime: ot, monthly: mo, savedAt: new Date().toISOString() };
          App.store.save(); UI.toast("Aporte confirmado e salvo."); App.refresh();
        });
      }, "ghost", "check");
      return C.card(
        { title: "Simulador de antecipação" },
        E("p", { class: "card-sub" }, "Teste aportes extras. A simulação roda só aqui (estado local) — nada é gravado até você clicar em Confirmar."),
        E("div", { class: "sim-grid" }, fieldLbl("Aporte único (R$)", oneInp), fieldLbl("Aporte mensal extra (R$)", monInp)),
        E("div", { class: "btn-row", style: "margin:12px 0" }, btnSim, btnConf),
        out,
        (dx.oneTime || dx.monthly) ? E("p", { class: "muted", style: "margin-top:8px" }, "✔ Plano salvo: " + (dx.oneTime ? UI.money(dx.oneTime) + " único " : "") + (dx.monthly ? UI.money(dx.monthly) + "/mês" : "")) : null
      );
    }

    const node = E(
      "div",
      { class: "page" },
      C.pageHeader("Dívidas", "Financiamentos, empréstimos e parcelamentos: quando cada um zera."),
      hero,
      debtPriorityCard,
      groupCard("Financiamentos e empréstimos", finList, "Toque no lápis para corrigir valor, datas ou como contar as parcelas pagas.", novaDivida),
      C.grid("two", distribuicaoCard, timelineCard),
      C.chartBox("Evolução da dívida total", "ch-debt", 280, "Soma de tudo em aberto. Toque num mês para detalhar."),
      evoDetailCard,
      C.grid("two", heatCard, simuladorCard()),
      C.chartBox("Dinheiro livre por mês", "ch-free", 260, "Sobra de caixa mês a mês, com PLR, 13º e FGTS nos meses em que entram. Toque num mês para ver a conta."),
      groupCard("Parcelas do cartão", cards, "Compras parceladas no cartão (você paga via fatura)."),
      sched.freeMonth
        ? C.card({ class: "advice-card" }, E("p", null, "🏁 Mantendo o plano atual, você fica ", E("strong", { text: "livre de todas as dívidas em " + U.monthLong(sched.freeMonth) }), ". A última a sair é " + (payoffOrder.length ? payoffOrder[payoffOrder.length - 1].name : "—") + "."))
        : null
    );

    function onMount() {
      const Ch = App.Charts;
      // Bloco 2: dinheiro livre por mês (já inclui as rendas sazonais da Onda B)
      const flow = F.futureCashFlow(18);
      Ch.line(UI.qs("#ch-free"), flow.map((p) => U.monthLabel(p.month)), [{ label: "Dinheiro livre", data: flow.map((p) => p.free), fill: true, color: Ch.colors().brand2 }],
        { aoClicar: (i) => C.fluxoDoMes(flow[i]), dicaClique: "Toque para ver a conta do mês" });

      // Bloco 3: evolução interativa (clique mostra detalhe do mês)
      const debtChart = Ch.line(UI.qs("#ch-debt"), tl.map((m) => U.monthLabel(m.month)), [{ label: "Dívida total", data: tl.map((m) => m.balance), fill: true, color: Ch.colors().danger }]);
      const cv = UI.qs("#ch-debt");
      if (cv && debtChart) cv.onclick = (e) => {
        const pts = debtChart.getElementsAtEventForMode(e, "index", { intersect: false }, true);
        if (!pts.length) return;
        const ym = tl[pts[0].index].month;
        const ativas = sched.items.filter((x) => U.monthIndex(x.end) >= U.monthIndex(ym));
        UI.clear(detailDiv); detailDiv.classList.remove("muted");
        detailDiv.appendChild(E("strong", { text: U.monthLong(ym) + " — dívida total " + UI.money(tl[pts[0].index].balance) }));
        if (!ativas.length) { detailDiv.appendChild(E("p", { class: "muted", text: "Nenhuma dívida ativa — livre! 🎉" })); return; }
        ativas.forEach((x) => detailDiv.appendChild(E("div", { class: "info-row" }, E("span", { text: x.name }), E("span", { class: "muted num", text: UI.money(x.monthly) + "/mês · faltam " + (x.debt ? F.debtRemaining(x.debt, ym) : Math.max(1, U.monthDiff(x.end, ym) + 1)) + "x" }))));
      };
    }

    return { node, onMount };
  };

  const dataBR = (iso) => (iso ? iso.split("-").reverse().join("/") : "—");
  const ORIGEM_PAGAS = { extrato: "achadas no extrato", manual: "informadas por você", data: "pela data (considera em dia)" };

  function debtRow(x) {
    const d = x.debt;
    const pagas = d ? x.current : x.total - x.remaining;
    const p = x.total ? (pagas / x.total) * 100 : 0;
    if (!d) {
      // parcela de cartão (vem do Open Finance / PDF; edita em Cartões › Parcelamentos)
      return E("div", { class: "debt-item" },
        E("div", { class: "debt-head" },
          E("div", { class: "debt-name" }, E("strong", { text: x.name }), E("span", { class: "muted", text: " · " + x.institution })),
          E("div", { class: "debt-tags" }, x.paidBy !== "Você" ? C.badge("pago por " + x.paidBy, "success") : null, C.badge(pagas + "/" + x.total, "brand"))),
        E("div", { class: "progress" }, E("div", { class: "progress-bar", style: "width:" + p.toFixed(0) + "%" })),
        E("div", { class: "debt-foot" },
          E("span", { class: "muted", text: UI.money(x.monthly) + "/mês · faltam " + x.remaining + "x (" + UI.money(x.remainingValue) + ")" }),
          E("span", { class: "muted", text: "quita em " + U.monthLong(x.end) })));
    }
    const prox = F.debtNext(d);
    const origem = F.debtPaidSource(d);
    const achado = origem === "extrato" ? F.debtPaidFound(d) : null;
    const detalhes = [
      d.contractValue ? "contrato " + UI.money(d.contractValue) : null,
      d.taxa ? String(d.taxa).replace(".", ",") + "% a.m." : null,
      d.adiantadasDoFim ? (d.adiantadasDoFim === 1 ? "última parcela adiantada" : "as " + d.adiantadasDoFim + " últimas adiantadas") : null,
      d.saldoBanco && d.saldoBanco.valor ? "saldo no banco em " + dataBR(d.saldoBanco.data) + ": " + UI.money(d.saldoBanco.valor) : null,
    ].filter(Boolean).join(" · ");
    return E("div", { class: "debt-item" },
      E("div", { class: "debt-head" },
        E("div", { class: "debt-name" }, E("strong", { text: d.name }), E("span", { class: "muted", text: " · " + (d.institution || "—") })),
        E("div", { class: "debt-tags" },
          d.estimado ? C.badge("parcela estimada", "warn") : null,
          x.paidBy !== "Você" ? C.badge("pago por " + x.paidBy, "success") : null,
          C.badge(pagas + " de " + x.total + " pagas", "warn"),
          C.iconBtn("edit", () => formDivida(d), "Editar"),
          C.iconBtn("trash", () => UI.confirm("Excluir \"" + d.name + "\"? Isso não mexe no banco, só tira do app.", { danger: true, okText: "Excluir" }).then((ok) => {
            if (!ok) return;
            App.store.state.debts = App.store.state.debts.filter((y) => y !== d);
            App.store.save(); App.refresh(); UI.toast("Dívida excluída.");
          }), "Excluir", "danger"))),
      E("div", { class: "progress" }, E("div", { class: "progress-bar", style: "width:" + p.toFixed(0) + "%" })),
      E("div", { class: "debt-foot" },
        E("span", { text: UI.money(d.monthly) + "/mês · faltam " + x.remaining + "x (" + UI.money(x.remainingValue) + ")" }),
        E("span", { class: "muted", text: prox ? (prox.atrasada ? "⚠️ parcela " + prox.numero + " venceu em " + dataBR(prox.data) + "?" : "próxima: " + dataBR(prox.data) + " (" + prox.numero + "ª)") + " · última em " + U.monthLabel(x.end) : "quitada 🎉" })),
      E("div", { class: "debt-foot" },
        E("span", { class: "muted", text: "Pagas " + ORIGEM_PAGAS[origem] + (achado && achado.ultima ? " (última em " + dataBR(achado.ultima) + ")" : "") }),
        detalhes ? E("span", { class: "muted", text: detalhes }) : null),
      d.notes ? E("p", { class: "muted", style: "font-size:12.5px;margin-top:4px", text: d.notes }) : null);
  }

  /* ---------- cadastro de dívida ---------- */
  function formDivida(d) {
    const s = App.store.state;
    const contas = [...new Set((s.transactions || []).map((t) => t.card).filter((c) => /\b(Conta|Poupança)$/.test(c || "")))].sort();
    const carimbos = [...new Set((s.incomes || []).filter((i) => i.earmark).map((i) => i.earmark))];
    const nomeCarimbo = (k) => { const i = (s.incomes || []).find((x) => x.earmark === k); return i ? i.name : k; };
    const p = (d && d.pagamentos) || {};
    App.C.formModal({
      title: d ? "Editar dívida" : "Nova dívida",
      fields: [
        { name: "name", label: "Nome", full: true, placeholder: "ex.: Financiamento do carro" },
        { name: "kind", label: "Tipo", type: "select", options: [{ value: "financiamento", label: "Financiamento" }, { value: "emprestimo", label: "Empréstimo" }, { value: "outro", label: "Outra dívida" }] },
        { name: "institution", label: "Banco / credor" },
        { name: "monthly", label: "Valor da parcela (R$)", type: "money" },
        { name: "total", label: "Número de parcelas", type: "number", min: 1 },
        { name: "firstMonth", label: "Mês da 1ª parcela", type: "month" },
        { name: "dueDay", label: "Dia do vencimento", type: "number", min: 1, max: 31 },
        { name: "estimado", label: "O valor da parcela é estimado?", type: "select", options: [{ value: "nao", label: "Não, é o valor do contrato" }, { value: "sim", label: "Sim, falta confirmar" }] },
        { name: "contractValue", label: "Valor do contrato (R$, opcional)", type: "money" },
        { name: "taxa", label: "Juros (% ao mês, opcional)", type: "number", step: "0.01" },
        { name: "saldo", label: "Saldo devedor no banco hoje (R$, opcional)", type: "money" },
        { name: "paidBy", label: "Quem paga", type: "select", options: ["Você", "Família", "Outra pessoa"].map((v) => ({ value: v, label: v })) },
        { name: "earmark", label: "Coberta por um aporte?", type: "select", options: [{ value: "", label: "Não" }].concat(carimbos.map((k) => ({ value: k, label: nomeCarimbo(k) }))) },
        { name: "modo", label: "Como contar as parcelas pagas", type: "select", full: true, options: [
          { value: "extrato", label: "Achar os pagamentos no extrato (recomendado)" },
          { value: "manual", label: "Eu informo quantas já paguei" },
          { value: "data", label: "Pela data (considera tudo em dia)" }] },
        { name: "paid", label: "Parcelas já pagas, a partir da 1ª (se for informar)", type: "number", min: 0 },
        { name: "adiantadasDoFim", label: "Últimas parcelas já adiantadas", type: "number", min: 0, hint: "Quando você adianta as parcelas do fim do contrato (ex.: a 11ª e a 12ª = 2), ele termina antes. As do meio continuam vencendo nos meses delas." },
        { name: "conta", label: "Conta de onde sai o pagamento", type: "select", options: [{ value: "", label: "Qualquer conta" }].concat(contas.map((c) => ({ value: c, label: c }))) },
        { name: "busca", label: "Texto do pagamento no extrato", full: true, placeholder: "ex.: Parcela Paga | Nome do contrato", hint: "Um pedaço do texto que aparece no Extrato quando você paga a parcela. Se tiver \"PARC 007\", o app usa o número." },
        { name: "desde", label: "Contar pagamentos a partir de (opcional)", type: "date" },
        { name: "antes", label: "Parcelas pagas antes dessa data", type: "number", min: 0, hint: "Só com a data acima: quantas parcelas, a partir da 1ª, já estavam pagas antes dela." },
        { name: "notes", label: "Observações", type: "textarea", full: true },
      ],
      values: d ? {
        name: d.name, kind: d.kind || "financiamento", institution: d.institution || "", monthly: d.monthly, total: d.total, firstMonth: d.firstMonth,
        dueDay: d.dueDay || "", estimado: d.estimado ? "sim" : "nao", contractValue: d.contractValue || "", taxa: d.taxa || "", saldo: d.saldoBanco ? d.saldoBanco.valor : "",
        paidBy: d.paidBy || "Você", earmark: d.earmark || "", modo: F.debtPaidSource(d), paid: typeof d.paid === "number" ? d.paid : "",
        adiantadasDoFim: d.adiantadasDoFim || "", conta: p.conta || "", busca: p.busca || "", desde: p.desde || "", antes: p.antes || "", notes: d.notes || "",
      } : { kind: "financiamento", total: 12, firstMonth: F.ref(), dueDay: 10, estimado: "nao", paidBy: "Você", modo: "extrato", conta: contas[0] || "" },
      onSave: (v) => {
        if (!v.name || !v.name.trim()) return UI.toast("Dê um nome para a dívida.", "error");
        if (!(v.monthly > 0) || !(v.total >= 1) || !v.firstMonth) return UI.toast("Preencha parcela, número de parcelas e o mês da 1ª.", "error");
        if (v.modo === "extrato" && !String(v.busca || "").trim()) return UI.toast("Informe o texto do pagamento no extrato (ou escolha outro jeito de contar).", "error");
        const alvo = d || { id: U.uid() };
        Object.assign(alvo, {
          name: v.name.trim(), kind: v.kind, institution: (v.institution || "").trim(), monthly: U.round2(v.monthly), total: Math.round(v.total), firstMonth: v.firstMonth,
          dueDay: v.dueDay ? Math.round(v.dueDay) : undefined, estimado: v.estimado === "sim" || undefined,
          contractValue: v.contractValue || undefined, taxa: v.taxa || undefined, paidBy: v.paidBy, earmark: v.earmark || null, notes: (v.notes || "").trim() || undefined,
        });
        if (v.saldo) { if (!alvo.saldoBanco || alvo.saldoBanco.valor !== v.saldo) alvo.saldoBanco = { valor: U.round2(v.saldo), data: U.hoje() }; } else delete alvo.saldoBanco;
        delete alvo.paid; delete alvo.pagamentos; delete alvo.adiantadasDoFim;
        if (v.modo === "manual") alvo.paid = Math.max(0, Math.round(v.paid || 0));
        if (v.modo === "extrato") alvo.pagamentos = { conta: v.conta || undefined, busca: v.busca.trim(), desde: v.desde || undefined, antes: v.desde && v.antes > 0 ? Math.round(v.antes) : undefined };
        if (v.adiantadasDoFim > 0) alvo.adiantadasDoFim = Math.min(Math.round(v.adiantadasDoFim), alvo.total);
        if (!d) { s.debts = s.debts || []; s.debts.push(alvo); }
        App.store.save();
        App.refresh();
        const achado = v.modo === "extrato" ? F.debtPaidFound(alvo) : null;
        UI.toast(achado ? F.debtPaid(alvo) + " de " + alvo.total + " parcelas pagas (" + achado.n + " pagamento(s) achado(s) no extrato)." : "Dívida salva.");
      },
    });
  }
})();
