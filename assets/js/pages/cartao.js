/* =========================================================================
 * pages/cartao.js  —  Cartões › Faturas, no jeito do app do banco
 * "Todos os cartões": a fatura de cada cartão, evolução e compras.
 * Um cartão: faixa com as faturas (fechadas, aberta e futuras) e o detalhe
 * da escolhida: situação, total, datas, composição, lançamentos por dia,
 * categorias e pagamentos. Na Porto, o botão importa o PDF da fatura.
 * ========================================================================= */
(function () {
  "use strict";
  const UI = App.UI, C = App.C, E = UI.el, F = App.Finance, U = App.util;
  const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

  App._faturaSel = App._faturaSel || {}; // cartão -> mês da fatura escolhida

  const dataBR = (iso) => (iso ? iso.slice(8, 10) + "/" + iso.slice(5, 7) : "—");
  const hojeISO = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  const diaLongo = (d) => { const s = new Date(d + "T12:00:00").toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "short" }).replace(/\./g, ""); return s.charAt(0).toUpperCase() + s.slice(1); };
  const mesCurto = (ym) => { const [y, m] = ym.split("-").map(Number); return MESES[m - 1] + (y !== new Date().getFullYear() ? "/" + String(y).slice(-2) : ""); };
  const tomCss = (tom) => "var(--" + (tom === "default" || tom === "info" ? "muted" : tom) + ")";

  function save(msg) {
    App.store.save();
    App.refresh();
    if (msg) UI.toast(msg);
  }

  /* ---------- regras da fatura ---------- */
  // Fatura de um lançamento: Open Finance e PDF já trazem; o resto, pelo dia de fechamento
  const faturaDe = (t, card) => F.faturaDe(t, card); // regra única em finance.js
  const diaFech = (card) => card.closeDay || 3;
  // o mês da fatura é o do fechamento; vence no mesmo mês, ou no seguinte se o dia vem antes
  const vencimentoDe = (card, inv) => App.Finance.vencimentoFatura(card, inv); // regra única em finance.js
  const fechamentoDe = (card, inv) => inv.closeDate || inv.month + "-" + String(diaFech(card)).padStart(2, "0");

  function lancamentos(card, month) {
    return F.transactions().filter((t) => t.card === card.name && faturaDe(t, card) === month);
  }

  // Faturas do cartão: as que o app tem, a prevista do mês (se faltar) e as futuras com parcelas
  function faturasDo(card) {
    const lista = F._invSorted(card).map((i) => Object.assign({}, i));
    const atual = F.cardLatestFor(card);
    if (atual.forecast) lista.push(Object.assign({}, atual, { prevista: true }));
    const ultimo = lista.length ? lista[lista.length - 1].month : F.ref();
    for (let k = 1; k <= 8; k++) {
      const ym = U.addMonths(ultimo, k);
      const p = F.installmentsForMonth(ym, card.name);
      if (p.total > 0) lista.push({ month: ym, amount: p.total, futura: true });
    }
    return lista;
  }

  // Quanto foi pago no ciclo seguinte (é o que quita esta fatura): regra única em finance.js
  const pagoNoCicloSeguinte = (card, inv) => F.pagoNoCicloSeguinte(card, inv);

  function situacao(card, inv) {
    if (inv.futura) return { rotulo: "Futura", tom: "info", texto: "só as parcelas já contratadas" };
    if (inv.prevista) return { rotulo: "Prevista", tom: "info", texto: "ainda sem a fatura do banco" };
    if (inv.estimated) return { rotulo: "Aberta", tom: "brand", texto: "fecha em " + dataBR(fechamentoDe(card, inv)) };
    const venc = vencimentoDe(card, inv);
    if (inv.amount <= 0) return { rotulo: "Sem saldo", tom: "success", texto: "nada a pagar" };
    if (pagoNoCicloSeguinte(card, inv) >= inv.amount - 0.01) return { rotulo: "Paga", tom: "success", texto: "venceu em " + dataBR(venc) };
    if (venc >= hojeISO()) return { rotulo: "Fechada", tom: "warn", texto: "vence em " + dataBR(venc) };
    return { rotulo: "Fechada", tom: "default", texto: "venceu em " + dataBR(venc) };
  }

  // Fatura que abre por padrão: a próxima a vencer (sem contar as futuras), senão a mais recente
  function padrao(card, lista) {
    const reais = lista.filter((i) => !i.futura);
    const hoje = hojeISO();
    const prox = reais.find((i) => vencimentoDe(card, i) >= hoje && !i.prevista) || reais.find((i) => vencimentoDe(card, i) >= hoje);
    return (prox || reais[reais.length - 1] || lista[0] || {}).month;
  }

  App.Cartoes = {
    faturaDe, vencimentoDe,
    abrir(cardName, month) {
      App._cardSel = cardName;
      if (month) App._faturaSel[cardName] = month;
      if (App.current === "cartoes" && (App.sub || "faturas") === "faturas") App.refresh();
      else App.go("cartoes/faturas");
    },
  };

  /* ---------- detalhe de uma fatura ---------- */
  function linhaTx(t) {
    const abrir = () => App.Extrato.detalhe(t);
    const cat = App.Cat.info(t.category);
    const entrada = t.amount < 0;
    const extras = [t.parcela ? "parcela " + t.parcela : null, t.final ? "final " + t.final : null].filter(Boolean).join(" · ");
    const confirmada = App.Classif.status(t).confirmada;
    return C.row({
      icone: cat.icone, cor: cat.cor, titulo: App.Nomes.de(t), dica: App.Nomes.personalizado(t) ? App.Nomes.de(t) + " · no banco: " + t.title : null, sub: (confirmada ? "✓ " : "") + cat.nome + (extras ? " · " + extras : ""),
      ponto: App.Classif.nivelDe(t), pontoTitulo: confirmada ? "Confirmada por você" : null,
      valor: (entrada ? "+ " : "") + UI.money(Math.abs(t.amount)), valorSub: F.totalDaCompra(t) ? "total " + UI.money(F.totalDaCompra(t)) : null, entrada,
      tags: F.prevista(t) ? [{ texto: "prevista" }] : t.pending ? [{ texto: "pendente", tom: "warn" }] : null, onClick: abrir,
    });
  }

  function listaPorDia(itens) {
    const box = E("div", { class: "list" });
    let dia = null;
    itens.forEach((t) => {
      if (t.date !== dia) {
        dia = t.date;
        box.appendChild(E("div", { class: "day-head" }, E("span", { text: diaLongo(dia) })));
      }
      box.appendChild(linhaTx(t));
    });
    return box;
  }

  function detalhe(card, inv) {
    const sit = situacao(card, inv);
    const tx = inv.futura || inv.prevista ? [] : lancamentos(card, inv.month);
    const pagamentos = tx.filter((t) => F.isFaturaPayment(t)).sort((a, b) => (a.date < b.date ? 1 : -1));
    const itens = tx.filter((t) => !F.isFaturaPayment(t)).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.amount - a.amount));
    const somaItens = U.round2(itens.reduce((s, t) => s + t.amount, 0));
    const parcelasMes = F.installmentsForMonth(inv.month, card.name).items;
    const somaParcelas = U.round2(parcelasMes.reduce((s, i) => s + i.value, 0));

    // composição do total, conforme a origem da fatura
    const linhas = [];
    if (inv.futura || inv.prevista) {
      linhas.push(["Parcelas já contratadas", somaParcelas]);
      if (inv.prevista) linhas.push(["Previsão de compras novas", U.round2(inv.amount - somaParcelas)]);
    } else if (inv.resumo) {
      const r = inv.resumo;
      linhas.push(["Saldo da fatura anterior", r.saldoAnterior], ["Pagamentos e créditos", -r.pagamentos], ["Compras e débitos", r.despesas]);
      if (r.encargos) linhas.push(["Encargos", r.encargos]);
      if (r.exterior) linhas.push(["Despesas no exterior", r.exterior]);
    } else {
      linhas.push(["Compras, parcelas e encargos", somaItens]);
      if (inv.antecipado > 0) linhas.push(["Pagamento antecipado abatido", -inv.antecipado]);
      const ajuste = U.round2(inv.amount - (somaItens - (inv.antecipado || 0)));
      if (Math.abs(ajuste) >= 0.01) linhas.push([inv.compras != null ? "Ajustes do banco" : inv.source === "porto-print" ? "Ainda não visto nos prints" : "Diferença para o valor informado", ajuste]);
    }
    const resumo = E("div", { class: "fatura-resumo" },
      linhas.map(([k, v]) => E("div", { class: "kpi-line" }, E("span", { text: k }), E("span", { text: (v < 0 ? "− " : "") + UI.money(Math.abs(v || 0)) }))),
      E("div", { class: "kpi-line total" }, E("span", { text: inv.futura || inv.prevista ? "Previsto até agora" : "Total da fatura" }), E("strong", { text: UI.money(inv.amount) })));

    const venc = vencimentoDe(card, inv);
    const cabeca = C.card({ class: "fatura-card" },
      E("div", { class: "fatura-head" },
        E("div", null,
          E("div", { class: "fatura-status" }, E("span", { class: "badge", style: "--tone:" + tomCss(sit.tom), text: sit.rotulo }), E("span", { class: "muted", text: sit.texto })),
          E("div", { class: "fatura-total", text: UI.money(inv.amount) }),
          E("div", { class: "fatura-datas muted" }, "Fatura de " + U.monthLong(inv.month) + " · fecha " + dataBR(fechamentoDe(card, inv)) + " · vence " + dataBR(venc)),
          inv.minimo ? E("div", { class: "fatura-datas muted" }, "Pagamento mínimo " + UI.money(inv.minimo)) : null,
          inv.estimated && inv.asOf ? E("div", { class: "fatura-datas muted" }, "Estimada com as compras recebidas até " + dataBR(inv.asOf) + ". Ainda pode mudar até o fechamento.") : null),
        resumo));

    const blocos = [cabeca];
    if (inv.futura || inv.prevista) {
      blocos.push(C.card({ title: "Parcelas que caem nesta fatura" },
        parcelasMes.length
          ? E("div", { class: "list" }, parcelasMes.map((i) => {
              const cat = App.Cat.info(i.category);
              return C.row({ icone: cat.icone, cor: cat.cor, titulo: App.Nomes.doPlano(i), sub: "parcela " + F.installmentNumber(i, inv.month) + " de " + i.total, valor: UI.money(i.value) });
            }))
          : C.empty("Nenhuma parcela contratada para este mês.", "card"),
        E("p", { class: "muted", style: "margin-top:10px;font-size:12.5px" }, card.name === "Porto Seguro"
          ? "As compras novas aparecem quando você mandar prints da fatura aberta (ou o PDF, depois que ela fechar)."
          : "Compras novas entram até o fechamento.")));
      return E("div", null, blocos);
    }

    const cats = {};
    itens.filter((t) => t.amount > 0).forEach((t) => { const k = t.category || "Outros"; cats[k] = (cats[k] || 0) + t.amount; });
    const totalCats = Object.values(cats).reduce((a, b) => a + b, 0);
    const porCategoria = Object.keys(cats).length
      ? C.card({ title: "Para onde foi" }, C.legendaConfianca(), C.hbars(Object.entries(cats).sort((a, b) => b[1] - a[1]).map(([nome, v]) => {
          const info = App.Cat.info(nome);
          return Object.assign({ nome: info.icone + " " + nome, valor: U.round2(v), cor: info.cor, sub: Math.round((v / (totalCats || 1)) * 100) + "%" }, C.grauCategoria(nome));
        })))
      : null;
    const pagCard = pagamentos.length
      ? C.card({ title: "Pagamentos e créditos" },
          E("p", { class: "card-sub" }, inv.resumo ? "Recebidos neste ciclo." : "Recebidos neste ciclo: quitam a fatura anterior (o que passar dela abate esta)."),
          E("div", { class: "list" }, pagamentos.map((t) => C.row({ icone: "✅", cor: "#16a34a", titulo: t.title, sub: dataBR(t.date) + (t.final ? " · final " + t.final : ""), valor: "+ " + UI.money(Math.abs(t.amount)), entrada: true }))))
      : null;

    blocos.push(E("div", { class: "grid main-side" },
      C.card({ title: "Lançamentos (" + itens.length + ")" },
        itens.length ? listaPorDia(itens) : C.empty(card.name === "Porto Seguro" && inv.source !== "porto-pdf" ? "Os lançamentos aparecem quando você importar o PDF desta fatura (ou prints, se ela ainda estiver aberta)." : "Nenhum lançamento nesta fatura.", "receipt")),
      E("div", null, porCategoria, pagCard)));
    return E("div", null, blocos);
  }

  /* ---------- um cartão ---------- */
  function paginaCartao(s, card) {
    const lista = faturasDo(card);
    let sel = App._faturaSel[card.name];
    if (!lista.some((i) => i.month === sel)) sel = padrao(card, lista);
    const inv = lista.find((i) => i.month === sel);

    const faixa = E("div", { class: "fatura-strip" }, lista.map((i) => {
      const st = situacao(card, i);
      return E("button", {
        class: "fatura-chip st-" + st.tom + (i.month === sel ? " active" : ""), "data-mes": i.month,
        onclick: () => { App._faturaSel[card.name] = i.month; App.refresh(); },
      }, E("span", { class: "fc-mes", text: mesCurto(i.month) }), E("strong", { class: "fc-val", text: UI.money(i.amount) }), E("span", { class: "fc-st", text: st.rotulo }));
    }));

    const limite = card.limit
      ? E("div", { class: "cartao-limite" },
          E("div", { class: "kpi-line" }, E("span", { class: "muted", text: "Limite disponível" }), E("strong", { text: UI.money(card.limitAvailable || 0) + " de " + UI.money(card.limit) })),
          E("div", { class: "progress" }, E("div", { class: "progress-bar", style: "width:" + Math.min(100, Math.max(0, ((card.limitAvailable || 0) / card.limit) * 100)).toFixed(0) + "%" })))
      : null;
    const acoes = card.name === "Porto Seguro" && App.ImportPorto
      ? E("div", { class: "btn-row" }, C.btn("Prints da fatura aberta", App.ImportPorto.escolherPrints, "ghost", "plus"), C.btn("Importar PDF da fatura", App.ImportPorto.escolher, "primary", "download"))
      : null;
    const origem = card.lastSyncSource === "pluggy" ? "Open Finance" : card.lastSyncSource === "porto-pdf" ? "fatura em PDF" : null;
    const topo = E("div", { class: "cartao-topo" },
      E("div", { class: "cartao-nome" }, E("span", { class: "cartao-cor", style: "background:" + (card.color || "var(--brand)") }),
        E("div", null, E("strong", { text: card.name }), E("div", { class: "muted", style: "font-size:12.5px", text: [card.type, origem].filter(Boolean).join(" · ") }))),
      limite, acoes);

    // histórico e lançamento manual (cartões sem fonte automática, ou correções)
    const rows = F._invSorted(card).slice().reverse().map((i) => [
      E("strong", { text: U.monthLong(i.month) }),
      E("span", { class: "num", text: UI.money(i.amount) }),
      E("span", { class: "muted", text: i.source === "pluggy" ? "Open Finance" : i.source === "porto-pdf" ? "PDF" : "manual" }),
      E("div", { class: "row-actions" },
        C.iconBtn("edit", () => formInvoice(s, card, card.invoices.find((x) => x.month === i.month)), "Editar"),
        C.iconBtn("trash", () => UI.confirm("Excluir a fatura de " + U.monthLong(i.month) + "?", { danger: true, okText: "Excluir" }).then((ok) => {
          if (!ok) return;
          card.invoices = card.invoices.filter((x) => x.month !== i.month);
          save("Fatura excluída.");
        }), "Excluir", "danger")),
    ]);
    const manual = E("details", { class: "card manual-det" },
      E("summary", { text: "Histórico e lançamento manual de faturas" }),
      E("div", { class: "card-content" },
        E("div", { style: "margin-bottom:10px" }, C.btn("Lançar fatura", () => formInvoice(s, card, null), "ghost", "plus")),
        C.table(["Mês", { label: "Valor" }, "Origem", ""], rows, { empty: "Nenhuma fatura registrada." })));

    return E("div", null, topo, faixa,
      inv ? detalhe(card, inv) : C.card({}, C.empty("Nenhuma fatura deste cartão ainda.", "card")),
      C.chartBox("Evolução das faturas", "ch-card2", 240, "Histórico e previsão. Toque num mês para abrir a fatura dele."), manual);
  }

  /* ---------- todos os cartões ---------- */
  function paginaTodos() {
    const hero = E("div", { class: "hero-grid" }, F.cards().map((c) => {
      const lista = faturasDo(c);
      const mes = padrao(c, lista);
      const inv = lista.find((i) => i.month === mes) || { month: F.ref(), amount: 0 };
      const st = situacao(c, inv);
      return E("button", { class: "kpi clickable cartao-tile", style: "--card:" + (c.color || "var(--brand)"), onclick: () => App.Cartoes.abrir(c.name, mes) },
        E("div", { class: "kpi-label" }, E("span", { text: c.name }), E("span", { class: "badge", style: "--tone:" + tomCss(st.tom), text: st.rotulo })),
        E("div", { class: "kpi-value", text: UI.money(inv.amount) }),
        E("div", { class: "kpi-sub", text: "Fatura de " + U.monthLong(inv.month) + " · vence " + dataBR(vencimentoDe(c, inv)) }),
        c.limit ? E("div", { class: "kpi-sub", text: "Limite disponível " + UI.money(c.limitAvailable || 0) }) : null,
        E("div", { class: "kpi-sub link", text: "Ver detalhes da fatura ›" }));
    }));

    const ult12 = U.addMonths(U.currentMonth(), -11) + "-01";
    const tx = F.transactions().filter((t) => App.Extrato.tipoDe(t) === "cartao" && !F.isFaturaPayment(t) && F.jaAconteceu(t)).sort((a, b) => (a.date < b.date ? 1 : -1));
    const verNoExtrato = (filtros) => App.Extrato.abrir(Object.assign({ tipo: "cartao", periodo: "3m" }, filtros));
    const ultimas = C.card({ title: "Últimas compras no crédito", actions: tx.length ? C.linkBtn("Ver todas", () => verNoExtrato({})) : null },
      tx.length ? E("div", { class: "list" }, tx.slice(0, 8).map((t) => C.txRow(t, () => verNoExtrato({ busca: t.title })))) : C.empty("Nenhuma compra no crédito ainda.", "card"));
    const cats = {};
    tx.filter((t) => F.isConsumo(t) && F.consumptionAmount(t) > 0 && t.date >= ult12).forEach((t) => { const k = t.category || "Outros"; cats[k] = cats[k] || { v: 0, n: 0 }; cats[k].v += F.consumptionAmount(t); cats[k].n++; });
    const porCategoria = Object.keys(cats).length
      ? C.card({ title: "Compras no crédito por categoria", actions: C.linkBtn("12 meses", () => verNoExtrato({ periodo: "12m" })) },
          C.legendaConfianca(),
          C.hbars(Object.entries(cats).sort((a, b) => b[1].v - a[1].v).map(([nome, x]) => {
            const info = App.Cat.info(nome);
            return Object.assign({ nome: info.icone + " " + nome, valor: U.round2(x.v), cor: info.cor, sub: x.n + "x", onClick: () => verNoExtrato({ categoria: nome, periodo: "12m", direcao: "saidas" }) }, C.grauCategoria(nome));
          })))
      : null;

    return E("div", null, hero,
      C.chartBox("Evolução das faturas", "ch-card2", 260, "Soma dos cartões, com a previsão do próximo mês. Toque num mês para ver as faturas dele."),
      E("div", { class: "grid main-side" }, ultimas, porCategoria));
  }

  App.pages = App.pages || {};
  App.pages.cartao = function () {
    const s = App.store.state;
    const names = ["Todos"].concat(F.cards().map((c) => c.name));
    const sel = names.indexOf(App._cardSel) >= 0 ? App._cardSel : "Todos";
    const card = sel === "Todos" ? null : F.cardByName(sel);
    const tabs = E("div", { class: "filters" }, C.chips(names.map((n) => ({ valor: n, rotulo: n === "Todos" ? "Todos os cartões" : n })), sel, (n) => { App._cardSel = n; App.refresh(); }));

    const node = E("div", { class: "page" }, C.pageHeader("Cartões de crédito", "Faturas, lançamentos e limites"), tabs, card ? paginaCartao(s, card) : paginaTodos());

    function onMount() {
      const Ch = App.Charts;
      const ativo = UI.qs(".fatura-chip.active");
      if (ativo) {
        // centraliza a fatura escolhida na faixa (sem animação na abertura)
        const faixa = ativo.parentNode;
        faixa.style.scrollBehavior = "auto";
        faixa.scrollLeft = ativo.offsetLeft - (faixa.clientWidth - ativo.offsetWidth) / 2;
        faixa.style.scrollBehavior = "";
      }
      const nome = card ? card.name : null;
      const inv = F.cardInvoices(nome);
      const labels = inv.map((i) => U.monthLabel(i.month)).concat(["prev."]);
      const hist = inv.map((i) => i.amount).concat([null]);
      const fc = inv.map(() => null);
      fc[fc.length - 1] = inv.length ? inv[inv.length - 1].amount : null;
      fc.push(F.cardForecastNext(nome));
      const abrirMes = (i) => {
        if (i >= inv.length) return UI.toast("Previsão da próxima fatura: " + UI.money(F.cardForecastNext(nome)) + ".");
        const mes = inv[i].month;
        if (card) { App._faturaSel[card.name] = mes; App.refresh(); window.scrollTo({ top: 0, behavior: "smooth" }); return; }
        const doMes = F.cards().map((c) => ({ c, f: (c.invoices || []).find((x) => x.month === mes) })).filter((x) => x.f);
        let m = null;
        m = UI.modal({
          title: "Faturas de " + U.monthLong(mes),
          content: E("div", { class: "list" }, doMes.map((x) => C.row({ icone: "💳", cor: x.c.color, titulo: x.c.name, sub: "toque para abrir esta fatura", valor: UI.money(x.f.amount),
            onClick: () => { if (m) m.close(); App._cardSel = x.c.name; App._faturaSel[x.c.name] = mes; App.refresh(); window.scrollTo({ top: 0, behavior: "smooth" }); } }))),
          buttons: [{ label: "Fechar", variant: "ghost" }],
        });
      };
      Ch.line(UI.qs("#ch-card2"), labels, [
        { label: "Fatura", data: hist, color: card ? card.color : Ch.colors().brand, fill: true },
        { label: "Previsão", data: fc, color: Ch.colors().warn, borderDash: [6, 4] },
      ], { aoClicar: abrirMes, dicaClique: card ? "Toque para abrir a fatura do mês" : "Toque para ver as faturas do mês" });
    }
    return { node, onMount };
  };

  function formInvoice(s, cardObj, item) {
    const cards = F.cards();
    App.C.formModal({
      title: item ? "Editar fatura" : "Lançar fatura",
      fields: [
        { name: "card", label: "Cartão", type: "select", options: cards.map((c) => ({ value: c.name, label: c.name })), full: true },
        { name: "month", label: "Mês do fechamento (AAAA-MM)", type: "month" },
        { name: "amount", label: "Valor da fatura (R$)", type: "money" },
      ],
      values: { card: cardObj ? cardObj.name : cards[0].name, month: item ? item.month : F.ref(), amount: item ? item.amount : 0 },
      onSave: (v) => {
        if (!v.month) return UI.toast("Informe o mês.", "error");
        const card = F.cardByName(v.card);
        if (!card) return UI.toast("Cartão inválido.", "error");
        card.invoices = card.invoices || [];
        const existing = card.invoices.find((x) => x.month === v.month && x !== item);
        if (item && card === cardObj) {
          if (existing) return UI.toast("Já existe fatura nesse mês.", "error");
          Object.assign(item, { month: v.month, amount: v.amount });
        } else if (existing) {
          existing.amount = v.amount;
        } else {
          card.invoices.push({ month: v.month, amount: v.amount });
        }
        save("Fatura salva.");
      },
    });
  }
})();
