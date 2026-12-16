/* =========================================================================
 * pages/assistente.js  —  Assistente financeiro
 * Com o Ollama aberto: IA local (ia-local.js), conversa livre sobre os dados do app.
 * Sem ele: as respostas prontas do ai.js, como antes.
 * ========================================================================= */
(function () {
  "use strict";
  const UI = App.UI,
    C = App.C,
    E = UI.el;

  const SUGESTOES = [
    "Como está o meu mês até agora?",
    "Onde gastei mais nos últimos 3 meses?",
    "Quanto gastei com iFood este ano?",
    "Vou ter dinheiro para as parcelas de novembro?",
    "Quais parcelas do cartão acabam primeiro?",
    "Posso comprar um celular de R$ 3.000 em 10x?",
    "Quando fico livre das dívidas?",
    "Quais cobranças se repetem todo mês?",
  ];

  App.pages = App.pages || {};
  App.pages.assistente = function () {
    const s = App.store.state;
    const primeiro = (s.profile.name || "você").split(" ")[0];
    App._chat = App._chat || [];

    const messages = E("div", { class: "chat-messages" });
    const pill = E("span", { class: "ia-pill" }, "Verificando a IA local…");
    let ultimaBolha = null;

    function conteudo(m) {
      const nos = [];
      if (m.role === "ai") {
        if (m.text) nos.push(E("div", { class: "ia-texto", html: App.IA.formatar(m.text) }));
        if (m.pensando) nos.push(E("div", { class: "ia-pensando" }, E("span", { class: "ia-dots" }, E("i"), E("i"), E("i")), E("span", { text: m.pensando })));
        if (m.fonte) nos.push(E("div", { class: "ia-fonte", text: m.fonte }));
      } else nos.push(document.createTextNode(m.text));
      return nos;
    }
    function bolha(m) {
      const corpo = E("div", { class: "msg-bubble" + (m.role === "ai" ? " msg-rich" : "") + (m.erro ? " msg-erro" : "") }, conteudo(m));
      return E("div", { class: "msg msg-" + m.role }, m.role === "ai" ? E("div", { class: "msg-avatar", html: UI.icon("ai", 18) }) : null, corpo);
    }
    function boasVindas() {
      return bolha({ role: "ai", text: "Oi, " + primeiro + "! Pergunte o que quiser sobre as suas finanças: gastos, faturas, parcelas, dívidas, metas ou se uma compra cabe no mês. Eu consulto os números do app antes de responder." });
    }
    function render() {
      UI.clear(messages);
      messages.appendChild(boasVindas());
      App._chat.forEach((m) => messages.appendChild((ultimaBolha = bolha(m))));
      chips.style.display = App._chat.length ? "none" : "";
      setTimeout(() => (messages.scrollTop = messages.scrollHeight), 30);
    }
    // durante a resposta só a última bolha muda
    function atualizarUltima(m) {
      if (!ultimaBolha || !ultimaBolha.isConnected) return;
      const corpo = ultimaBolha.querySelector(".msg-bubble");
      UI.clear(corpo);
      conteudo(m).forEach((n) => corpo.appendChild(n));
      const perto = messages.scrollHeight - messages.scrollTop - messages.clientHeight < 120;
      if (perto) messages.scrollTop = messages.scrollHeight;
    }

    const input = E("input", { class: "input chat-input", type: "text", placeholder: "Pergunte qualquer coisa sobre o seu dinheiro…" });
    const sendBtn = E("button", { class: "btn primary chat-send", title: "Enviar", html: UI.icon("send", 18), onclick: () => (App.IA.ocupado ? parar() : enviar()) });
    const novaBtn = E("button", { class: "btn ghost sm", text: "Nova conversa", onclick: () => { if (App.IA.ocupado) parar(); App._chat = []; App.IA.novaConversa(); render(); input.focus(); } });
    function botoes() {
      sendBtn.innerHTML = App.IA.ocupado ? UI.icon("x", 18) : UI.icon("send", 18);
      sendBtn.title = App.IA.ocupado ? "Parar a resposta" : "Enviar";
    }
    function parar() {
      if (App._iaCtrl) App._iaCtrl.abort();
    }

    async function enviar(texto) {
      const q = (texto != null ? texto : input.value).trim();
      if (!q || App.IA.ocupado) return;
      input.value = "";
      App._chat.push({ role: "user", text: q });
      const m = { role: "ai", text: "", pensando: "Pensando…" };
      App._chat.push(m);
      render();
      const st = await App.IA.verificar();
      if (!st.ok || !st.instalado) {
        // sem a IA local: as respostas prontas de antes
        m.pensando = null;
        m.text = App.AI.ask(q).text;
        m.fonte = "Resposta pronta · IA local desligada";
        render();
        return;
      }
      App.IA.ocupado = true;
      App._iaCtrl = new AbortController();
      botoes();
      const t0 = Date.now();
      try {
        const r = await App.IA.responder(q, {
          sinal: App._iaCtrl.signal,
          aoEscrever: (t) => { m.text = t; m.pensando = t ? null : m.pensando; atualizarUltima(m); },
          aoConsultar: (rotulo) => { m.pensando = "Consultando " + rotulo + "…"; atualizarUltima(m); },
        });
        m.text = r.texto || "Não consegui montar uma resposta. Tente perguntar de outro jeito.";
        const consultas = [...new Set(r.usadas)].length;
        m.fonte = "IA local · " + Math.round((Date.now() - t0) / 1000) + " s" + (consultas ? " · " + consultas + (consultas > 1 ? " consultas" : " consulta") + " aos seus dados" : "");
      } catch (e) {
        if (App._iaCtrl && App._iaCtrl.signal.aborted) {
          m.text = m.text || "(resposta interrompida)";
          m.fonte = "Interrompida";
        } else {
          m.text = "Não consegui falar com a IA local: " + e.message;
          m.erro = true;
        }
      } finally {
        m.pensando = null;
        App.IA.ocupado = false;
        App._iaCtrl = null;
        botoes();
        if (ultimaBolha && ultimaBolha.isConnected) atualizarUltima(m);
        if (App.current === "assistente") render();
      }
    }
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") enviar();
    });

    const chips = E("div", { class: "chips" }, SUGESTOES.map((sug) => E("button", { class: "chip", text: sug, onclick: () => enviar(sug) })));

    function mostrarStatus(st, carregando) {
      pill.className = "ia-pill " + (st.ok && st.instalado ? (carregando ? "warn" : "ok") : "off");
      pill.textContent = !st.ok
        ? "IA local desligada · respostas prontas"
        : !st.instalado
        ? "Modelo " + st.modelo + " não instalado · respostas prontas"
        : carregando
        ? "Carregando a IA na memória…"
        : "IA local pronta · " + st.modelo;
      pill.title = !st.ok ? st.erro || "" : !st.instalado ? "No terminal: ollama pull " + st.modelo : "Roda neste PC com o Ollama; nada sai do computador.";
    }

    const node = E(
      "div",
      { class: "page" },
      C.pageHeader("Assistente financeiro", "Pergunte com as suas palavras. A IA roda neste PC e consulta os números do app."),
      C.card(
        { class: "chat-card" },
        E("div", { class: "ia-topo" }, pill, novaBtn),
        messages,
        chips,
        E("div", { class: "chat-input-row" }, input, sendBtn)
      ),
      E("p", { class: "muted disclaimer" }, "ℹ️ A IA roda no seu computador com o Ollama: as perguntas e os dados não saem dele. Os números vêm dos cálculos do app, mas a IA pode interpretar errado; confira nas telas antes de decidir. Não é aconselhamento de investimento.")
    );

    render();
    botoes();
    return {
      node,
      onMount() {
        App.IA.verificar(true).then((st) => {
          const precisa = st.ok && st.instalado && !st.carregado;
          mostrarStatus(st, precisa);
          if (precisa) App.IA.aquecer().then(() => mostrarStatus(st, false));
        });
      },
    };
  };
})();
