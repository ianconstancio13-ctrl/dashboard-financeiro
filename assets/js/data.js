/* =========================================================================
 * data.js  —  Camada de dados + persistência
 * App autônomo: os dados ficam no próprio navegador (localStorage).
 * Exporta/importa JSON para backup. Versionado para migração futura.
 * ========================================================================= */
(function () {
  "use strict";
  window.App = window.App || {};

  /* ---------- Utilidades genéricas (datas, números, ids) ---------- */
  const util = {
    uid() {
      return "id_" + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
    },
    /** "YYYY-MM" do mês atual */
    currentMonth(d) {
      d = d || new Date();
      return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
    },
    /** O dia de hoje AQUI, "AAAA-MM-DD". new Date().toISOString() dá o dia de Londres: no Brasil, depois
     *  das 21h já é "amanhã" (por isso o app usa esta função). */
    hoje(d) {
      d = d || new Date();
      return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    },
    /** índice absoluto do mês: ano*12 + (mês-1) */
    monthIndex(ym) {
      const [y, m] = ym.split("-").map(Number);
      return y * 12 + (m - 1);
    },
    /** soma n meses a "YYYY-MM" */
    addMonths(ym, n) {
      const idx = util.monthIndex(ym) + n;
      const y = Math.floor(idx / 12);
      const m = (idx % 12) + 1;
      return y + "-" + String(m).padStart(2, "0");
    },
    /** diferença em meses (a - b) */
    monthDiff(a, b) {
      return util.monthIndex(a) - util.monthIndex(b);
    },
    /** "2026-06" -> "jun/26" */
    monthLabel(ym) {
      const meses = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
      const [y, m] = ym.split("-").map(Number);
      return meses[m - 1] + "/" + String(y).slice(-2);
    },
    /** "2026-06" -> "Junho de 2026" */
    monthLong(ym) {
      const meses = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
      const [y, m] = ym.split("-").map(Number);
      return meses[m - 1] + " de " + y;
    },
    clamp(v, min, max) {
      return Math.max(min, Math.min(max, v));
    },
    round2(v) {
      return Math.round((v + Number.EPSILON) * 100) / 100;
    },
  };
  App.util = util;

  /* ---------- Dados de exemplo (pessoa e valores fictícios) ----------
   * É o que aparece na primeira abertura e em Configurações › Restaurar dados de exemplo.
   * Troque pelos seus nas telas do app; nada aqui precisa ser editado no código. */
  const SCHEMA_VERSION = 3;
  const REF = util.currentMonth(); // mês de referência dinâmico (hoje)

  function seed() {
    return {
      schemaVersion: SCHEMA_VERSION,
      profile: {
        name: "Alex Exemplo",
        birthYear: 1998,
        course: "Curso de exemplo",
        university: "Instituição de exemplo",
        payday: 5,
        targetAge: 35,
      },

      // earmark: "carimba" uma receita para uma dívida ou parcela (aporte de outra pessoa que só cobre aquilo)
      incomes: [
        { id: util.uid(), name: "Salário (líquido)", amount: 4200, grossAmount: 5200, kind: "cash", recurring: true, day: 5, category: "Salário", earmark: null },
        { id: util.uid(), name: "Aporte da família (financiamento)", amount: 800, kind: "cash", recurring: true, day: 5, category: "Aporte", earmark: "aporte-financiamento" },
        { id: util.uid(), name: "Aporte da família (veículo)", amount: 130, kind: "cash", recurring: true, day: 10, category: "Aporte", earmark: "aporte-veiculo" },
        { id: util.uid(), name: "Vale Refeição (VR)", amount: 700, kind: "benefit", recurring: true, day: 1, category: "Benefício", earmark: null },
        { id: util.uid(), name: "Vale Alimentação (VA)", amount: 400, kind: "benefit", recurring: true, day: 1, category: "Benefício", earmark: null },
      ],

      // method: "cash" (débito/pix/boleto) | "card" (entra na fatura) | "vr" (pago com VR/VA)
      fixedExpenses: [
        { id: util.uid(), name: "Transporte", amount: 180, category: "Transporte", method: "cash", day: 1 },
        { id: util.uid(), name: "Academia", amount: 100, category: "Saúde", method: "card", day: 20 },
        { id: util.uid(), name: "Plano de celular", amount: 45, category: "Contas", method: "card", day: 12 },
        { id: util.uid(), name: "Streaming de música", amount: 24, category: "Assinaturas", method: "card", day: 8 },
        { id: util.uid(), name: "Streaming de vídeo", amount: 40, category: "Assinaturas", method: "card", day: 15 },
      ],

      variableExpenses: [
        { id: util.uid(), name: "Alimentação", amount: 600, category: "Alimentação", method: "vr" },
        { id: util.uid(), name: "Lazer", amount: 150, category: "Lazer", method: "cash" },
        { id: util.uid(), name: "Compras", amount: 300, category: "Compras", method: "card" },
        { id: util.uid(), name: "Viagens", amount: 0, category: "Viagens", method: "cash" },
      ],

      // Cartões de crédito (multi-cartão). Cada um com suas faturas.
      cards: [
        {
          id: util.uid(),
          name: "Nubank",
          bank: "Nubank",
          type: "físico",
          color: "#820ad1",
          closeDay: 3,
          dueDay: 10,
          invoices: [
            { month: util.addMonths(REF, -3), amount: 1180 },
            { month: util.addMonths(REF, -2), amount: 1320 },
            { month: util.addMonths(REF, -1), amount: 1250 },
            { month: REF, amount: 1290 },
          ],
        },
        {
          id: util.uid(),
          name: "Porto Seguro",
          bank: "Porto Seguro",
          type: "físico + virtual",
          color: "#0a4ea2",
          closeDay: 8,
          dueDay: 15,
          invoices: [
            { month: util.addMonths(REF, -2), amount: 640 },
            { month: util.addMonths(REF, -1), amount: 710 },
            { month: REF, amount: 680 },
          ],
        },
      ],

      // Parcelas dos cartões: total de parcelas, valor de cada uma e o mês da 1ª
      installments: [
        { id: util.uid(), name: "Notebook", total: 12, value: 210, firstMonth: util.addMonths(REF, -4), category: "Eletrônicos", card: "Nubank", earmark: null },
        { id: util.uid(), name: "Cadeira de escritório", total: 6, value: 75, firstMonth: util.addMonths(REF, -2), category: "Compras", card: "Nubank", earmark: null },
        { id: util.uid(), name: "Fone de ouvido", total: 4, value: 60, firstMonth: util.addMonths(REF, -1), category: "Eletrônicos", card: "Nubank", earmark: null },
        { id: util.uid(), name: "Seguro do carro", total: 10, value: 130, firstMonth: util.addMonths(REF, -3), category: "Veículo", card: "Porto Seguro", earmark: "aporte-veiculo" },
        { id: util.uid(), name: "Passagem aérea", total: 6, value: 110, firstMonth: REF, category: "Viagens", card: "Porto Seguro", earmark: null },
        { id: util.uid(), name: "Óculos", total: 5, value: 90, firstMonth: util.addMonths(REF, -1), category: "Saúde", card: "Porto Seguro", earmark: null },
      ],

      // Dívidas de prazo mais longo (separadas das compras parceladas do cartão)
      debts: [
        {
          id: util.uid(),
          name: "Financiamento (exemplo)",
          kind: "financiamento",
          institution: "Banco Exemplo",
          earmark: "aporte-financiamento",
          paidBy: "Família",
          monthly: 900,
          total: 24,
          firstMonth: util.addMonths(REF, -8),
          dueDay: 12,
          contractValue: 18000,
        },
        {
          id: util.uid(),
          name: "Empréstimo pessoal (exemplo)",
          kind: "emprestimo",
          institution: "Banco Exemplo",
          earmark: null,
          paidBy: "Você",
          monthly: 260,
          total: 12,
          firstMonth: util.addMonths(REF, -4),
          dueDay: 20,
          contractValue: 2700,
        },
      ],

      goals: {
        emergency: {
          target: 25000,
          current: 4000, // editável — saldo atual da reserva
          suggested: ["Tesouro Selic", "CDB 100%+ CDI"],
        },
        property: {
          target: 350000,
          location: "Centro",
          sizeM2: 50,
          downPaymentPct: 0.2,
          financeAnnualInterest: 0.11, // juros do financiamento imobiliário
          financeTermYears: 30,
          appreciationPct: 0.06, // valorização anual do imóvel
        },
        fire: {
          target: 1000000, // meta de independência financeira
          safeWithdrawal: 0.04, // regra dos 4% (renda passiva segura)
        },
        // Metas personalizadas. Cada uma com aportes "carimbados" (PLR/13º/FGTS).
        custom: [], // { id, name, target, deadline:"YYYY-MM", allocations:[{id,type,month,amount}] }
      },

      // Patrimônio por classe de ativo (consolidado)
      investments: [
        { id: util.uid(), name: "Conta corrente", class: "Conta", amount: 1200 },
        { id: util.uid(), name: "Renda fixa (Tesouro/CDB)", class: "Renda fixa", amount: 3500 },
        { id: util.uid(), name: "Ações / FIIs", class: "Ações", amount: 800 },
        { id: util.uid(), name: "Criptomoedas", class: "Cripto", amount: 0 },
        { id: util.uid(), name: "Previdência privada", class: "Previdência", amount: 0 },
      ],

      // transações importadas (Open Finance, PDF, CSV) — alimentam extrato, gastos e rankings
      transactions: [],

      // patrimônio líquido (mantido p/ compatibilidade; o real é calculado de investments + reserva)
      currentNetWorth: 0,

      // Rendas sazonais: PLR, 13º e saque-aniversário do FGTS (editáveis em Planejamento › Renda)
      seasonal: {
        plr: { label: "PLR", total: 4000, parcelas: [{ month: 4, pct: 0.5 }, { month: 10, pct: 0.5 }] },
        decimoTerceiro: { label: "13º salário", total: 5200, parcelas: [{ month: 11, pct: 0.5 }, { month: 12, pct: 0.5 }] },
        fgts: { label: "FGTS (saque-aniversário)", saldoRetido: 2000, saldoExterno: 0, aporteMensalRetido: 416, mesBase: 6 },
        salarioBase: 5200, // bruto, base do 13º
      },

      settings: {
        theme: "auto", // "auto" | "light" | "dark"
        currency: "BRL",
        referenceMonth: REF,
        assumedAnnualReturn: 0.1, // rendimento dos investimentos (Selic/CDI)
        appUrl: "",
      },
    };
  }

  /* ---------- Persistência ---------- */
  const KEY = "financeiro_v1";

  let ajustado = false; // a última migração mudou dados que precisam ir para o servidor
  function migrate(data) {
    ajustado = false;
    if (!data || typeof data !== "object") return seed();

    // Upgrade de versão: estado salvo de versão antiga é RE-SEMEADO. Aplicamos os dados corretos uma vez,
    // preservando apenas as preferências do usuário.
    if (!data.schemaVersion || data.schemaVersion < SCHEMA_VERSION) {
      const fresh = seed();
      const s = data.settings || {};
      if (s.theme) fresh.settings.theme = s.theme;
      if (s.appUrl) fresh.settings.appUrl = s.appUrl;
      if (typeof s.assumedAnnualReturn === "number") fresh.settings.assumedAnnualReturn = s.assumedAnnualReturn;
      // preserva valores realmente inseridos pelo usuário (investimentos/reserva), se houver
      if (Array.isArray(data.investments) && data.investments.some((i) => i.amount > 0)) fresh.investments = data.investments;
      if (data.goals && data.goals.emergency && data.goals.emergency.current > 0) fresh.goals.emergency.current = data.goals.emergency.current;
      if (Array.isArray(data.transactions)) fresh.transactions = data.transactions;
      fresh.settings.referenceMonth = util.currentMonth();
      return fresh;
    }

    // --- Mesma versão: garante campos e atualiza o mês de referência ---
    const base = seed();
    data.settings = Object.assign({}, base.settings, data.settings || {});
    data.profile = Object.assign({}, base.profile, data.profile || {});
    data.goals = data.goals || base.goals;
    data.goals.emergency = Object.assign({}, base.goals.emergency, data.goals.emergency || {});
    data.goals.property = Object.assign({}, base.goals.property, data.goals.property || {});
    data.goals.fire = Object.assign({ target: 1000000, safeWithdrawal: 0.04 }, data.goals.fire || {});
    if (!Array.isArray(data.goals.custom)) data.goals.custom = [];
    if (!Array.isArray(data.cards)) data.cards = base.cards;
    if (!Array.isArray(data.debts)) data.debts = base.debts;
    if (!Array.isArray(data.investments)) data.investments = base.investments;
    if (!Array.isArray(data.transactions)) data.transactions = [];
    if (typeof data.currentNetWorth !== "number") data.currentNetWorth = 0;
    // Orçamento: limites por categoria e o gasto previsto pela conta, que antes vinha
    // das listas de despesas fixas/variáveis em dinheiro (o valor é mantido na migração)
    if (!data.budgets || typeof data.budgets !== "object") data.budgets = {};
    if (!data.atipicos || typeof data.atipicos !== "object" || Array.isArray(data.atipicos)) data.atipicos = {}; // gastos atípicos
    if (typeof data.settings.gastoConta !== "number") {
      const emDinheiro = (arr) => (arr || []).filter((e) => e.method === "cash").reduce((s, e) => s + (e.amount || 0), 0);
      data.settings.gastoConta = util.round2(emDinheiro(data.fixedExpenses) + emDinheiro(data.variableExpenses));
    }
    if (!data.seasonal) data.seasonal = base.seasonal;
    else { data.seasonal = Object.assign({}, base.seasonal, data.seasonal); } // garante subcampos novos
    // Categoria Roupas: lojas de roupa guardadas como "Compras" (idempotente; não mexe na
    // categoria escolhida à mão). Sem subir SCHEMA_VERSION: versão nova RE-SEMEIA o estado.
    if (window.App && App.Import && App.Import.recategorizarRoupas && App.Import.recategorizarRoupas(data) > 0) ajustado = true;
    // Prints da Porto: compra pendente que já aparece lançada na mesma fatura sai. Idempotente; o que o usuário
    // escolheu na pendente passa para a lançada.
    if (window.App && App.ImportPorto && App.ImportPorto.limparPendentesRepetidas && App.ImportPorto.limparPendentesRepetidas(data) > 0) ajustado = true;
    // Desconto de juros da antecipação: crédito em parcela vira "Tarifas e juros" e abate a cobrança
    if (window.App && App.ImportPorto && App.ImportPorto.descontosDeAntecipacao && App.ImportPorto.descontosDeAntecipacao(data) > 0) ajustado = true;
    // Gasto previsto pela conta automático: a mediana real no lugar do valor fixo, que ficou defasado. Ele pode
    // voltar para o fixo no Orçamento (false fica guardado).
    if (data.settings.gastoContaAuto === undefined) { data.settings.gastoContaAuto = true; ajustado = true; }
    // Serviços digitais pelo tipo: só o automático muda; o que o usuário escolheu vira sugestão na lista
    if (window.App && App.Import && App.Import.recategorizarDigitais && App.Import.recategorizarDigitais(data) > 0) ajustado = true;
    // Parcela no dia da compra (finance.js dataDaParcela): idempotente, guarda a data do banco
    if (window.App && App.Finance && App.Finance.normalizarDatasDeParcelas && App.Finance.normalizarDatasDeParcelas(data.transactions, data.cards) > 0) ajustado = true;
    // Reajuste de salário combinado para um mês: quando o mês chega, vira o valor da receita (líquido e bruto) e o
    // "reajuste" sai. Antes disso, finance.js usa rendaNoMes.
    (data.incomes || []).forEach((i) => {
      const r = i.reajuste;
      if (!r || !r.desde || util.currentMonth() < r.desde) return;
      if (typeof r.amount === "number") i.amount = r.amount;
      if (Number(r.grossAmount) > 0) i.grossAmount = Number(r.grossAmount);
      delete i.reajuste;
      ajustado = true;
    });
    data.settings.referenceMonth = util.currentMonth();
    return data;
  }

  /* ---------- Sincronização com o backend (opcional) ---------- */
  const API_BASE_KEY = "financeiro_api_base";
  const USER_ID = "default";
  function apiBase() {
    // "" = mesma origem (quando o app é servido pelo Express).
    return localStorage.getItem(API_BASE_KEY) || "";
  }
  function apiUrl(p) {
    return apiBase() + "/api" + p;
  }
  function readLocal() {
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }
  function writeLocal(state) {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
      return true;
    } catch (e) {
      console.error("localStorage indisponível", e);
      return false;
    }
  }

  /* Alteração que o servidor ainda não tem.
   *   PENDENTE  { desde, base }: há alteração local não enviada; base = a versão do servidor em que ela se
   *             apoia. Se o servidor continua nessa versão quando volta, a alteração local é a mais nova: envia.
   *   VERSAO    a última versão do servidor que este aparelho recebeu (para quem abre o app já sem servidor).
   *   GUARDADO  { em, state }: o servidor mudou em outro aparelho E havia alteração local. Fica a versão do
   *             servidor e a daqui é guardada: o usuário escolhe usar ou descartar (aviso no topo do app). */
  const PENDENTE_KEY = "financeiro_pendente_v1";
  const VERSAO_KEY = "financeiro_versao_v1";
  const GUARDADO_KEY = "financeiro_nao_enviado_v1";
  const lerJSON = (k) => { try { const r = localStorage.getItem(k); return r ? JSON.parse(r) : null; } catch (e) { return null; } };
  const gravarJSON = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
  const NOVA_TENTATIVA_MS = 20000;

  const store = {
    state: null,
    online: false, // true quando conectado ao servidor (SQLite)
    updatedAt: null, // versão do servidor que este aparelho tem (evita sobrescrever outro aparelho)
    aoMudarSync: null, // o app põe aqui a função que redesenha o aviso de sincronização
    _pushTimer: null,

    /** Há alteração deste aparelho que o servidor ainda não tem? ({ desde, base } ou null) */
    pendente() { return lerJSON(PENDENTE_KEY); },
    /** Alterações que perderam para outro aparelho e estão guardadas ({ em } ou null) */
    naoEnviado() { const g = lerJSON(GUARDADO_KEY); return g && g.state ? { em: g.em || null } : null; },
    _versao(v) { this.updatedAt = v || null; gravarJSON(VERSAO_KEY, this.updatedAt); },
    _avisar() { if (typeof this.aoMudarSync === "function") { try { this.aoMudarSync(); } catch (e) {} } },
    _marcarPendente() { if (!lerJSON(PENDENTE_KEY)) gravarJSON(PENDENTE_KEY, { desde: new Date().toISOString(), base: this.updatedAt }); },
    // os dois lados mudaram: guarda o que este aparelho tinha (se não couber no navegador, não há o que fazer)
    _guardarNaoEnviado(state, desde) {
      const ok = gravarJSON(GUARDADO_KEY, { em: desde || new Date().toISOString(), state });
      gravarJSON(PENDENTE_KEY, null);
      return ok;
    },

    /** Carrega do servidor (se houver) e cai para localStorage offline. */
    async load() {
      const local = readLocal();
      const pend = lerJSON(PENDENTE_KEY);
      try {
        const res = await fetch(apiUrl("/state"), { headers: { "x-user-id": USER_ID } });
        if (!res.ok) throw new Error("HTTP " + res.status);
        const j = await res.json();
        this.online = true;
        this._versao(j && j.updatedAt);
        if (j && j.state) {
          if (pend && local && pend.base === this.updatedAt) {
            // o servidor não mudou desde a última sincronização deste aparelho: o que ficou aqui é o mais novo
            this.state = migrate(local);
            writeLocal(this.state);
            this._pushNow();
          } else {
            if (pend && local) this._guardarNaoEnviado(local, pend.desde); // mudou lá e aqui: ele escolhe
            const oldVer = j.state.schemaVersion || 0;
            this.state = migrate(j.state);
            writeLocal(this.state);
            // se a migração elevou a versão ou ajustou dados, persiste o estado corrigido no servidor
            if ((this.state.schemaVersion || 0) !== oldVer || ajustado) this._pushNow();
          }
        } else {
          // servidor ainda vazio: aproveita dados locais (ou semente) e envia
          this.state = migrate(local || seed());
          writeLocal(this.state);
          this._pushNow();
        }
      } catch (e) {
        // sem servidor disponível -> modo offline (localStorage), com a última versão que este aparelho viu
        this.online = false;
        this.updatedAt = lerJSON(VERSAO_KEY);
        this.state = migrate(local || seed());
        writeLocal(this.state);
        this._tentarDepois();
      }
      this._avisar();
      return this.state;
    },

    /** Grava local na hora e sincroniza com o servidor em segundo plano. */
    save() {
      writeLocal(this.state);
      this._marcarPendente();
      this._schedulePush();
      return true;
    },

    _schedulePush() {
      clearTimeout(this._pushTimer);
      this._pushTimer = setTimeout(() => { this._pushTimer = null; this._pushNow(); }, 400);
    },
    async _pushNow() {
      // um envio por vez: a versão de base de um depende da resposta do anterior
      if (this._enviando) { this._enviarDeNovo = true; return; }
      this._enviando = true;
      try {
        const res = await fetch(apiUrl("/state"), {
          method: "PUT",
          headers: { "Content-Type": "application/json", "x-user-id": USER_ID },
          body: JSON.stringify({ state: this.state, baseUpdatedAt: this.updatedAt }),
        });
        if (res.status === 409) {
          this._enviarDeNovo = false;
          // outro aparelho salvou antes: guarda o que este tinha e carrega a versão nova
          const pend = lerJSON(PENDENTE_KEY);
          const guardou = pend ? this._guardarNaoEnviado(this.state, pend.desde) : false;
          await this.atualizarDoServidor({ forcar: true });
          if (App.UI) App.UI.toast(guardou ? "Os dados tinham mudado em outro aparelho: carreguei a versão mais nova. Suas alterações ficaram guardadas: veja o aviso no topo." : "Os dados tinham mudado em outro aparelho: carreguei a versão mais nova. Se a sua última alteração sumiu, refaça.", "error");
          return;
        }
        this.online = res.ok;
        this.erroEnvio = res.ok ? null : res.status; // o servidor respondeu, mas recusou (ex.: 413, 500)
        if (res.ok) {
          const j = await res.json();
          if (j.updatedAt) this._versao(j.updatedAt);
          // enviado: nada pendente, a não ser que já haja outra alteração esperando (que parte desta versão)
          const mais = this._enviarDeNovo || this._pushTimer;
          const pend = lerJSON(PENDENTE_KEY);
          if (pend) gravarJSON(PENDENTE_KEY, mais ? Object.assign(pend, { base: this.updatedAt }) : null);
        } else this._tentarDepois();
      } catch (e) {
        this.online = false;
        this._tentarDepois();
      } finally {
        this._enviando = false;
        this._avisar();
        if (this._enviarDeNovo) { this._enviarDeNovo = false; this._pushNow(); }
      }
    },

    // O servidor não respondeu: tenta de novo sozinho
    _tentarDepois() {
      if (this._novaTentativa) return;
      this._novaTentativa = setTimeout(() => { this._novaTentativa = null; this.reconectar(); }, NOVA_TENTATIVA_MS);
      if (this._novaTentativa && this._novaTentativa.unref) this._novaTentativa.unref(); // não segura os testes (Node)
    },
    /** Fala com o servidor de novo: envia o que ficou pendente ou traz o que mudou lá. true = respondeu. */
    async reconectar() {
      if (this._enviando) return false;
      try {
        const res = await fetch(apiUrl("/state"), { headers: { "x-user-id": USER_ID } });
        if (!res.ok) throw new Error("HTTP " + res.status);
        const j = await res.json();
        this.online = true;
        const pend = lerJSON(PENDENTE_KEY);
        const versaoLa = (j && j.updatedAt) || null;
        if (pend) {
          if (!j || !j.state || versaoLa === pend.base) {
            this._versao(versaoLa);
            await this._pushNow(); // o servidor está como este aparelho deixou: as alterações daqui entram
          } else {
            this._guardarNaoEnviado(this.state, pend.desde);
            this.state = migrate(j.state);
            this._versao(versaoLa);
            writeLocal(this.state);
            if (App.refresh) App.refresh();
          }
        } else if (j && j.state && versaoLa !== this.updatedAt) {
          this.state = migrate(j.state);
          this._versao(versaoLa);
          writeLocal(this.state);
          if (App.refresh) App.refresh();
        }
        this._avisar();
        return true;
      } catch (e) {
        this.online = false;
        this._avisar();
        this._tentarDepois();
        return false;
      }
    },
    /** Põe de volta as alterações guardadas (passam por cima do que está no servidor, que fica no backup dele). */
    async usarNaoEnviado() {
      const g = lerJSON(GUARDADO_KEY);
      if (!g || !g.state) return false;
      this.state = migrate(g.state);
      writeLocal(this.state);
      gravarJSON(GUARDADO_KEY, null);
      gravarJSON(PENDENTE_KEY, { desde: g.em || new Date().toISOString(), base: this.updatedAt });
      await this._pushNow();
      if (App.refresh) App.refresh();
      this._avisar();
      return true;
    },
    descartarNaoEnviado() {
      gravarJSON(GUARDADO_KEY, null);
      this._avisar();
    },

    /** Traz a versão do servidor se outro aparelho salvou depois (ao voltar para o app). */
    async atualizarDoServidor({ forcar = false } = {}) {
      // sem forçar, não troca o estado se há alteração local esperando envio
      if (!forcar && (!this.online || this._enviando || this._pushTimer || lerJSON(PENDENTE_KEY))) return false;
      try {
        const res = await fetch(apiUrl("/state"), { headers: { "x-user-id": USER_ID } });
        if (!res.ok) return false;
        const j = await res.json();
        if (!j || !j.state || (j.updatedAt === this.updatedAt && !forcar)) return false;
        this.state = migrate(j.state);
        this._versao(j.updatedAt);
        writeLocal(this.state);
        if (App.refresh) App.refresh();
        return true;
      } catch (e) {
        return false;
      }
    },

    reset() {
      this.state = seed();
      writeLocal(this.state);
      this._pushNow();
      return this.state;
    },

    /** exporta tudo como objeto p/ backup */
    exportData() {
      return JSON.parse(JSON.stringify(this.state));
    },

    importData(obj) {
      if (!obj || typeof obj !== "object") throw new Error("Arquivo inválido.");
      this.state = migrate(obj);
      writeLocal(this.state);
      this._marcarPendente();
      this._schedulePush();
      return this.state;
    },

    setApiBase(url) {
      if (url) localStorage.setItem(API_BASE_KEY, String(url).replace(/\/+$/, ""));
      else localStorage.removeItem(API_BASE_KEY);
    },
    getApiBase() {
      return apiBase();
    },
  };

  App.store = store;
  App.seed = seed;
})();
