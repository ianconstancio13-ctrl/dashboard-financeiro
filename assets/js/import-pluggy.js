/* =========================================================================
 * import-pluggy.js — Open Finance (Pluggy) aplicado sozinho no app
 *
 * O servidor mantém uma cópia local da Pluggy e monta um "pacote" no formato
 * do app (server/src/pluggy/pacote.js). Ao abrir o app, ao voltar para a aba
 * e a cada 30 min, se o pacote mudou, ele é aplicado SEM pré-visualização
 *. Nos bancos da Pluggy, ela é a fonte oficial:
 * - lançamentos desses bancos (inclusive os importados de outra forma) são trocados
 *   pelos da Pluggy;
 * - faturas: os meses que a Pluggy tem são sobrescritos, os outros ficam;
 *   a do mês em aberto vem marcada como estimada;
 * - parcelas desses cartões são trocadas pelas da Pluggy;
 * - investimentos: as classes que a Pluggy informa (Conta, Renda fixa...).
 * Porto Seguro e Dívidas não mudam.
 * ========================================================================= */
(function () {
  "use strict";
  const UI = App.UI, C = App.C, E = UI.el, U = App.util;

  const api = (p) => App.store.getApiBase() + "/api/pluggy" + p;
  const data = (iso) => (iso ? new Date(iso).toLocaleDateString("pt-BR") : "—");
  const dataHora = (iso) => (iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—");

  /* ---------- aplica o pacote no estado (não salva) ---------- */
  function aplicar(p) {
    const s = App.store.state;
    const rotulos = new Set(p.rotulos);
    const cartoesPluggy = new Set(p.cartoesPluggy);

    s.transactions = (s.transactions || [])
      .filter((t) => t.source !== "pluggy" && !rotulos.has(t.card))
      .concat(p.transacoes.map((t) => Object.assign({}, t, { category: App.Import.refinar(t.category, t.title, t.categoriaBanco) })));
    App.Cat.aplicarRegras(s.transactions, (t) => t.source === "pluggy"); // categorias que o usuário escolheu

    s.cards = s.cards || [];
    // Cartões que o usuário não tem mais: o banco ainda informa a conta, mas o cartão não volta para o app. As
    // compras antigas dele continuam nas estatísticas. Para mostrar de novo: tirar
    // o nome de settings.cartoesOcultos.
    const ocultos = new Set((s.settings && s.settings.cartoesOcultos) || []);
    s.cards = s.cards.filter((x) => !ocultos.has(x.name));
    for (const c of p.cartoes) {
      if (ocultos.has(c.nome)) continue;
      let card = s.cards.find((x) => x.name === c.nome || x.bank === c.nome);
      if (!card) {
        card = { id: U.uid(), name: c.nome, bank: c.nome, type: "físico", color: "#64748b", invoices: [] };
        s.cards.push(card);
      }
      const porMes = new Map((card.invoices || []).map((i) => [i.month, i]));
      // fatura inteira: valor, datas e composição (compras, pagos, antecipado, ajuste) para o detalhe
      for (const f of c.faturas) porMes.set(f.month, Object.assign({}, f, { source: "pluggy" }));
      card.invoices = [...porMes.values()].sort((a, b) => U.monthIndex(a.month) - U.monthIndex(b.month));
      if (c.limiteDisponivel != null) card.limitAvailable = c.limiteDisponivel;
      if (c.limite != null) card.limit = c.limite;
      if (c.closeDay) card.closeDay = c.closeDay;
      if (c.dueDay) card.dueDay = c.dueDay;
      card.lastSync = new Date().toISOString();
      card.lastSyncSource = "pluggy";
    }
    // parcela no dia da compra, não no dia que o banco mandou (muda quando a fatura fecha): finance.js
    App.Finance.normalizarDatasDeParcelas(s.transactions, s.cards);
    // parcelas adiantadas no app do banco: na fatura do adiantamento, não na data antiga do Open Finance
    if (App.Finance.aplicarParcelasAdiantadas) App.Finance.aplicarParcelasAdiantadas(s);

    s.installments = (s.installments || [])
      .filter((i) => !cartoesPluggy.has(i.card))
      .concat(p.parcelas.map((x) => ({ id: U.uid(), name: x.name, total: x.total, value: x.value, firstMonth: x.firstMonth, category: App.Import.refinar(x.category, x.name), card: x.card, earmark: null, source: "pluggy" })));
    App.Cat.aplicarRegrasPlanos(s.installments);

    s.investments = s.investments || [];
    for (const [classe, valor] of Object.entries(p.investimentos)) {
      let inv = s.investments.find((i) => i.class === classe && !i.manual); // os lançados à mão não mudam
      if (!inv) {
        inv = { id: U.uid(), name: classe, class: classe, amount: 0, source: "pluggy" };
        s.investments.push(inv);
      }
      inv.amount = valor;
    }

    s.bankData = s.bankData || {};
    s.bankData.pluggy = {
      versao: p.versao,
      aplicadoEm: new Date().toISOString(),
      transacoes: p.transacoes.length,
      faturas: p.cartoes.reduce((n, c) => n + c.faturas.length, 0),
      parcelas: p.parcelas.length,
      // cada conta e aplicação por trás das classes de Patrimônio: Patrimônio mostra ao tocar
      investimentos: Array.isArray(p.investimentosDetalhe) ? p.investimentosDetalhe : [],
      investimentosZerados: p.investimentosZerados || {},
    };
    return s.bankData.pluggy;
  }

  /* ---------- aviso de atraso da Pluggy ----------
   * A Pluggy deveria atualizar cada banco 1x por dia. Às vezes ela fica dias sem
   * atualizar um banco e só destrava quando o usuário abre o meu.pluggy.ai.
   * Atrasado = o servidor buscou a Pluggy e o dado dela continuava com mais de 30 h. Se foi o
   * servidor que ficou desligado, não é atraso da Pluggy (ele busca de novo ao abrir). */
  const HORAS_ATRASO = 30;
  const horasEntre = (a, b) => (new Date(b) - new Date(a)) / 36e5;
  const tempo = (h) => (h < 48 ? Math.round(h) + " horas" : Math.floor(h / 24) + " dias");
  const nomes = (l) => (l.length <= 1 ? l.join("") : l.slice(0, -1).join(", ") + " e " + l[l.length - 1]);
  const itemOk = (i) => i.status === "UPDATED" && (i.executionStatus === "SUCCESS" || i.executionStatus === "PARTIAL_SUCCESS");
  function atrasoDe(i, ultima, agora) {
    if (!i.lastUpdatedAt || !ultima || !ultima.fim) return null;
    if (horasEntre(i.lastUpdatedAt, ultima.fim) < HORAS_ATRASO) return null;
    return { banco: i.banco, desde: i.lastUpdatedAt, horas: horasEntre(i.lastUpdatedAt, agora || Date.now()) };
  }

  let situacao = { atrasados: [], comErro: [] };
  function atualizarSituacao(st) {
    if (!st || !st.disponivel) return;
    const novo = {
      atrasados: st.itens.filter(itemOk).map((i) => atrasoDe(i, st.ultima)).filter(Boolean),
      comErro: st.itens.filter((i) => !itemOk(i)).map((i) => i.banco),
    };
    const chave = (x) => JSON.stringify([x.atrasados.map((a) => a.banco + a.desde), x.comErro]);
    const mudou = chave(novo) !== chave(situacao);
    situacao = novo;
    if (mudou && App.atualizarSino) App.atualizarSino();
  }
  async function verificarAtraso() {
    if (!App.store.online) return;
    try {
      const r = await fetch(api("/status"));
      if (r.ok) atualizarSituacao(await r.json());
    } catch (e) {
      // sem servidor: não dá para saber; o aviso anterior fica como está
    }
  }
  // Avisos para o sino (app.js junta com os de Finance.alerts)
  function alertas() {
    const out = [];
    const a = situacao.atrasados;
    if (a.length) {
      const antigo = a.reduce((x, y) => (x.desde < y.desde ? x : y));
      out.push({
        level: "warn",
        title: "Open Finance atrasado: " + nomes(a.map((x) => x.banco)),
        text: "A Pluggy não atualiza desde " + dataHora(antigo.desde) + " (" + tempo(antigo.horas) + "). Faturas e saldos podem estar sem as compras mais novas. Abra o meu.pluggy.ai para destravar e depois toque em Conexões › Buscar agora.",
      });
    }
    if (situacao.comErro.length) out.push({ level: "danger", title: "Open Finance com erro: " + nomes(situacao.comErro), text: "A Pluggy está com problema nessa conexão. Veja em Conexões e no meu.pluggy.ai." });
    return out;
  }

  /* ---------- busca o pacote e aplica se mudou ---------- */
  let ocupado = false;
  async function aplicarSeNovo({ avisar = true } = {}) {
    verificarAtraso(); // a cada abertura, volta à aba e 30 min, junto com o pacote
    if (ocupado || !App.store.state || !App.store.online) return null;
    ocupado = true;
    try {
      await App.store.atualizarDoServidor(); // outro aparelho pode ter salvo depois (ex.: PDF da Porto)
      const r = await fetch(api("/pacote"));
      if (!r.ok) return null;
      const p = await r.json();
      if (!p || !p.disponivel) return null;
      const atual = (App.store.state.bankData || {}).pluggy;
      if (atual && atual.versao === p.versao) return null;
      const res = aplicar(p);
      // Parcela que alguém devolve todo mês por Pix: o Pix novo é vinculado sozinho
      if (App.Features && App.Features.vincularReembolsosRecorrentes) res.reembolsos = App.Features.vincularReembolsosRecorrentes();
      App.store.save();
      App.refresh();
      if (avisar) UI.toast("Open Finance: dados atualizados (" + res.transacoes + " lançamentos, " + res.parcelas + " parcelas).");
      return res;
    } catch (e) {
      return null;
    } finally {
      ocupado = false;
    }
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") aplicarSeNovo();
  });
  setInterval(() => aplicarSeNovo(), 30 * 60 * 1000);

  /* ---------- card de status (aba Conexões) ---------- */
  function linhaBanco(i, ultima) {
    const ok = itemOk(i);
    const atraso = ok ? atrasoDe(i, ultima) : null;
    const dias = i.consentExpiresAt ? Math.floor((new Date(i.consentExpiresAt) - new Date()) / 864e5) : null;
    const consent = i.consentExpiresAt
      ? E("span", null, data(i.consentExpiresAt), " ", dias < 0 ? C.badge("vencido", "danger") : dias < 30 ? C.badge("renove em meu.pluggy.ai", "warn") : null)
      : "—";
    const situ = !ok ? C.badge(i.status + " / " + i.executionStatus, "danger") : atraso ? C.badge("Atrasado há " + tempo(atraso.horas), "warn") : C.badge("Atualizado", "success");
    return [E("strong", { text: i.banco || "?" }), situ, dataHora(i.lastUpdatedAt), consent];
  }

  function renderCard() {
    const corpo = E("div", null, E("p", { class: "muted", text: "Carregando…" }));
    const btn = C.btn("Buscar agora", async () => {
      btn.disabled = true;
      try {
        const r = await fetch(api("/sincronizar"), { method: "POST" });
        const j = await r.json().catch(() => ({}));
        if (r.status === 403) return UI.toast("A busca na Pluggy só pode ser feita no computador.", "error");
        if (!r.ok || j.ok === false) UI.toast("Pluggy: " + (j.erro || j.error || "falha na busca"), "error");
        const res = await aplicarSeNovo({ avisar: false });
        UI.toast(res ? "Open Finance atualizado no app." : "Nada novo na Pluggy (ela atualiza os bancos 1x por dia).");
        preencher();
      } finally {
        btn.disabled = false;
      }
    }, "ghost", "download");

    async function preencher() {
      let st;
      try {
        const r = await fetch(api("/status"));
        st = r.ok ? await r.json() : null;
      } catch (e) {
        st = null;
      }
      corpo.innerHTML = "";
      if (!st) return corpo.appendChild(E("p", { class: "muted", text: "Disponível com o app aberto pelo servidor (Abrir-Financeiro.cmd)." }));
      if (!st.disponivel) return corpo.appendChild(E("p", { class: "muted", text: "Ainda não há cópia da Pluggy. Confira o .env em dashboard-financeiro-dados e use “Buscar agora”." }));
      const ap = (App.store.state.bankData || {}).pluggy;
      atualizarSituacao(st);
      corpo.appendChild(C.table(["Banco", "Situação", "Pluggy atualizou em", "Consentimento até"], st.itens.map((i) => linhaBanco(i, st.ultima))));
      if (situacao.atrasados.length) {
        corpo.appendChild(E("div", { class: "pluggy-atraso" },
          E("strong", { text: "A Pluggy está atrasada. Ela deveria atualizar os bancos sozinha 1x por dia." }),
          E("ol", null,
            E("li", null, "Abra o ", E("a", { href: "https://meu.pluggy.ai", target: "_blank", rel: "noopener", text: "meu.pluggy.ai" }), " e entre na sua conta (costuma destravar)."),
            E("li", { text: "Volte aqui e toque em “Buscar agora”." }),
            E("li", { text: "Se continuar atrasada, avise a Pluggy no Discord dela (suporte do uso pessoal)." }))));
      }
      corpo.appendChild(E("p", { class: "card-sub" },
        st.ultima ? "Última busca: " + dataHora(st.ultima.fim) + (st.ultima.ok ? "" : " (com aviso)") + ". " : "",
        ap ? "Aplicado no app em " + dataHora(ap.aplicadoEm) + ": " + ap.transacoes + " lançamentos, " + ap.faturas + " faturas, " + ap.parcelas + " parcelas." : "Ainda não aplicado no app."));
    }

    preencher();
    return C.card(
      { title: "Open Finance (Pluggy)", actions: btn },
      E("p", { class: "card-sub", text: "Os bancos conectados no Meu Pluggy atualizam sozinhos: o servidor busca a Pluggy ao abrir e a cada 6 horas, e a Pluggy atualiza os bancos 1x por dia. Se ela passar de " + HORAS_ATRASO + " horas sem atualizar um banco, o sino avisa. A fatura do mês em aberto é estimada até fechar. Empréstimos não vêm por aqui (ficam em Dívidas)." }),
      corpo
    );
  }

  App.Pluggy = { aplicar, aplicarSeNovo, renderCard, alertas, verificarAtraso, _atrasoDe: atrasoDe, _atualizarSituacao: atualizarSituacao };
})();
