/* =========================================================================
 * ai.js  —  Assistente financeiro
 * Baseado em cálculos reais sobre os seus dados (determinístico, offline).
 * Interpreta perguntas em linguagem natural e responde com números.
 * ========================================================================= */
(function () {
  "use strict";
  const F = () => App.Finance;
  const U = App.util;

  function brl(v) {
    return (v < 0 ? "-" : "") + "R$ " + Math.abs(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function pct(v) {
    return (v * 100).toFixed(1) + "%";
  }

  function parseMoney(text) {
    const m = text.match(/r?\$?\s*([\d][\d.,]*)\s*(mil|k)?/i);
    if (!m) return null;
    let raw = m[1];
    const mult = (m[2] || "").toLowerCase();
    if (raw.includes(",") && raw.includes(".")) raw = raw.replace(/\./g, "").replace(",", ".");
    else if (raw.includes(",")) raw = raw.replace(",", ".");
    else if (raw.includes(".")) {
      const p = raw.split(".");
      if (p.length === 2 && p[1].length === 3) raw = p.join("");
    }
    let val = parseFloat(raw);
    if (isNaN(val)) return null;
    if (mult === "mil" || mult === "k") val *= 1000;
    return val;
  }

  const AI = {
    suggestions() {
      return [
        "Quanto terei aos 40 anos?",
        "Se eu economizar R$ 500 a mais por mês, quando atinjo minha meta?",
        "Posso comprar um celular de R$ 4.000 em 10x?",
        "Como está minha saúde financeira?",
        "Onde estou gastando mais?",
        "Quanto preciso poupar para o imóvel?",
        "Quando quito minhas dívidas?",
        "Qual a previsão da próxima fatura?",
      ];
    },

    /* ---------- Geradores de texto reutilizados em relatórios ---------- */
    monthlySummary() {
      const f = F();
      const h = f.healthScore();
      const cats = f.categoryBreakdown().slice(0, 3);
      const top = cats.map((c) => `${c.category} (${brl(c.amount)})`).join(", ");
      return [
        `📅 Resumo de ${U.monthLong(f.ref())}`,
        ``,
        `• Renda disponível: ${brl(f.incomeDisposable())} (aportes carimbados de ${brl(f.incomeEarmarked())} não entram — vão direto p/ dívidas)`,
        `• Gastos do mês: ${brl(f.monthlyOutflow())} (inclui ${brl(f.cardsMonthSpend())} de compras nos cartões)`,
        `• Sobra/poupança: ${brl(f.monthlySavings())} — taxa de ${pct(f.savingsRate())}`,
        `• Maiores gastos: ${top}`,
        `• Saúde financeira: ${h.score}/100 (${h.label})`,
        ``,
        f.monthlySavings() > 0
          ? `✅ Mês no positivo. Mantendo este ritmo você poupa ${brl(f.annualSavings())} no ano.`
          : `⚠️ Atenção: seus gastos estão consumindo toda a renda em dinheiro.`,
      ].join("\n");
    },

    annualSummary() {
      const f = F();
      const proj = f.projectNetWorth(12);
      const end = proj[proj.length - 1];
      const savings12 = proj.slice(1).reduce((s, p) => s + p.savings, 0);
      return [
        `📊 Projeção para os próximos 12 meses`,
        ``,
        `• Poupança acumulada estimada: ${brl(savings12)}`,
        `• Patrimônio projetado: ${brl(end.nw)} (rendendo ${pct(App.store.state.settings.assumedAnnualReturn)} a.a.)`,
        `• Conforme as parcelas do cartão e os financiamentos são quitados, sua sobra mensal aumenta (veja Planejamento › Fluxo de Caixa Futuro).`,
      ].join("\n");
    },

    /* ---------- Núcleo: responder pergunta ---------- */
    ask(q) {
      const f = F();
      const t = (q || "").toLowerCase().trim();
      if (!t) return { text: "Pode perguntar algo como: " + this.suggestions()[0] };

      // 1) "quanto terei aos N anos"
      const mAge = t.match(/aos?\s+(\d{1,2})\s*anos?/) || (t.includes("quanto ter") && t.match(/(\d{1,2})/));
      if ((t.includes("quanto ter") || t.includes("terei") || t.includes("patrim")) && (mAge || t.includes("anos"))) {
        const age = mAge ? parseInt(mAge[1], 10) : App.store.state.profile.targetAge;
        const months = f.monthsUntilAge(age);
        if (months <= 0) return { text: `Você já tem ${f.ageNow()} anos ou mais — me diga uma idade futura. 🙂` };
        const real = f.projectNetWorth(months);
        const oti = f.projectNetWorth(months, { annualReturn: 0.12, extraSavings: 500 });
        const cons = f.projectNetWorth(months, { annualReturn: 0.08 });
        const nwR = real[real.length - 1].nw;
        return {
          text: [
            `🔮 Patrimônio projetado aos ${age} anos (${U.monthLong(U.addMonths(f.ref(), months))}):`,
            ``,
            `• Cenário realista: ${brl(nwR)}`,
            `• Conservador (8% a.a.): ${brl(cons[cons.length - 1].nw)}`,
            `• Otimista (12% a.a. + R$ 500/mês): ${brl(oti[oti.length - 1].nw)}`,
            ``,
            `Base: poupança atual de ${brl(f.monthlySavings())}/mês, que cresce conforme suas parcelas acabam, rendendo ${pct(App.store.state.settings.assumedAnnualReturn)} a.a.`,
            nwR < App.store.state.goals.property.target
              ? `\n💡 Para o imóvel de ${brl(App.store.state.goals.property.target)}, esse ritmo ainda não basta — veja "Quanto preciso poupar para o imóvel?".`
              : `\n🎉 Esse valor já supera a meta do imóvel!`,
          ].join("\n"),
        };
      }

      // 2) "se eu economizar R$X a mais ... quando atinjo a meta"
      if ((t.includes("economiz") || t.includes("poupar") || t.includes("guardar")) && (t.includes("mais") || t.includes("a mais") || t.includes("quando") || t.includes("meta"))) {
        const extra = parseMoney(t) || 0;
        const wantsImovel = t.includes("imóv") || t.includes("imov") || t.includes("casa") || t.includes("apart");
        const target = wantsImovel ? f.propertyScenario("realista").entryNeeded : App.store.state.goals.emergency.target;
        const label = wantsImovel ? "a entrada do imóvel" : "a reserva de " + brl(App.store.state.goals.emergency.target);
        const base = f.monthsToReach(target, { extraSavings: 0 });
        const withExtra = f.monthsToReach(target, { extraSavings: extra });
        const fmtWhen = (r) => (r.reached ? `${r.months} meses (${U.monthLabel(r.month)})` : "mais de 50 anos no ritmo atual");
        return {
          text: [
            `💰 Economizando ${brl(extra)} a mais por mês para ${label} (alvo ${brl(target)}):`,
            ``,
            `• Ritmo atual (${brl(f.monthlySavings())}/mês): ${fmtWhen(base)}`,
            `• Com +${brl(extra)} (${brl(f.monthlySavings() + extra)}/mês): ${fmtWhen(withExtra)}`,
            ``,
            base.reached && withExtra.reached
              ? `⏩ Você antecipa a meta em ${base.months - withExtra.months} meses!`
              : `💡 Aumentar a poupança encurta bastante o prazo — experimente valores diferentes no card acima.`,
          ].join("\n"),
        };
      }

      // 3) "posso comprar/gastar/pagar R$X (em N x)"
      if (t.includes("posso") && (t.includes("comprar") || t.includes("gastar") || t.includes("pagar") || t.includes("compro"))) {
        const price = parseMoney(t);
        if (!price) return { text: "Me diga o valor, ex.: \"Posso comprar um notebook de R$ 4.000 em 10x?\"" };
        const mx = t.match(/(\d{1,2})\s*x|em\s+(\d{1,2})\s*(vezes|parcelas)/);
        const n = mx ? parseInt(mx[1] || mx[2], 10) : 1;
        const savings = f.monthlySavings();
        if (n > 1) {
          const parcela = price / n;
          const novo = savings - parcela;
          return {
            text: [
              `🛒 ${brl(price)} em ${n}x de ${brl(parcela)}:`,
              ``,
              `• Sua sobra mensal hoje: ${brl(savings)}`,
              `• Sobra após a parcela: ${brl(novo)}`,
              novo >= 0
                ? `✅ Cabe no orçamento, mas comprometeria ${pct(parcela / f.incomeDisposable())} da sua renda por ${n} meses e adiaria suas metas.`
                : `❌ Não cabe sem ficar no negativo (${brl(novo)}/mês). Reveja o valor, o nº de parcelas ou corte outro gasto.`,
              `\n💡 À vista custaria ${brl(price)} — ${price <= savings ? "cabe na sobra de um mês" : `equivale a ${Math.ceil(price / Math.max(savings, 1))} meses da sua poupança atual`}.`,
            ].join("\n"),
          };
        }
        const meses = savings > 0 ? Math.ceil(price / savings) : Infinity;
        return {
          text: [
            `🛒 Comprar ${brl(price)} à vista:`,
            ``,
            `• Sua sobra mensal: ${brl(savings)}`,
            price <= savings
              ? `✅ Cabe na sobra deste mês e ainda restam ${brl(savings - price)}.`
              : price <= App.store.state.goals.emergency.current
              ? `⚠️ Cabe usando a reserva de emergência, mas ela cairia para ${brl(App.store.state.goals.emergency.current - price)} — só se for essencial.`
              : `❌ Não cabe agora. Juntando a sobra atual, levaria ${isFinite(meses) ? meses + " meses" : "tempo indefinido (poupança ≤ 0)"}.`,
            `\n💡 Esse valor atrasaria suas metas em cerca de ${isFinite(meses) ? meses + " meses" : "—"}.`,
          ].join("\n"),
        };
      }

      // 4) saúde financeira
      if (t.includes("saúde") || t.includes("saude") || t.includes("score") || (t.includes("como") && t.includes("financeir"))) {
        const h = f.healthScore();
        const lines = h.parts.map((p) => `• ${p.key}: ${p.info} ${"★".repeat(Math.round(p.s * 5)).padEnd(5, "☆")}`);
        return { text: [`🩺 Saúde financeira: ${h.score}/100 — ${h.label}`, ``, ...lines, ``, h.score < 55 ? "Foco: criar reserva e aumentar a taxa de poupança." : "Bom caminho! Mantenha a consistência."].join("\n") };
      }

      // 5) onde gasto mais
      if ((t.includes("onde") || t.includes("maior") || t.includes("mais")) && (t.includes("gast") || t.includes("categoria"))) {
        const cats = f.categoryBreakdown().slice(0, 6);
        return { text: [`📂 Seus maiores gastos em ${U.monthLong(f.ref())}:`, ``, ...cats.map((c, i) => `${i + 1}. ${c.category}: ${brl(c.amount)} (${pct(c.amount / f.monthlyOutflow())})`)].join("\n") };
      }

      // 6) quanto preciso poupar p/ imóvel ou reserva
      if (t.includes("preciso") || (t.includes("quanto") && (t.includes("poupar") || t.includes("guardar") || t.includes("economizar")))) {
        const wantsImovel = t.includes("imóv") || t.includes("imov") || t.includes("casa") || t.includes("apart");
        if (wantsImovel) {
          const s = f.propertyScenario("realista");
          return { text: [`🏠 Para a entrada do imóvel (${brl(s.entryNeeded)} em ${s.years} anos):`, ``, `• Você deve juntar: ~${brl(s.projectedNW)} (sobra média de ${brl(s.mediaMensal)}/mês + PLR e 13º, sem o PGBL)`, `• ${s.entradaOk ? "Dá para a entrada" : "Faltam " + brl(s.gap) + " (guardar ~" + brl(s.requiredMonthly) + "/mês além da PLR e do 13º)"}`, ``, `Depois da compra, o financiamento (Price) ficaria em ~${brl(s.pricePMT)}/mês: ${s.parcelaOk ? "cabe" : "passa"} nos 30% da renda bruta (${brl(s.maxParcela)}).`].join("\n") };
        }
        const r = f.monthsToReach(App.store.state.goals.emergency.target);
        const need = App.store.state.goals.emergency.target / Math.max(f.monthsUntilAge(App.store.state.profile.targetAge), 1);
        return { text: [`🛟 Reserva de emergência (meta ${brl(App.store.state.goals.emergency.target)}):`, ``, `• No ritmo atual: ${r.reached ? r.months + " meses (" + U.monthLabel(r.month) + ")" : "mais de 50 anos"}`, `• Para juntar até seus ${App.store.state.profile.targetAge}: ~${brl(need)}/mês`].join("\n") };
      }

      // 7) parcelas / dívidas / quando quito
      if (t.includes("parcela") || t.includes("quito") || t.includes("quitar") || t.includes("dívida") || t.includes("divida") || t.includes("financiamento")) {
        const sched = f.debtPayoffSchedule();
        if (!sched.items.length) return { text: "🎉 Você não tem dívidas ou parcelas ativas no momento!" };
        const lines = sched.items.map((x) => `• ${x.name}: ${x.remaining}x de ${brl(x.monthly)} → quita em ${U.monthLabel(x.end)}${x.paidBy !== "Você" ? " (pago por " + x.paidBy + ")" : ""}`);
        return { text: [`💳 Cronograma de quitação (total em aberto: ${brl(sched.totalRemaining)}):`, ``, ...lines, ``, `🏁 Livre de todas as dívidas em ${U.monthLong(sched.freeMonth)}.`].join("\n") };
      }

      // 8) previsão da fatura
      if (t.includes("fatura") || (t.includes("cart") && (t.includes("prev") || t.includes("próx") || t.includes("prox")))) {
        const dep = f.cardDependency();
        const perCard = App.store.state.cards.map((c) => `   - ${c.name}: ${brl(f.cardLatestFor(c).amount)}`);
        return { text: [`💳 Cartões (consolidado):`, ``, `• Fatura total: ${brl(f.cardLatest().amount)}`, ...perCard, `• Média histórica: ${brl(f.cardAverage())}`, `• Tendência: ${f.cardTrend().dir} (${f.cardTrend().pct}%)`, `• Previsão da próxima: ~${brl(f.cardForecastNext())}`, `• Dependência do cartão: ${dep.pct}% (${dep.label})`].join("\n") };
      }

      // 9) resumo do mês
      if (t.includes("resumo") || (t.includes("como") && t.includes("mês")) || t.includes("como estou")) {
        return { text: this.monthlySummary() };
      }

      // fallback
      return {
        text: ["🤖 Não entendi exatamente, mas posso ajudar com:", "", ...this.suggestions().map((s) => "• " + s)].join("\n"),
      };
    },
  };

  App.AI = AI;
})();
