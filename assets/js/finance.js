/* =========================================================================
 * finance.js  —  Motor financeiro
 * Modelo de caixa, sem dupla contagem. Suporta:
 *  - Multi-cartão (Nubank + Porto + ...), com visão consolidada e individual.
 *  - Receitas "carimbadas" (earmark): aportes que cobrem uma dívida/parcela
 *    específica (pass-through) — só o déficit/superávit afeta a renda do usuário.
 *  - Dívidas longas (financiamento) separadas das parcelas do cartão.
 *  - Investimentos por classe, patrimônio consolidado e simulador FIRE.
 * ========================================================================= */
(function () {
  "use strict";
  const U = App.util;
  const S = () => App.store.state;
  // Categorias que não são consumo (ver isConsumo)
  const NAO_CONSUMO = new Set(["Transferências", "Transferência entre contas", "Investimentos", "Pagamento de fatura", "Empréstimos", "Receitas", "Rendimentos"]);
  const pad2 = (n) => String(n).padStart(2, "0");
  // número da parcela ("5/10" -> 5); 0 = não é parcela
  const parcelaK = (t) => { const m = /^(\d+)\/(\d+)$/.exec(String((t && t.parcela) || "")); return m ? Number(m[1]) : 0; };
  const hojeISO = () => { const d = new Date(); return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()); };
  const somaDias = (dia, n) => { const d = new Date(dia + "T12:00:00"); d.setDate(d.getDate() + n); return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()); };
  const diasEntre = (a, b) => Math.round((new Date(b + "T12:00:00") - new Date(a + "T12:00:00")) / 864e5);

  const Finance = {
    /* ---------- Tempo / idade ---------- */
    ref() {
      return S().settings.referenceMonth;
    },
    ageNow() {
      return new Date().getFullYear() - S().profile.birthYear;
    },
    monthsUntilAge(age) {
      return Math.max(0, Math.round((age - this.ageNow()) * 12));
    },
    targetMonth() {
      return U.addMonths(this.ref(), this.monthsUntilAge(S().profile.targetAge));
    },

    /* ---------- Receitas ---------- */
    incomeCash() {
      return S().incomes.filter((i) => i.kind === "cash").reduce((s, i) => s + i.amount, 0);
    },
    incomeBenefit() {
      return S().incomes.filter((i) => i.kind === "benefit").reduce((s, i) => s + i.amount, 0);
    },
    incomeTotal() {
      return this.incomeCash() + this.incomeBenefit();
    },
    incomeEarmarked() {
      return S().incomes.filter((i) => i.kind === "cash" && i.earmark).reduce((s, i) => s + i.amount, 0);
    },
    incomeDisposable() {
      return this.cashFlow(this.ref()).disposable;
    },
    // Reajuste já combinado para um mês futuro: incomes[].reajuste = { desde: "AAAA-MM", amount, grossAmount }.
    // Vale do mês "desde" em diante; antes dele, o valor atual. Quando o mês chega, data.js passa o reajuste para
    // amount/grossAmount.
    rendaNoMes(i, ym) {
      const r = i && i.reajuste;
      return r && r.desde && ym >= r.desde && typeof r.amount === "number" ? r.amount : i.amount;
    },
    brutoNoMes(i, ym) {
      const r = i && i.reajuste;
      return r && r.desde && ym >= r.desde && Number(r.grossAmount) > 0 ? Number(r.grossAmount) : Number(i.grossAmount) || 0;
    },

    /* ---------- Rendas sazonais: PLR, 13º, FGTS ---------- */
    seasonal() { return S().seasonal || {}; },
    // parcela de uma renda sazonal no mês: valor próprio do pagamento (p.valor) ou % do total anual.
    // Uma parcela com "mes" ("AAAA-MM") vale só naquele mês e substitui as do mesmo mês de todo ano.
    _parcelaForMonth(cfg, monthNum, ym) {
      if (!cfg || !cfg.parcelas) return 0;
      const valorDa = (p) => (typeof p.valor === "number" ? p.valor : (cfg.total || 0) * (p.pct || 0));
      const desteAno = ym ? cfg.parcelas.filter((p) => p.mes === ym) : [];
      const lista = desteAno.length ? desteAno : cfg.parcelas.filter((p) => !p.mes && p.month === monthNum);
      return lista.reduce((s, p) => s + valorDa(p), 0);
    },
    // PLR: o que entra na previsão (próximos pagamentos) e o histórico do que já foi recebido
    plrInfo() {
      const cfg = this.seasonal().plr || {};
      const recebidas = (cfg.recebidas || []).slice().sort((a, b) => (a.mes < b.mes ? 1 : -1));
      const proximas = [];
      for (let t = 1; t <= 13 && proximas.length < 2; t++) {
        const ym = U.addMonths(this.ref(), t);
        const v = this._parcelaForMonth(cfg, Number(ym.split("-")[1]), ym);
        if (v > 0) proximas.push({ mes: ym, valor: U.round2(v) });
      }
      const media = recebidas.length ? U.round2(recebidas.reduce((s, r) => s + r.valor, 0) / recebidas.length) : null;
      return { cfg, recebidas, proximas, media };
    },
    fgtsRetidoAt(ym) {
      const f = this.seasonal().fgts; if (!f) return 0;
      const n = Math.max(0, U.monthDiff(ym, this.ref()));
      return U.round2((f.saldoRetido || 0) + (f.aporteMensalRetido || 0) * n);
    },
    fgtsSaldoAt(ym) {
      const f = this.seasonal().fgts; if (!f) return 0;
      return U.round2(this.fgtsRetidoAt(ym) + (f.saldoExterno || 0));
    },
    fgtsSaldoAtual() { return this.fgtsSaldoAt(this.ref()); },
    // alíquotas oficiais do saque-aniversário (Caixa)
    fgtsSaque(saldo) {
      saldo = saldo || 0;
      let pct, add;
      if (saldo <= 500) { pct = 0.5; add = 0; }
      else if (saldo <= 1000) { pct = 0.4; add = 50; }
      else if (saldo <= 5000) { pct = 0.3; add = 150; }
      else if (saldo <= 10000) { pct = 0.2; add = 650; }
      else if (saldo <= 15000) { pct = 0.15; add = 1150; }
      else if (saldo <= 20000) { pct = 0.1; add = 1900; }
      else { pct = 0.05; add = 2900; }
      return U.round2(saldo * pct + add);
    },
    // renda sazonal que entra num mês "YYYY-MM"
    seasonalForMonth(ym) {
      const sea = this.seasonal();
      const monthNum = Number(ym.split("-")[1]);
      const items = [];
      const plr = this._parcelaForMonth(sea.plr, monthNum, ym);
      if (plr > 0) items.push({ type: "plr", label: (sea.plr && sea.plr.label) || "PLR", amount: U.round2(plr) });
      const dec = this._parcelaForMonth(sea.decimoTerceiro, monthNum, ym);
      if (dec > 0) items.push({ type: "13", label: (sea.decimoTerceiro && sea.decimoTerceiro.label) || "13º", amount: U.round2(dec) });
      if (sea.fgts && sea.fgts.mesBase === monthNum) {
        const saque = this.fgtsSaque(this.fgtsRetidoAt(ym));
        if (saque > 0) items.push({ type: "fgts", label: sea.fgts.label || "FGTS", amount: saque });
      }
      const itens = this.scenario() === "conservador" ? items.filter((i) => i.type === "13") : items; // conservador zera PLR e FGTS
      return { total: U.round2(itens.reduce((s, i) => s + i.amount, 0)), items: itens };
    },
    /* ---------- Cenários probabilísticos — variável global temporária ---------- */
    scenario() { return (typeof App !== "undefined" && App._scenario) || "realista"; },
    _salarioBrutoMensal(ym) {
      ym = ym || this.ref();
      return S().incomes.filter((i) => i.kind === "cash" && !i.earmark && /^sal[aá]rio\b/i.test(i.name || "")).reduce((s, i) => s + this.brutoNoMes(i, ym), 0);
    },
    // Bônus por desempenho: pago uma vez, no mês de seasonal.bonus.mes. Não é garantido, então entra SÓ no cenário
    // otimista. seasonal.bonus = { mes: "AAAA-MM", valor: número (0/ausente = um salário bruto), ativo: false tira }.
    bonusInfo() {
      const cfg = this.seasonal().bonus || {};
      const mes = cfg.mes || (Number(this.ref().slice(0, 4)) + 1) + "-02";
      const bruto = U.round2(this._salarioBrutoMensal(mes)); // o salário bruto do mês em que ele é pago
      const proprio = typeof cfg.valor === "number" && cfg.valor > 0;
      return { ativo: cfg.ativo !== false, mes, valor: proprio ? U.round2(cfg.valor) : bruto, bruto, proprio };
    },
    // Extras do cenário otimista: só o bônus por desempenho, uma vez.
    scenarioMonthlyItems(ym) {
      if (this.scenario() !== "otimista") return [];
      const items = [];
      const bonus = this.bonusInfo();
      if (bonus.ativo && ym === bonus.mes && bonus.valor > 0) items.push({ type: "bonus", label: "Bônus provável (pagamento único)", amount: bonus.valor });
      return items;
    },
    scenarioMonthlyExtra(ym) {
      return U.round2(this.scenarioMonthlyItems(ym).reduce((s, it) => s + it.amount, 0));
    },

    // estimativa de renda anual (próximos 12 meses a partir do ref)
    annualIncomeEstimate() {
      const livres = S().incomes.filter((i) => i.kind === "cash" && !i.earmark);
      const salarioMensal = livres.reduce((s, i) => s + i.amount, 0);
      const beneficioMensal = this.incomeBenefit();
      let plr = 0, dec = 0, fgts = 0, salarioAno = 0;
      for (let t = 0; t < 12; t++) {
        const ym = U.addMonths(this.ref(), t);
        salarioAno += livres.reduce((s, i) => s + this.rendaNoMes(i, ym), 0); // com o reajuste a partir do mês dele
        const sf = this.seasonalForMonth(ym);
        sf.items.forEach((it) => { if (it.type === "plr") plr += it.amount; else if (it.type === "13") dec += it.amount; else if (it.type === "fgts") fgts += it.amount; });
      }
      const salario = U.round2(salarioAno);
      const beneficios = U.round2(beneficioMensal * 12);
      return { total: U.round2(salario + beneficios + plr + dec + fgts), salario, beneficios, plr: U.round2(plr), decimo: U.round2(dec), fgts: U.round2(fgts), salarioMensal, beneficioMensal };
    },

    /* ---------- Metas personalizadas + carimbo ---------- */
    customGoals() { return (S().goals && S().goals.custom) || []; },
    goalAllocated(g) { return U.round2((g.allocations || []).reduce((s, a) => s + (a.amount || 0), 0)); },
    // soma de dinheiro sazonal "carimbado" p/ metas num mês YYYY-MM (sai do dinheiro livre)
    earmarkedSeasonalForMonth(ym) {
      let sum = 0;
      this.customGoals().forEach((g) => (g.allocations || []).forEach((a) => { if (a.month === ym) sum += a.amount || 0; }));
      return U.round2(sum);
    },
    // eventos sazonais disponíveis (PLR/13º/FGTS) p/ carimbar nos próximos N meses
    seasonalEventsAhead(months) {
      const out = [];
      for (let t = 0; t < (months || 24); t++) {
        const ym = U.addMonths(this.ref(), t);
        this.seasonalForMonth(ym).items.forEach((it) => out.push({ month: ym, type: it.type, label: it.label, amount: it.amount }));
      }
      return out;
    },

    /* ---------- Gastos previstos fora do cartão e das dívidas ---------- */
    // Débito, Pix e boletos de consumo que o usuário espera por mês: o valor que ele define no Orçamento
    // (settings.gastoConta). Sem ele, a soma das antigas despesas fixas/variáveis pagas em dinheiro (as listas
    // foram trocadas pelo Orçamento). Automático: a mediana do que saiu pela conta nos últimos 6 meses
    // fechados. Fixo (auto desligado, ou sem 3 meses de histórico): o valor que ele definiu.
    accountSpend() {
      if (S().settings.gastoContaAuto === true) { const m = this.accountSpendMedian(); if (m != null) return m; }
      return this.accountSpendFixo();
    },
    accountSpendFixo() {
      const v = S().settings.gastoConta;
      if (typeof v === "number") return v;
      const sum = (arr) => (arr || []).filter((e) => e.method === "cash").reduce((s, e) => s + e.amount, 0);
      return U.round2(sum(S().fixedExpenses) + sum(S().variableExpenses));
    },
    // Mediana do consumo pela conta nos últimos 6 meses fechados que têm dados de conta; null com menos de 3
    accountSpendMedian() {
      const txs = this.transactions();
      const ref = U.currentMonth();
      const c = this._medCache;
      const at = this._atipicosSig();
      if (c && c.txs === txs && c.len === txs.length && c.ref === ref && c.at === at) return c.v;
      const ehConta = (t) => /\b(Conta|Poupança)$/.test(t.card || "");
      const primeiro = txs.filter((t) => t.date && ehConta(t)).map((t) => t.date.slice(0, 7)).sort()[0];
      const meses = [6, 5, 4, 3, 2, 1].map((k) => U.addMonths(ref, -k)).filter((m) => primeiro && m >= primeiro);
      let v = null;
      if (meses.length >= 3) {
        const o = meses.map((m) => this.accountSpendIn(m)).sort((a, b) => a - b);
        v = U.round2(o.length % 2 ? o[(o.length - 1) / 2] : (o[o.length / 2 - 1] + o[o.length / 2]) / 2);
      }
      this._medCache = { txs, len: txs.length, ref, at, v };
      return v;
    },
    _medCache: null,
    // Previsão fixa longe do real, para avisar: diferença acima de 150 reais e de 25% da mediana. null = ok
    accountSpendGap() {
      if (S().settings.gastoContaAuto === true) return null;
      const mediana = this.accountSpendMedian();
      if (mediana == null) return null;
      const fixo = this.accountSpendFixo();
      const dif = U.round2(mediana - fixo);
      return Math.abs(dif) > 150 && Math.abs(dif) > 0.25 * Math.max(mediana, 1) ? { fixo, mediana, dif } : null;
    },
    // Consumo real pela conta (débito, Pix, boletos) num mês. O Pix pago com Pix no crédito continua aqui: é gasto
    // feito por Pix, e o ritmo do cartão não conta a cobrança dele (ritmoAvista usa isConsumo).
    accountSpendIn(ym) {
      // Gasto atípico fica fora
      return U.round2(this.transactions().filter((t) => (t.date || "").startsWith(ym) && this.isConsumo(t) && !this.ehAtipico(t) && /\b(Conta|Poupança)$/.test(t.card || "")).reduce((s, t) => s + this.consumptionAmount(t), 0));
    },
    expenseTotals() {
      const cash = this.accountSpend();
      return { cash, card: 0, fixedCash: 0, fixedCard: 0, variableCash: cash, variableCard: 0 };
    },

    /* ---------- Cobranças recorrentes (assinaturas, academia, celular...) ---------- */
    // Mesma descrição em 3 ou mais dos últimos 6 meses, cerca de uma por mês, valor parecido e
    // cobrada no mês atual ou no anterior. Parcelas ficam de fora. tipo: "tudo" | "conta" | "cartao".
    recurringCharges(tipo) {
      tipo = tipo || "tudo";
      const txs = this.transactions();
      // A escolha do usuário (recorrente/avulsa, recorrencia.js) também refaz a lista
      const versao = App.Recorrencia ? App.Recorrencia.versao() : 0;
      if (this._recCache.txs !== txs || this._recCache.len !== txs.length || this._recCache.versao !== versao) this._recCache = { txs, len: txs.length, versao, m: {} };
      if (this._recCache.m[tipo]) return this._recCache.m[tipo];
      const ref = U.currentMonth();
      const de = U.addMonths(ref, -5) + "-01";
      const ehConta = (t) => /\b(Conta|Poupança)$/.test(t.card || "");
      // Uma linha por ESTABELECIMENTO: por descrição exata, "EBW*Spotify", "Dm *Spotify" e "Ebn *Spotify" viravam
      // três grupos sem meses suficientes e a cobrança sumia da lista. O que é recorrente é
      // decidido num lugar só, App.Recorrencia: indício de cobrança periódica no histórico todo, ou a marca do
      // usuário no lançamento mais recente. Aqui entra só o que segue ativo (cobrado desde o começo do mês
      // passado). Sem o módulo carregado, o critério antigo.
      const R = App.Recorrencia || null;
      const grupos = {};
      txs.forEach((t) => {
        if (!this.isConsumo(t) || t.parcela || !t.date || t.date < de) return;
        if (tipo !== "tudo" && (tipo === "conta") !== ehConta(t)) return;
        const k = R ? R.chaveDe(t.title) : App.Cat.chave(t.title);
        if (k.length < 3) return;
        (grupos[k] = grupos[k] || []).push(t);
      });
      const mediana = (v) => { const o = v.slice().sort((a, b) => a - b); return o[Math.floor(o.length / 2)]; };
      const out = Object.entries(grupos).map(([chave, g]) => {
        const meses = new Set(g.map((t) => t.date.slice(0, 7)));
        const valor = mediana(g.map((t) => t.amount));
        const parecidos = g.filter((t) => Math.abs(t.amount - valor) <= Math.max(2, valor * 0.25)).length;
        const ultima = g.map((t) => t.date).sort().pop();
        const ult = g.find((t) => t.date === ultima);
        const rec = R ? R.de(ult) : null;
        return { chave, titulo: App.Nomes ? App.Nomes.de(ult) : ult.title, categoria: ult.category, card: ult.card, conta: ehConta(ult), valor: U.round2(valor), meses: meses.size, n: g.length, ultima, dia: mediana(g.map((t) => Number(t.date.slice(8, 10)))), estavel: parecidos / g.length,
          recorrente: rec ? rec.tipo === "recorrente" : meses.size >= 3 && g.length <= meses.size * 1.5 && parecidos / g.length >= 0.75, marcada: rec && rec.origem !== "auto" ? rec.tipo : null };
      }).filter((r) => r.ultima >= U.addMonths(ref, -1) + "-01" && r.recorrente)
        .sort((a, b) => b.valor - a.valor);
      this._recCache.m[tipo] = out;
      return out;
    },
    _recCache: {},

    /* ---------- Orçamento por categoria (state.budgets = {categoria: limite/mês}) ---------- */
    budgets() {
      return S().budgets || {};
    },
    // Gasto de consumo por categoria num mês (cartão + conta), lançamentos reais
    spendByCategory(ym) {
      const out = {};
      this.transactions().forEach((t) => {
        if (!(t.date || "").startsWith(ym) || !this.isConsumo(t) || !this.jaAconteceu(t)) return;
        const amount = this.consumptionAmount(t);
        if (amount <= 0) return;
        const k = t.category || "Outros";
        out[k] = (out[k] || 0) + amount;
      });
      Object.keys(out).forEach((k) => (out[k] = U.round2(out[k])));
      return out;
    },
    // Situação do orçamento: por categoria, gasto x limite e o ritmo (projeção para o fim do mês)
    budgetStatus(ym) {
      ym = ym || U.currentMonth();
      const gastos = this.spendByCategory(ym);
      const lim = this.budgets();
      const hoje = new Date();
      const [y, m] = ym.split("-").map(Number);
      const diasMes = new Date(y, m, 0).getDate();
      const atual = ym === U.currentMonth();
      const fator = atual ? diasMes / Math.max(1, hoje.getDate()) : 1;
      const cats = [...new Set(Object.keys(gastos).concat(Object.keys(lim).filter((k) => lim[k] > 0)))];
      const itens = cats.map((c) => {
        const gasto = gastos[c] || 0;
        const limite = lim[c] > 0 ? lim[c] : null;
        return { categoria: c, gasto, limite, pct: limite ? gasto / limite : null, ritmo: U.round2(gasto * fator), restante: limite ? U.round2(limite - gasto) : null };
      }).sort((a, b) => (b.limite ? 1 : 0) - (a.limite ? 1 : 0) || (b.pct || 0) - (a.pct || 0) || b.gasto - a.gasto);
      const comLimite = itens.filter((i) => i.limite);
      return {
        ym, atual, itens,
        totalLimite: U.round2(comLimite.reduce((s, i) => s + i.limite, 0)),
        totalGastoComLimite: U.round2(comLimite.reduce((s, i) => s + i.gasto, 0)),
        totalGasto: U.round2(itens.reduce((s, i) => s + i.gasto, 0)),
        diasRestantes: atual ? diasMes - hoje.getDate() : 0,
      };
    },
    // Limite sugerido: mediana do gasto na categoria nos 3 meses fechados anteriores, arredondada para cima
    budgetSuggestion(categoria) {
      const ref = U.currentMonth();
      const vals = [1, 2, 3].map((k) => this.spendByCategory(U.addMonths(ref, -k))[categoria] || 0).sort((a, b) => a - b);
      const med = vals[1];
      return med > 0 ? Math.ceil(med / 50) * 50 : 0;
    },

    /* ---------- Parcelamentos (cartão) ---------- */
    installmentNumber(inst, ym) {
      return U.monthDiff(ym, inst.firstMonth) + 1;
    },
    // Compra parcelada estornada: se as parcelas já lançadas do plano estão todas vinculadas a estornos
    // (reembolso), o plano termina na última lançada. Reembolso por Pix de outra pessoa não encerra.
    // nome de compra ou plano sem "k/N", sem acento e sem pontuação: casa plano, parcelas e registros
    _chavePlano(x) {
      return String(x || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
        .replace(/\s*-?\s*parcela\s*\d+\s*\/\s*\d+.*$/, "").replace(/\s*\d+\s*\/\s*\d+\s*$/, "").replace(/[^a-z0-9]+/g, " ").trim();
    },
    // Parcelas adiantadas: adiantar no app do banco traz as ÚLTIMAS parcelas de uma compra para a fatura aberta,
    // com desconto, mas o Open Finance continua mandando essas parcelas nas datas antigas.
    // state.parcelasAdiantadas = [{ card, nome, k, n, valor, fatura, data, titulo }]; aqui, os registros deste plano.
    _adiantadasDoPlano(inst) {
      const lista = Array.isArray(S().parcelasAdiantadas) ? S().parcelasAdiantadas : [];
      if (!lista.length || !inst) return [];
      const nome = this._chavePlano(inst.name);
      return lista.filter((a) => a.card === inst.card && Number(a.n) === Number(inst.total) && this._chavePlano(a.nome) === nome && Math.abs(a.valor - inst.value) <= Math.max(0.5, inst.value * 0.02));
    },
    totalEfetivo(inst) {
      if (!inst) return 0;
      // as últimas parcelas que foram adiantadas saem do fim do plano (contam na fatura do adiantamento)
      const total = Math.max(0, inst.total - this._adiantadasDoPlano(inst).length);
      if (!App.Features || !App.Features.reimbursements) return total;
      const links = App.Features.reimbursements();
      if (!links.length) return total;
      return Math.min(total, this._memo(["estorno", inst.card, inst.name, inst.firstMonth, inst.total, inst.value, links.length].join("|"), () => {
        const chaveDe = (x) => this._chavePlano(x);
        const nome = chaveDe(inst.name);
        const lancadas = this.transactions().filter((t) => t.card === inst.card && t.amount > 0 && t.parcela && Number(String(t.parcela).split("/")[1]) === Number(inst.total) &&
          chaveDe(t.title) === nome && Math.abs(t.amount - inst.value) <= Math.max(0.5, inst.value * 0.02));
        if (!lancadas.length) return inst.total;
        const titulo = (id) => { const e = this.transactions().find((x) => x.id === id); return (e && e.title) || ""; };
        const estornada = lancadas.every((t) => {
          const ls = links.filter((r) => r.expenseId === t.id);
          // A Porto estorna com o nome da loja, sem "Estorno"
          const ehEstorno = (r) => { const e = this.transactions().find((x) => x.id === r.refundId); if (!e) return false; const c = chaveDe(e.title); return /estorno/i.test(e.title || "") || (e.card === inst.card && !e.parcela && (c === nome || c.startsWith(nome + " "))); };
          return ls.length > 0 && ls.reduce((s, r) => s + (Number(r.amount) || 0), 0) >= t.amount - 0.01 && ls.every(ehEstorno);
        });
        return estornada ? Math.min(inst.total, Math.max(...lancadas.map((t) => Number(String(t.parcela).split("/")[0])))) : inst.total;
      }));
    },
    installmentActive(inst, ym) {
      const n = this.installmentNumber(inst, ym);
      return n >= 1 && n <= this.totalEfetivo(inst);
    },
    installmentEnd(inst) {
      return U.addMonths(inst.firstMonth, this.totalEfetivo(inst) - 1);
    },
    installmentRemaining(inst, ym) {
      ym = ym || this.ref();
      const total = this.totalEfetivo(inst);
      return U.clamp(total - this.installmentNumber(inst, ym) + 1, 0, total);
    },
    installmentsForMonth(ym, cardName) {
      const items = S().installments.filter((i) => this.installmentActive(i, ym) && (!cardName || i.card === cardName));
      // parcelas adiantadas para a fatura deste mês: contam aqui, e não no mês original
      const lista = Array.isArray(S().parcelasAdiantadas) ? S().parcelasAdiantadas : [];
      const adiantadas = lista.filter((a) => a.fatura === ym && (!cardName || a.card === cardName) && S().installments.some((i) => this._adiantadasDoPlano(i).includes(a)));
      return { total: U.round2(items.reduce((s, i) => s + i.value, 0) + adiantadas.reduce((s, a) => s + (Number(a.valor) || 0), 0)), items, adiantadas };
    },
    // Põe as parcelas adiantadas na fatura do adiantamento (idempotente; o Open Finance chama depois de trocar os
    // lançamentos): tira a cópia que o Open Finance manda na data antiga, cria o lançamento na fatura do adiantamento
    // se ele não veio e soma na estimativa da fatura aberta o que o Open Finance não contou. Devolve quantas mudanças fez.
    aplicarParcelasAdiantadas(s) {
      s = s || S();
      const lista = Array.isArray(s.parcelasAdiantadas) ? s.parcelasAdiantadas : [];
      let n = 0;
      // o título do banco pode ter mais coisa depois do nome do plano ("Loja - NuPay - Parcela 4/4")
      const mesmoNome = (titulo, nome) => { const a = this._chavePlano(titulo), b = this._chavePlano(nome); return Boolean(b) && (a === b || a.startsWith(b + " ")); };
      const idDe = (a) => "adiantada-" + this._chavePlano(a.card + " " + a.nome).replace(/ /g, "-") + "-" + a.k + "-" + a.n;
      const casa = (a, t) => t.id === idDe(a) || (t.card === a.card && t.amount > 0 && String(t.parcela || "") === a.k + "/" + a.n &&
        mesmoNome(t.title, a.nome) && Math.abs(t.amount - a.valor) <= Math.max(0.5, a.valor * 0.02));
      lista.forEach((a) => {
        const antes = (s.transactions || []).length;
        s.transactions = (s.transactions || []).filter((t) => !(t.source !== "adiantada" && casa(a, t) && t.fatura && t.fatura !== a.fatura));
        n += antes - s.transactions.length;
        if (!s.transactions.some((t) => casa(a, t) && t.fatura === a.fatura)) {
          const irma = s.transactions.find((t) => t.card === a.card && t.parcela && t.source !== "adiantada" && mesmoNome(t.title, a.nome));
          s.transactions.push({ id: idDe(a), date: a.data, title: a.titulo || a.nome,
            amount: a.valor, card: a.card, category: (irma && irma.category) || "Compras", source: "adiantada", fatura: a.fatura, parcela: a.k + "/" + a.n });
          n++;
        }
      });
      // estimativa da fatura aberta: o Open Finance não conta a parcela adiantada que ele mesmo não mandou
      (s.cards || []).forEach((c) => (c.invoices || []).forEach((inv) => {
        if (!inv.estimated) return;
        const extra = U.round2(s.transactions.filter((t) => t.source === "adiantada" && t.card === c.name && t.fatura === inv.month).reduce((x, t) => x + t.amount, 0));
        const base = inv.valorBanco != null ? inv.valorBanco : inv.amount;
        if (extra > 0) {
          if (inv.valorBanco == null) { inv.valorBanco = base; n++; }
          if (inv.amount !== U.round2(base + extra) || inv.adiantadas !== extra) { inv.amount = U.round2(base + extra); inv.adiantadas = extra; n++; }
        } else if (inv.valorBanco != null) { inv.amount = inv.valorBanco; delete inv.valorBanco; delete inv.adiantadas; n++; }
      }));
      return n;
    },
    installmentSchedule(months, cardName) {
      const out = [];
      for (let t = 0; t < months; t++) {
        const ym = U.addMonths(this.ref(), t);
        out.push({ month: ym, ...this.installmentsForMonth(ym, cardName) });
      }
      return out;
    },

    /* ---------- Dívidas (financiamento) ---------- */
    debts() {
      return S().debts || [];
    },
    // número da parcela que vence no mês ym (1 = a do firstMonth)
    debtNumber(d, ym) {
      return U.monthDiff(ym, d.firstMonth) + 1;
    },
    // Última parcela que ainda vence na data. As do fim que o usuário adiantou (d.adiantadasDoFim: no Nubank dá
    // para pagar as últimas com desconto) saem do fim: o contrato termina antes e as do meio continuam vencendo
    // nos meses delas.
    debtLast(d) {
      return U.clamp(d.total - (d.adiantadasDoFim || 0), 0, d.total);
    },
    // Pagamentos achados no extrato: d.pagamentos = {conta, busca, desde, antes}. Onde o banco escreve
    // o número da parcela ("PARC 007/012", Bradesco), vale o maior; senão, conta os pagamentos, mais
    // as `antes` parcelas pagas antes de `desde` (ex.: o dia do adiantamento das últimas, que no
    // extrato é um pagamento só e não pode contar como uma parcela da sequência).
    debtPaidFound(d, antesDe) {
      const p = d.pagamentos;
      if (!p || !p.busca) return null;
      // cache: as projeções chamam isto centenas de vezes com o mesmo extrato
      const txs = this.transactions();
      if (this._pagosCache.txs !== txs || this._pagosCache.len !== txs.length) this._pagosCache = { txs, len: txs.length, m: new Map() };
      const chave = [d.id, d.monthly, p.conta, p.busca, p.desde, p.antes, antesDe].join("|");
      if (!this._pagosCache.m.has(chave)) this._pagosCache.m.set(chave, this._debtPaidScan(p, antesDe, d));
      return this._pagosCache.m.get(chave);
    },
    _pagosCache: {},
    // A Pluggy pode trocar o texto do débito automático por um número de documento genérico.
    // Nesse caso, associa pelo valor aproximado e pela conta somente se uma única dívida ativa
    // naquela data puder corresponder; isso evita confundir contratos no mesmo banco.
    _debtPaymentMatchesByAmount(d, t) {
      const p = d && d.pagamentos;
      if (!p || !p.conta || t.card !== p.conta || !(t.amount > 0) || t.category !== "Empréstimos" || !t.date) return false;
      if (p.desde && t.date < p.desde) return false;
      const ym = t.date.slice(0, 7);
      const numero = this.debtNumber(d, ym);
      if (numero < 1 || numero > this.debtLast(d)) return false;
      const dentroDaTolerancia = (debt) => Math.abs(debt.monthly - t.amount) <= Math.max(5, debt.monthly * 0.01);
      const candidatas = this.debts().filter((debt) => debt.pagamentos && debt.pagamentos.conta === p.conta &&
        this.debtNumber(debt, ym) >= 1 && this.debtNumber(debt, ym) <= this.debtLast(debt) && dentroDaTolerancia(debt));
      return candidatas.length === 1 && candidatas[0].id === d.id;
    },
    _debtPaymentMatches(d, t) {
      const p = d && d.pagamentos;
      if (!p || !p.busca || !(t.amount > 0) || (p.conta && t.card !== p.conta) || !t.date || (p.desde && t.date < p.desde)) return false;
      const buscas = p.busca.toLowerCase().split(";").map((b) => b.trim()).filter(Boolean);
      return buscas.some((b) => (t.title || "").toLowerCase().includes(b)) || this._debtPaymentMatchesByAmount(d, t);
    },
    debtPaymentInMonth(d, ym, ate) {
      return this.transactions().some((t) => (t.date || "").startsWith(ym + "-") && (!ate || t.date <= ate) && this._debtPaymentMatches(d, t));
    },
    // Busca aceita alternativas separadas por ";" (não "|": o Nubank escreve "Parcela Paga | Nome do contrato"): o mesmo
    // contrato aparece com textos diferentes. Vale o maior número de parcela escrito, mais os pagamentos sem
    // número feitos depois dele.
    _debtPaidScan(p, antesDe, d) {
      const buscas = p.busca.toLowerCase().split(";").map((b) => b.trim()).filter(Boolean);
      const tx = this.transactions().filter((t) => t.amount > 0 && (!p.conta || t.card === p.conta) &&
        (!p.desde || (t.date || "") >= p.desde) && (!antesDe || (t.date || "") < antesDe) &&
        (buscas.some((b) => (t.title || "").toLowerCase().includes(b)) || (d && this._debtPaymentMatchesByAmount(d, t))));
      const numero = (t) => { const m = (t.title || "").match(/PARC\.?\s*0*(\d+)/i); return m ? Number(m[1]) : null; };
      const ultima = tx.map((t) => t.date).sort().pop() || null;
      const comNumero = tx.filter((t) => numero(t));
      if (!comNumero.length) return { count: (p.antes || 0) + tx.length, n: tx.length, ultima };
      const maior = comNumero.reduce((a, b) => (numero(b) > numero(a) || (numero(b) === numero(a) && (b.date || "") > (a.date || "")) ? b : a));
      const depois = tx.filter((t) => !numero(t) && (t.date || "") > (maior.date || "")).length;
      return { count: numero(maior) + depois, n: tx.length, ultima };
    },
    // Parcelas pagas em sequência, da 1ª em diante: achadas no extrato, informadas à mão (d.paid) ou,
    // sem nada disso, as que venceram antes do mês de referência (assume em dia). antesDe = só
    // pagamentos até essa data.
    debtPaidSeq(d, antesDe) {
      const ultima = this.debtLast(d);
      const achado = this.debtPaidFound(d, antesDe);
      if (achado) return U.clamp(achado.count, 0, ultima);
      if (typeof d.paid === "number") return U.clamp(d.paid, 0, ultima);
      return U.clamp(U.monthDiff(this.ref(), d.firstMonth), 0, ultima);
    },
    // Parcelas já pagas: as da sequência mais as adiantadas do fim
    debtPaid(d, antesDe) {
      return this.debtPaidSeq(d, antesDe) + d.total - this.debtLast(d);
    },
    debtPaidSource(d) {
      return d.pagamentos && d.pagamentos.busca ? "extrato" : typeof d.paid === "number" ? "manual" : "data";
    },
    // Há parcela a pagar em ym? Meses passados: pela data. Mês atual: a que vence nele, se não
    // foi paga antes do mês começar (paga adiantada sai). Meses futuros: as ainda não pagas.
    debtActive(d, ym) {
      const n = this.debtNumber(d, ym);
      if (n < 1 || n > this.debtLast(d)) return false;
      const ref = this.ref();
      if (U.monthIndex(ym) < U.monthIndex(ref)) return true;
      if (ym === ref) return n > this.debtPaidSeq(d, ref + "-01");
      return n > this.debtPaidSeq(d);
    },
    debtEnd(d) {
      return U.addMonths(d.firstMonth, this.debtLast(d) - 1);
    },
    // parcelas que faltam pagar no começo do mês ym (ym >= mês de referência)
    debtRemaining(d, ym) {
      ym = ym || this.ref();
      const ultima = this.debtLast(d);
      return U.clamp(ultima - Math.max(this.debtPaidSeq(d), this.debtNumber(d, ym) - 1), 0, ultima);
    },
    // próxima parcela a pagar: mês e data (dia do vencimento)
    debtNext(d) {
      const pagas = this.debtPaidSeq(d);
      if (pagas >= this.debtLast(d)) return null;
      const mes = U.addMonths(d.firstMonth, pagas);
      return { numero: pagas + 1, mes, data: mes + "-" + String(d.dueDay || 18).padStart(2, "0"), atrasada: U.monthIndex(mes) < U.monthIndex(this.ref()) };
    },
    debtsForMonth(ym) {
      const items = this.debts().filter((d) => this.debtActive(d, ym));
      return { total: U.round2(items.reduce((s, d) => s + d.monthly, 0)), items };
    },

    /* ---------- Cartões (multi) ---------- */
    cards() {
      return S().cards || [];
    },
    cardByName(name) {
      return this.cards().find((c) => c.name === name);
    },
    _invSorted(card) {
      return [...(card.invoices || [])].sort((a, b) => U.monthIndex(a.month) - U.monthIndex(b.month));
    },
    // Fatura "atual" = a que vence no mês de referência (o mês da fatura é o do fechamento, e
    // os cartões daqui vencem no mesmo mês). Sem ela (ex.: a Porto, que chega por PDF depois
    // do fechamento), uma previsão pela tendência, nunca menor que as parcelas já contratadas.
    cardLatestFor(card) {
      const inv = this._invSorted(card);
      const ref = this.ref();
      const doMes = inv.find((i) => i.month === ref);
      if (doMes) return doMes;
      if (!inv.length) return { month: ref, amount: 0 };
      const ultima = inv[inv.length - 1];
      if (U.monthIndex(ultima.month) > U.monthIndex(ref)) return ultima;
      const parcelas = this.installmentsForMonth(ref, card.name).total;
      return { month: ref, amount: U.round2(Math.max(this._forecast(inv.slice(-6)), parcelas)), forecast: true };
    },
    // Fatura de um lançamento: Open Finance e PDF já trazem; o resto, pelo dia de fechamento
    faturaDe(t, card) {
      if (t.fatura) return t.fatura;
      const fech = card.closeDay || 21;
      const ym = (t.date || "").slice(0, 7);
      return Number((t.date || "").slice(8, 10)) >= fech ? U.addMonths(ym, 1) : ym;
    },
    // Quanto foi pago de uma fatura fechada: os pagamentos do ciclo seguinte (composição da Pluggy,
    // resumo do PDF da Porto ou pagamentos lançados nele, como os dos prints da Porto, ou o Pix que
    // saiu das contas). Pode passar do valor da fatura: o excedente adianta a seguinte.
    pagoNoCicloSeguinte(card, inv) {
      const mes = U.addMonths(inv.month, 1);
      const prox = (card.invoices || []).find((i) => i.month === mes);
      if (prox && prox.pagos != null) return prox.pagos;
      if (prox && prox.resumo && prox.resumo.pagamentos != null) return prox.resumo.pagamentos;
      const noCartao = -this.transactions().filter((t) => t.card === card.name && this.faturaDe(t, card) === mes && this.isFaturaPayment(t)).reduce((s, t) => s + t.amount, 0);
      return U.round2(Math.max(noCartao, this._pagoPelaConta(card, inv, prox)));
    },
    // Pix/boleto para a Porto que saiu das contas (no extrato: "PORTOSEG"), do fechamento da fatura
    // até o fechamento seguinte: vale quando ainda não chegaram os prints com o pagamento.
    _pagoPelaConta(card, inv, prox) {
      if (!/porto/i.test(card.name)) return 0;
      const fech = (i) => i.closeDate || i.month + "-" + pad2(card.closeDay || 21);
      const de = fech(inv), ate = fech(prox || { month: U.addMonths(inv.month, 1) });
      return this.transactions().filter((t) => /\b(Conta|Poupança)$/.test(t.card || "") && t.amount > 0 && this.isFaturaPayment(t) &&
        /portoseg/i.test(t.title || "") && (t.date || "") >= de && (t.date || "") < ate).reduce((s, t) => s + t.amount, 0);
    },
    // O que falta pagar de uma fatura: a aberta (e a prevista) pelo valor que o banco mostra; a fechada, menos o
    // que já foi pago depois do fechamento. Paga antes do vencimento, ela não sai
    // de novo da sobra e as parcelas dela deixam de ser dívida.
    faltaPagarFatura(card, inv) {
      if (!inv) return 0;
      if (inv.estimated || inv.forecast) return U.round2(Math.max(0, inv.amount));
      return U.round2(Math.max(0, inv.amount - this.pagoNoCicloSeguinte(card, inv)));
    },
    // A fatura do mês de referência já fechou e foi paga: as parcelas dela não são mais dívida
    faturaDoMesPaga(card) {
      const inv = card && (card.invoices || []).find((i) => i.month === this.ref());
      return Boolean(inv && !inv.estimated && !inv.forecast && this.faltaPagarFatura(card, inv) <= 0.01);
    },
    // Quanto falta pagar das faturas do mês (Início, Cartões, Assistente)
    cardsTotalInvoice() {
      return U.round2(this.cards().reduce((s, c) => s + this.faltaPagarFatura(c, this.cardLatestFor(c)), 0));
    },
    cardLatest() {
      return { month: this.ref(), amount: this.cardsTotalInvoice() };
    },
    // Quanto foi COMPRADO na fatura, mesmo que parte já tenha sido paga antes do vencimento: pagar adiantado não
    // diminui o gasto. Com a composição (Nubank pela Pluggy, Porto pelo PDF): o campo compras. Sem ela: fatura +
    // antecipado. Fatura aberta: no mínimo a soma das compras ligadas a ela (a Porto pelos prints não tem
    // composição). Não usar fatura + antecipado quando há compras: numa fatura FECHADA do Nubank a
    // Pluggy pode contar os pagamentos do mês anterior duas vezes.
    comprasDaFatura(card, inv) {
      const txs = this.transactions();
      if (this._comprasCache.txs !== txs || this._comprasCache.len !== txs.length) this._comprasCache = { txs, len: txs.length, m: new Map() };
      const chave = [card.name, inv.month, inv.amount, inv.antecipado, inv.compras, inv.estimated].join("|");
      if (!this._comprasCache.m.has(chave)) {
        let v = typeof inv.compras === "number" ? inv.compras : inv.amount + (inv.antecipado > 0 ? inv.antecipado : 0);
        if (inv.estimated) {
          // menos o que a loja devolveu nesta fatura (estorno, desconto de antecipação); o pagamento da Porto vem
          // só como "Pagamento": crédito com esse título não é devolução,
          // com ou sem a categoria
          const ligadas = txs.filter((t) => t.card === card.name && t.fatura === inv.month && !this.isFaturaPayment(t) && !(t.amount < 0 && /^\s*pagamento\b/i.test(t.title || ""))).reduce((s, t) => s + (Number(t.amount) || 0), 0);
          v = Math.max(v, ligadas);
        }
        this._comprasCache.m.set(chave, U.round2(v));
      }
      return this._comprasCache.m.get(chave);
    },
    _comprasCache: {},
    // cache das projeções: as previsões chamam isto centenas de vezes com o mesmo extrato
    _projCache: {},
    _memo(chave, fn) {
      const txs = this.transactions(), inst = S().installments || [];
      const c = this._projCache;
      if (c.txs !== txs || c.len !== txs.length || c.inst !== inst || c.ilen !== inst.length) this._projCache = { txs, len: txs.length, inst, ilen: inst.length, m: new Map() };
      const m = this._projCache.m;
      if (!m.has(chave)) m.set(chave, fn());
      return m.get(chave);
    },
    // Ritmo das compras à vista num cartão: as dos últimos 30 dias (pela data da compra), até o último
    // lançamento do cartão (os prints da Porto chegam atrasados). null = cartão sem lançamentos.
    ritmoAvista(card) {
      return this._memo("ritmo|" + card.name + "|" + this._atipicosSig(), () => {
        const tx = this.transactions().filter((t) => t.card === card.name && t.date);
        if (!tx.length) return null;
        const ate = tx.reduce((m, t) => { const d = this.dataDoBanco(t); return d > m ? d : m; }, "");
        const de = somaDias(ate, -30);
        // só consumo: a cobrança de um Pix no crédito fica de fora (o Pix já entra na previsão pela conta)
        return U.round2(tx.filter((t) => t.date > de && t.date <= ate && !t.parcela && this.isConsumo(t) && !this.ehAtipico(t)).reduce((s, t) => s + this.consumptionAmount(t), 0));
      });
    },
    // Fatura aberta projetada até o fechamento, pelos lançamentos ligados a ela: o que já entrou, as parcelas do
    // mês que ainda vão entrar e as compras à vista dos dias que faltam. O ritmo desses dias mistura o do ciclo
    // (pesa mais conforme ele avança) com o dos últimos 30 dias: no começo do ciclo, só o que
    // já entrou não diz quanto o mês vai custar. null = fatura fechada ou sem lançamentos ligados (vale o total do
    // banco).
    projecaoDaFatura(card, inv, hoje) {
      if (!inv || !inv.estimated) return null;
      hoje = hoje || hojeISO();
      const fech = inv.closeDate || inv.month + "-" + pad2(card.closeDay || 21);
      const ant = (card.invoices || []).find((i) => i.month === U.addMonths(inv.month, -1));
      const fechAnt = (ant && ant.closeDate) || U.addMonths(inv.month, -1) + "-" + fech.slice(8, 10);
      return this._memo(["fatura", card.name, inv.month, inv.amount, fech, fechAnt, hoje, this._atipicosSig()].join("|"), () => {
        const lig = this.transactions().filter((t) => t.card === card.name && this.faturaDe(t, card) === inv.month);
        if (!lig.length) return null;
        // ritmo à vista: só consumo (a cobrança de um Pix no crédito fica de fora, o Pix entra pela conta);
        // parcelas já lançadas: tudo o que está na fatura (inclui as do Pix no crédito, que estão nos planos)
        // ritmo do mês: compra atípica não se repete (ela continua no que já foi lançado na fatura)
        const avista = lig.filter((t) => !t.parcela && this.isConsumo(t) && !this.ehAtipico(t)).reduce((s, t) => s + this.consumptionAmount(t), 0);
        // Pelo valor cobrado: parcela devolvida depois (estorno, Pix) já entrou na fatura
        const parcelas = lig.filter((t) => t.parcela && this.naFatura(t)).reduce((s, t) => s + t.amount, 0);
        // menos de 1 real é arredondamento: a última parcela costuma vir com centavos a menos que o plano, e eles
        // ficavam como "parcela que ainda entra" para sempre
        const faltamBruto = this.installmentsForMonth(inv.month, card.name).total - parcelas;
        const parcelasFaltam = faltamBruto >= 1 ? U.round2(faltamBruto) : 0;
        // até quando há dados: o Open Finance atualiza todo dia; prints e PDF, até o último lançamento
        const ultimo = lig.reduce((m, t) => { const d = this.dataDoBanco(t) || ""; return d > m ? d : m; }, "");
        const ate = lig.some((t) => t.source === "pluggy") || !ultimo || ultimo > hoje ? hoje : ultimo;
        const ciclo = Math.max(1, diasEntre(fechAnt, fech));
        const decorridos = U.clamp(diasEntre(fechAnt, ate), 0, ciclo);
        const faltam = Math.max(0, diasEntre(ate, fech));
        const peso = decorridos / ciclo;
        const porDia = Math.max(0, peso * (avista / Math.max(1, decorridos)) + (1 - peso) * ((this.ritmoAvista(card) || 0) / 30));
        const avistaFalta = U.round2(porDia * faltam);
        const lancado = this.comprasDaFatura(card, inv);
        return { lancado, parcelasFaltam, avistaFalta, total: U.round2(lancado + parcelasFaltam + avistaFalta), avistaCiclo: U.round2(avista + avistaFalta) };
      });
    },
    // Gasto do mês nos cartões: sobra, nota de saúde e dependência do cartão. Fatura aberta: projetada
    // até o fechamento (projecaoDaFatura). "Quanto falta pagar" continua sendo cardsTotalInvoice.
    cardsMonthSpend(hoje) {
      return U.round2(this.cards().reduce((s, c) => {
        const inv = this.cardLatestFor(c);
        const p = this.projecaoDaFatura(c, inv, hoje);
        return s + (p ? p.total : this.comprasDaFatura(c, inv));
      }, 0));
    },
    // série consolidada (soma por mês entre cartões) ou de um cartão
    cardInvoices(cardName) {
      if (cardName) return this._invSorted(this.cardByName(cardName) || { invoices: [] });
      const map = {};
      this.cards().forEach((c) => (c.invoices || []).forEach((inv) => (map[inv.month] = (map[inv.month] || 0) + inv.amount)));
      return Object.entries(map)
        .map(([month, amount]) => ({ month, amount: U.round2(amount) }))
        .sort((a, b) => U.monthIndex(a.month) - U.monthIndex(b.month));
    },
    cardInvoiceFor(ym, cardName) {
      const inv = this.cardInvoices(cardName).find((i) => i.month === ym);
      return inv ? inv.amount : null;
    },
    cardAverage(cardName) {
      const inv = this.cardInvoices(cardName);
      return inv.length ? U.round2(inv.reduce((s, i) => s + i.amount, 0) / inv.length) : 0;
    },
    _forecast(series) {
      if (series.length < 2) return series.length ? series[0].amount : 0;
      const x = series.map((i) => U.monthIndex(i.month));
      const y = series.map((i) => i.amount);
      const n = x.length;
      const mx = x.reduce((a, b) => a + b, 0) / n;
      const my = y.reduce((a, b) => a + b, 0) / n;
      let num = 0, den = 0;
      for (let i = 0; i < n; i++) {
        num += (x[i] - mx) * (y[i] - my);
        den += (x[i] - mx) ** 2;
      }
      const slope = den === 0 ? 0 : num / den;
      const pred = my - slope * mx + slope * (x[n - 1] + 1);
      const avg = y.reduce((a, b) => a + b, 0) / n;
      return U.round2(Math.max(0, pred * 0.6 + avg * 0.4));
    },
    cardForecastNext(cardName) {
      return this._forecast(this.cardInvoices(cardName));
    },
    // previsão da fatura p/ os próximos N meses (projeção iterativa pela tendência)
    cardForecastSeries(months, cardName) {
      let series = this.cardInvoices(cardName).slice();
      const out = [];
      for (let k = 0; k < (months || 1); k++) {
        const next = this._forecast(series);
        out.push(next);
        const lastMonth = series.length ? series[series.length - 1].month : this.ref();
        series = series.concat([{ month: U.addMonths(lastMonth, 1), amount: next }]);
      }
      return out;
    },
    cardTrend(cardName) {
      const inv = this.cardInvoices(cardName);
      if (inv.length < 2) return { dir: "estável", pct: 0 };
      const last = inv[inv.length - 1].amount;
      const prev = inv[inv.length - 2].amount;
      const pct = prev === 0 ? 0 : ((last - prev) / prev) * 100;
      return { dir: pct > 3 ? "alta" : pct < -3 ? "queda" : "estável", pct: U.round2(pct) };
    },
    // Gasto no cartão fora das parcelas, repetido nos meses seguintes (cashFlow). Com lançamentos: o à vista
    // projetado da fatura aberta (projecaoDaFatura) ou, com a do mês já fechada, o dos últimos 30 dias. Sem
    // lançamentos: as COMPRAS da fatura do mês menos as parcelas. Por cartão: parcelas de um não descontam o
    // outro.
    baselineCardSpendTotal(hoje) {
      const ref = this.ref();
      return U.round2(this.cards().reduce((s, c) => {
        const inv = this.cardLatestFor(c);
        const p = this.projecaoDaFatura(c, inv, hoje);
        if (p) return s + p.avistaCiclo;
        const ritmo = this.ritmoAvista(c);
        if (ritmo != null) return s + ritmo;
        return s + Math.max(0, this.comprasDaFatura(c, inv) - this.installmentsForMonth(ref, c.name).total);
      }, 0));
    },
    cardDependency() {
      const inc = this.incomeDisposable();
      const dep = inc ? this.cardsMonthSpend() / inc : 0;
      return { ratio: dep, pct: U.round2(dep * 100), label: dep >= 0.4 ? "Alta" : dep >= 0.2 ? "Moderada" : "Baixa" };
    },

    /* ---------- Investimentos / patrimônio ---------- */
    investments() {
      return S().investments || [];
    },
    investmentsTotal() {
      return U.round2(this.investments().reduce((s, i) => s + i.amount, 0));
    },
    netWorth() {
      return U.round2(this.investmentsTotal() + S().goals.emergency.current);
    },
    // patrimônio por classe (inclui a reserva de emergência como classe)
    netWorthByClass() {
      const map = {};
      this.investments().forEach((i) => (map[i.class] = (map[i.class] || 0) + i.amount));
      if (S().goals.emergency.current > 0) map["Reserva"] = (map["Reserva"] || 0) + S().goals.emergency.current;
      return Object.entries(map)
        .map(([cls, amount]) => ({ class: cls, amount: U.round2(amount) }))
        .sort((a, b) => b.amount - a.amount);
    },

    /* ---------- Fluxo de caixa do mês (núcleo, com earmark) ---------- */
    cashFlow(ym) {
      ym = ym || this.ref();
      const e = this.expenseTotals();
      const isRef = ym === this.ref();
      const cardInvoice = isRef ? this.cardsMonthSpend() : this.baselineCardSpendTotal() + this.installmentsForMonth(ym).total;
      const standaloneDebts = this.debtsForMonth(ym).total;
      const grossOutflow = e.cash + cardInvoice + standaloneDebts;

      const cash = S().incomes.filter((i) => i.kind === "cash");
      const nonEarmark = cash.filter((i) => !i.earmark).reduce((s, i) => s + this.rendaNoMes(i, ym), 0);
      const tags = {};
      cash.filter((i) => i.earmark).forEach((i) => (tags[i.earmark] = (tags[i.earmark] || 0) + this.rendaNoMes(i, ym)));

      const activeDebts = this.debtsForMonth(ym).items;
      const activeInst = this.installmentsForMonth(ym).items;
      let help = 0, surplus = 0;
      Object.keys(tags).forEach((tag) => {
        const matched =
          activeDebts.filter((d) => d.earmark === tag).reduce((s, d) => s + d.monthly, 0) +
          activeInst.filter((i) => i.earmark === tag).reduce((s, i) => s + i.value, 0);
        const income = matched > 0 ? tags[tag] : 0;
        help += Math.min(income, matched);
        surplus += Math.max(0, income - matched);
      });

      const disposable = U.round2(nonEarmark + surplus);
      const outflow = U.round2(grossOutflow - help);
      const savings = U.round2(disposable - outflow);
      return { ym, disposable, outflow, grossOutflow: U.round2(grossOutflow), help: U.round2(help), surplus: U.round2(surplus), cardInvoice: U.round2(cardInvoice), standaloneDebts, savings, rate: disposable ? savings / disposable : 0 };
    },

    monthlyOutflow() {
      return this.cashFlow(this.ref()).outflow;
    },
    monthlySavings() {
      return this.cashFlow(this.ref()).savings;
    },
    savingsRate() {
      return this.cashFlow(this.ref()).rate;
    },
    annualSavings() {
      let s = 0;
      for (let t = 0; t < 12; t++) s += this.cashFlow(U.addMonths(this.ref(), t)).savings;
      return U.round2(s);
    },
    committedRatio() {
      const cf = this.cashFlow(this.ref());
      const recorrentes = this.recurringCharges("tudo").reduce((s, r) => s + r.valor, 0);
      const committed = recorrentes + this.installmentsForMonth(this.ref()).total + cf.standaloneDebts - cf.help;
      return cf.disposable ? Math.max(0, committed) / cf.disposable : 0;
    },

    /* ---------- Gastos por categoria (reconcilia com a saída líquida) ---------- */
    categoryBreakdown() {
      const cats = {};
      const add = (c, v) => {
        if (!v || v < 0.005) return;
        cats[c] = (cats[c] || 0) + v;
      };
      add("Gastos pela conta (previsto)", this.accountSpend());

      // Parte dos cartões que sai do bolso do usuário (exclui parcelas carimbadas cobertas por terceiros)
      const earmarkedInstCovered = this.installmentsForMonth(this.ref()).items.filter((i) => i.earmark).reduce((s, i) => s + i.value, 0);
      const effectiveCard = this.cardsMonthSpend() - earmarkedInstCovered;
      const cardItems = {};
      const addC = (c, v) => {
        if (!v || v < 0.005) return;
        cardItems[c] = (cardItems[c] || 0) + v;
      };
      this.installmentsForMonth(this.ref()).items.filter((i) => !i.earmark).forEach((i) => addC("Parcelas (" + i.category + ")", i.value));
      let sumCard = Object.values(cardItems).reduce((s, v) => s + v, 0);
      if (sumCard > effectiveCard && sumCard > 0) {
        const f = effectiveCard / sumCard;
        Object.keys(cardItems).forEach((c) => (cardItems[c] *= f));
        sumCard = effectiveCard;
      }
      Object.keys(cardItems).forEach((c) => add(c, cardItems[c]));
      const rest = U.round2(effectiveCard - sumCard);
      if (rest > 0.01) add("Cartão (outros)", rest);

      // financiamento: a parte que sai do bolso (déficit do aporte)
      const cf = this.cashFlow(this.ref());
      const finShort = Math.max(0, cf.standaloneDebts - this.incomes_tagTotal("aporte-financiamento"));
      if (finShort > 0.01) add("Financiamento (sua parte)", finShort);

      return Object.entries(cats)
        .map(([category, amount]) => ({ category, amount: U.round2(amount) }))
        .sort((a, b) => b.amount - a.amount);
    },
    incomes_tagTotal(tag) {
      return S().incomes.filter((i) => i.kind === "cash" && i.earmark === tag).reduce((s, i) => s + i.amount, 0);
    },

    /* ---------- Reserva de emergência ---------- */
    emergencyMonthsCovered() {
      const out = this.monthlyOutflow();
      return out ? S().goals.emergency.current / out : 0;
    },

    /* ---------- Score de saúde financeira ---------- */
    // Uma nota só: a de 4 pilares (financialScore). healthScore a repassa no formato antigo (parts), usado em
    // Relatórios, na exportação e nos assistentes.
    healthScore() {
      const f = this.financialScore();
      return { score: f.score, label: f.label, parts: f.pillars.map((p) => ({ key: p.key, w: p.weight, s: p.s, info: p.info })) };
    },
    // 4 pilares: Reserva 30, Endividamento 30, Poupança 20, Liquidez/Diversificação 20
    financialScore() {
      const cl = U.clamp;
      const months = this.emergencyMonthsCovered();
      // poupança inclui o que vai direto para previdência/investimento, sem passar pela conta (aportesMensais)
      const cfRef = this.cashFlow(this.ref()), ap = this.aportesMensais();
      const rate = cfRef.disposable + ap > 0 ? (cfRef.savings + ap) / (cfRef.disposable + ap) : 0;
      const committed = this.committedRatio();
      const classes = new Set(this.investments().filter((i) => i.amount > 0).map((i) => i.class)).size; // conta classes, não itens
      const pillars = [
        { key: "Reserva de emergência", weight: 0.30, s: cl(months / 6, 0, 1), info: months.toFixed(1) + " / 6 meses" },
        { key: "Endividamento", weight: 0.30, s: cl((0.6 - committed) / 0.6, 0, 1), info: Math.round(committed * 100) + "% da renda comprometida" },
        { key: "Capacidade de poupança", weight: 0.20, s: cl(rate / 0.15, 0, 1), info: (rate * 100).toFixed(1) + "% poupado" },
        { key: "Liquidez / Diversificação", weight: 0.20, s: cl(0.5 * cl(classes / 4, 0, 1) + 0.5 * cl(months / 3, 0, 1), 0, 1), info: classes + " classe(s) de ativo" },
      ];
      pillars.forEach((p) => (p.score = Math.round(p.s * 100)));
      const score = Math.round(100 * pillars.reduce((a, p) => a + p.weight * p.s, 0));
      const label = score >= 75 ? "Excelente" : score >= 55 ? "Bom" : score >= 35 ? "Atenção" : "Crítico";
      return { score, label, pillars };
    },

    /* ---------- Projeção de patrimônio ---------- */
    monthlyRate(annual) {
      return Math.pow(1 + annual, 1 / 12) - 1;
    },
    /* ---------- Quanto deve sobrar nas contas no fim do mês ----------
     * "Sobra prevista" = dinheiro nas contas no último dia do mês: saldo de hoje + o que ainda entra
     * − o que ainda sai até lá. As projeções partem do saldo de hoje e, no mês atual, somam só o que ainda falta. */
    // Dinheiro nas contas: classe "Conta" (saldos de conta corrente pelo Open Finance, inclusive cheque
    // especial negativo). Capitalização, renda fixa e reserva ficam de fora: não é dinheiro do dia a dia.
    saldoContas() {
      return U.round2(this.investments().filter((i) => i.class === "Conta").reduce((s, i) => s + i.amount, 0));
    },
    // Aportes que vão direto para um bem, sem passar pela conta: o patrimônio cresce com eles todo mês, mas o
    // dinheiro das contas não muda (o salário líquido já vem com o desconto). O do mês atual já está no valor
    // lançado; contam do próximo mês em diante. A contrapartida da empresa não entra: costuma
    // depender de tempo de plano.
    aportesMensais(semPrevidencia) {
      return U.round2(this.investments().filter((i) => !semPrevidencia || i.class !== "Previdência").reduce((s, i) => s + (i.aporteMensal > 0 ? i.aporteMensal : 0), 0));
    },
    // Previdência (PGBL): fica no patrimônio, mas não serve para a entrada do imóvel
    previdenciaTotal() {
      return U.round2(this.investments().filter((i) => i.class === "Previdência").reduce((s, i) => s + i.amount, 0));
    },
    // Vencimento de uma fatura (mesma regra da tela Cartões, que usa esta): dueDate do banco; sem ela,
    // o dia de vencimento do cartão no mês da fatura, ou no seguinte se vence antes de fechar.
    vencimentoFatura(card, inv) {
      if (inv.dueDate) return inv.dueDate;
      const venc = card.dueDay || 10;
      const fech = card.closeDay || 3;
      return U.addMonths(inv.month, venc >= fech ? 0 : 1) + "-" + pad2(venc);
    },
    // O que ainda acontece no mês de referência, de amanhã até o fim dele. hoje = "AAAA-MM-DD" (testes).
    restanteDoMes(hoje) {
      hoje = hoje || hojeISO();
      const ref = this.ref();
      const diaHoje = hoje.slice(0, 7) === ref ? Number(hoje.slice(8, 10)) : hoje.slice(0, 7) < ref ? 0 : 99;
      const [y, m] = ref.split("-").map(Number);
      const diasMes = new Date(y, m, 0).getDate();
      const entra = [], sai = [];
      const debts = this.debtsForMonth(ref).items;
      const tags = new Set(debts.concat(this.installmentsForMonth(ref).items).map((x) => x.earmark).filter(Boolean));
      // rendas que ainda vão cair (aporte carimbado só se a dívida dele está ativa, como no cashFlow)
      (S().incomes || []).filter((i) => i.kind === "cash" && (!i.earmark || tags.has(i.earmark)) && (i.day || 1) > diaHoje)
        .forEach((i) => entra.push({ label: i.name, dia: i.day || 1, valor: this.rendaNoMes(i, ref) }));
      if (diaHoje < 99) {
        const recebidas = new Set(((this.seasonal().plr || {}).recebidas || []).map((r) => r.mes));
        this.seasonalForMonth(ref).items.filter((it) => !(it.type === "plr" && recebidas.has(ref)))
          .forEach((it) => entra.push({ label: it.label + " (previsto)", dia: null, valor: it.amount }));
        this.scenarioMonthlyItems(ref).forEach((it) => entra.push({ label: it.label, dia: null, valor: it.amount }));
      }
      // dívidas que vencem depois de hoje (o aporte que cobre já entrou na conta ou está acima)
      debts.filter((d) => (d.dueDay || 18) > diaHoje && !this.debtPaymentInMonth(d, ref, hoje))
        .forEach((d) => sai.push({ label: d.name, dia: d.dueDay || 18, valor: d.monthly }));
      // faturas que vencem neste mês depois de hoje: o que falta pagar + compras até o fechamento
      this.cards().forEach((c) => {
        const inv = this.cardLatestFor(c);
        const venc = this.vencimentoFatura(c, inv);
        const diaVenc = Number(venc.slice(8, 10));
        if (venc.slice(0, 7) !== ref || diaVenc <= diaHoje) return;
        // fechada e paga antes do vencimento: o pagamento já saiu do saldo das contas
        const falta = this.faltaPagarFatura(c, inv);
        if (falta > 0) sai.push({ label: "Fatura " + c.name + (inv.estimated || falta < inv.amount ? " (o que falta pagar)" : ""), dia: diaVenc, valor: falta });
        const fech = inv.closeDate || inv.month + "-" + pad2(c.closeDay || 21);
        const diaFech = Number(fech.slice(8, 10));
        if (inv.estimated && fech.slice(0, 7) === ref && diaFech > diaHoje && diaHoje >= 1) {
          const p = this.projecaoDaFatura(c, inv, hoje);
          if (p) {
            // parcelas do mês que o banco ainda não lançou (o Nubank lança algumas dias depois)
            if (p.parcelasFaltam > 0) sai.push({ label: "Parcelas que ainda entram na fatura " + c.name, dia: diaVenc, valor: p.parcelasFaltam });
            if (p.avistaFalta > 0) sai.push({ label: "Compras no " + c.name + " até o fechamento (estimativa)", dia: diaVenc, valor: p.avistaFalta });
          } else {
            // sem lançamentos ligados: no ritmo das compras à vista do ciclo (desde o fechamento anterior)
            const decorridos = Math.max(1, Math.round((new Date(hoje + "T12:00:00") - new Date(U.addMonths(ref, -1) + "-" + pad2(diaFech) + "T12:00:00")) / 864e5));
            const avista = Math.max(0, this.comprasDaFatura(c, inv) - this.installmentsForMonth(ref, c.name).total);
            const resto = U.round2((avista / decorridos) * (diaFech - diaHoje));
            if (resto > 0) sai.push({ label: "Compras no " + c.name + " até o fechamento (estimativa)", dia: diaVenc, valor: resto });
          }
        }
      });
      // Pagamento de cartão lançado pelos prints da Porto: o app já sabe dele, mas o saldo do banco só mostra a
      // saída quando o Open Finance atualiza (no dia seguinte). Sem uma saída igual nas contas, ele ainda não saiu
      // do "nas contas hoje" e entra aqui.
      if (diaHoje >= 1 && diaHoje < 99) {
        const desde = new Date(hoje + "T12:00:00"); desde.setDate(desde.getDate() - 5);
        const limite = desde.getFullYear() + "-" + pad2(desde.getMonth() + 1) + "-" + pad2(desde.getDate());
        const saidasConta = this.transactions().filter((t) => /\b(Conta|Poupança)$/.test(t.card || "") && t.amount > 0);
        // Só pagamento: desconto de antecipação e estorno também são crédito nos prints
        const ehPagamento = (t) => this.isFaturaPayment(t) || /^\s*pagamento\b/i.test(t.title || "");
        this.transactions().filter((t) => t.source === "porto-print" && t.amount < 0 && ehPagamento(t) && t.date && t.date >= limite && t.date <= hoje).forEach((p) => {
          const antes = new Date(p.date + "T12:00:00"); antes.setDate(antes.getDate() - 1);
          const de = antes.getFullYear() + "-" + pad2(antes.getMonth() + 1) + "-" + pad2(antes.getDate());
          if (!saidasConta.some((t) => Math.abs(t.amount + p.amount) < 0.01 && (t.date || "") >= de))
            sai.push({ label: "Pagamento " + p.card + " em " + p.date.slice(8, 10) + "/" + p.date.slice(5, 7) + " (feito, ainda não aparece no saldo do banco)", dia: null, valor: U.round2(-p.amount) });
        });
      }
      // Pix e débito: o previsto do mês, proporcional aos dias que faltam
      const conta = U.round2((this.accountSpend() * Math.max(0, diasMes - Math.min(diaHoje, diasMes))) / diasMes);
      if (conta > 0) sai.push({ label: "Pix e débito até o fim do mês (previsto)", dia: null, valor: conta });
      const totalEntra = U.round2(entra.reduce((s, x) => s + x.valor, 0));
      const totalSai = U.round2(sai.reduce((s, x) => s + x.valor, 0));
      return { ref, diaHoje, entra, sai, totalEntra, totalSai, saldo: U.round2(totalEntra - totalSai) };
    },
    sobraFimDoMes(hoje) {
      const r = this.restanteDoMes(hoje);
      const contas = this.saldoContas();
      return Object.assign(r, { contas, fim: U.round2(contas + r.saldo) });
    },
    projectNetWorth(months, opts) {
      opts = opts || {};
      const extra = opts.extraSavings || 0;
      const annual = opts.annualReturn != null ? opts.annualReturn : S().settings.assumedAnnualReturn;
      const r = this.monthlyRate(annual);
      // semPrevidencia: só o que dá para usar (entrada do imóvel): sem o PGBL e os aportes dele
      let nw = opts.startNW != null ? opts.startNW : this.netWorth() - (opts.semPrevidencia ? this.previdenciaTotal() : 0);
      const restante = opts.startNW == null && months > 0 ? this.restanteDoMes().saldo : null; // mês atual: de hoje em diante
      const aportes = this.aportesMensais(opts.semPrevidencia);
      const series = [{ month: U.addMonths(this.ref(), -1), nw: U.round2(nw), savings: 0, invoice: 0 }];
      for (let t = 0; t < months; t++) {
        const ym = U.addMonths(this.ref(), t);
        const cf = this.cashFlow(ym);
        // sobra do mês + PLR/13º/FGTS que caem nele (dinheiro carimbado p/ meta continua no patrimônio)
        const savings = cf.savings + this.seasonalForMonth(ym).total + this.scenarioMonthlyExtra(ym) + extra;
        nw = nw * (1 + r) + (t === 0 && restante != null ? restante + extra : savings) + (t > 0 ? aportes : 0);
        series.push({ month: ym, nw: U.round2(nw), savings: U.round2(savings), invoice: cf.cardInvoice });
      }
      return series;
    },
    /* ---------- Patrimônio futuro projetado ---------- */
    // patrimônio LÍQUIDO = ativos (juros compostos + aportes + sazonais) − saldo das dívidas
    projectWealth(months) {
      const r = this.monthlyRate(S().settings.assumedAnnualReturn);
      let assets = this.netWorth();
      const restante = months > 0 ? this.restanteDoMes().saldo : 0; // mês atual: de hoje em diante
      const aportes = this.aportesMensais();
      const debtAt = {};
      this.debtTimeline(months + 2).forEach((m) => (debtAt[m.month] = m.balance));
      const out = [];
      for (let t = 0; t < months; t++) {
        const ym = U.addMonths(this.ref(), t);
        const cf = this.cashFlow(ym);
        const seasonal = this.seasonalForMonth(ym).total;
        assets = assets * (1 + r) + (t === 0 ? restante : cf.savings + seasonal + this.scenarioMonthlyExtra(ym) + aportes);
        const debt = debtAt[ym] != null ? debtAt[ym] : 0;
        out.push({ month: ym, assets: U.round2(assets), debt: U.round2(debt), net: U.round2(assets - debt) });
      }
      return out;
    },
    wealthCrossover(series) {
      for (let i = 0; i < series.length; i++) if (series[i].net >= 0) return series[i].month;
      return null;
    },
    wealthAtAge(age) {
      const m = Math.max(1, this.monthsUntilAge(age));
      const series = this.projectWealth(m);
      const last = series[series.length - 1];
      return last ? last.net : this.netWorth();
    },

    monthsToReach(target, opts) {
      const series = this.projectNetWorth(720, opts);
      for (let i = 1; i < series.length; i++) {
        if (series[i].nw >= target) return { months: i, month: series[i].month, reached: true };
      }
      return { months: null, month: null, reached: false };
    },

    /* ---------- Fluxo de caixa futuro (saldo previsto) ---------- */
    // balance = patrimônio projetado; contas = dinheiro nas contas no fim de cada mês (sem capitalização/renda fixa).
    // No mês atual os dois partem do saldo de hoje e somam só o que ainda falta acontecer (restanteDoMes).
    futureCashFlow(months) {
      const out = [];
      const fim = this.sobraFimDoMes();
      const aportes = this.aportesMensais(); // patrimônio cresce, contas não (ver aportesMensais)
      let balance = this.netWorth();
      let contas = fim.contas;
      for (let t = 0; t < months; t++) {
        const ym = U.addMonths(this.ref(), t);
        const cf = this.cashFlow(ym);
        const seasonal = this.seasonalForMonth(ym);
        const earmarked = this.earmarkedSeasonalForMonth(ym); // carimbado p/ metas → não é dinheiro livre
        const scenarioItems = this.scenarioMonthlyItems(ym);
        const scenarioExtra = U.round2(scenarioItems.reduce((s, it) => s + it.amount, 0));
        const savings = U.round2(cf.savings + seasonal.total + scenarioExtra);
        const free = U.round2(savings - earmarked);
        const delta = t === 0 ? fim.saldo : savings;
        balance = U.round2(balance + delta + (t > 0 ? aportes : 0));
        contas = U.round2(contas + delta);
        out.push({ month: ym, disposable: cf.disposable, outflow: cf.outflow, seasonal: seasonal.total, seasonalItems: seasonal.items, scenarioExtra, scenarioItems, earmarked, savings, free, balance, contas });
      }
      return out;
    },

    // linha do tempo unificada de eventos financeiros
    financialTimeline(months) {
      const out = [];
      const payoff = this.debtPayoffSchedule ? this.debtPayoffSchedule() : null;
      for (let t = 0; t < (months || 18); t++) {
        const ym = U.addMonths(this.ref(), t);
        const ev = [];
        // recebimentos sazonais
        this.seasonalForMonth(ym).items.forEach((it) => ev.push({ kind: "in", icon: it.type === "fgts" ? "🏦" : it.type === "plr" ? "🎯" : "🎁", label: "Recebe " + it.label, amount: it.amount }));
        this.scenarioMonthlyItems(ym).filter((it) => it.type === "bonus").forEach((it) => ev.push({ kind: "in", icon: "🎯", label: it.label, amount: it.amount }));
        // quitações de dívidas/parcelas neste mês
        (this.payoffsInMonth ? this.payoffsInMonth(ym) : []).forEach((p) => ev.push({ kind: "done", icon: "✅", label: "Quita " + p.name, amount: 0 }));
        if (ev.length) out.push({ month: ym, events: ev });
      }
      return out;
    },
    // dívidas/parcelas que QUITAM (último pagamento) num mês
    payoffsInMonth(ym) {
      const out = [];
      (S().installments || []).forEach((i) => { try { if (this.installmentEnd(i) === ym) out.push({ name: App.Nomes ? App.Nomes.doPlano(i) : i.name }); } catch (e) {} });
      ((S().debts) || []).forEach((d) => { if (d.firstMonth && d.total && this.debtEnd(d) === ym) out.push({ name: d.name }); });
      return out;
    },

    /* ---------- Independência financeira (FIRE) ---------- */
    fire() {
      const g = S().goals.fire || { target: 1000000, safeWithdrawal: 0.04 };
      const nw = this.netWorth();
      const annualExpenses = this.monthlyOutflow() * 12;
      const ruleTarget = g.safeWithdrawal ? annualExpenses / g.safeWithdrawal : 0; // 25x gastos
      const reach = this.monthsToReach(g.target);
      const reachRule = ruleTarget ? this.monthsToReach(ruleTarget) : { reached: false };
      const passiveMonthly = U.round2((nw * (g.safeWithdrawal || 0.04)) / 12);
      return {
        target: g.target,
        ruleTarget: U.round2(ruleTarget),
        safeWithdrawal: g.safeWithdrawal,
        netWorth: nw,
        progress: g.target ? nw / g.target : 0,
        passiveMonthly,
        coversExpenses: passiveMonthly >= this.monthlyOutflow(),
        reach,
        reachRule,
      };
    },

    /* ---------- Cronograma de quitação de dívidas ---------- */
    debtPayoffSchedule() {
      const ref = this.ref();
      const items = [];
      this.debts().forEach((d) => {
        const rem = this.debtRemaining(d, ref);
        items.push({ id: d.id, name: d.name, group: "Financiamentos e dívidas", kind: d.kind, institution: d.institution, paidBy: d.paidBy || "Você", earmark: d.earmark, monthly: d.monthly, total: d.total, current: this.debtPaid(d), remaining: rem, remainingValue: U.round2(rem * d.monthly), end: this.debtEnd(d), done: rem === 0, debt: d });
      });
      // parcela do mês numa fatura que já fechou e foi paga não é mais dívida
      const faturaPaga = new Set(this.cards().filter((c) => this.faturaDoMesPaga(c)).map((c) => c.name));
      S().installments.forEach((i) => {
        const n = this.installmentNumber(i, ref);
        const rem = this.installmentRemaining(i, ref) - (faturaPaga.has(i.card) && this.installmentActive(i, ref) ? 1 : 0);
        const paidBy = i.earmark ? "Família" : "Você";
        items.push({ id: i.id, name: App.Nomes ? App.Nomes.doPlano(i) : i.name, group: "Parcelas do cartão", kind: "parcela", institution: i.card || "Nubank", paidBy: paidBy, earmark: i.earmark, monthly: i.value, total: i.total, current: U.clamp(n, 0, i.total), remaining: rem, remainingValue: U.round2(rem * i.value), end: this.installmentEnd(i), done: rem <= 0 });
      });
      const active = items.filter((x) => !x.done).sort((a, b) => U.monthIndex(a.end) - U.monthIndex(b.end));
      const freeMonth = active.length ? active[active.length - 1].end : null;
      return { items: active, all: items, freeMonth, totalRemaining: U.round2(active.reduce((s, x) => s + x.remainingValue, 0)) };
    },
    // Quanto das dívidas sai do bolso do usuário: dívidas e parcelas pagas por ele, inteiras; nas cobertas por
    // aporte carimbado, só a diferença quando a parcela é maior que o aporte.
    debtOutOfPocket() {
      return U.round2(this.debtPayoffSchedule().items.reduce((s, x) => {
        if (x.earmark) return s + Math.max(0, x.monthly - this.incomes_tagTotal(x.earmark)) * x.remaining;
        return s + (x.paidBy === "Você" ? x.remainingValue : 0);
      }, 0));
    },
    debtTimeline(months) {
      const out = [];
      const parcelas = S().installments.map((i) => ({ firstMonth: i.firstMonth, total: i.total, monthly: i.value, card: i.card }));
      const faturaPaga = new Set(this.cards().filter((c) => this.faturaDoMesPaga(c)).map((c) => c.name));
      for (let t = 0; t < months; t++) {
        const ym = U.addMonths(this.ref(), t);
        // dívidas contam inteiras desde já (contrato assinado), menos o que já foi pago
        let bal = this.debts().reduce((s, d) => s + this.debtRemaining(d, ym) * d.monthly, 0);
        parcelas.forEach((d) => {
          const n = U.monthDiff(ym, d.firstMonth) + 1;
          if (n > d.total) return;
          // compra com a 1ª parcela numa fatura futura já é dívida inteira (como no debtPayoffSchedule);
          // a parcela do mês numa fatura já paga, não
          bal += (n < 1 ? d.total : d.total - n + 1 - (t === 0 && faturaPaga.has(d.card) ? 1 : 0)) * d.monthly;
        });
        out.push({ month: ym, balance: U.round2(bal) });
      }
      return out;
    },
    // simulador de antecipação: quitar as últimas N parcelas de um item
    anticipate(itemId, parcelas) {
      const all = this.debtPayoffSchedule().all;
      const it = all.find((x) => x.id === itemId);
      if (!it) return null;
      const n = Math.min(parcelas, it.remaining);
      const valor = U.round2(n * it.monthly); // parcelas sem juros: paga o valor de face
      const novoFim = U.addMonths(it.end, -n);
      return { name: it.name, parcelas: n, valor, fimAntes: it.end, fimDepois: it.remaining - n <= 0 ? "quitado agora" : novoFim, mesesGanhos: n };
    },

    /* ---------- Estatísticas / rankings ---------- */
    statistics() {
      const ref = this.ref();
      const insts = S().installments.filter((i) => this.installmentActive(i, ref));
      const cats = this.categoryBreakdown();
      const fixed = S().fixedExpenses.slice().sort((a, b) => b.amount - a.amount);
      const maiorParcela = insts.slice().sort((a, b) => b.value - a.value)[0];
      const cardRank = this.cards().map((c) => ({ name: c.name, amount: this.cardLatestFor(c).amount })).sort((a, b) => b.amount - a.amount);
      const totalParcelas = this.installmentsForMonth(ref).total;
      const ticketParcela = insts.length ? U.round2(insts.reduce((s, i) => s + i.value, 0) / insts.length) : 0;
      return {
        categoriaMaisCara: cats[0] || null,
        maiorDespesaFixa: fixed[0] || null,
        maiorParcela: maiorParcela || null,
        cartaoMaiorFatura: cardRank[0] || null,
        cardRank,
        totalParcelas,
        ticketParcela,
        parcelasAtivas: insts.length,
        dividaTotal: this.debtPayoffSchedule().totalRemaining,
        topCategorias: cats.slice(0, 6),
      };
    },

    /* ---------- Estatísticas a partir do extrato importado (transações) ---------- */
    transactions() {
      return S().transactions || [];
    },
    /* ---------- Regra de isolamento de fatura + extrato por cartão ---------- */
    isFaturaPayment(t) {
      return (t && t.category === "Pagamento de fatura") || /pagamento\s+d[ae]\s+fatura|pagamento de cart[aã]o|fatura\s+nubank|pagamento recebido/i.test((t && t.title) || "");
    },
    // Gasto de consumo: exclui dinheiro que só muda de lugar (transferências, investimentos, pagamento de fatura)
    // e parcelas de empréstimo (já em Dívidas). Pix ou TED para outra pessoa que ainda está como "Transferências":
    // fica FORA dos gastos até ganhar uma categoria de gasto. Só saídas; "Transferência entre contas" (entre
    // contas da própria pessoa) não entra aqui.
    transferenciaForaDosGastos(t) {
      return Boolean(t) && t.amount > 0 && t.category === "Transferências";
    },
    // Gasto atípico: fica fora de Gastos (total, comparação, médias, categorias, maior gasto) e do "só consumo" do
    // Extrato, mas continua no extrato, no saldo e na previsão. state.atipicos = { [id]: { em } }.
    // assinatura dos atípicos para os caches: marcar ou desmarcar muda a previsão na hora
    _atipicosSig() {
      return Object.keys(S().atipicos || {}).sort().join(",");
    },
    ehAtipico(t) {
      const m = S().atipicos;
      return Boolean(t && t.id && m && m[t.id]);
    },
    contaComoGasto(categoria) {
      return !NAO_CONSUMO.has(categoria);
    },
    isConsumo(t) {
      const quitacao = t && t.id && S().settings && S().settings.lancamentosQuitados && S().settings.lancamentosQuitados[t.id];
      if (quitacao && quitacao.excluirDoConsumo) return false; // quitação manual confirmada: manter no histórico, sem contar no gasto do mês
      // Pix no crédito: o gasto é o Pix que saiu da conta, na categoria dele. A cobrança no cartão só paga o
      // crédito: contá-la também somava o mesmo dinheiro duas vezes. Os juros são um lançamento à parte (Tarifas e
      // juros) e contam. Na fatura, ver naFatura.
      if (t.cobrancaDePix) return false;
      return t.amount > 0 && !this.isFaturaPayment(t) && !NAO_CONSUMO.has(t.category);
    },
    // O que sai pela fatura do cartão, conte ou não como gasto: as compras e a cobrança de um Pix no
    // crédito (cujo gasto é o Pix da conta). Na projeção da fatura, para descontar as parcelas já lançadas.
    naFatura(t) {
      return t.amount > 0 && !this.isFaturaPayment(t) && (this.isConsumo(t) || Boolean(t.cobrancaDePix));
    },
    valorNaFatura(t) {
      return this.isConsumo(t) ? this.consumptionAmount(t) : t.amount;
    },
    consumptionAmount(t) {
      if (!this.isConsumo(t)) return 0;
      return App.Features ? App.Features.netSpend(t) : U.round2(t.amount);
    },
    // Forma do gasto, para Gastos › Visão geral: "avista"; "parcela-nova" = parcela de compra feita a partir de
    // `desde` (o começo do período); "parcela-antiga" = de compra anterior. A data da compra vem em dataCompra
    // (Pluggy e Porto); sem ela, a 1ª parcela é do dia em que foi lançada e as outras contam como antigas.
    formaDoGasto(t, desde) {
      if (!t.parcela) return "avista";
      const k = Number(String(t.parcela).split("/")[0]);
      const compra = t.dataCompra || (k === 1 ? t.date : null);
      return compra && desde && compra >= desde ? "parcela-nova" : "parcela-antiga";
    },
    // Valor total das compras parceladas feitas no período (a partir da 1ª parcela: valor × nº de parcelas)
    totalParceladoNoPeriodo(tx, desde) {
      return U.round2(tx.filter((t) => t.parcela && this.formaDoGasto(t, desde) === "parcela-nova" && Number(String(t.parcela).split("/")[0]) === 1)
        .reduce((s, t) => s + t.amount * Number(String(t.parcela).split("/")[1]), 0));
    },
    // Data da parcela. O banco data a MESMA parcela de dois jeitos: com a fatura aberta, no dia da compra;
    // fechada, no fechamento anterior. A parcela trocava de mês e o "vs. mesmo dia do mês passado" de Gastos
    // pulava. Agora a 2ª parcela em diante fica no dia da compra, dentro do ciclo da fatura em que foi cobrada: o
    // mesmo dia todo mês, sempre na fatura certa. A data do banco fica em dataLancamento. Faturas, valores e
    // previsão não mudam.
    dataDaParcela(t, card) {
      if (!t || !card || parcelaK(t) < 2 || !t.dataCompra || !t.fatura) return null;
      const fech = Number(card.closeDay) || 21;
      const dia = Number(String(t.dataCompra).slice(8, 10));
      if (!dia) return null;
      // o dia do fechamento já é do ciclo seguinte: compra desse dia em diante cai no mês anterior ao da fatura
      const ym = dia >= fech ? U.addMonths(t.fatura, -1) : t.fatura;
      const [y, m] = ym.split("-").map(Number);
      return ym + "-" + pad2(Math.min(dia, new Date(y, m, 0).getDate()));
    },
    // Aplica dataDaParcela (idempotente). cards: os do mesmo estado (o migrate roda antes de o estado
    // virar o do app). Devolve quantas parcelas mudaram de data.
    normalizarDatasDeParcelas(lista, cards) {
      const porNome = new Map((cards || []).map((c) => [c.name, c]));
      let n = 0;
      (lista || []).forEach((t) => {
        const nova = this.dataDaParcela(t, porNome.get(t.card));
        if (!nova || nova === t.date) return;
        if (!t.dataLancamento) t.dataLancamento = t.date; // a data que o banco mandou
        t.date = nova;
        n++;
      });
      return n;
    },
    // Valor total de uma compra parcelada: as parcelas que já entraram, mais as que faltam pelo valor da última (a
    // 1ª costuma ter centavos a mais). Sem identificar a compra, ou com duas compras iguais: valor da parcela × nº
    // de parcelas.
    // null = não é parcela.
    totalDaCompra(t) {
      const m = /^(\d+)\/(\d+)$/.exec(String((t && t.parcela) || ""));
      if (!m || Number(m[2]) < 2 || !(t.amount > 0)) return null; // crédito em parcela (desconto de juros) não tem "total da compra"
      const n = Number(m[2]);
      const txs = this.transactions();
      if (this._totaisCache.txs !== txs || this._totaisCache.len !== txs.length) this._totaisCache = { txs, len: txs.length, m: new Map() };
      const cache = this._totaisCache.m;
      if (cache.has(t.id)) return cache.get(t.id);
      const g = App.Cat ? App.Cat.parcelasDaCompra(t) : null;
      let total;
      if (g && !g.ambigua) {
        const ultima = Math.abs(g.itens[g.itens.length - 1].amount);
        total = g.itens.reduce((s, x) => s + Math.abs(x.amount), 0) + Math.max(0, n - g.itens.length) * ultima;
      } else {
        total = Math.abs(t.amount) * n;
      }
      cache.set(t.id, U.round2(total));
      return cache.get(t.id);
    },
    _totaisCache: {},
    // Agrupar compras iguais: junta só o que é a MESMA compra. 1) as parcelas da mesma compra (App.Cat: cartão,
    // descrição, nº de parcelas, data da compra, valor); 2) lançamentos idênticos (cartão, descrição, parcela,
    // data e valor): repetidos; 3) parcelas com o mesmo nome dado por ele (nomes.js), no mesmo cartão, com o mesmo
    // nº de parcelas e valor parecido, desde que nenhum número de parcela se repita: liga pedaços da mesma compra
    // que o banco descreveu diferente ou mandou sem a data da compra.
    // Compras diferentes na mesma loja ficam separadas (assinatura de todo mês, duas compras parceladas).
    // Cada lançamento entra em um grupo só. Soma só os lançamentos recebidos (já filtrados pelo período);
    // as parcelas previstas ficam fora da soma, como no resto do app. Não muda nenhum dado.
    agruparCompras(lista) {
      const itens = lista || [];
      const Cat = App.Cat, Nomes = App.Nomes;
      const chave = (t) => (Cat ? Cat.chave(t.title) : String(t.title || "").toLowerCase());
      const parcela = (t) => (Cat ? Cat.parcelaDe(t) : null);
      const igual = (t) => [t.card || "", chave(t), t.parcela || "", t.dataCompra || t.date || "", Math.round((Number(t.amount) || 0) * 100)].join("|");
      const pai = itens.map((_, i) => i);
      const raiz = (i) => { while (pai[i] !== i) { pai[i] = pai[pai[i]]; i = pai[i]; } return i; };
      const primeiro = new Map();
      const juntar = (k, i) => { if (!primeiro.has(k)) primeiro.set(k, i); else { const a = raiz(primeiro.get(k)), b = raiz(i); if (a !== b) pai[b] = a; } };
      const compras = Cat ? Cat.comprasPorId() : new Map();
      itens.forEach((t, i) => {
        const g = compras.get(t.id);
        if (g && g.compra) juntar(g, i); // 1) o grupo da compra (o mesmo objeto para todas as parcelas)
        juntar("igual|" + igual(t), i); // 2)
      });
      // 3) nome personalizado
      const membros = new Map();
      itens.forEach((_, i) => { const r = raiz(i); if (!membros.has(r)) membros.set(r, []); membros.get(r).push(i); });
      const ks = (r) => new Set(membros.get(r).map((i) => (parcela(itens[i]) || {}).k));
      const valor = (r) => Math.abs(Number(itens[membros.get(r)[0]].amount) || 0);
      const parecido = (a, b) => (Cat ? Cat.valorParecido(a, b) : Math.abs(a - b) < 0.01);
      const porNome = new Map();
      itens.forEach((t, i) => {
        const p = Nomes ? Nomes.personalizado(t) : null;
        const pk = parcela(t);
        if (!p || !pk || pk.n < 2) return;
        const k = [t.card || "", String(p.nome).trim().toLowerCase(), pk.n].join("|");
        if (!porNome.has(k)) porNome.set(k, []);
        porNome.get(k).push(i);
      });
      porNome.forEach((idx) => idx.forEach((i, x) => idx.slice(0, x).forEach((j) => {
        const a = raiz(j), b = raiz(i);
        if (a === b || !parecido(valor(a), valor(b))) return;
        const ka = ks(a);
        if ([...ks(b)].some((k) => ka.has(k))) return; // parcela repetida: são duas compras
        pai[b] = a;
        membros.set(a, membros.get(a).concat(membros.get(b)));
        membros.delete(b);
      })));
      const porRaiz = new Map();
      itens.forEach((t, i) => { const r = raiz(i); if (!porRaiz.has(r)) porRaiz.set(r, []); porRaiz.get(r).push(t); });
      return [...porRaiz.values()].map((membrosDoGrupo) => {
        const g = { itens: membrosDoGrupo.sort((a, b) => ((a.date || "") < (b.date || "") ? 1 : (a.date || "") > (b.date || "") ? -1 : 0)) };
        const feitos = g.itens.filter((t) => this.jaAconteceu(t));
        g.chave = String(g.itens[0].id);
        g.soma = U.round2(feitos.reduce((s, t) => s + t.amount, 0));
        g.previstas = g.itens.length - feitos.length;
        g.somaPrevista = U.round2(g.itens.filter((t) => !this.jaAconteceu(t)).reduce((s, t) => s + t.amount, 0));
        g.valor = feitos.length ? g.soma : g.somaPrevista; // o que a linha mostra
        g.repetidos = g.itens.length - new Set(g.itens.map(igual)).size; // lançamentos idênticos a outro do grupo
        g.ultima = g.itens[0].date || "";
        g.primeira = g.itens[g.itens.length - 1].date || "";
        return g;
      });
    },
    // A data que o banco mandou: diz até quando há dados de um cartão (a da parcela pode estar no futuro)
    dataDoBanco(t) {
      return (parcelaK(t) > 1 && t.dataLancamento) || t.date;
    },
    // Parcela que o banco já mandou, mas que cai num dia que ainda não chegou: está na fatura, mas só
    // conta nos gastos (Gastos, Início, Extrato, Orçamento, Assistente) a partir desse dia
    prevista(t) {
      return Boolean(t && t.dataLancamento && parcelaK(t) > 1 && (t.date || "") > hojeISO());
    },
    jaAconteceu(t) {
      return !this.prevista(t);
    },
    faturaPayments() {
      return this.transactions().filter((t) => this.isFaturaPayment(t)).slice().sort((a, b) => ((a.date || "") < (b.date || "") ? 1 : -1));
    },
    // transações reais de um cartão (exclui pagamentos de fatura), p/ a aba Cartões
    cardTransactions(cardName) {
      return this.transactions()
        .filter((t) => !this.isFaturaPayment(t) && (!cardName || t.card === cardName || (t.card || "").indexOf(cardName + " ") === 0))
        .slice()
        .sort((a, b) => ((a.date || "") < (b.date || "") ? 1 : -1));
    },
    // Resumo Financeiro: gastos por categoria (transações reais, sem pagamento de fatura)
    cardCategorySummary(cardName) {
      const cat = {};
      this.cardTransactions(cardName).filter((t) => this.isConsumo(t) && this.consumptionAmount(t) > 0 && this.jaAconteceu(t)).forEach((t) => {
        cat[t.category] = cat[t.category] || { category: t.category, amount: 0, count: 0 };
        cat[t.category].amount += this.consumptionAmount(t); cat[t.category].count++;
      });
      return Object.values(cat).map((c) => ({ category: c.category, amount: U.round2(c.amount), count: c.count })).sort((a, b) => b.amount - a.amount);
    },

    transactionStats() {
      const tx = this.transactions().filter((t) => this.isConsumo(t) && this.consumptionAmount(t) > 0 && this.jaAconteceu(t)); // só consumo (sem fatura, transferência, investimento)
      if (!tx.length) return null;
      const total = U.round2(tx.reduce((s, t) => s + this.consumptionAmount(t), 0));
      const biggest = tx.slice().sort((a, b) => this.consumptionAmount(b) - this.consumptionAmount(a))[0];
      const merch = {};
      tx.forEach((t) => {
        const k = normMerchant(t.title);
        merch[k] = merch[k] || { name: k, count: 0, sum: 0 };
        merch[k].count++;
        merch[k].sum += this.consumptionAmount(t);
      });
      const merchants = Object.values(merch).map((m) => ({ name: m.name, count: m.count, sum: U.round2(m.sum) }));
      const wd = [0, 0, 0, 0, 0, 0, 0];
      tx.forEach((t) => {
        if (!t.date) return;
        const d = new Date(t.date + "T12:00:00");
        if (!isNaN(d)) wd[d.getDay()] += this.consumptionAmount(t);
      });
      const cat = {};
      tx.forEach((t) => (cat[t.category] = (cat[t.category] || 0) + this.consumptionAmount(t)));
      const categories = Object.entries(cat).map(([category, amount]) => ({ category, amount: U.round2(amount) })).sort((a, b) => b.amount - a.amount);
      const dates = tx.map((t) => t.date).filter(Boolean).sort();
      return {
        count: tx.length,
        total,
        ticket: U.round2(total / tx.length),
        biggest,
        topByCount: merchants.slice().sort((a, b) => b.count - a.count).slice(0, 6),
        topBySum: merchants.slice().sort((a, b) => b.sum - a.sum).slice(0, 6),
        weekday: wd.map((v) => U.round2(v)),
        categories,
        from: dates[0],
        to: dates[dates.length - 1],
      };
    },

    /* ---------- Detecção de anomalias ---------- */
    anomalies() {
      const out = [];
      // fatura de cada cartão vs média histórica
      this.cards().forEach((c) => {
        const avg = this.cardAverage(c.name);
        const last = this.cardLatestFor(c).amount;
        if (avg > 0 && last > avg * 1.2) out.push({ level: "warn", title: "Fatura acima da média (" + c.name + ")", text: `A fatura atual (${money(last)}) está ${Math.round(((last - avg) / avg) * 100)}% acima da média de ${money(avg)}.` });
      });
      // categorias que pesam muito na renda
      const disp = this.incomeDisposable();
      this.categoryBreakdown().forEach((cat) => {
        if (disp > 0 && cat.amount / disp > 0.25 && cat.category !== "Financiamento (sua parte)") out.push({ level: "info", title: "Gasto alto em " + cat.category, text: `Representa ${Math.round((cat.amount / disp) * 100)}% da sua renda disponível.` });
      });
      if (App.Features) out.push(...App.Features.largePurchaseAlerts());
      // previsão fixa de gasto pela conta longe do que saiu de verdade (a automática não precisa de aviso)
      const gap = this.accountSpendGap();
      if (gap) out.push({ level: "warn", title: "Previsão de gasto pela conta desatualizada", text: `Você previu ${money(gap.fixo)} por mês, mas a mediana real dos últimos 6 meses é ${money(gap.mediana)}. A sobra prevista está ${gap.dif > 0 ? "otimista" : "pessimista"} em ${money(Math.abs(gap.dif))}. Ajuste em Gastos › Orçamento.` });
      return out;
    },

    /* ---------- Assistente inteligente ---------- */
    // carga mensal de dívidas até a quitação (mesmo modelo do simulador do Épico 3)
    debtMonthlyLoadSeries() {
      const sched = this.debtPayoffSchedule();
      const N = sched.freeMonth ? Math.max(1, U.monthDiff(sched.freeMonth, this.ref()) + 2) : 12;
      const loads = [];
      for (let t = 0; t < N; t++) {
        const ym = U.addMonths(this.ref(), t);
        loads.push(sched.items.filter((x) => U.monthIndex(x.end) >= U.monthIndex(ym)).reduce((a, x) => a + x.monthly, 0));
      }
      return { loads, total: sched.totalRemaining };
    },
    // simula antecipação (aporte único + mensal extra) → meses até quitar. SEM efeitos colaterais.
    simulateAnticipation(oneTime, monthlyExtra) {
      const d = this.debtMonthlyLoadSeries();
      let paid = Math.min(oneTime || 0, d.total);
      if (paid >= d.total) return { months: 0 };
      let m = 0;
      while (m < 600) {
        const load = m < d.loads.length ? d.loads[m] : 0;
        const step = load + (monthlyExtra || 0);
        if (step <= 0) return null;
        paid += step; m++;
        if (paid >= d.total) break;
      }
      return { months: m };
    },
    _daysUntilMonth(ym, day) {
      const [y, m] = ym.split("-").map(Number);
      const target = new Date(y, m - 1, day || 20, 12, 0, 0);
      return Math.max(1, Math.round((target - new Date()) / 864e5));
    },
    // 1) Alertas de consumo por categoria (transações reais)
    _categoryConsumptionAlerts() {
      const tx = this.transactions().filter((t) => this.isConsumo(t) && this.consumptionAmount(t) > 0 && t.date && t.category && this.jaAconteceu(t));
      if (tx.length < 3) return [];
      const byCat = {};
      tx.forEach((t) => { const ym = t.date.slice(0, 7); (byCat[t.category] = byCat[t.category] || {}); byCat[t.category][ym] = (byCat[t.category][ym] || 0) + this.consumptionAmount(t); });
      const cur = this.ref();
      const out = [];
      Object.entries(byCat).forEach(([cat, months]) => {
        if (/transfer|pagamento de fatura/i.test(cat)) return; // ignora transferências/pagamento de fatura
        const prior = [];
        for (let i = 1; i <= 6; i++) { const v = months[U.addMonths(cur, -i)]; if (v > 0) prior.push(v); }
        if (prior.length < 3) return;
        const current = months[cur] || 0;
        const [y, m] = cur.split("-").map(Number);
        const days = new Date(y, m, 0).getDate();
        const elapsed = Math.max(1, Math.min(days, new Date().getDate()));
        const baseline = prior.slice().sort((a, b) => a - b)[Math.floor(prior.length / 2)];
        const projected = current * days / elapsed;
        if (current >= baseline * 0.25 && projected > Math.max(baseline * 1.5, baseline + 100)) {
          const pct = Math.round(((projected - baseline) / baseline) * 100);
          out.push({ level: pct >= 60 ? "danger" : "warn", icon: "⚠️", title: "Ritmo de gastos fora do padrão: " + cat, text: "Até agora: " + money(current) + ". Mantido o ritmo, o mês pode fechar perto de " + money(projected) + ", contra uma mediana de " + money(baseline) + " nos meses anteriores." });
        }
      });
      return out;
    },
    // 2) Inflexão: fatura crescendo / dívida quase quitada
    _inflectionAlerts() {
      const out = [];
      this.cards().forEach((c) => {
        const ci = this.cardInvoices(c.name);
        if (ci.length >= 4) {
          let st = 0;
          for (let i = ci.length - 1; i > 0; i--) { if (ci[i].amount > ci[i - 1].amount) st++; else break; }
          if (st >= 3) out.push({ level: "warn", icon: "⚠️", title: "Fatura do " + c.name + " subindo", text: "A fatura do " + c.name + " cresce há " + st + " meses seguidos (atual " + money(ci[ci.length - 1].amount) + ")." });
        }
      });
      this.debtPayoffSchedule().items.forEach((x) => {
        if (x.remaining === 1) out.push({ level: "success", icon: "🎉", title: "Quase quitado: " + x.name, text: "Falta só 1 parcela (~" + this._daysUntilMonth(x.end, 20) + " dias) para quitar " + x.name + "!" });
      });
      return out;
    },
    // 3) Sugestões de wealth (sazonal → dívida), rodando o simulador em background
    _wealthSuggestions() {
      const out = [];
      const base = this.simulateAnticipation(0, 0);
      if (!base) return out;
      const usados = new Set();
      this.customGoals().forEach((g) => (g.allocations || []).forEach((a) => usados.add(a.type + "|" + a.month)));
      const eventos = this.seasonalEventsAhead(12).filter((ev) => !usados.has(ev.type + "|" + ev.month) && ev.amount >= 1000);
      eventos.slice(0, 2).forEach((ev) => {
        const sim = this.simulateAnticipation(ev.amount, 0);
        if (!sim) return;
        const ant = Math.max(0, base.months - sim.months);
        if (ant >= 1) out.push({ level: "brand", icon: "💡", title: "Oportunidade com sua " + ev.label, text: "Direcionar " + money(ev.amount) + " da sua " + ev.label + " de " + U.monthLabel(ev.month) + " às dívidas antecipa a quitação em " + ant + " mês(es)." });
      });
      return out;
    },
    // 4) Orçamento: categorias perto do limite ou estouradas no mês
    _budgetAlerts() {
      const st = this.budgetStatus();
      return st.itens.filter((i) => i.limite && i.pct >= 0.85).map((i) => i.pct >= 1
        ? { level: "danger", icon: "🚨", title: "Orçamento de " + i.categoria + " estourado", text: "Você gastou " + money(i.gasto) + " de " + money(i.limite) + " este mês." }
        : { level: "warn", icon: "⚠️", title: "Orçamento de " + i.categoria + " quase no limite", text: money(i.gasto) + " de " + money(i.limite) + (st.diasRestantes ? ", e faltam " + st.diasRestantes + " dias para o mês acabar." : ".") });
    },
    insights() {
      let out = [];
      try { out = out.concat(this._budgetAlerts()); } catch (e) {}
      try { out = out.concat(this._categoryConsumptionAlerts()); } catch (e) {}
      try { out = out.concat(this._inflectionAlerts()); } catch (e) {}
      try { out = out.concat(this._wealthSuggestions()); } catch (e) {}
      try { if (App.Features) out = out.concat(App.Features.largePurchaseAlerts()).concat(App.Features.recurringIncreases().map((r) => ({ level: "warn", icon: "↗", title: "Cobrança recorrente aumentou: " + r.title, text: "De " + money(r.before) + " para " + money(r.after) + " (" + r.pct + "%)." }))); } catch (e) {}
      const order = { danger: 0, warn: 1, brand: 2, success: 3, info: 4 };
      return out.sort((a, b) => (order[a.level] == null ? 9 : order[a.level]) - (order[b.level] == null ? 9 : order[b.level]));
    },

    /* ---------- Gamificação: conquistas e níveis ---------- */
    achievements() {
      const nw = this.netWorth();
      const cf = this.cashFlow(this.ref());
      const months = this.emergencyMonthsCovered();
      const classes = new Set(this.investments().filter((i) => i.amount > 0).map((i) => i.class)).size;
      const a = [
        { icon: "🛟", name: "Reserva iniciada", desc: "Começar a reserva de emergência", done: S().goals.emergency.current > 0 },
        { icon: "🥉", name: "1 mês de reserva", desc: "Reserva cobre 1 mês de gastos", done: months >= 1 },
        { icon: "🥈", name: "Reserva sólida", desc: "Reserva cobre 6 meses", done: months >= 6 },
        { icon: "🥇", name: "Primeiros R$ 10 mil", desc: "Patrimônio de R$ 10.000", done: nw >= 10000 },
        { icon: "💎", name: "R$ 100 mil", desc: "Patrimônio de R$ 100.000", done: nw >= 100000 },
        { icon: "📈", name: "Investidor", desc: "Ter algum valor investido", done: this.investmentsTotal() > 0 },
        { icon: "🧺", name: "Diversificado", desc: "3+ classes de investimento", done: classes >= 3 },
        { icon: "🔥", name: "Poupador 30%+", desc: "Poupar mais de 30% num mês", done: cf.rate >= 0.3 },
        { icon: "💳", name: "Cartão sob controle", desc: "Cartão abaixo de 30% da renda", done: this.cardDependency().ratio < 0.3 },
        { icon: "🏁", name: "Plano de quitação", desc: "Ter um cronograma de dívidas", done: !!this.debtPayoffSchedule().freeMonth },
      ];
      return a;
    },
    // Conquistas-chave desbloqueáveis
    badges() {
      const sched = this.debtPayoffSchedule();
      const anyPaid = (S().installments || []).some((i) => this.installmentNumber(i, this.ref()) > i.total)
        || (S().debts || []).some((d) => (d.pagas || 0) > 0);
      const netNow = (this.projectWealth(1)[0] || { net: this.netWorth() }).net;
      return [
        { icon: "🏆", name: "Primeira dívida quitada", desc: "Quitar a primeira dívida ou parcela", done: anyPaid },
        { icon: "🛟", name: "Reserva de 10k", desc: "R$ 10.000 na reserva de emergência", done: S().goals.emergency.current >= 10000 },
        { icon: "📈", name: "Patrimônio Positivo", desc: "Patrimônio líquido acima de zero", done: netNow >= 0 },
        { icon: "🎉", name: "Livre de Dívidas", desc: "Zerar todas as dívidas", done: sched.items.length === 0 },
      ];
    },
    level() {
      // pontos por marcos de patrimônio + score
      const nw = this.netWorth();
      const score = this.healthScore().score;
      const levels = [
        { n: 1, name: "Organizado", min: 0 },
        { n: 2, name: "Planejador", min: 5000 },
        { n: 3, name: "Investidor", min: 50000 },
        { n: 4, name: "Estrategista", min: 250000 },
        { n: 5, name: "Independente", min: 1000000 },
      ];
      let cur = levels[0];
      for (const l of levels) if (nw >= l.min) cur = l;
      const next = levels.find((l) => l.n === cur.n + 1);
      const progress = next ? U.clamp((nw - cur.min) / (next.min - cur.min), 0, 1) : 1;
      return { level: cur.n, name: cur.name, score, next, progress, netWorth: nw };
    },

    /* ---------- Simulador de imóvel ---------- */
    propertyScenario(name) {
      const p = S().goals.property;
      const presets = {
        otimista: { ret: 0.12, appr: 0.04, extra: 500 },
        realista: { ret: S().settings.assumedAnnualReturn, appr: p.appreciationPct, extra: 0 },
        conservador: { ret: 0.08, appr: 0.08, extra: 0 },
      };
      const cfg = presets[name] || presets.realista;
      const n = this.monthsUntilAge(S().profile.targetAge);
      const years = n / 12;
      const futureValue = p.target * Math.pow(1 + cfg.appr, years);
      const entryNeeded = futureValue * p.downPaymentPct + futureValue * 0.05;
      const financed = futureValue * (1 - p.downPaymentPct);
      const i = this.monthlyRate(p.financeAnnualInterest);
      const fn = p.financeTermYears * 12;
      const fatorPrice = i / (1 - Math.pow(1 + i, -fn));
      const pricePMT = financed * fatorPrice;
      const sacFirst = financed / fn + financed * i;
      const r = this.monthlyRate(cfg.ret);
      // Dinheiro para a entrada: sobras + PLR/13º/FGTS previstos, sem o PGBL (previdência não serve
      // para a entrada). Antes a "poupança necessária" ignorava PLR e 13º e a tabela contava.
      const proj = this.projectNetWorth(n, { extraSavings: cfg.extra, annualReturn: cfg.ret, semPrevidencia: true });
      const projectedNW = proj[proj.length - 1].nw;
      let sazonalFV = 0, somaMensal = 0;
      for (let t = 0; t < n; t++) {
        const s = this.seasonalForMonth(proj[t + 1].month).total;
        sazonalFV += s * Math.pow(1 + r, n - 1 - t);
        somaMensal += proj[t + 1].savings - s;
      }
      const grownStart = (this.netWorth() - this.previdenciaTotal()) * Math.pow(1 + r, n);
      const needFromSavings = Math.max(0, entryNeeded - grownStart - sazonalFV);
      const factor = r === 0 ? n : (Math.pow(1 + r, n) - 1) / r;
      const requiredMonthly = factor ? needFromSavings / factor : 0;
      // O banco costuma aprovar parcela de até 30% da renda bruta (sua ou somada)
      const rendaBruta = p.rendaBruta || (S().seasonal && S().seasonal.salarioBase) || 0;
      const comprometimento = p.comprometimentoMax || 0.3;
      const maxParcela = rendaBruta * comprometimento;
      const entradaOk = projectedNW >= entryNeeded;
      const parcelaOk = rendaBruta > 0 && pricePMT <= maxParcela + 0.01;
      // o que cabe: o banco financia até a parcela máxima; a entrada e os custos saem do que você juntou
      const financiavel = maxParcela / fatorPrice;
      const caixa = Math.max(0, projectedNW);
      const imovelQueCabe = Math.max(0, Math.min((caixa + financiavel) / 1.05, caixa / (p.downPaymentPct + 0.05)));
      return {
        name, years: Math.round(years * 10) / 10, targetMonth: this.targetMonth(),
        annualReturn: cfg.ret, appreciation: cfg.appr, extraSavings: cfg.extra,
        futureValue: U.round2(futureValue), entryNeeded: U.round2(entryNeeded), financed: U.round2(financed),
        pricePMT: U.round2(pricePMT), sacFirst: U.round2(sacFirst), requiredMonthly: U.round2(requiredMonthly),
        mediaMensal: U.round2(n ? somaMensal / n : 0), sazonalFV: U.round2(sazonalFV),
        projectedNW: U.round2(projectedNW), entradaOk, gap: U.round2(entryNeeded - projectedNW),
        rendaBruta, comprometimento, maxParcela: U.round2(maxParcela), parcelaOk, rendaNecessaria: U.round2(pricePMT / comprometimento),
        financiavel: U.round2(financiavel), imovelQueCabe: U.round2(imovelQueCabe), imovelQueCabeHoje: U.round2(imovelQueCabe / Math.pow(1 + cfg.appr, years)),
        feasible: entradaOk && parcelaOk,
      };
    },
    propertyScenarios() {
      return ["otimista", "realista", "conservador"].map((n) => this.propertyScenario(n));
    },

    /* ---------- Calendário financeiro ---------- */
    monthEvents(ym) {
      ym = ym || this.ref();
      const ev = [];
      S().incomes.filter((i) => i.kind === "cash" && i.day).forEach((i) => ev.push({ day: i.day, type: "income", icon: i.earmark ? "🎁" : "💰", title: i.name, amount: this.rendaNoMes(i, ym) }));
      this.recurringCharges("tudo").forEach((r) => ev.push({ day: r.dia, type: "expense", icon: "🔁", title: r.titulo + (r.conta ? "" : " (no cartão)"), amount: -r.valor }));
      this.debts().filter((d) => this.debtActive(d, ym)).forEach((d) => ev.push({ day: d.dueDay || 18, type: "debt", icon: d.kind === "emprestimo" ? "🏦" : "📄", title: d.name, amount: -d.monthly }));
      this.cards().forEach((c) => { const day = c.dueDay || 10; ev.push({ day, type: "card", icon: "💳", title: "Vencimento " + c.name, amount: -this.cardLatestFor(c).amount }); });
      return ev.sort((a, b) => a.day - b.day);
    },

    /* ---------- Alertas / automações ---------- */
    alerts() {
      const out = [];
      // Pix/TED do mês ainda como Transferência: não estão nos gastos até ganhar categoria
      const fora = this.transactions().filter((t) => (t.date || "").startsWith(this.ref() + "-") && this.transferenciaForaDosGastos(t) && this.jaAconteceu(t));
      if (fora.length) out.push({ level: "warn", title: "Pix fora dos gastos", text: (fora.length === 1 ? "1 transferência deste mês ainda não conta" : fora.length + " transferências deste mês ainda não contam") + " como gasto (" + money(U.round2(fora.reduce((s, t) => s + t.amount, 0))) + "). Se foi pagamento, abra no Extrato e escolha a categoria." });
      const cf = this.cashFlow(this.ref());
      const dep = this.cardDependency();
      if (dep.ratio >= 0.3) out.push({ level: dep.ratio >= 0.4 ? "danger" : "warn", title: "Dependência do cartão", text: `As faturas somam ${dep.pct}% da sua renda disponível (ideal: abaixo de 30%).` });
      if (cf.rate < 0.1) out.push({ level: "warn", title: "Taxa de poupança baixa", text: `Você está poupando ${(cf.rate * 100).toFixed(1)}% (meta saudável: 15%+).` });
      const finShort = Math.max(0, cf.standaloneDebts - this.incomes_tagTotal("aporte-financiamento"));
      if (finShort > 0) out.push({ level: "info", title: "Aporte não cobre o financiamento", text: `A parcela é ${money(finShort)} maior que o aporte que você recebe — essa diferença sai do seu bolso.` });
      if (this.emergencyMonthsCovered() < 3) out.push({ level: "info", title: "Reserva de emergência", text: `Sua reserva cobre ${this.emergencyMonthsCovered().toFixed(1)} meses (ideal: 6).` });
      this.debtPayoffSchedule().items.filter((x) => x.end === U.addMonths(this.ref(), 1)).forEach((x) => out.push({ level: "info", title: "Quase quitado", text: `${x.name} termina no próximo mês.` }));
      if (cf.savings <= 0) out.push({ level: "danger", title: "Fluxo de caixa negativo", text: "Seus gastos estão consumindo toda a renda disponível." });
      try { if (App.Features) App.Features.recurringIncreases().slice(0, 4).forEach((r) => out.push({ level: "warn", title: "Cobrança recorrente aumentou: " + r.title, text: "De " + money(r.before) + " para " + money(r.after) + " (" + r.pct + "%)." })); } catch (e) {}
      return out.concat(this.anomalies());
    },
  };

  function money(v) {
    return App.UI ? App.UI.money(v) : "R$ " + Number(v).toFixed(2);
  }
  function normMerchant(t) {
    return String(t || "")
      .replace(/-?\s*parcela\s*\d+\s*\/\s*\d+/i, "")
      .replace(/[*]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .split(" ")
      .slice(0, 3)
      .join(" ") || "(sem descrição)";
  }

  Finance.normMerchant = normMerchant;
  App.Finance = Finance;
})();
