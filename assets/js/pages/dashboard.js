/* =========================================================================
 * pages/dashboard.js  —  Início: o essencial do mês num olhar
 * 3 números (quanto deve sobrar no fim do mês, faturas abertas, patrimônio), atividade recente,
 * próximos vencimentos, gastos do mês por categoria e alertas.
 * ========================================================================= */
(function () {
  "use strict";
  const UI = App.UI, C = App.C, E = UI.el, F = App.Finance, U = App.util;

  const ddmm = (d) => String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0");
  const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

  // Vencimento de uma fatura (regra única em pages/cartao.js)
  const vencimentoDe = (c, inv) => new Date(App.Cartoes.vencimentoDe(c, inv) + "T12:00:00");

  // Compromissos dos próximos 35 dias: faturas, dívidas, contas com dia fixo e renda
  function proximos() {
    const hoje = new Date();
    const zero = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
    const hojeISO = zero.getFullYear() + "-" + String(zero.getMonth() + 1).padStart(2, "0") + "-" + String(zero.getDate()).padStart(2, "0");
    const limite = new Date(zero.getTime() + 35 * 864e5);
    const out = [];
    F.cards().forEach((c) => {
      const atual = F.cardLatestFor(c);
      (c.invoices || []).concat(atual.forecast ? [atual] : []).forEach((inv) => {
        const data = vencimentoDe(c, inv);
        const falta = F.faltaPagarFatura(c, inv); // fechada e já paga não é compromisso
        if (data >= zero && data <= limite && falta > 0) {
          out.push({ data, icone: "💳", titulo: "Fatura " + c.name, sub: inv.forecast ? "prevista, sem a fatura do banco" : inv.estimated ? "estimada, ainda aberta" : falta < inv.amount ? "fatura fechada, o que falta pagar" : "fatura fechada", valor: -falta, abrir: () => App.Cartoes.abrir(c.name, inv.month) });
        }
      });
    });
    [U.currentMonth(), U.addMonths(U.currentMonth(), 1)].forEach((ym) => {
      const [y, m] = ym.split("-").map(Number);
      F.debts().filter((d) => F.debtActive(d, ym) && !F.debtPaymentInMonth(d, ym, hojeISO))
        .forEach((d) => out.push({ data: new Date(y, m - 1, d.dueDay || 18), icone: "📄", titulo: d.name, sub: "parcela " + F.debtNumber(d, ym) + " de " + d.total, valor: -d.monthly }));
      F.recurringCharges("conta").forEach((r) => out.push({ data: new Date(y, m - 1, Math.min(r.dia, 28)), icone: "🔁", titulo: r.titulo, sub: "cobrança que se repete na conta", valor: -r.valor }));
      (App.store.state.incomes || []).filter((i) => i.kind === "cash" && i.day).forEach((i) => out.push({ data: new Date(y, m - 1, i.day), icone: "💰", titulo: i.name, sub: "entrada prevista", valor: i.amount }));
    });
    return out.filter((e) => e.data >= zero && e.data <= limite).sort((a, b) => a.data - b.data);
  }

  // Detalhe do "Deve sobrar no fim do mês": cada entrada e saída que ainda falta, e o resultado do mês
  function detalheSobra(fim, cf, nomeMes) {
    const linha = (x, sinal) => E("div", { class: "info-row" },
      E("span", { text: (x.dia ? "dia " + x.dia + " · " : "") + x.label }),
      E("strong", { class: "num " + (sinal > 0 ? "pos" : "neg"), text: (sinal > 0 ? "+ " : "− ") + UI.money(x.valor) }));
    const total = (rotulo, valor, forte) => E("div", { class: "info-row" + (forte ? " info-total" : "") }, E("span", { text: rotulo }), E("strong", { class: "num", text: UI.money(valor) }));
    UI.modal({
      title: "Quanto deve sobrar no fim de " + nomeMes,
      content: E("div", null,
        total("Nas contas hoje (Open Finance, sem capitalização e renda fixa)", fim.contas),
        E("h4", { class: "detalhe-sub", text: "Ainda entra" }),
        fim.entra.length ? fim.entra.map((x) => linha(x, 1)) : E("p", { class: "muted", text: "Nada previsto até o fim do mês." }),
        E("h4", { class: "detalhe-sub", text: "Ainda sai" }),
        fim.sai.length ? fim.sai.map((x) => linha(x, -1)) : E("p", { class: "muted", text: "Nada previsto até o fim do mês." }),
        total("Deve sobrar no fim de " + nomeMes, fim.fim, true),
        E("p", { class: "card-sub", style: "margin-top:14px" },
          "Resultado do mês (renda − gastos do mês inteiro): " + UI.money(cf.savings) + ". " +
          (cf.savings < 0 ? "Você gasta mais do que ganha; a diferença sai do dinheiro que já estava nas contas. " : "") +
          "Os saldos vêm do Open Finance, que atualiza 1x por dia: um pagamento feito hoje pode ainda não aparecer.")),
    });
  }

  // Consumo por categoria num mês (lançamentos reais, sem transferências/fatura)
  function consumoDoMes(ym) {
    const m = {};
    F.transactions().filter((t) => (t.date || "").startsWith(ym) && F.isConsumo(t) && F.consumptionAmount(t) > 0 && F.jaAconteceu(t)).forEach((t) => {
      const k = t.category || "Outros";
      m[k] = (m[k] || 0) + F.consumptionAmount(t);
    });
    return Object.entries(m).map(([nome, valor]) => ({ nome, valor: U.round2(valor) })).sort((a, b) => b.valor - a.valor);
  }

  App.pages = App.pages || {};
  App.pages.dashboard = function () {
    const s = App.store.state;
    const ref = F.ref();
    const cf = F.cashFlow(ref);
    const sc = F.financialScore();
    const dividas = F.debtPayoffSchedule().totalRemaining;

    /* ---- 3 números ---- */
    const faturas = F.cards().map((c) => ({ c, inv: F.cardLatestFor(c) }));
    // Quanto deve sobrar nas contas no fim do mês (não o resultado do mês: ver sobraFimDoMes)
    const fim = F.sobraFimDoMes();
    const nomeMes = U.monthLong(ref).split(" de ")[0].toLowerCase();
    const hero = E("div", { class: "hero-grid" },
      C.kpi({
        feature: true, label: "Deve sobrar no fim de " + nomeMes, value: UI.money(fim.fim),
        lines: [["Nas contas hoje", UI.money(fim.contas)], ["Ainda entra", "+ " + UI.money(fim.totalEntra)], ["Ainda sai", "− " + UI.money(fim.totalSai)]],
        sub: (cf.savings < 0 ? "Neste mês você gasta " + UI.money(-cf.savings) + " a mais do que ganha" : "Neste mês sobram " + UI.money(cf.savings) + " da renda") + " · toque para ver",
        info: "É uma projeção do saldo das contas no fim do mês: saldo atual + entradas previstas − compromissos que ainda faltam. Não é o resultado da renda menos os gastos, e pode mudar quando o banco atualizar ou uma compra nova entrar. As linhas detalham a conta.",
        onClick: () => detalheSobra(fim, cf, nomeMes),
      }),
      C.kpi({
        label: "Faturas do mês", value: UI.money(F.cardsTotalInvoice()),
        lines: faturas.map(({ c, inv }) => {
          const falta = F.faltaPagarFatura(c, inv);
          const paga = !inv.estimated && !inv.forecast && falta <= 0.01;
          return [c.name + " · vence " + ddmm(vencimentoDe(c, inv)), paga ? "paga ✓" : UI.money(falta) + (inv.estimated ? " *" : inv.forecast ? " ~" : "")];
        }),
        sub: [faturas.some(({ inv }) => inv.estimated) ? "* aberta: ainda recebe compras" : null, faturas.some(({ inv }) => inv.forecast) ? "~ prevista: a fatura ainda não chegou" : null].filter(Boolean).join(" · ") || null,
        info: "Soma do que ainda falta pagar nas faturas de referência dos cartões. Faturas abertas e previsões recebem marcações para deixar claro que ainda podem mudar.",
        onClick: () => App.go("cartoes"),
      }),
      C.kpi({
        label: "O que você tem", value: UI.money(F.netWorth()),
        extra: E("span", { class: "badge", style: "--tone:" + (sc.score >= 55 ? "var(--success)" : sc.score >= 35 ? "var(--warn)" : "var(--danger)"), text: "Saúde " + sc.score + "/100" }),
        lines: [["Dívidas a pagar", UI.money(dividas)], ["Patrimônio líquido", UI.money(F.netWorth() - dividas)]],
        info: "O valor principal é o patrimônio bruto registrado: investimentos + reserva. As linhas mostram o total de dívidas em aberto e o patrimônio líquido depois de descontá-las.",
        onClick: () => App.go("patrimonio"),
      })
    );

    /* ---- Atividade recente ---- */
    const recentes = F.transactions().filter((t) => F.jaAconteceu(t)).sort((a, b) => ((a.date || "") < (b.date || "") ? 1 : -1)).slice(0, 7);
    const atividade = C.card({ title: "Atividade recente", actions: C.linkBtn("Ver extrato", () => App.go("extrato")) },
      recentes.length ? E("div", { class: "list" }, recentes.map((t) => C.txRow(t, () => App.Extrato.detalhe(t)))) : C.empty("Sem lançamentos ainda. Conecte seus bancos em Conexões.", "receipt"));

    /* ---- Próximos vencimentos ---- */
    const prox = proximos().slice(0, 7);
    const vencimentos = C.card({ title: "Próximos 35 dias" },
      prox.length
        ? E("div", { class: "list" }, prox.map((e) => C.row({
            iconeHtml: '<div class="due-date"><b>' + e.data.getDate() + "</b><small>" + MESES[e.data.getMonth()] + "</small></div>",
            titulo: e.icone + " " + e.titulo, sub: e.sub,
            valor: (e.valor >= 0 ? "+ " : "− ") + UI.money(Math.abs(e.valor)), entrada: e.valor > 0, onClick: e.abrir || null,
          })))
        : C.empty("Nada vencendo nos próximos dias.", "calendar"));

    /* ---- Gastos do mês por categoria ---- */
    const cats = consumoDoMes(ref);
    const total = cats.reduce((a, c) => a + c.valor, 0);
    const totalAnt = consumoDoMes(U.addMonths(ref, -1)).reduce((a, c) => a + c.valor, 0);
    const top = cats.slice(0, 6).map((c) => {
      const info = App.Cat.info(c.nome);
      return Object.assign({ nome: info.icone + " " + c.nome, valor: c.valor, cor: info.cor, sub: total ? Math.round((c.valor / total) * 100) + "%" : "", onClick: () => App.Extrato.abrir({ periodo: "mes", categoria: c.nome, direcao: "saidas" }) }, C.grauCategoria(c.nome));
    });
    const gastos = C.card({ title: "Gastos de " + U.monthLong(ref), actions: C.linkBtn("Ver gastos", () => App.go("gastos")) },
      E("p", { class: "card-sub" }, UI.money(total) + " até agora" + (totalAnt ? " · " + UI.money(totalAnt) + " no mês passado inteiro" : "")),
      cats.length ? C.legendaConfianca() : null,
      cats.length ? C.hbars(top) : C.empty("Sem gastos lançados neste mês.", "pie"));

    /* ---- Alertas ---- */
    const ins = F.insights().slice(0, 4);
    const alertas = ins.length
      ? C.card({ title: "Alertas e oportunidades" },
          E("div", { class: "insights-grid" }, ins.map((i) =>
            E("div", { class: "insight insight-" + i.level }, E("div", { class: "insight-ico", text: i.icon }), E("div", { class: "insight-body" }, E("strong", { text: i.title }), E("p", { text: i.text }))))))
      : null;

    const node = E("div", { class: "page" },
      C.pageHeader("Olá, " + (s.profile.name || "").split(" ")[0] + " 👋", "Seu resumo de " + U.monthLong(ref) + "."),
      hero,
      E("div", { class: "grid main-side" }, E("div", null, atividade, gastos), E("div", null, vencimentos, alertas))
    );
    return { node };
  };
})();
