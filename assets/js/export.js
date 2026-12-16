/* =========================================================================
 * export.js  —  Exportação: CSV, Excel (.xlsx), PDF e backup JSON
 * ========================================================================= */
(function () {
  "use strict";
  const F = () => App.Finance;
  const U = App.util;
  const UI = App.UI;
  const S = () => App.store.state;

  function download(filename, blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function stamp() {
    return App.util.hoje(); // o dia daqui (toISOString é o de Londres: depois das 21h dava o dia seguinte)
  }

  /* ---------- Linhas de orçamento (base p/ CSV/Excel) ---------- */
  function budgetRows() {
    const rows = [];
    S().incomes.forEach((i) => rows.push(["Receita", i.name, i.category || "", i.kind === "cash" ? "Dinheiro" : "Benefício", i.amount]));
    S().fixedExpenses.forEach((e) => rows.push(["Despesa fixa", e.name, e.category, methodLabel(e.method), -e.amount]));
    S().variableExpenses.forEach((e) => rows.push(["Despesa variável", e.name, e.category, methodLabel(e.method), -e.amount]));
    S().installments.filter((i) => F().installmentActive(i, F().ref())).forEach((i) => rows.push(["Parcela", i.name + " (" + F().installmentNumber(i, F().ref()) + "/" + i.total + ")", i.category, "Cartão", -i.value]));
    return rows;
  }
  function methodLabel(m) {
    return m === "card" ? "Cartão" : m === "vr" ? "VR/VA" : "Dinheiro";
  }

  /* ---------- CSV ---------- */
  function toCSV() {
    const f = F();
    const sep = ";";
    const lines = [];
    lines.push("Financeiro Pessoal - " + S().profile.name);
    lines.push("Mes de referencia;" + U.monthLong(f.ref()));
    lines.push("");
    lines.push(["Tipo", "Nome", "Categoria", "Metodo", "Valor (R$)"].join(sep));
    budgetRows().forEach((r) => lines.push(r.map((c) => (typeof c === "number" ? c.toFixed(2).replace(".", ",") : '"' + String(c).replace(/"/g, '""') + '"')).join(sep)));
    lines.push("");
    lines.push(["Indicador", "Valor"].join(sep));
    const ind = [
      ["Renda em dinheiro", f.incomeCash()],
      ["Beneficios (VR+VA)", f.incomeBenefit()],
      ["Gastos do mes", f.monthlyOutflow()],
      ["Poupanca do mes", f.monthlySavings()],
      ["Taxa de poupanca (%)", f.savingsRate() * 100],
      ["Fatura atual", f.cardLatest().amount],
      ["Score de saude", f.healthScore().score],
    ];
    ind.forEach((r) => lines.push([r[0], typeof r[1] === "number" ? r[1].toFixed(2).replace(".", ",") : r[1]].join(sep)));
    const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    download("financeiro_" + stamp() + ".csv", blob);
    UI.toast("CSV exportado.");
  }

  /* ---------- Excel ---------- */
  function toExcel() {
    if (!window.XLSX) return UI.toast("Biblioteca de Excel não carregada.", "error");
    const f = F();
    const wb = XLSX.utils.book_new();
    const add = (name, aoa) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), name);

    add("Resumo", [
      ["Financeiro Pessoal", S().profile.name],
      ["Mês de referência", U.monthLong(f.ref())],
      [],
      ["Indicador", "Valor (R$)"],
      ["Renda em dinheiro", f.incomeCash()],
      ["Benefícios (VR+VA)", f.incomeBenefit()],
      ["Gastos do mês", f.monthlyOutflow()],
      ["Poupança do mês", f.monthlySavings()],
      ["Taxa de poupança (%)", U.round2(f.savingsRate() * 100)],
      ["Comprometimento da renda (%)", U.round2(f.committedRatio() * 100)],
      ["Patrimônio atual", S().currentNetWorth],
      ["Score de saúde (0-100)", f.healthScore().score],
    ]);

    add("Receitas", [["Nome", "Tipo", "Valor (R$)", "Dia"]].concat(S().incomes.map((i) => [i.name, i.kind === "cash" ? "Dinheiro" : "Benefício", i.amount, i.day || ""])));
    add(
      "Despesas",
      [["Nome", "Tipo", "Categoria", "Método", "Valor (R$)"]].concat(
        S().fixedExpenses.map((e) => [e.name, "Fixa", e.category, methodLabel(e.method), e.amount]).concat(S().variableExpenses.map((e) => [e.name, "Variável", e.category, methodLabel(e.method), e.amount]))
      )
    );
    add("Cartão", [["Mês", "Fatura (R$)"]].concat(f.cardInvoices().map((i) => [U.monthLabel(i.month), i.amount])).concat([[], ["Média", f.cardAverage()], ["Previsão próxima", f.cardForecastNext()], ["Dependência (%)", f.cardDependency().pct]]));
    add(
      "Parcelas",
      [["Item", "Parcela", "Valor (R$)", "Início", "Término", "Restantes"]].concat(
        S().installments.map((i) => [i.name, F().installmentNumber(i, f.ref()) + "/" + i.total, i.value, U.monthLabel(i.firstMonth), U.monthLabel(F().installmentEnd(i)), F().installmentRemaining(i)])
      )
    );
    add("Projeção 12m", [["Mês", "Poupança (R$)", "Fatura prevista (R$)", "Patrimônio (R$)"]].concat(f.projectNetWorth(12).slice(1).map((p) => [U.monthLabel(p.month), p.savings, p.invoice, p.nw])));
    add("Categorias", [["Categoria", "Valor (R$)"]].concat(f.categoryBreakdown().map((c) => [c.category, c.amount])));

    XLSX.writeFile(wb, "financeiro_" + stamp() + ".xlsx");
    UI.toast("Excel exportado.");
  }

  /* ---------- PDF ---------- */
  function toPDF() {
    if (!window.jspdf) return UI.toast("Biblioteca de PDF não carregada.", "error");
    const f = F();
    const doc = new window.jspdf.jsPDF();
    const brand = [138, 5, 190];
    let y = 16;
    doc.setFillColor(brand[0], brand[1], brand[2]);
    doc.rect(0, 0, 210, 26, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(16);
    doc.text("Relatório Financeiro", 14, 12);
    doc.setFontSize(10);
    doc.text(S().profile.name + "  •  " + U.monthLong(f.ref()), 14, 19);
    doc.setTextColor(40, 40, 40);
    y = 36;

    const tbl = (title, head, body) => {
      doc.setFontSize(12);
      doc.setTextColor(brand[0], brand[1], brand[2]);
      doc.text(title, 14, y);
      y += 2;
      doc.autoTable({
        startY: y,
        head: [head],
        body: body,
        theme: "grid",
        headStyles: { fillColor: brand, fontSize: 9 },
        bodyStyles: { fontSize: 9, textColor: 50 },
        margin: { left: 14, right: 14 },
      });
      y = doc.lastAutoTable.finalY + 8;
    };

    const m = UI.money;
    const h = f.healthScore();
    tbl("Resumo do mês", ["Indicador", "Valor"], [
      ["Renda em dinheiro", m(f.incomeCash())],
      ["Benefícios (VR + VA)", m(f.incomeBenefit())],
      ["Gastos do mês", m(f.monthlyOutflow())],
      ["Poupança do mês", m(f.monthlySavings()) + "  (" + UI.pct(f.savingsRate()) + ")"],
      ["Fatura atual (todos os cartões)", m(f.cardLatest().amount)],
      ["Comprometimento da renda", UI.pct(f.committedRatio())],
      ["Score de saúde financeira", h.score + "/100 (" + h.label + ")"],
    ]);

    tbl("Gastos por categoria", ["Categoria", "Valor", "%"], f.categoryBreakdown().map((c) => [c.category, m(c.amount), UI.pct(c.amount / f.monthlyOutflow())]));

    const insts = S().installments.filter((i) => f.installmentActive(i, f.ref()));
    if (insts.length) tbl("Parcelamentos ativos", ["Item", "Parcela", "Valor", "Término"], insts.map((i) => [i.name, f.installmentNumber(i, f.ref()) + "/" + i.total, m(i.value), U.monthLabel(f.installmentEnd(i))]));

    const ps = f.propertyScenario("realista");
    tbl("Metas", ["Meta", "Detalhe"], [
      ["Reserva de emergência", m(S().goals.emergency.current) + " de " + m(S().goals.emergency.target)],
      ["Imóvel (" + S().goals.property.location + ")", "Entrada ~" + m(ps.entryNeeded) + " em " + ps.years + " anos"],
      ["Poupança necessária p/ imóvel (além de PLR e 13º)", "~" + m(ps.requiredMonthly) + "/mês"],
    ]);

    doc.setFontSize(8);
    doc.setTextColor(150);
    doc.text("Gerado por Financeiro Pessoal • " + new Date().toLocaleString("pt-BR"), 14, 290);
    doc.save("relatorio_financeiro_" + stamp() + ".pdf");
    UI.toast("PDF exportado.");
  }

  /* ---------- Backup JSON ---------- */
  function backupJSON() {
    const blob = new Blob([JSON.stringify(App.store.exportData(), null, 2)], { type: "application/json" });
    download("backup_financeiro_" + stamp() + ".json", blob);
    UI.toast("Backup salvo.");
  }
  function importJSONFile(file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => {
        try {
          resolve(JSON.parse(r.result));
        } catch (e) {
          reject(e);
        }
      };
      r.onerror = reject;
      r.readAsText(file);
    });
  }

  App.Export = { toCSV, toExcel, toPDF, backupJSON, importJSONFile, download };
})();
