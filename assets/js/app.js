/* =========================================================================
 * app.js  —  Shell da aplicação: navegação, rotas, tema, bootstrap
 * ========================================================================= */
(function () {
  "use strict";
  const UI = App.UI,
    E = UI.el;

  // Abas principais (menu lateral; no celular, as 4 primeiras + "Mais")
  const ROUTES = [
    { key: "dashboard", label: "Início", short: "Início", icon: "home" },
    { key: "extrato", label: "Extrato", short: "Extrato", icon: "receipt" },
    { key: "cartoes", label: "Cartões", short: "Cartões", icon: "card" },
    { key: "gastos", label: "Gastos", short: "Gastos", icon: "pie" },
    { key: "dividas", label: "Dívidas", short: "Dívidas", icon: "scale" },
    { key: "patrimonio", label: "Patrimônio", short: "Patrim.", icon: "coins" },
    { key: "planejamento", label: "Planejamento", short: "Plano", icon: "calendar" },
    { key: "conexoes", label: "Conexões", short: "Conexões", icon: "plug" },
  ];
  const FOOT = [{ key: "config", label: "Configurações", short: "Config", icon: "settings" }];
  const HIDDEN = [{ key: "assistente", label: "Assistente", icon: "sparkles" }];
  const PRIMARY = ["dashboard", "extrato", "cartoes", "gastos"];

  // Abas que juntam telas antigas como sub-abas (#/aba/sub). page = App.pages[page]
  const HUBS = {
    cartoes: { title: "Cartões", sub: "Faturas, limites e parcelamentos", tabs: [{ key: "faturas", label: "Faturas", page: "cartao" }, { key: "parcelas", label: "Parcelamentos", page: "parcelas" }] },
    gastos: { title: "Gastos", sub: "Para onde vai o seu dinheiro", tabs: [{ key: "visao", label: "Visão geral", page: "estatisticas" }, { key: "orcamento", label: "Orçamento", page: "orcamento" }, { key: "relatorios", label: "Relatórios", page: "relatorios" }] },
    patrimonio: { title: "Patrimônio", sub: "O que você tem, o que deve e a sua saúde financeira", tabs: [{ key: "visao", label: "Visão geral", page: "investimentos" }, { key: "saude", label: "Saúde financeira", page: "saude" }] },
    planejamento: { title: "Planejamento", sub: "Próximos meses, metas e renda", tabs: [{ key: "fluxo", label: "Fluxo de caixa", page: "planejamento" }, { key: "metas", label: "Metas", page: "metas" }, { key: "renda", label: "Renda", page: "movimentacoes" }, { key: "conquistas", label: "Conquistas", page: "gamificacao" }] },
  };

  // Endereços antigos -> novos (links salvos e botões das telas antigas continuam funcionando)
  const ALIASES = {
    cartao: "cartoes", parcelas: "cartoes/parcelas", investimentos: "patrimonio", metas: "planejamento/metas",
    movimentacoes: "planejamento/renda", orcamento: "gastos/orcamento", gamificacao: "planejamento/conquistas", estatisticas: "gastos", relatorios: "gastos/relatorios",
  };

  let contentEl, sidebar, overlay, navEls, bellHost, titleEl, fab, privacyBtn, privacyObserver, syncEl;
  let privacyHidden = false;
  try { privacyHidden = localStorage.getItem("financeiro_privacy_v1") === "1"; } catch (e) {}

  const moneyPattern = /(?:[+\-−]\s*)?R\$\s*[\d.]+(?:,[\d]{1,2})?(?:\s*(?:mil|mi))?/gi;

  function maskMoneyText(root) {
    if (!root) return;
    const textNodes = root.nodeType === Node.TEXT_NODE ? [root] : [];
    if (root.nodeType !== Node.TEXT_NODE) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) textNodes.push(walker.currentNode);
    }
    const matches = [];
    textNodes.forEach((node) => {
      if (!node.nodeValue || (node.parentElement && node.parentElement.closest(".privacy-value,script,style,textarea"))) return;
      moneyPattern.lastIndex = 0;
      if (moneyPattern.test(node.nodeValue)) matches.push(node);
    });
    matches.forEach((node) => {
      if (!node.parentNode) return; // o texto já foi trocado antes de o observador rodar
      const value = node.nodeValue;
      const fragment = document.createDocumentFragment();
      let cursor = 0;
      moneyPattern.lastIndex = 0;
      let match;
      while ((match = moneyPattern.exec(value))) {
        if (match.index > cursor) fragment.appendChild(document.createTextNode(value.slice(cursor, match.index)));
        const amount = E("span", { class: "privacy-value", text: match[0] });
        fragment.appendChild(amount);
        cursor = moneyPattern.lastIndex;
      }
      if (cursor < value.length) fragment.appendChild(document.createTextNode(value.slice(cursor)));
      node.parentNode.replaceChild(fragment, node);
    });
  }

  function updatePrivacyButton() {
    const label = privacyHidden ? "Mostrar valores" : "Ocultar valores";
    document.documentElement.classList.toggle("privacy-mode", privacyHidden);
    if (!privacyBtn) return;
    privacyBtn.setAttribute("title", label);
    privacyBtn.setAttribute("aria-label", label);
    privacyBtn.setAttribute("aria-pressed", privacyHidden ? "true" : "false");
    privacyBtn.innerHTML = UI.icon(privacyHidden ? "eye-off" : "eye", 20);
  }

  function togglePrivacy() {
    privacyHidden = !privacyHidden;
    try { localStorage.setItem("financeiro_privacy_v1", privacyHidden ? "1" : "0"); } catch (e) {}
    updatePrivacyButton();
  }

  App.current = "dashboard";
  App.sub = null;

  function brand() {
    return E("div", { class: "brand" }, E("div", { class: "brand-mark", html: UI.icon("wallet", 18) }), E("div", { class: "brand-text" }, E("strong", { text: "Financeiro" }), E("span", { text: "Gestão pessoal" })));
  }

  function navButton(r, inBottom) {
    const b = E("button", {
      class: (inBottom ? "tabbar-item" : "nav-item") + (App.current === r.key ? " active" : ""),
      "data-key": r.key,
      html: UI.icon(r.icon, inBottom ? 20 : 18) + "<span>" + (inBottom ? r.short : r.label) + "</span>",
      onclick: () => {
        location.hash = "#/" + r.key;
        closeDrawer();
      },
    });
    return b;
  }

  function buildShell() {
    const root = UI.qs("#app");
    UI.clear(root);
    navEls = [];

    const sideNav = E("nav", { class: "side-nav" }, ROUTES.map((r) => { const b = navButton(r, false); navEls.push(b); return b; }));
    const sideFoot = E("div", { class: "side-nav-foot" }, FOOT.map((r) => { const b = navButton(r, false); navEls.push(b); return b; }));
    sidebar = E("aside", { class: "sidebar" }, brand(), sideNav, sideFoot, E("div", { class: "sidebar-foot" }, App.store.online ? "Servidor (SQLite)" : "Somente neste navegador"));

    overlay = E("div", { class: "drawer-overlay", onclick: closeDrawer });

    const themeBtn = E("button", { class: "icon-btn topbar-theme", title: "Alternar tema", html: themeIcon(), onclick: toggleTheme });
    const burger = E("button", { class: "icon-btn burger", html: UI.icon("menu", 22), onclick: openDrawer });
    bellHost = E("div", { class: "bell-wrap" });
    privacyBtn = E("button", { class: "icon-btn topbar-privacy", onclick: togglePrivacy });
    updatePrivacyButton();
    const initials = (App.store.state.profile.name || "Financeiro").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
    const avatarEl = E("div", { class: "avatar", title: App.store.state.profile.name, onclick: () => App.go("config"), text: initials });
    titleEl = E("div", { class: "topbar-title" });
    const topbar = E("header", { class: "topbar" }, burger, titleEl, E("div", { class: "topbar-spacer" }), bellHost, privacyBtn, themeBtn, avatarEl);

    contentEl = E("main", { class: "content" });

    const mais = E("button", { class: "tabbar-item", html: UI.icon("more", 20) + "<span>Mais</span>", onclick: openDrawer });
    const bottom = E("nav", { class: "tabbar" }, ROUTES.filter((r) => PRIMARY.indexOf(r.key) >= 0).map((r) => { const b = navButton(r, true); navEls.push(b); return b; }), mais);

    fab = E("button", { class: "fab", title: "Assistente", "aria-label": "Assistente", html: UI.icon("sparkles", 22), onclick: () => App.go("assistente") });

    syncEl = E("div", { class: "sync-aviso", role: "status" });
    syncEl.hidden = true;
    const shell = E("div", { class: "shell" }, sidebar, overlay, E("div", { class: "main-col" }, topbar, syncEl, contentEl, bottom), fab);
    root.appendChild(shell);
    maskMoneyText(root);
    privacyObserver = new MutationObserver((records) => records.forEach((record) => record.addedNodes.forEach(maskMoneyText)));
    privacyObserver.observe(document.body, { childList: true, subtree: true });
  }

  /* Aviso de sincronização: com o servidor fora do ar o app mostra a cópia do
   * aparelho e avisa; o que for alterado fica guardado e é enviado quando ele volta (data.js). Se os dados
   * mudaram em outro aparelho nesse meio-tempo, ele escolhe entre usar as alterações daqui ou descartar. */
  function desenharAvisoSync() {
    if (!syncEl) return;
    const st = App.store;
    const quando = (iso) => { try { return new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); } catch (e) { return ""; } };
    const botao = (rotulo, acao) => E("button", { class: "btn ghost", type: "button", text: rotulo, onclick: acao });
    UI.clear(syncEl);
    const guardado = st.naoEnviado();
    if (guardado) {
      syncEl.className = "sync-aviso conflito";
      syncEl.append(
        E("span", { text: "Suas alterações de " + quando(guardado.em) + " não foram enviadas, porque os dados mudaram em outro aparelho. Elas estão guardadas neste aparelho." }),
        E("span", { class: "sync-acoes" },
          botao("Usar as minhas", () => UI.confirm("Usar as alterações guardadas neste aparelho? Elas passam por cima do que está no servidor agora (o servidor guarda um backup).", { okText: "Usar as minhas" })
            .then((ok) => { if (ok) st.usarNaoEnviado().then(() => UI.toast("Alterações deste aparelho enviadas.")); })),
          botao("Descartar", () => UI.confirm("Descartar as alterações guardadas neste aparelho? Não dá para desfazer.", { danger: true, okText: "Descartar" })
            .then((ok) => { if (ok) st.descartarNaoEnviado(); }))));
    } else if (!st.online) {
      syncEl.className = "sync-aviso offline";
      syncEl.append(
        E("span", { text: (st.erroEnvio ? "O servidor não aceitou o envio (erro " + st.erroEnvio + "). " : "Servidor fora do ar: você está vendo a cópia deste aparelho. ") +
          (st.pendente() ? "Há alterações suas guardadas aqui; elas são enviadas sozinhas quando o servidor voltar." : "O que você alterar fica guardado aqui e é enviado quando o servidor voltar.") }),
        E("span", { class: "sync-acoes" }, botao("Tentar agora", () => st.reconectar().then((ok) => UI.toast(ok ? "Servidor de volta." : "Ainda sem resposta do servidor.", ok ? undefined : "error")))));
    }
    syncEl.hidden = !guardado && st.online;
    const rodape = sidebar && sidebar.querySelector(".sidebar-foot");
    if (rodape) rodape.textContent = st.online ? "Servidor (SQLite)" : "Somente neste navegador";
  }

  function themeIcon() {
    return UI.icon(UI.resolvedTheme(App.store.state.settings.theme) === "dark" ? "sun" : "moon", 20);
  }
  function toggleTheme() {
    const cur = UI.resolvedTheme(App.store.state.settings.theme);
    const next = cur === "dark" ? "light" : "dark";
    App.store.state.settings.theme = next;
    App.store.save();
    UI.applyTheme(next);
    const tb = UI.qs(".topbar-theme");
    if (tb) tb.innerHTML = themeIcon();
  }

  function openDrawer() {
    sidebar.classList.add("open");
    overlay.classList.add("show");
  }
  function closeDrawer() {
    if (sidebar) sidebar.classList.remove("open");
    if (overlay) overlay.classList.remove("show");
  }

  function setActiveNav() {
    navEls.forEach((b) => b.classList.toggle("active", b.getAttribute("data-key") === App.current));
  }

  function updateBell() {
    if (!bellHost) return;
    UI.clear(bellHost);
    // Open Finance atrasado ou com erro vem primeiro: sem ele, os outros avisos usam dado velho
    const alerts = (App.Pluggy && App.Pluggy.alertas ? App.Pluggy.alertas() : []).concat(App.Finance.alerts());
    const bell = E("button", { class: "icon-btn topbar-bell", title: "Alertas", html: UI.icon("bell", 20) + (alerts.length ? '<span class="bell-badge">' + alerts.length + "</span>" : "") });
    const panel = E(
      "div",
      { class: "alerts-panel" },
      E("div", { class: "alerts-panel-head" }, E("strong", { text: "Alertas e automações" }), E("span", { class: "muted", text: alerts.length + "" })),
      alerts.length
        ? E("ul", { class: "alert-list" }, alerts.map((a) => E("li", { class: "alert alert-" + a.level }, E("span", { class: "alert-dot" }), E("div", null, E("strong", { text: a.title }), E("p", { text: a.text })))))
        : E("p", { class: "muted", style: "padding:6px 4px" }, "Tudo certo por aqui! 🎉")
    );
    bellHost.appendChild(bell);
    bellHost.appendChild(panel);
    bell.addEventListener("click", (e) => {
      e.stopPropagation();
      bellHost.classList.toggle("open");
    });
  }

  // Aba com sub-abas: cabeçalho da aba + sub-abas + a tela da sub-aba (sem o título dela)
  function renderHub(key, hub) {
    const tab = hub.tabs.find((t) => t.key === App.sub) || hub.tabs[0];
    App.sub = tab.key;
    App._embutido = true;
    let inner;
    try {
      inner = (App.pages[tab.page] || (() => ({ node: E("div") })))();
    } finally {
      App._embutido = false;
    }
    const node = E("div", { class: "page" }, App.C.pageHeader(hub.title, hub.sub), App.C.subtabs(hub.tabs, tab.key, key), inner.node);
    return { node, onMount: inner.onMount };
  }

  function renderPage(key) {
    App.Charts.destroyAll();
    App.Classif.limpar(); // as categorias podem ter mudado desde a última tela
    App.Nomes.limpar(); // e os nomes dados aos lançamentos
    if (App.Recorrencia) App.Recorrencia.limpar(); // e o que se repete (recorrente x avulsa)
    App.Finance._medCache = null; // a mediana do gasto pela conta depende das categorias
    let result;
    try {
      if (HUBS[key]) result = renderHub(key, HUBS[key]);
      else result = (App.pages[key] || App.pages.dashboard)();
    } catch (e) {
      console.error(e);
      result = { node: E("div", { class: "page" }, App.C.card({ title: "Ops" }, E("p", { text: "Erro ao renderizar esta página: " + e.message }))) };
    }
    UI.clear(contentEl);
    contentEl.appendChild(result.node);
    maskMoneyText(contentEl);
    window.scrollTo(0, 0);
    // o botão do menu clicado antes não fica com cara de selecionado
    if (document.activeElement && document.activeElement !== document.body && document.activeElement.closest(".sidebar, .tabbar")) document.activeElement.blur();
    const r = ROUTES.concat(FOOT, HIDDEN).find((x) => x.key === key);
    if (titleEl) titleEl.textContent = r ? r.label : "";
    if (fab) fab.style.display = key === "assistente" ? "none" : "";
    if (result.onMount) {
      try {
        result.onMount();
      } catch (e) {
        console.error("onMount", e);
      }
    }
    updateBell();
  }

  function route() {
    const caminho = (location.hash || "").replace(/^#\/?/, "");
    if (ALIASES[caminho.split("/")[0]]) {
      const [velho, ...resto] = caminho.split("/");
      const novo = ALIASES[velho] + (resto.length ? "/" + resto.join("/") : "");
      history.replaceState(null, "", "#/" + novo);
      return route();
    }
    const [m, sub] = caminho.split("/");
    const valido = ROUTES.concat(FOOT, HIDDEN).some((r) => r.key === m);
    App.current = valido ? m : "dashboard";
    App.sub = valido ? sub || null : null;
    closeDrawer();
    setActiveNav();
    renderPage(App.current);
  }

  App.go = (key) => {
    location.hash = "#/" + key;
  };
  App.refresh = () => renderPage(App.current);
  App.atualizarSino = () => updateBell();

  async function init() {
    await App.store.load();
    UI.applyTheme(App.store.state.settings.theme);
    buildShell();
    route();
    // aviso de servidor fora do ar / alterações guardadas, e nova tentativa ao voltar para o app
    App.store.aoMudarSync = desenharAvisoSync;
    desenharAvisoSync();
    const tentarDeNovo = () => { if (!document.hidden && (!App.store.online || App.store.pendente())) App.store.reconectar(); };
    document.addEventListener("visibilitychange", tentarDeNovo);
    window.addEventListener("online", tentarDeNovo);
    // parcelas vistas em prints da Porto viram planos (bases que importaram prints antes disso)
    if (App.ImportPorto && App.store.online && App.ImportPorto.planosDosPrints()) { App.store.save(); App.refresh(); }
    App.Pluggy.aplicarSeNovo(); // Open Finance: aplica sozinho se a Pluggy trouxe dados novos

    window.addEventListener("hashchange", route);
    window.addEventListener("themechange", () => {
      const tb = UI.qs(".topbar-theme");
      if (tb) tb.innerHTML = themeIcon();
      if (contentEl) renderPage(App.current); // recolore os gráficos
    });
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
      if (App.store.state.settings.theme === "auto") UI.applyTheme("auto");
    });
    document.addEventListener("click", () => {
      if (bellHost) bellHost.classList.remove("open");
    });
    // linhas e cartões clicáveis (C.teclado): Enter ou espaço fazem o mesmo que o toque
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const alvo = e.target;
      if (alvo && alvo.tagName !== "BUTTON" && alvo.getAttribute && alvo.getAttribute("role") === "button" && alvo.classList.contains("clickable")) { e.preventDefault(); alvo.click(); }
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
