/* =========================================================================
 * pages/movimentacoes.js  —  Planejamento › Renda
 * Entradas do mês (salário, aportes carimbados, benefícios). As antigas
 * despesas fixas e variáveis viraram o Orçamento (Gastos › Orçamento): os
 * gastos reais vêm do Open Finance e as cobranças fixas são detectadas.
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
  App.pages.movimentacoes = function () {
    const s = App.store.state;
    const total = F.incomeTotal();
    const rows = s.incomes.map((i) => [
      E("strong", { text: i.name }),
      C.badge(i.kind === "cash" ? (i.earmark ? "Aporte carimbado" : "Dinheiro") : "Benefício", i.kind === "cash" ? (i.earmark ? "brand" : "success") : "default"),
      i.day ? "dia " + i.day : "—",
      // Reajuste já combinado: o valor novo e o mês em que começa
      i.reajuste && i.reajuste.desde
        ? E("div", null, E("span", { class: "num pos", text: UI.money(i.amount) }),
            E("div", { class: "muted", style: "font-size:12px", text: "→ " + UI.money(i.reajuste.amount) + " a partir de " + U.monthLong(i.reajuste.desde) }))
        : E("span", { class: "num pos", text: UI.money(i.amount) }),
      E("div", { class: "row-actions" },
        C.iconBtn("edit", () => formIncome(s, i), "Editar"),
        C.iconBtn("trash", () => UI.confirm('Excluir "' + i.name + '"?', { danger: true, okText: "Excluir" }).then((ok) => {
          if (!ok) return;
          s.incomes = s.incomes.filter((x) => x.id !== i.id);
          save("Excluído.");
        }), "Excluir", "danger")),
    ]);
    const renda = C.card(
      { title: "Renda (" + UI.money(total) + "/mês)", actions: C.btn("Adicionar", () => formIncome(s, null), "primary", "plus") },
      E("p", { class: "card-sub" }, "Aporte carimbado (ex.: o de um familiar para o financiamento) só cobre a dívida ligada a ele; não entra na sua renda disponível."),
      C.table(["Nome", "Tipo", "Recebimento", { label: "Valor", align: "right" }, { label: "", align: "right" }], rows, { empty: "Nenhuma receita." })
    );
    const aviso = C.card({ class: "advice-card" },
      E("p", null, "As despesas fixas e variáveis viraram o ", E("strong", { text: "Orçamento" }), ": um limite por categoria, comparado com o que você gastou de verdade. As cobranças fixas (academia, assinaturas, celular) o app acha sozinho no extrato."),
      E("div", { style: "margin-top:10px" }, C.btn("Abrir o Orçamento", () => App.go("gastos/orcamento"), "ghost", "pie")));
    const node = E("div", { class: "page" }, C.pageHeader("Renda", "Suas entradas do mês."), renda, plrCard(s), bonusCard(s), aviso);
    return { node };
  };

  /* ---------- Bônus por desempenho: um salário bruto, uma vez, só no cenário otimista ---------- */
  function bonusCard(s) {
    const p = F.bonusInfo();
    const quando = U.monthLong(p.mes);
    const verNoPlano = () => { App._scenario = "otimista"; App.go("planejamento"); };
    return C.card(
      { title: "Bônus por desempenho", actions: E("div", { class: "btn-row" }, C.btn("Ver no cenário otimista", verNoPlano, "ghost", "calendar"), C.btn("Editar", () => formBonus(s), "primary", "edit")) },
      E("p", { class: "card-sub" }, "Bônus da empresa pago uma vez. Não é garantido nem todo ano: por isso entra só no cenário otimista do Planejamento, uma única vez, e não muda a previsão realista nem o Início."),
      p.ativo && p.valor > 0
        ? E("div", { class: "info-row" }, E("span", { class: "muted", text: "No cenário otimista" }), E("strong", { text: "+ " + UI.money(p.valor) + " em " + quando }))
        : E("div", { class: "info-row" }, E("span", { class: "muted", text: "No cenário otimista" }), E("span", { text: p.ativo ? "Sem valor: informe o salário bruto ou o valor do bônus." : "Desligado: não entra em nenhum cenário." })),
      E("div", { class: "info-row" }, E("span", { class: "muted", text: "Valor" }),
        E("span", { text: p.proprio ? "definido por você" : p.bruto > 0 ? "um salário bruto (" + UI.money(p.bruto) + "); o líquido depende do imposto" : "salário bruto não informado" })));
  }
  function formBonus(s) {
    const p = F.bonusInfo();
    s.seasonal = s.seasonal || {};
    C.formModal({
      title: "Bônus no cenário otimista",
      fields: [
        { name: "ativo", label: "Contar com o bônus?", type: "select", options: [{ value: "sim", label: "Sim, no cenário otimista" }, { value: "nao", label: "Não contar" }] },
        { name: "mes", label: "Mês do pagamento", type: "month" },
        { name: "valor", label: "Valor (R$)", type: "money", full: true, hint: "Deixe 0 para usar um salário bruto" + (p.bruto > 0 ? " (" + UI.money(p.bruto) + ")" : "") + ". Se souber o líquido, coloque aqui." },
        { name: "bruto", label: "Salário bruto mensal (R$)", type: "money", full: true, hint: "Base do bônus. Fica guardado na sua receita de salário." },
      ],
      values: { ativo: p.ativo ? "sim" : "nao", mes: p.mes, valor: p.proprio ? p.valor : 0, bruto: p.bruto },
      onSave: (x) => {
        if (!x.mes) return UI.toast("Informe o mês do pagamento.", "error");
        s.seasonal.bonus = { mes: x.mes, valor: x.valor > 0 ? U.round2(x.valor) : 0, ativo: x.ativo !== "nao" };
        // o bruto mora na receita de salário (a primeira "Salário ..." em dinheiro, sem carimbo)
        const salario = s.incomes.find((i) => i.kind === "cash" && !i.earmark && /^sal[aá]rio\b/i.test(i.name || ""));
        if (salario && x.bruto > 0) salario.grossAmount = U.round2(x.bruto);
        else if (!salario && x.bruto > 0 && !(x.valor > 0)) UI.toast("Não achei uma receita chamada \"Salário\": use o campo Valor.", "error");
        save(x.ativo === "nao" ? "Bônus fora dos cenários." : "Bônus: " + UI.money(F.bonusInfo().valor) + " em " + U.monthLong(x.mes) + ", só no cenário otimista.");
      },
    });
  }

  /* ---------- PLR: previsão por pagamento + histórico do que entrou ---------- */
  const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  function plrCard(s) {
    const info = F.plrInfo();
    // Pagamento com "mes" (AAAA-MM) vale só naquele mês; os outros se repetem todo ano
    const parcelas = (info.cfg.parcelas || []).filter((p) => !p.mes).sort((a, b) => a.month - b.month);
    const soUmaVez = (info.cfg.parcelas || []).filter((p) => p.mes && p.mes >= F.ref()).sort((a, b) => (a.mes < b.mes ? -1 : 1));
    const valorDa = (p) => (typeof p.valor === "number" ? p.valor : (info.cfg.total || 0) * (p.pct || 0));
    const anual = parcelas.reduce((a, p) => a + valorDa(p), 0);
    return C.card(
      { title: "PLR", actions: E("div", { class: "btn-row" }, C.btn("Registrar recebida", () => formPlrRecebida(s, null), "ghost", "plus"), C.btn("Editar previsão", () => formPlrPrevisao(s), "primary", "edit")) },
      E("p", { class: "card-sub" }, "Entra na previsão (sobra dos meses, saldo futuro e metas) nos meses em que cai. Registre também o que recebeu, para comparar."),
      E("div", { class: "info-row" }, E("span", { class: "muted", text: "Previsão" }), E("strong", { text: parcelas.map((p) => UI.money(valorDa(p)) + " em " + MESES[p.month - 1]).join(" + ") + " = " + UI.money(anual) + " por ano" })),
      soUmaVez.length
        ? E("div", { class: "info-row" }, E("span", { class: "muted", text: "Só uma vez" }), E("span", { text: soUmaVez.map((p) => UI.money(valorDa(p)) + " em " + U.monthLong(p.mes) + (p.nota ? " (" + p.nota + ")" : "")).join(" · ") }))
        : null,
      info.proximas.length
        ? E("div", { class: "info-row" }, E("span", { class: "muted", text: "Próximas" }), E("span", { text: info.proximas.map((x) => U.monthLong(x.mes) + ": " + UI.money(x.valor)).join(" · ") }))
        : null,
      E("div", { class: "day-head", style: "padding-left:0" }, E("span", { text: "Já recebidas" }), info.media ? E("span", { text: "média " + UI.money(info.media) + " por pagamento" }) : null),
      info.recebidas.length
        ? E("div", { class: "list" }, info.recebidas.map((r) => C.row({
            icone: "💰", cor: "#16a34a", titulo: "PLR de " + U.monthLong(r.mes), sub: r.nota || "toque para editar",
            valor: "+ " + UI.money(r.valor), entrada: true, onClick: () => formPlrRecebida(s, r),
          })))
        : E("p", { class: "muted", style: "font-size:13px", text: "Nenhuma PLR registrada ainda." })
    );
  }
  function plrConfig(s) {
    s.seasonal = s.seasonal || {};
    s.seasonal.plr = s.seasonal.plr || { label: "PLR", total: 0, parcelas: [] };
    return s.seasonal.plr;
  }
  function formPlrPrevisao(s) {
    const cfg = plrConfig(s);
    const ps = (cfg.parcelas || []).filter((p) => !p.mes).sort((a, b) => b.month - a.month); // a do fim do ano primeiro; as de um mês só ficam de fora
    const v = (p) => (p ? (typeof p.valor === "number" ? p.valor : (cfg.total || 0) * (p.pct || 0)) : 0);
    const opcoesMes = MESES.map((m, i) => ({ value: String(i + 1), label: m }));
    C.formModal({
      title: "Previsão da PLR",
      fields: [
        { name: "mes1", label: "1º pagamento: mês", type: "select", options: opcoesMes },
        { name: "valor1", label: "1º pagamento: valor líquido (R$)", type: "money" },
        { name: "mes2", label: "2º pagamento: mês", type: "select", options: opcoesMes },
        { name: "valor2", label: "2º pagamento: valor líquido (R$)", type: "money", hint: "Use 0 se não houver segundo pagamento." + ((cfg.parcelas || []).some((p) => p.mes) ? " Vale para todo ano; os pagamentos de um mês só continuam como estão." : "") },
      ],
      values: { mes1: String((ps[0] && ps[0].month) || 10), valor1: v(ps[0]), mes2: String((ps[1] && ps[1].month) || 4), valor2: v(ps[1]) },
      onSave: (x) => {
        const novas = [{ month: Number(x.mes1), valor: App.util.round2(x.valor1 || 0) }, { month: Number(x.mes2), valor: App.util.round2(x.valor2 || 0) }].filter((p) => p.valor > 0);
        if (novas.length === 2 && novas[0].month === novas[1].month) return UI.toast("Os dois pagamentos estão no mesmo mês.", "error");
        cfg.parcelas = novas.concat((cfg.parcelas || []).filter((p) => p.mes)); // pagamento de um mês só continua
        cfg.total = App.util.round2(novas.reduce((a, p) => a + p.valor, 0));
        save("Previsão da PLR: " + novas.map((p) => UI.money(p.valor) + " em " + MESES[p.month - 1]).join(" e ") + ".");
      },
    });
  }
  function formPlrRecebida(s, item) {
    const cfg = plrConfig(s);
    C.formModal({
      title: item ? "PLR recebida" : "Registrar PLR recebida",
      fields: [
        { name: "mes", label: "Mês em que recebeu", type: "month" },
        { name: "valor", label: "Valor líquido (R$)", type: "money" },
        { name: "nota", label: "Observação (opcional)", full: true, placeholder: "ex.: proporcional ao tempo de casa" },
      ],
      values: item ? { mes: item.mes, valor: item.valor, nota: item.nota || "" } : { mes: App.Finance.ref(), valor: 0, nota: "" },
      extraButtons: item ? [{ label: "Excluir", variant: "ghost", onClick: () => { cfg.recebidas = (cfg.recebidas || []).filter((r) => r !== item); save("PLR removida do histórico."); } }] : null,
      onSave: (x) => {
        if (!x.mes || !(x.valor > 0)) return UI.toast("Informe o mês e o valor.", "error");
        cfg.recebidas = (cfg.recebidas || []).filter((r) => r !== item && r.mes !== x.mes);
        cfg.recebidas.push({ mes: x.mes, valor: App.util.round2(x.valor), nota: (x.nota || "").trim() || undefined });
        save("PLR de " + App.util.monthLong(x.mes) + " registrada.");
      },
    });
  }

  function formIncome(s, item) {
    const carimbos = [...new Set(s.incomes.filter((i) => i.earmark).map((i) => i.earmark))];
    C.formModal({
      title: item ? "Editar receita" : "Nova receita",
      fields: [
        { name: "name", label: "Nome", full: true },
        { name: "amount", label: "Valor mensal (R$)", type: "money" },
        { name: "kind", label: "Tipo", type: "select", options: [{ value: "cash", label: "Dinheiro (entra no caixa)" }, { value: "benefit", label: "Benefício (VR/VA)" }] },
        { name: "day", label: "Dia do recebimento", type: "number", min: 1, max: 31 },
        { name: "earmark", label: "Carimbado para uma dívida?", type: "select", options: [{ value: "", label: "Não" }].concat(carimbos.map((k) => ({ value: k, label: k }))) },
      ],
      values: item ? Object.assign({}, item, { earmark: item.earmark || "" }) : { kind: "cash", day: 27, earmark: "" },
      onSave: (v) => {
        const dados = Object.assign({}, v, { earmark: v.earmark || null });
        if (item) Object.assign(item, dados);
        else s.incomes.push(Object.assign({ id: App.util.uid(), category: v.kind === "cash" ? "Salário" : "Benefício" }, dados));
        save("Receita salva.");
      },
    });
  }
})();
