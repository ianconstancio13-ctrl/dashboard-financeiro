/* =========================================================================
 * pages/parcelas.js  —  Parcelas (multi-cartão, cronograma, antecipação)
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
  App.pages.parcelas = function () {
    const s = App.store.state;
    const ref = F.ref();
    const names = ["Todos"].concat(F.cards().map((c) => c.name));
    const sel = App._parcSel && names.indexOf(App._parcSel) >= 0 ? App._parcSel : "Todos";
    const cardName = sel === "Todos" ? null : sel;

    const active = s.installments.filter((i) => F.installmentActive(i, ref) && (!cardName || i.card === cardName));
    const monthly = F.installmentsForMonth(ref, cardName).total;
    const remainingTotal = active.reduce((a, i) => a + F.installmentRemaining(i, ref) * i.value, 0);
    const lastEnd = active.length ? active.map((i) => F.installmentEnd(i)).sort((a, b) => U.monthIndex(b) - U.monthIndex(a))[0] : null;

    const tabs = E("div", { class: "tabs" }, names.map((n) => E("button", { class: "tab " + (sel === n ? "active" : ""), onclick: () => { App._parcSel = n; App.refresh(); }, text: n })));

    const stats = C.grid(
      "stats",
      C.stat({ label: "Parcelas no mês", value: UI.money(monthly), sub: active.length + " parcelamento(s)", icon: "installments", tone: "warn" }),
      C.stat({ label: "Total a pagar", value: UI.money(remainingTotal), sub: "parcelas restantes", icon: "card", tone: "danger" }),
      C.stat({ label: "% da renda", value: UI.pct(F.incomeDisposable() ? monthly / F.incomeDisposable() : 0), sub: "comprometida em parcelas", icon: "expense", tone: "default" }),
      C.stat({ label: "Livre de parcelas", value: lastEnd ? U.monthLabel(lastEnd) : "—", sub: lastEnd ? U.monthLong(lastEnd) : "sem parcelas", icon: "check", tone: "brand" })
    );

    const rows = s.installments
      .filter((i) => !cardName || i.card === cardName)
      .slice()
      .sort((a, b) => U.monthIndex(F.installmentEnd(a)) - U.monthIndex(F.installmentEnd(b)))
      .map((i) => {
        const n = F.installmentNumber(i, ref);
        const rem = F.installmentRemaining(i, ref);
        const done = n > i.total;
        return [
          E("strong", { text: App.Nomes.doPlano(i) }),
          C.badge(i.card, "default"),
          done ? C.badge("quitado", "success") : C.badge(U.clamp(n, 1, i.total) + "/" + i.total, "warn"),
          E("span", { class: "num neg", text: UI.money(i.value) }),
          U.monthLabel(F.installmentEnd(i)),
          done ? "—" : rem + "x (" + UI.money(rem * i.value) + ")",
          E(
            "div",
            { class: "row-actions" },
            done ? null : C.iconBtn("scale", () => anteciparModal(i), "Antecipar"),
            C.iconBtn("edit", () => formInst(s, i), "Editar"),
            C.iconBtn("trash", () => delInst(s, i), "Excluir", "danger")
          ),
        ];
      });

    const sched = F.installmentSchedule(12, cardName);

    const node = E(
      "div",
      { class: "page" },
      C.pageHeader("Parcelas", "Compras parceladas por cartão e impacto futuro."),
      tabs,
      stats,
      C.chartBox("Impacto das parcelas nos próximos 12 meses", "ch-inst", 280, (sel === "Todos" ? "Todos os cartões" : sel) + ". Toque num mês para ver as parcelas dele."),
      C.card(
        { title: "Parcelamentos", actions: C.btn("Adicionar parcela", () => formInst(s, null), "primary", "plus") },
        E("p", { class: "card-sub" }, "Toque no ícone ⚖ de um parcelamento para simular a antecipação."),
        C.table(["Item", "Cartão", "Parcela", { label: "Valor" }, "Término", "Restante", { label: "" }], rows, { empty: "Nenhum parcelamento." })
      )
    );

    function onMount() {
      const parcelasDoMes = (i) => {
        const mes = sched[i];
        const itens = (mes.items || []).slice().sort((a, b) => b.value - a.value);
        UI.modal({
          title: "Parcelas de " + U.monthLong(mes.month),
          content: E("div", null,
            E("p", { class: "card-sub", text: itens.length ? itens.length + (itens.length === 1 ? " parcela" : " parcelas") + " · " + UI.money(mes.total) + (sel === "Todos" ? "" : " · " + sel) : "Nenhuma parcela neste mês." }),
            E("div", { class: "list" }, itens.map((x) => { const info = App.Cat.info(x.category); return C.row({ icone: info.icone, cor: info.cor, titulo: App.Nomes.doPlano(x), sub: x.card + " · parcela " + F.installmentNumber(x, mes.month) + " de " + x.total + (F.installmentEnd(x) === mes.month ? " · última" : ""), valor: UI.money(x.value) }); }))),
          buttons: [{ label: "Fechar", variant: "ghost" }],
        });
      };
      App.Charts.bar(UI.qs("#ch-inst"), sched.map((m) => U.monthLabel(m.month)), [{ label: "Parcelas", data: sched.map((m) => m.total), color: App.Charts.colors().warn }],
        { plugins: { legend: { display: false } }, aoClicar: parcelasDoMes, dicaClique: "Toque para ver as parcelas do mês" });
    }

    return { node, onMount };
  };

  function anteciparModal(item) {
    const ref = F.ref();
    const rem = F.installmentRemaining(item, ref);
    const nIn = E("input", { class: "input", type: "number", min: "1", max: String(rem), value: "1" });
    const out = E("div", { class: "sim-result" });
    function calc() {
      let n = Math.max(1, Math.min(rem, parseInt(nIn.value, 10) || 1));
      const r = F.anticipate(item.id, n);
      if (!r) return;
      out.innerHTML =
        "Pagando <b>" + r.parcelas + "x</b> = <b>" + UI.money(r.valor) + "</b> agora, você antecipa a quitação em <b>" + r.mesesGanhos + " mês(es)</b> (de " +
        U.monthLabel(r.fimAntes) + " para " + (typeof r.fimDepois === "string" ? r.fimDepois : U.monthLabel(r.fimDepois)) + ") e libera <b>" + UI.money(item.value) + "/mês</b>.";
    }
    nIn.addEventListener("input", calc);
    calc();
    UI.modal({
      title: "Antecipar — " + item.name,
      content: E("div", null, E("p", { class: "card-sub" }, "Parcelas de cartão normalmente não têm juros: antecipar não dá desconto, mas encurta o prazo e libera fluxo de caixa."), field("Quantas parcelas antecipar (máx " + rem + ")", nIn), out),
      buttons: [{ label: "Fechar", variant: "ghost" }],
    });
  }

  function field(label, input) {
    return E("label", { class: "field" }, E("span", { class: "field-label", text: label }), input);
  }
  function delInst(s, i) {
    UI.confirm('Excluir "' + i.name + '"?', { danger: true, okText: "Excluir" }).then((ok) => {
      if (!ok) return;
      const idx = s.installments.findIndex((x) => x.id === i.id);
      if (idx >= 0) s.installments.splice(idx, 1);
      save("Excluído.");
    });
  }
  function formInst(s, item) {
    const ref = F.ref();
    const currentNumber = item ? Math.max(1, F.installmentNumber(item, ref)) : 1;
    App.C.formModal({
      title: item ? "Editar parcelamento" : "Novo parcelamento",
      fields: [
        { name: "name", label: "Item", full: true },
        { name: "card", label: "Cartão", type: "select", options: F.cards().map((c) => ({ value: c.name, label: c.name })) },
        { name: "value", label: "Valor da parcela (R$)", type: "money" },
        { name: "total", label: "Total de parcelas", type: "number", min: 1 },
        { name: "current", label: "Parcela atual (este mês)", type: "number", min: 1, hint: 'Ex.: "5 de 10" → digite 5' },
        { name: "category", label: "Categoria", type: "select", options: ["Compras", "Eletrônicos", "Vestuário", "Saúde", "Veículo", "Educação", "Outros"].map((c) => ({ value: c, label: c })) },
      ],
      values: item ? Object.assign({}, item, { current: currentNumber }) : { card: F.cards()[0].name, total: 10, current: 1, category: "Compras" },
      onSave: (v) => {
        const firstMonth = U.addMonths(ref, -(Math.max(1, v.current) - 1));
        const payload = { name: v.name, card: v.card, value: v.value, total: parseInt(v.total, 10), category: v.category, firstMonth, earmark: item ? item.earmark || null : null };
        if (item) Object.assign(item, payload);
        else s.installments.push(Object.assign({ id: U.uid() }, payload));
        save("Parcelamento salvo.");
      },
    });
  }
})();
