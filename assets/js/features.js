/* =========================================================================
 * features.js — Ferramentas locais de planejamento e revisão mensal.
 * Campos opcionais são acrescentados ao estado existente sem migração de versão.
 * ========================================================================= */
(function () {
  "use strict";
  const F = App.Finance, U = App.util;
  const state = () => App.store.state;
  const round = (v) => U.round2(Number(v) || 0);
  const median = (values) => {
    const xs = values.filter((v) => Number.isFinite(v) && v >= 0).sort((a, b) => a - b);
    if (!xs.length) return 0;
    const mid = Math.floor(xs.length / 2);
    return xs.length % 2 ? xs[mid] : (xs[mid - 1] + xs[mid]) / 2;
  };

  App.Features = {
    runway() {
      const s = state();
      const immediate = F.investments().filter((i) => i.class === "Poupança" || (i.class === "Renda fixa" && i.liquidez === "imediata"))
        .reduce((sum, i) => sum + Math.max(0, Number(i.amount) || 0), 0);
      const assets = round(Math.max(0, F.saldoContas()) + Math.max(0, Number(s.goals.emergency.current) || 0) + immediate);
      const monthly = F.monthlyOutflow();
      return { assets, monthly, months: monthly > 0 ? round(assets / monthly) : 0 };
    },

    recurringIncreases() {
      const recurring = F.recurringCharges("tudo");
      const txs = F.transactions().filter((t) => F.isConsumo(t) && !t.pending && !t.parcela && t.date);
      const ref = F.ref();
      const recentFrom = U.addMonths(ref, -1) + "-01";
      const priorFrom = U.addMonths(ref, -3) + "-01";
      const out = [];
      recurring.forEach((r) => {
        // Pelo estabelecimento, a mesma chave da lista
        const chaveDe = (t) => (App.Recorrencia ? App.Recorrencia.chaveDe(t.title) : App.Cat.chave(t.title));
        const group = txs.filter((t) => chaveDe(t) === r.chave && t.card === r.card);
        const recent = group.filter((t) => t.date >= recentFrom).map((t) => F.consumptionAmount(t)).filter((v) => v > 0);
        const prior = group.filter((t) => t.date >= priorFrom && t.date < recentFrom).map((t) => F.consumptionAmount(t)).filter((v) => v > 0);
        if (!recent.length || !prior.length) return;
        const before = median(prior), after = median(recent);
        const delta = round(after - before);
        const pct = before > 0 ? Math.round((delta / before) * 100) : 0;
        if (delta < 5 || pct < 10) return;
        out.push({ title: r.titulo, card: r.card, category: r.categoria, before: round(before), after: round(after), delta, pct });
      });
      return out.sort((a, b) => b.delta - a.delta);
    },

    reimbursements() {
      return Array.isArray(state().reimbursements) ? state().reimbursements : [];
    },
    reimbursedAmount(expenseId) {
      return round(this.reimbursements().filter((r) => r.expenseId === expenseId).reduce((sum, r) => sum + (Number(r.amount) || 0), 0));
    },
    amountAssigned(refundId) {
      return round(this.reimbursements().filter((r) => r.refundId === refundId).reduce((sum, r) => sum + (Number(r.amount) || 0), 0));
    },
    netSpend(transaction) {
      if (!transaction || transaction.amount <= 0) return 0;
      return round(Math.max(0, transaction.amount - this.reimbursedAmount(transaction.id)));
    },
    // Gasto líquido como estava numa data: só desconta os reembolsos cuja entrada chegou até ela
    netSpendAte(transaction, data) {
      if (!transaction || !(transaction.amount > 0)) return 0;
      const links = this.reimbursements().filter((r) => r.expenseId === transaction.id);
      if (!links.length || !data) return this.netSpend(transaction);
      const chegou = links.filter((r) => { const e = F.transactions().find((x) => x.id === r.refundId); return Boolean(e && e.date && e.date <= data); });
      return round(Math.max(0, transaction.amount - chegou.reduce((s, r) => s + (Number(r.amount) || 0), 0)));
    },
    reimbursementCandidates(expense) {
      if (!expense || !expense.date) return [];
      const cutoff = U.addMonths(expense.date.slice(0, 7), 4) + "-" + expense.date.slice(8, 10);
      return F.transactions().filter((t) => t.amount < 0 && t.date && t.date >= expense.date && t.date <= cutoff && !F.isFaturaPayment(t))
        .map((t) => ({ transaction: t, available: round(Math.max(0, Math.abs(t.amount) - this.amountAssigned(t.id))) }))
        .filter((x) => x.available > 0)
        .sort((a, b) => (a.transaction.date || "").localeCompare(b.transaction.date || ""));
    },
    // Entrada que parece devolver o gasto: mesmo valor, até 30 dias depois, ainda sem vínculo, e que não seja
    // transferência entre contas suas, salário, pagamento de fatura nem empréstimo. Só sugere; quem vincula é o
    // usuário.
    sugestaoDeReembolso(expense) {
      if (!expense || !(expense.amount > 0) || !expense.date || !F.isConsumo(expense) || this.reimbursedAmount(expense.id) > 0) return null;
      const dias = (a, b) => (new Date(b + "T12:00:00") - new Date(a + "T12:00:00")) / 864e5;
      const naoE = new Set(["Transferência entre contas", "Salário", "Pagamento de fatura", "Empréstimos", "Investimentos"]);
      const c = this.reimbursementCandidates(expense).find((x) => Math.abs(Math.abs(x.transaction.amount) - expense.amount) < 0.01 &&
        x.available >= expense.amount - 0.01 && dias(expense.date, x.transaction.date) <= 30 && !naoE.has(x.transaction.category));
      if (!c) return null;
      // A mesma entrada serviria para outro gasto do mesmo valor ainda sem vínculo: ambíguo, não sugere
      const e = c.transaction;
      const outro = F.transactions().some((g) => g !== expense && g.amount > 0 && g.date && g.date <= e.date && dias(g.date, e.date) <= 30 &&
        Math.abs(g.amount - expense.amount) < 0.01 && F.isConsumo(g) && this.reimbursedAmount(g.id) === 0);
      return outro ? null : e;
    },
    // Reembolso que se repete: a parcela nova de uma compra cujas parcelas anteriores foram todas vinculadas a Pix
    // da mesma pessoa é vinculada sozinha quando a entrada sugerida (sugestaoDeReembolso) vem dessa pessoa.
    // Idempotente; devolve quantas vinculou e não salva (quem chama salva).
    vincularReembolsosRecorrentes() {
      if (!App.Cat || !App.Cat.parcelasDaCompra || !this.reimbursements().length) return 0;
      const porId = new Map(F.transactions().map((t) => [t.id, t]));
      const pagador = (e) => String((e && e.title) || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
      let n = 0;
      F.transactions().forEach((t) => {
        if (!t.parcela || !(t.amount > 0) || this.reimbursedAmount(t.id) > 0) return;
        const g = App.Cat.parcelasDaCompra(t);
        if (!g || g.ambigua) return;
        const devolvidas = g.itens.filter((x) => x !== t && x.amount > 0 && this.reimbursedAmount(x.id) >= x.amount - 0.01);
        if (!devolvidas.length) return;
        const quem = new Set();
        devolvidas.forEach((x) => this.reimbursements().filter((r) => r.expenseId === x.id).forEach((r) => quem.add(pagador(porId.get(r.refundId)))));
        if (quem.size !== 1 || quem.has("")) return;
        const e = this.sugestaoDeReembolso(t);
        if (!e || !quem.has(pagador(e))) return;
        state().reimbursements = this.reimbursements().concat([{ expenseId: t.id, refundId: e.id, amount: round(t.amount), linkedAt: new Date().toISOString(), automatico: true }]);
        n++;
      });
      return n;
    },
    addReimbursement(expense, refund, amount) {
      if (!expense || !refund || !expense.id || !refund.id || refund.amount >= 0 || !F.isConsumo(expense)) return { ok: false, message: "Selecione uma despesa e uma entrada de reembolso válidas." };
      const value = round(amount);
      const availableExpense = round(expense.amount - this.reimbursedAmount(expense.id));
      const availableRefund = round(Math.abs(refund.amount) - this.amountAssigned(refund.id));
      if (!(value > 0) || value > availableExpense + 0.01 || value > availableRefund + 0.01) return { ok: false, message: "O valor passa o saldo ainda não vinculado da despesa ou do reembolso." };
      const s = state();
      s.reimbursements = this.reimbursements().concat([{ expenseId: expense.id, refundId: refund.id, amount: value, linkedAt: new Date().toISOString() }]);
      App.store.save();
      return { ok: true };
    },
    removeReimbursement(link) {
      const s = state();
      s.reimbursements = this.reimbursements().filter((r) => r !== link && !(r.expenseId === link.expenseId && r.refundId === link.refundId && r.amount === link.amount));
      App.store.save();
    },

    debtPlan(mode) {
      const ref = F.ref();
      const markedNow = F.debtsForMonth(ref).items.concat(F.installmentsForMonth(ref).items);
      const markedTotals = {};
      markedNow.forEach((x) => { const amount = Number(x.monthly || x.value) || 0; if (x.earmark && amount > 0) markedTotals[x.earmark] = (markedTotals[x.earmark] || 0) + amount; });
      const markedRatios = {};
      Object.keys(markedTotals).forEach((tag) => { markedRatios[tag] = Math.min(1, F.incomes_tagTotal(tag) / markedTotals[tag]); });
      const items = F.debtPayoffSchedule().items.map((x) => {
        const d = x.debt || null;
        const tag = (d && d.earmark) || x.earmark;
        const ratio = tag ? (markedRatios[tag] || 0) : 0;
        const monthlyOutOfPocket = tag
          ? (Object.prototype.hasOwnProperty.call(markedRatios, tag) ? Math.max(0, x.monthly * (1 - ratio)) : (x.paidBy === "Você" ? x.monthly : 0))
          : (x.paidBy === "Você" ? x.monthly : 0);
        const rate = d && Number(d.taxa) > 0 ? Number(d.taxa) : null;
        let savings = null;
        if (x.remaining > 0) {
          const bankBalance = d && d.saldoBanco && Number(d.saldoBanco.valor) > 0 ? Number(d.saldoBanco.valor) : null;
          const balanceDate = bankBalance && d.saldoBanco.data ? new Date(d.saldoBanco.data + "T12:00:00") : null;
          const age = balanceDate ? Date.now() - balanceDate.getTime() : Infinity;
          const bankBalanceFresh = bankBalance && age >= 0 && age <= 120 * 864e5;
          if (bankBalanceFresh) savings = round(Math.max(0, x.remainingValue - bankBalance));
          else if (rate) {
            const r = rate / 100;
            const settlement = x.monthly * (1 - Math.pow(1 + r, -x.remaining)) / r;
            savings = round(Math.max(0, x.remainingValue - settlement));
          }
        }
        return { ...x, rate, savings, monthlyOutOfPocket, remainingValue: round(x.remainingValue) };
      }).filter((x) => !x.done && x.monthlyOutOfPocket > 0);
      items.sort((a, b) => {
        if (mode === "saldo") return a.remainingValue - b.remainingValue;
        if (a.rate != null && b.rate != null && a.rate !== b.rate) return b.rate - a.rate;
        if (a.rate != null && b.rate == null) return -1;
        if (a.rate == null && b.rate != null) return 1;
        return a.remainingValue - b.remainingValue;
      });
      return items;
    },

    largePurchaseAlerts() {
      const all = F.transactions().filter((t) => F.isConsumo(t) && t.date && !t.pending && !t.parcela);
      if (all.length < 10) return [];
      const ref = F.ref();
      const histFrom = U.addMonths(ref, -12) + "-01";
      const history = all.filter((t) => t.date < ref + "-01" && t.date >= histFrom);
      const current = all.filter((t) => t.date.startsWith(ref));
      const out = [];
      current.forEach((t) => {
        const cat = t.category || "Outros";
        const prior = history.filter((x) => (x.category || "Outros") === cat).map((x) => F.consumptionAmount(x)).filter((v) => v > 0);
        if (prior.length < 8) return;
        const usual = median(prior);
        const amount = F.consumptionAmount(t);
        if (amount < Math.max(250, usual * 2.5)) return;
        out.push({ level: "warn", title: "Compra maior que o seu padrão", text: ((App.Nomes ? App.Nomes.de(t) : t.title) || cat) + ": " + App.UI.money(amount) + "; compras parecidas em " + cat + " costumam ficar perto de " + App.UI.money(usual) + ".", transactionId: t.id, amount });
      });
      return out.sort((a, b) => b.amount - a.amount).slice(0, 3);
    },
  };
})();
