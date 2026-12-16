/* =========================================================================
 * ia-local.js  —  Assistente com IA local
 * O modelo não recebe o banco de dados: ele pede "ferramentas" (resumo do mês, gastos,
 * lançamentos, cartões, dívidas...) e quem calcula é o próprio app, com as mesmas contas
 * das telas (finance.js). Tudo é só leitura: a IA não muda nada.
 * A conversa vai para o servidor do app (/api/ia/chat), que repassa ao Ollama neste PC.
 * ========================================================================= */
(function () {
  "use strict";
  const U = App.util;
  const F = () => App.Finance;
  const S = () => App.store.state;

  /* ---------- Formatação dos resultados (o modelo repete o texto pronto, sem refazer contas) ---------- */
  const brl = (v) => (v < 0 ? "-" : "") + "R$ " + Math.abs(Number(v) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const mesNome = (ym) => (ym ? U.monthLong(ym) : null);
  const dataBR = (iso) => (iso ? iso.slice(8, 10) + "/" + iso.slice(5, 7) + "/" + iso.slice(0, 4) : null);
  const pct = (v) => (Number(v) * 100).toFixed(1).replace(".", ",") + "%";
  const sem = (s) => String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  const soma = (arr, f) => U.round2(arr.reduce((s, x) => s + (f ? f(x) : x), 0));
  const contem = (texto, busca) => !busca || sem(texto).includes(sem(busca));
  // O banco escreve a loja do jeito dele ("IFD*LOJA" no iFood, "AMZN" na Amazon)
  const APELIDOS = { ifood: /ifood|ifd\s?\*/, amazon: /amazon|amzn/ };
  function bateDescricao(titulo, busca) {
    if (!busca) return true;
    const b = sem(busca);
    if (sem(titulo).includes(b)) return true;
    const ap = Object.keys(APELIDOS).find((k) => b.replace(/\s+/g, "").includes(k));
    return !!ap && APELIDOS[ap].test(sem(titulo));
  }

  /* ---------- Leitura dos argumentos ---------- */
  const NOMES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  // Modelos pequenos às vezes trocam o ano ("2024-09" para "setembro"). Ano anterior aos dados
  // do app vira o setembro mais recente que já passou.
  function primeiroMesDosDados() {
    let min = null;
    F().transactions().forEach((t) => { if (t.date && (!min || t.date < min)) min = t.date; });
    return min ? min.slice(0, 7) : U.currentMonth();
  }
  function corrigirAno(ym) {
    if (ym >= primeiroMesDosDados()) return ym;
    const atual = U.currentMonth();
    let c = atual.slice(0, 4) + ym.slice(4);
    if (c > atual) c = String(+atual.slice(0, 4) - 1) + ym.slice(4);
    return c >= primeiroMesDosDados() ? c : ym;
  }
  function lerMes(v, padrao) {
    if (v == null || v === "") return padrao;
    const s = sem(v);
    let m = s.match(/^(\d{4})-(\d{1,2})/);
    if (m && +m[2] >= 1 && +m[2] <= 12) return corrigirAno(m[1] + "-" + m[2].padStart(2, "0"));
    m = s.match(/^(\d{1,2})\/(\d{4})$/);
    if (m && +m[1] >= 1 && +m[1] <= 12) return corrigirAno(m[2] + "-" + m[1].padStart(2, "0"));
    const atual = U.currentMonth();
    if (/passad|anterior/.test(s)) return U.addMonths(atual, -1);
    if (/proxim|que vem|seguinte/.test(s)) return U.addMonths(atual, 1);
    if (/atual|este|esse|corrente|hoje/.test(s)) return atual;
    const i = NOMES.findIndex((n) => s.startsWith(n));
    if (i >= 0) {
      const ano = (s.match(/(\d{4})/) || [])[1] || atual.slice(0, 4);
      return ano + "-" + String(i + 1).padStart(2, "0");
    }
    return padrao;
  }
  function lerNumero(v) {
    if (typeof v === "number") return v;
    let s = String(v == null ? "" : v).replace(/[^\d.,kmil-]/gi, "");
    const mil = /mil|k/i.test(s);
    s = s.replace(/[^\d.,-]/g, "");
    if (s.includes(",") ) s = s.replace(/\./g, "").replace(",", ".");
    else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
    const n = parseFloat(s);
    return isNaN(n) ? null : mil ? n * 1000 : n;
  }
  const lerInteiro = (v, padrao, min, max) => {
    const n = Math.round(lerNumero(v));
    return U.clamp(isFinite(n) && n > 0 ? n : padrao, min, max);
  };
  function mesesEntre(ini, fim) {
    if (U.monthIndex(fim) < U.monthIndex(ini)) [ini, fim] = [fim, ini];
    const out = [];
    for (let ym = ini; U.monthIndex(ym) <= U.monthIndex(fim) && out.length < 36; ym = U.addMonths(ym, 1)) out.push(ym);
    return out;
  }
  const nomePeriodo = (meses) => (meses.length === 1 ? mesNome(meses[0]) : mesNome(meses[0]) + " a " + mesNome(meses[meses.length - 1]));
  const ehConta = (t) => /\b(Conta|Poupança)$/.test(t.card || "");
  const noPeriodo = (t, meses) => {
    const d = t.date || "";
    return d >= meses[0] + "-01" && d < U.addMonths(meses[meses.length - 1], 1) + "-01";
  };
  // Nome que o usuário deu ao lançamento (nomes.js); sem o módulo, o do banco
  const nomeDe = (t) => (App.Nomes ? App.Nomes.de(t) : t.title);
  const renomeado = (t) => Boolean(App.Nomes && App.Nomes.personalizado(t));
  const consumoDe = (meses) => F().transactions().filter((t) => noPeriodo(t, meses) && F().isConsumo(t) && F().consumptionAmount(t) > 0 && F().jaAconteceu(t));
  const porCategoria = (txs) => {
    const m = {};
    txs.forEach((t) => {
      const k = t.category || "Outros";
      m[k] = m[k] || { total: 0, n: 0 };
      m[k].total += F().consumptionAmount(t);
      m[k].n++;
    });
    return m;
  };
  const cartoesQue = (busca) => F().cards().filter((c) => contem(c.name, busca));

  /* ---------- Ferramentas (só leitura) ---------- */
  const P_MES = (extra) => ({ type: "string", description: "Mês no formato AAAA-MM (estamos em " + U.currentMonth() + "). " + (extra || "Vazio = mês atual.") });

  const FERRAMENTAS = {
    resumo_do_mes: {
      rotulo: "o resumo do mês",
      descricao: "Visão geral de um mês: renda disponível, saídas previstas (faturas, dívidas, gasto pela conta), sobra prevista, extras como PLR/13º/FGTS, consumo já lançado por categoria (desconta reembolsos vinculados) e as rendas cadastradas.",
      parametros: { mes: P_MES() },
      rodar(a) {
        const f = F();
        const ym = lerMes(a.mes, f.ref());
        const cf = f.cashFlow(ym);
        const saz = f.seasonalForMonth(ym);
        const futuro = U.monthIndex(ym) > U.monthIndex(U.currentMonth());
        const cats = porCategoria(consumoDe([ym]));
        const lista = Object.entries(cats).sort((x, y) => y[1].total - x[1].total);
        const fim = ym === f.ref() ? f.sobraFimDoMes() : null;
        const item = (x) => (x.dia ? "dia " + x.dia + " · " : "") + x.label + ": " + brl(x.valor);
        return {
          mes: mesNome(ym),
          quanto_deve_sobrar_nas_contas_no_fim_do_mes: fim
            ? { nas_contas_hoje: brl(fim.contas), ainda_entra: fim.entra.map(item), ainda_sai: fim.sai.map(item), deve_sobrar_no_fim_do_mes: brl(fim.fim) }
            : "use previsao_proximos_meses para meses que não são o atual",
          resultado_do_mes: {
            renda_disponivel: brl(cf.disposable),
            gastos_do_mes: brl(cf.outflow),
            compras_nos_cartoes: brl(cf.cardInvoice),
            parcelas_de_dividas: brl(cf.standaloneDebts),
            gasto_previsto_pela_conta: brl(f.accountSpend()),
            renda_menos_gastos: brl(cf.savings),
            taxa_de_poupanca: pct(cf.rate),
            extras_do_mes: saz.items.length ? saz.items.map((it) => it.label + ": " + brl(it.amount)) : "nenhum",
          },
          gasto_real_lancado: futuro
            ? "o mês ainda não começou"
            : { total: brl(soma(lista, (x) => x[1].total)), por_categoria: lista.slice(0, 8).map(([c, v]) => c + ": " + brl(v.total) + " (" + v.n + " lançamentos)") },
          rendas_cadastradas: S().incomes.map((i) => i.name + ": " + brl(i.amount) + (i.reajuste && i.reajuste.desde ? " (passa a " + brl(i.reajuste.amount) + " a partir de " + mesNome(i.reajuste.desde) + ")" : "") + (i.kind === "benefit" ? " (benefício, fora da renda disponível)" : i.earmark ? " (carimbada, vai direto para uma dívida)" : "")),
          como_ler: "'Quanto vai sobrar' = quanto_deve_sobrar_nas_contas_no_fim_do_mes (saldo de hoje + o que ainda entra − o que ainda sai). resultado_do_mes = renda − gastos do mês inteiro (cartões pelas compras, mesmo já pagas): negativo quer dizer que gastou mais do que ganhou. O consumo real soma cartão e conta, já descontando os reembolsos que você vinculou às despesas.",
        };
      },
    },

    gastos_por_categoria: {
      rotulo: "os gastos por categoria",
      descricao: "Quanto foi gasto por categoria (cartão + conta, descontando reembolsos vinculados) num período, comparado com os meses imediatamente antes (mesmo tamanho). Com 'categoria', mostra também os maiores gastos líquidos dela. 'Últimos 3 meses' = mes_inicio " + U.addMonths(U.currentMonth(), -2) + " e mes_fim " + U.currentMonth() + ".",
      parametros: { mes_inicio: P_MES(), mes_fim: P_MES("Vazio = igual ao mes_inicio."), categoria: { type: "string", description: "Opcional: filtra uma categoria, ex.: Alimentação." } },
      rodar(a) {
        const f = F();
        const ini = lerMes(a.mes_inicio, U.currentMonth());
        const meses = mesesEntre(ini, lerMes(a.mes_fim, ini));
        const ant = mesesEntre(U.addMonths(meses[0], -meses.length), U.addMonths(meses[0], -1));
        let txs = consumoDe(meses), txsAnt = consumoDe(ant);
        if (a.categoria) {
          txs = txs.filter((t) => contem(t.category || "Outros", a.categoria));
          txsAnt = txsAnt.filter((t) => contem(t.category || "Outros", a.categoria));
        }
        const cats = porCategoria(txs), catsAnt = porCategoria(txsAnt);
        const atual = U.currentMonth();
        const curto = (ms) => (ms.length === 1 ? U.monthLabel(ms[0]) : U.monthLabel(ms[0]) + " a " + U.monthLabel(ms[ms.length - 1]));
        const out = {
          periodo: nomePeriodo(meses),
          total: brl(soma(txs, (t) => f.consumptionAmount(t))),
          lancamentos: txs.length,
          categorias: Object.entries(cats).sort((x, y) => y[1].total - x[1].total).slice(0, 12).map(([c, v]) => {
            const antes = catsAnt[c] ? catsAnt[c].total : 0;
            return { categoria: c, total: brl(v.total), lancamentos: v.n, ["em " + curto(ant)]: brl(antes), variacao: antes > 0 ? (v.total >= antes ? "+" : "") + pct((v.total - antes) / antes) + " em relação a " + curto(ant) : "sem gasto em " + curto(ant) };
          }),
          comparado_com: { periodo: nomePeriodo(ant) + " (os meses logo antes, não o ano anterior)", total: brl(soma(txsAnt, (t) => f.consumptionAmount(t))) },
        };
        if (meses.includes(atual)) out.aviso = "O mês atual ainda não terminou (hoje é dia " + new Date().getDate() + ").";
        if (a.categoria) out.maiores_lancamentos = txs.slice().sort((x, y) => f.consumptionAmount(y) - f.consumptionAmount(x)).slice(0, 6).map((t) => dataBR(t.date) + " " + nomeDe(t) + ": " + brl(f.consumptionAmount(t)));
        return out;
      },
    },

    buscar_lancamentos: {
      rotulo: "os lançamentos",
      descricao: "Procura lançamentos do extrato e dos cartões por texto (loja, descrição), categoria, conta/cartão e período. Devolve a lista e os totais. Use para perguntas como 'quanto gastei com iFood' ou 'quais compras fiz na Amazon'. 'Este ano' = mes_inicio " + U.currentMonth().slice(0, 4) + "-01.",
      parametros: {
        texto: { type: "string", description: "Parte da descrição, ex.: ifood, uber, amazon." },
        categoria: { type: "string", description: "Opcional: categoria, ex.: Transporte." },
        conta: { type: "string", description: "Opcional: cartão ou conta, ex.: Nubank, Porto, Itaú, Bradesco." },
        mes_inicio: P_MES("Vazio = desde o começo."),
        mes_fim: P_MES("Vazio = até hoje."),
        tipo: { type: "string", enum: ["saidas", "entradas", "todos"], description: "saidas = gastos e pagamentos; entradas = dinheiro que entrou. Padrão: saidas." },
        limite: { type: "integer", description: "Quantos lançamentos listar (padrão 15, máximo 30)." },
      },
      rodar(a) {
        const ini = a.mes_inicio ? lerMes(a.mes_inicio, null) : null;
        const fim = a.mes_fim ? lerMes(a.mes_fim, null) : ini;
        const meses = ini ? mesesEntre(ini, fim || ini) : null;
        const tipo = a.tipo === "entradas" || a.tipo === "todos" ? a.tipo : "saidas";
        const achados = F().transactions().filter((t) =>
          (!meses || noPeriodo(t, meses)) &&
          (bateDescricao(t.title, a.texto) || bateDescricao(nomeDe(t), a.texto)) && contem(t.category || "Outros", a.categoria) && contem(t.card, a.conta) &&
          (tipo === "todos" || (tipo === "saidas" ? t.amount > 0 : t.amount < 0))
        ).sort((x, y) => ((x.date || "") < (y.date || "") ? 1 : -1));
        const lim = lerInteiro(a.limite, 15, 1, 30);
        const saidas = achados.filter((t) => t.amount > 0), entradas = achados.filter((t) => t.amount < 0);
        return {
          filtro: { texto: a.texto || null, categoria: a.categoria || null, conta: a.conta || null, periodo: meses ? nomePeriodo(meses) : "todo o histórico", tipo },
          encontrados: achados.length,
          total_saidas: brl(soma(saidas, (t) => t.amount)),
          total_entradas: brl(-soma(entradas, (t) => t.amount)),
          mostrando: Math.min(lim, achados.length),
          lancamentos: achados.slice(0, lim).map((t) => ({
            data: dataBR(t.date), descricao: nomeDe(t), descricao_no_banco: renomeado(t) ? t.title : undefined, valor: brl(Math.abs(t.amount)), tipo: t.amount > 0 ? "saída" : "entrada",
            categoria: t.category || "Outros", conta: t.card || "—", parcela: t.parcela || undefined, pendente: t.pending ? "sim" : undefined,
          })),
          periodo_dos_dados: (() => { const d = F().transactions().map((t) => t.date).filter(Boolean).sort(); return d.length ? dataBR(d[0]) + " a " + dataBR(d[d.length - 1]) : "sem lançamentos"; })(),
        };
      },
    },

    cartoes: {
      rotulo: "os cartões",
      descricao: "Faturas dos cartões de crédito: fatura atual e vencimento, faturas recentes e as próximas, limite e quanto das próximas faturas já está comprometido com parcelas.",
      parametros: { cartao: { type: "string", description: "Opcional: nome do cartão, ex.: Nubank ou Porto. Vazio = todos." } },
      rodar(a) {
        const f = F(), ref = f.ref();
        const venc = (c, inv) => (App.Cartoes && App.Cartoes.vencimentoDe ? dataBR(App.Cartoes.vencimentoDe(c, inv)) : null);
        const situacao = (c, inv) => (inv.forecast ? "previsão do app" : inv.estimated ? "aberta (ainda somando compras)" : f.faltaPagarFatura(c, inv) <= 0.01 ? "fechada e paga" : "fechada");
        return {
          mes_de_referencia: mesNome(ref),
          cartoes: cartoesQue(a.cartao).map((c) => {
            const atual = f.cardLatestFor(c);
            const recentes = f._invSorted(c).filter((i) => U.monthIndex(i.month) >= U.monthIndex(ref) - 3);
            return {
              cartao: c.name,
              fatura_atual: { mes: mesNome(atual.month), falta_pagar: brl(f.faltaPagarFatura(c, atual)), compras_na_fatura: brl(f.comprasDaFatura(c, atual)), vencimento: venc(c, atual), situacao: situacao(c, atual) },
              faturas: recentes.map((i) => ({ mes: mesNome(i.month), valor: brl(i.amount), vencimento: venc(c, i), situacao: situacao(c, i) })),
              proximos_meses_ja_comprometido_com_parcelas: [1, 2, 3].map((k) => { const ym = U.addMonths(ref, k); return mesNome(ym) + ": " + brl(f.installmentsForMonth(ym, c.name).total); }),
              media_das_faturas: brl(f.cardAverage(c.name)),
              limite: c.limit ? { total: brl(c.limit), disponivel: c.limitAvailable != null ? brl(c.limitAvailable) : "não informado" } : "não informado",
            };
          }),
          total_que_falta_pagar: brl(f.cardsTotalInvoice()),
          total_comprado_nas_faturas_do_mes: brl(f.cardsMonthSpend()),
          como_ler: "falta_pagar desconta o que já foi pago (antes e depois do fechamento); compras_na_fatura é o que foi gasto no cartão nesse ciclo.",
        };
      },
    },

    parcelamentos: {
      rotulo: "os parcelamentos",
      descricao: "Compras parceladas no cartão ativas num mês: parcela atual, valor, quando terminam e quanto falta; e o total de parcelas nos próximos 6 meses. Não inclui empréstimos (para eles, use dividas).",
      parametros: { cartao: { type: "string", description: "Opcional: Nubank, Porto..." }, mes: P_MES() },
      rodar(a) {
        const f = F();
        const ym = lerMes(a.mes, f.ref());
        const itens = (S().installments || []).filter((i) => f.installmentActive(i, ym) && contem(i.card, a.cartao))
          .sort((x, y) => U.monthIndex(f.installmentEnd(x)) - U.monthIndex(f.installmentEnd(y)));
        return {
          mes: mesNome(ym),
          total_no_mes: brl(soma(itens, (i) => i.value)),
          parcelas: itens.map((i) => {
            const n = f.installmentNumber(i, ym);
            return { compra: i.name, cartao: i.card, parcela: n + " de " + i.total, valor: brl(i.value), termina_em: mesNome(f.installmentEnd(i)), falta_pagar_incluindo_esta: brl((i.total - n + 1) * i.value) };
          }),
          proximos_6_meses: [0, 1, 2, 3, 4, 5].map((k) => {
            const m = U.addMonths(ym, k);
            return mesNome(m) + ": " + brl(soma((S().installments || []).filter((i) => f.installmentActive(i, m) && contem(i.card, a.cartao)), (i) => i.value));
          }),
        };
      },
    },

    dividas: {
      rotulo: "as dívidas",
      descricao: "Empréstimos e financiamentos: parcela mensal, quantas foram pagas, quanto falta, próxima parcela e quando termina. Também o total que ainda falta pagar, incluindo as parcelas do cartão.",
      parametros: {},
      rodar() {
        const f = F();
        const sched = f.debtPayoffSchedule();
        const dividas = f.debts().map((d) => {
          const prox = f.debtNext(d);
          const falta = f.debtRemaining(d);
          return {
            nome: d.name, banco: d.institution || undefined, parcela_mensal: brl(d.monthly) + (d.estimado ? " (valor estimado, falta confirmar)" : ""),
            pagas: f.debtPaid(d) + " de " + d.total, faltam: falta + " parcelas", falta_pagar: brl(falta * d.monthly),
            proxima: prox ? prox.numero + "ª parcela em " + dataBR(prox.data) + (prox.atrasada ? " (atrasada)" : "") : "quitada",
            termina_em: mesNome(f.debtEnd(d)), quem_paga: d.paidBy || "Você",
            adiantadas: d.adiantadasDoFim ? "as " + d.adiantadasDoFim + " últimas parcelas já foram pagas adiantado (estão nas pagas; por isso o contrato termina antes)" : undefined,
          };
        });
        const cartao = sched.items.filter((x) => x.group === "Parcelas do cartão");
        return {
          dividas,
          total_falta_dividas: brl(soma(sched.items.filter((x) => x.group !== "Parcelas do cartão"), (x) => x.remainingValue)),
          total_falta_parcelas_do_cartao: brl(soma(cartao, (x) => x.remainingValue)),
          total_geral: brl(sched.totalRemaining),
          do_total_geral_sai_do_seu_bolso: brl(f.debtOutOfPocket()) + " (somando até quitar, não por mês; o resto é coberto por aportes de outras pessoas)",
          por_mes_agora: "empréstimos " + brl(f.debtsForMonth(f.ref()).total) + " + parcelas do cartão " + brl(f.installmentsForMonth(f.ref()).total),
          livre_de_todas_em: sched.freeMonth ? mesNome(sched.freeMonth) : "já está livre",
        };
      },
    },

    previsao_proximos_meses: {
      rotulo: "a previsão dos próximos meses",
      descricao: "Previsão mês a mês: renda disponível, compras nos cartões, parcelas de empréstimos/financiamentos do mês, extras (PLR, 13º, FGTS), resultado do mês e quanto vai ter nas contas no fim de cada mês; mais as quitações. Use para 'vou ter dinheiro para pagar as parcelas de novembro?', 'quanto vai sobrar em dezembro?' ou 'quanto vou ter em junho?'.",
      parametros: { meses: { type: "integer", description: "Quantos meses à frente, contando o atual (padrão 6, máximo 24). Para novembro, estando em outubro, use 2." } },
      rodar(a) {
        const f = F();
        const n = lerInteiro(a.meses, 6, 1, 24);
        return {
          meses: f.futureCashFlow(n).map((r) => {
            const cf = f.cashFlow(r.month);
            const dividas = f.debtsForMonth(r.month).items;
            return {
              mes: mesNome(r.month), renda_disponivel: brl(r.disposable),
              compras_nos_cartoes: brl(cf.cardInvoice),
              emprestimos_do_mes: dividas.length ? dividas.map((d) => d.name + " " + brl(d.monthly) + " (vence dia " + (d.dueDay || 18) + ")").join(", ") : "nenhum",
              aportes_que_cobrem_dividas: cf.help ? brl(cf.help) : undefined,
              gasto_previsto_pela_conta: brl(f.accountSpend()),
              saidas_total: brl(r.outflow),
              extras: r.seasonalItems.length ? r.seasonalItems.map((i) => i.label + " " + brl(i.amount)).join(", ") : undefined,
              resultado_do_mes: brl(r.savings), nas_contas_no_fim_do_mes: brl(r.contas),
            };
          }),
          eventos: f.financialTimeline(n).map((m) => mesNome(m.month) + ": " + m.events.map((e) => e.label + (e.amount ? " " + brl(e.amount) : "")).join("; ")),
          como_ler: "nas_contas_no_fim_do_mes = quanto vai sobrar: dinheiro nas contas no último dia do mês (parte do saldo de hoje; sem capitalização e renda fixa). resultado_do_mes = renda menos todos os gastos do mês (compras nos cartões, parcelas, empréstimos, Pix/débito) mais extras: negativo = gasta mais do que ganha e o saldo das contas diminui. Para 'vou ter dinheiro?', olhe nas_contas_no_fim_do_mes.",
        };
      },
    },

    metas_e_patrimonio: {
      rotulo: "as metas e o patrimônio",
      descricao: "Patrimônio (investimentos e reserva, por tipo), patrimônio líquido (menos as dívidas), reserva de emergência, metas criadas, plano do imóvel e a nota de saúde financeira.",
      parametros: {},
      rodar() {
        const f = F(), g = S().goals || {};
        const sched = f.debtPayoffSchedule();
        const em = g.emergency || { current: 0, target: 0 };
        const chega = em.target ? f.monthsToReach(em.target) : null;
        const im = g.property ? f.propertyScenario("realista") : null;
        const h = f.healthScore();
        return {
          patrimonio: {
            total: brl(f.netWorth()),
            por_tipo: f.netWorthByClass().map((c) => c.class + ": " + brl(c.amount)),
            dividas_que_faltam: brl(sched.totalRemaining),
            liquido: brl(f.netWorth() - sched.totalRemaining),
          },
          reserva_de_emergencia: {
            atual: brl(em.current), meta: brl(em.target), cobre: f.emergencyMonthsCovered().toFixed(1).replace(".", ",") + " meses de gastos",
            atinge_a_meta_em: chega ? (chega.reached ? mesNome(chega.month) : "não atinge no ritmo atual") : undefined,
          },
          metas: f.customGoals().map((m) => ({ meta: m.name, alvo: brl(m.target), guardado: brl(f.goalAllocated(m)), prazo: m.deadline || undefined })),
          imovel: im ? {
            entrada_necessaria: brl(im.entryNeeded), em_anos: im.years, voce_deve_juntar_ate_la: brl(im.projectedNW) + " (sobras + PLR e 13º, sem o PGBL)",
            entrada: im.entradaOk ? "dá" : "faltam " + brl(im.gap), poupanca_mensal_necessaria: brl(im.requiredMonthly) + " por mês, além da PLR e do 13º",
            prestacao_estimada_depois: brl(im.pricePMT), banco_aprovaria: im.parcelaOk ? "sim (até " + brl(im.maxParcela) + " = 30% da renda bruta)" : "não: pede renda de " + brl(im.rendaNecessaria) + "; com a renda de hoje cabe um imóvel de " + brl(im.imovelQueCabeHoje) + " (valores de hoje)",
          } : undefined,
          saude_financeira: h.score + "/100 (" + h.label + ")",
        };
      },
    },

    simular_compra: {
      rotulo: "a simulação da compra",
      descricao: "Simula uma compra à vista ou parcelada: mostra quanto vai ter nas contas no fim de cada mês depois da compra, se fica negativo em algum mês e quanto compromete da renda.",
      parametros: { valor: { type: "number", description: "Valor total da compra em reais." }, parcelas: { type: "integer", description: "Número de parcelas (1 = à vista)." } },
      obrigatorios: ["valor"],
      rodar(a) {
        const f = F();
        const valor = lerNumero(a.valor);
        if (!valor || valor <= 0) return { erro: "Informe o valor da compra." };
        const n = lerInteiro(a.parcelas, 1, 1, 48);
        const parcela = U.round2(valor / n);
        // cada parcela já paga diminui o saldo das contas dali em diante (conservador: a 1ª sai já neste mês)
        const meses = f.futureCashFlow(Math.max(n, 3));
        const depois = meses.map((r, i) => ({ mes: r.month, contas: U.round2(r.contas - parcela * Math.min(i + 1, n)) }));
        const pior = depois.slice().sort((x, y) => x.contas - y.contas)[0];
        const em = (S().goals && S().goals.emergency) || { current: 0 };
        return {
          compra: brl(valor), forma: n === 1 ? "à vista" : n + "x de " + brl(parcela),
          nas_contas_no_fim_do_mes_sem_a_compra: meses.slice(0, 6).map((r) => mesNome(r.month) + ": " + brl(r.contas)),
          nas_contas_no_fim_do_mes_com_a_compra: depois.slice(0, 6).map((d) => mesNome(d.mes) + ": " + brl(d.contas)),
          menor_saldo_nas_contas_depois_da_compra: mesNome(pior.mes) + ": " + brl(pior.contas),
          fica_negativo_em_algum_mes: depois.some((d) => d.contas < 0) ? "sim" : "não",
          parcela_sobre_a_renda_disponivel: pct(parcela / Math.max(1, f.incomeDisposable())),
          reserva_de_emergencia_hoje: brl(em.current),
        };
      },
    },

    orcamento: {
      rotulo: "o orçamento",
      descricao: "Orçamento por categoria num mês (gasto x limite, ritmo até o fim do mês) e as cobranças que se repetem todo mês (assinaturas, academia, celular...).",
      parametros: { mes: P_MES() },
      rodar(a) {
        const f = F();
        const st = f.budgetStatus(lerMes(a.mes, U.currentMonth()));
        return {
          mes: mesNome(st.ym),
          dias_restantes: st.atual ? st.diasRestantes : undefined,
          categorias: st.itens.slice(0, 12).map((i) => ({
            categoria: i.categoria, gasto: brl(i.gasto), limite: i.limite ? brl(i.limite) : "sem limite definido",
            usado: i.pct != null ? pct(i.pct) : undefined, ritmo_ate_o_fim_do_mes: st.atual ? brl(i.ritmo) : undefined,
            restante: i.restante != null ? brl(i.restante) : undefined,
          })),
          cobrancas_recorrentes: f.recurringCharges("tudo").slice(0, 15).map((r) => r.titulo + ": " + brl(r.valor) + " (dia " + r.dia + ", " + (r.conta ? "conta" : r.card) + ")"),
        };
      },
    },
  };

  const DEFINICOES = Object.entries(FERRAMENTAS).map(([nome, t]) => ({
    type: "function",
    function: { name: nome, description: t.descricao, parameters: { type: "object", properties: t.parametros, required: t.obrigatorios || [] } },
  }));

  function executar(nome, args) {
    const t = FERRAMENTAS[nome];
    if (!t) return { erro: "Ferramenta desconhecida: " + nome + ". Use uma destas: " + Object.keys(FERRAMENTAS).join(", ") };
    if (typeof args === "string") { try { args = JSON.parse(args); } catch (e) { args = {}; } }
    try {
      return t.rodar(args && typeof args === "object" ? args : {});
    } catch (e) {
      console.error("[ia] ferramenta", nome, e);
      return { erro: "Não consegui calcular isso: " + e.message };
    }
  }

  /* ---------- Instruções do assistente ---------- */
  function sistema() {
    const f = F(), s = S();
    const cf = f.cashFlow(f.ref());
    const nome = ((s.profile && s.profile.name) || "Usuário").split(" ")[0];
    const hoje = new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long", year: "numeric" });
    return [
      `Você é o assistente financeiro pessoal de ${nome}, dentro do app de finanças dele, e roda no computador dele.`,
      `Hoje é ${hoje}. Mês atual: ${U.monthLong(U.currentMonth())} (${U.currentMonth()}). Mês citado sem ano é o mais recente que já passou (ex.: "mês passado" = ${U.addMonths(U.currentMonth(), -1)}); para previsões, os próximos meses.`,
      "",
      "Como responder:",
      "- Em português do Brasil, tratando por \"você\". Seja direto: poucas linhas ou uma lista curta. Use **negrito** nos números principais.",
      "- Em listas, mostre no máximo 5 itens (os mais importantes) e diga quantos são no total.",
      "- Todo número (valor, data, parcela, saldo, prazo) tem que vir das ferramentas. Não invente valores nem faça estimativas sem uma ferramenta. Copie os valores como a ferramenta devolveu.",
      "- Chame as ferramentas que precisar antes de responder; pode chamar mais de uma. Para comparar períodos, use os dois períodos.",
      "- Se nenhuma ferramenta tiver o dado, diga que o app ainda não tem essa informação.",
      "- VR e VA são benefícios para comida: não entram na renda disponível nem na sobra.",
      "- Pode sugerir cortes e organização do orçamento, mas não recomende investimentos específicos (ações, fundos, produtos financeiros).",
      "",
      `Visão rápida de ${U.monthLong(f.ref())}: deve sobrar nas contas no fim do mês ${brl(f.sobraFimDoMes().fim)}; resultado do mês (renda ${brl(cf.disposable)} − gastos ${brl(cf.outflow)}) ${brl(cf.savings)}; compras nos cartões ${brl(cf.cardInvoice)}. "Quanto vai sobrar" é o dinheiro nas contas no fim do mês, não o resultado do mês.`,
    ].join("\n");
  }

  /* ---------- Conversa com o modelo (pelo servidor do app) ---------- */
  const api = (p) => App.store.getApiBase() + p;

  // Modelos pequenos às vezes escrevem a chamada como texto em vez de usar o formato de ferramenta
  function chamadaNoTexto(texto) {
    const t = String(texto || "").trim();
    const m = t.match(/<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/) || (/^\{[\s\S]*\}$/.test(t) ? [null, t] : null);
    if (!m) return [];
    try {
      const j = JSON.parse(m[1]);
      const nome = j.name || (j.function && j.function.name);
      if (!FERRAMENTAS[nome]) return [];
      return [{ function: { name: nome, arguments: j.arguments || j.parameters || (j.function && j.function.arguments) || {} } }];
    } catch (e) {
      return [];
    }
  }
  const limparTexto = (t) => String(t || "").replace(/<think>[\s\S]*?(<\/think>|$)/g, "").replace(/<tool_call>[\s\S]*?(<\/tool_call>|$)/g, "").trim();

  async function chamarModelo(mensagens, { ferramentas, sinal, aoEscrever, aquecer }) {
    const r = await fetch(api("/api/ia/chat"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: mensagens, tools: ferramentas || undefined, aquecer: !!aquecer }),
      signal: sinal,
    });
    if (!r.ok) {
      let msg = "o servidor respondeu " + r.status;
      try { msg = (await r.json()).error || msg; } catch (e) {}
      throw new Error(msg);
    }
    if (aquecer) return r.json();
    const leitor = r.body.getReader();
    const dec = new TextDecoder();
    let buf = "", texto = "", chamadas = [];
    const linha = (l) => {
      if (!l.trim()) return;
      const j = JSON.parse(l);
      if (j.error) throw new Error(j.error);
      const m = j.message || {};
      if (m.content) {
        texto += m.content;
        if (aoEscrever) aoEscrever(limparTexto(texto));
      }
      if (Array.isArray(m.tool_calls)) chamadas = chamadas.concat(m.tool_calls);
    };
    for (;;) {
      const { value, done } = await leitor.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        linha(buf.slice(0, i));
        buf = buf.slice(i + 1);
      }
    }
    linha(buf);
    return { texto, chamadas };
  }

  /* A conversa guarda tudo o que o modelo viu (instruções, perguntas, consultas e respostas),
   * na mesma ordem: assim cada pergunta nova CONTINUA a anterior e o Ollama reaproveita o que já
   * processou (só a primeira pergunta paga a leitura das instruções). As instruções ficam fixas
   * durante a conversa. Passando do tamanho, as perguntas mais antigas saem. */
  const LIMITE_CONVERSA = 16000; // caracteres (~4.500 tokens, cabe nos 8.192 do modelo com folga)
  let conversa = null;
  function novaConversa() {
    conversa = null;
  }
  function encurtar(msgs) {
    const tam = () => msgs.reduce((s, m) => s + (m.content || "").length + (m.tool_calls ? JSON.stringify(m.tool_calls).length : 0), 0);
    while (tam() > LIMITE_CONVERSA) {
      const proxima = msgs.findIndex((m, i) => i > 1 && m.role === "user");
      if (proxima < 0) break;
      msgs.splice(1, proxima - 1); // tira a pergunta mais antiga com as consultas e a resposta dela
    }
  }

  /* pergunta: texto do usuário. Devolve {texto, usadas}.
   * opcoes: sinal (AbortSignal), aoEscrever(texto parcial), aoConsultar(rótulo da ferramenta). */
  async function responder(pergunta, opcoes) {
    const o = opcoes || {};
    if (!conversa) conversa = [{ role: "system", content: sistema() }];
    const msgs = conversa.slice();
    msgs.push({ role: "user", content: String(pergunta).slice(0, 2000) });
    encurtar(msgs);
    const usadas = [];
    const fim = (texto) => {
      msgs.push({ role: "assistant", content: texto });
      conversa = msgs; // só entra na conversa o que terminou (parada ou erro não deixa pedaço)
      return { texto, usadas };
    };
    for (let rodada = 0; rodada < 5; rodada++) {
      const { texto, chamadas } = await chamarModelo(msgs, { ferramentas: DEFINICOES, sinal: o.sinal, aoEscrever: o.aoEscrever });
      const pedidas = chamadas.length ? chamadas : chamadaNoTexto(texto);
      if (!pedidas.length) return fim(limparTexto(texto));
      msgs.push({ role: "assistant", content: chamadas.length ? limparTexto(texto) : "", tool_calls: pedidas.map((c) => ({ function: { name: c.function.name, arguments: c.function.arguments } })) });
      pedidas.forEach((c) => {
        const nome = c.function && c.function.name;
        if (o.aoConsultar) o.aoConsultar((FERRAMENTAS[nome] && FERRAMENTAS[nome].rotulo) || nome);
        if (o.aoEscrever) o.aoEscrever("");
        usadas.push(nome);
        msgs.push({ role: "tool", tool_name: nome, content: JSON.stringify(executar(nome, c.function && c.function.arguments)) });
      });
    }
    // muitas idas e voltas: pede a resposta com o que já tem
    msgs.push({ role: "user", content: "Responda agora com os dados que você já consultou." });
    const ultima = await chamarModelo(msgs, { sinal: o.sinal, aoEscrever: o.aoEscrever });
    return fim(limparTexto(ultima.texto));
  }

  // Situação do Ollama (cache curto para não perguntar a cada mensagem)
  let ultimoStatus = null, quandoStatus = 0;
  async function verificar(forcar) {
    if (!forcar && ultimoStatus && Date.now() - quandoStatus < 15000) return ultimoStatus;
    try {
      const r = await fetch(api("/api/ia/status"));
      ultimoStatus = r.ok ? await r.json() : { ok: false, erro: "O servidor do app não tem a IA local (reinicie o servidor)." };
    } catch (e) {
      ultimoStatus = { ok: false, erro: App.store.online ? "Sem conexão com o servidor do app." : "A IA local precisa do servidor do app rodando." };
    }
    quandoStatus = Date.now();
    return ultimoStatus;
  }

  // Carrega o modelo na memória ao abrir o Assistente (leva uns 10 s), para a primeira pergunta
  // não esperar por isso.
  let aquecendo = null;
  function aquecer() {
    if (!aquecendo) {
      aquecendo = chamarModelo([], { aquecer: true })
        .then(() => { if (ultimoStatus) ultimoStatus.carregado = true; return true; })
        .catch(() => false)
        .finally(() => { aquecendo = null; });
    }
    return aquecendo;
  }

  /* ---------- Texto do modelo -> HTML seguro (negrito, listas, tabelas simples) ---------- */
  function formatar(txt) {
    const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/`([^`]+)`/g, "<code>$1</code>");
    const celulas = (l) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
    const linhas = String(txt || "").replace(/\r/g, "").split("\n");
    let html = "", lista = null, tabela = null;
    const fecharLista = () => { if (lista) { html += "</" + lista + ">"; lista = null; } };
    const fecharTabela = () => {
      if (!tabela) return;
      html += "<div class=\"ia-tabela\"><table>" + tabela.map((r, i) => "<tr>" + r.map((c) => (i ? "<td>" : "<th>") + inline(c) + (i ? "</td>" : "</th>")).join("") + "</tr>").join("") + "</table></div>";
      tabela = null;
    };
    linhas.forEach((l) => {
      let m;
      if (/^\s*\|.*\|\s*$/.test(l)) {
        fecharLista();
        if (/^\s*\|?[\s:|-]+\|?\s*$/.test(l)) return; // linha |---|---|
        (tabela = tabela || []).push(celulas(l));
        return;
      }
      fecharTabela();
      if ((m = l.match(/^\s*[-*•]\s+(.*)$/))) {
        if (lista !== "ul") { fecharLista(); html += "<ul>"; lista = "ul"; }
        html += "<li>" + inline(m[1]) + "</li>";
        return;
      }
      if ((m = l.match(/^\s*\d+[.)]\s+(.*)$/))) {
        if (lista !== "ol") { fecharLista(); html += "<ol>"; lista = "ol"; }
        html += "<li>" + inline(m[1]) + "</li>";
        return;
      }
      fecharLista();
      if (!l.trim()) return;
      if ((m = l.match(/^\s*#{1,6}\s+(.*)$/))) html += "<p><strong>" + inline(m[1]) + "</strong></p>";
      else html += "<p>" + inline(l) + "</p>";
    });
    fecharLista();
    fecharTabela();
    return html;
  }

  App.IA = { responder, novaConversa, verificar, aquecer, formatar, executar, ferramentas: DEFINICOES, sistema, _lerMes: lerMes, _lerNumero: lerNumero, _chamadaNoTexto: chamadaNoTexto, ocupado: false };
})();
