/* =========================================================================
 * components.js  —  Construtores de UI reutilizados pelas páginas
 * ========================================================================= */
(function () {
  "use strict";
  const UI = App.UI;
  const E = UI.el;

  // Clicável também pelo teclado: com isto o Tab chega na linha; Enter ou espaço abrem (app.js)
  const teclado = (onClick) => (onClick ? { role: "button", tabindex: "0" } : null);

  const C = {
    teclado,
    pageHeader(title, subtitle, actions) {
      // Dentro de uma sub-aba (App._embutido), o título é o da aba principal: fica só a barra de ações.
      if (App._embutido) return E("div", { class: "page-head embedded" }, actions ? E("div", { class: "page-actions" }, actions) : null);
      return E(
        "div",
        { class: "page-head" },
        E("div", null, E("h1", { class: "page-title", text: title }), subtitle ? E("p", { class: "page-sub", text: subtitle }) : null),
        actions ? E("div", { class: "page-actions" }, actions) : null
      );
    },

    /** Indicador grande. o: {label, value, sub, lines:[[rótulo, valor]], feature, onClick, extra} */
    kpi(o) {
      return E(
        "div",
        Object.assign({ class: "kpi" + (o.feature ? " feature" : "") + (o.onClick ? " clickable" : ""), onclick: o.onClick || null }, teclado(o.onClick)),
        E("div", { class: "kpi-label" }, E("span", { text: o.label }), o.extra || null,
          o.info ? E("button", { class: "icon-btn kpi-info", type: "button", title: "Como é calculado", "aria-label": "Como é calculado", onclick: (e) => { e.stopPropagation(); UI.modal({ title: "Como é calculado", content: E("p", { class: "muted", text: o.info }) }); }, html: UI.icon("info", 16) }) : null),
        E("div", { class: "kpi-value", text: o.value }),
        o.sub ? E("div", { class: "kpi-sub", text: o.sub }) : null,
        o.lines && o.lines.length ? E("div", { class: "kpi-foot" }, o.lines.map(([k, v]) => E("div", { class: "kpi-line" }, E("span", { text: k }), E("span", { text: v })))) : null
      );
    },

    /** Título de seção sem moldura, com ação opcional (ex.: "ver tudo"). */
    section(title, action) {
      return E("div", { class: "section" }, E("h2", { text: title }), action || null);
    },

    linkBtn(label, onClick) {
      return E("button", { class: "link-btn", onclick: onClick, html: UI.escapeHtml(label) + UI.icon("chevron", 15) });
    },

    /** Bolinha de confiança: verde = alta, amarela = média, vermelha = baixa. */
    ponto(nivel, titulo) {
      if (!nivel) return null;
      const texto = titulo || "Confiança " + App.Classif.NIVEIS[nivel].toLowerCase();
      return E("span", { class: "ponto " + nivel, role: "img", "aria-label": texto, title: texto });
    },

    /** Bolinha com o nome do nível ao lado. */
    nivel(nivel, complemento) {
      return E("span", { class: "nivel" }, C.ponto(nivel), App.Classif.NIVEIS[nivel] + (complemento || ""));
    },

    /** Campos de C.hbars com a bolinha de confiabilidade de uma categoria. */
    grauCategoria(nome) {
      const c = App.Classif.categoria(nome);
      return c ? { ponto: c.nivel, pontoTitulo: "Confiabilidade " + App.Classif.NIVEIS[c.nivel].toLowerCase() + " (" + c.base + "): " + c.texto } : {};
    },

    /** Legenda das bolinhas; o link (se pedido) abre a confiabilidade de cada categoria. */
    legendaConfianca(semLink) {
      const item = (n) => E("span", null, C.ponto(n), App.Classif.NIVEIS[n]);
      return E("div", { class: "legenda-confianca" }, "Confiabilidade:", item("alta"), item("media"), item("baixa"),
        semLink ? null : E("button", { class: "legenda-link", type: "button", text: "ver todas", onclick: () => App.Extrato.verConfiabilidade() }));
    },

    /** Linha estilo app de banco. o: {icone, cor, titulo, sub, ponto, pontoTitulo, valor, valorSub, entrada, apagado, tags, onClick} */
    row(o) {
      return E(
        "div",
        Object.assign({ class: "row" + (o.onClick ? " clickable" : ""), onclick: o.onClick || null }, teclado(o.onClick)),
        E("div", { class: "row-ic", style: o.cor ? "--cat:" + o.cor : null, html: o.iconeHtml || null, text: o.iconeHtml ? null : o.icone || "•" }),
        E("div", { class: "row-main" },
          E("div", { class: "row-title", title: o.dica || o.titulo }, o.titulo, (o.tags || []).map((t) => E("span", { class: "tag " + (t.tom || ""), text: t.texto }))),
          o.sub ? E("div", { class: "row-sub" }, o.ponto ? C.ponto(o.ponto, o.pontoTitulo) : null, o.sub) : null),
        E("div", { class: "row-val" + (o.entrada ? " in" : "") + (o.apagado ? " muted" : "") }, o.valor, (Array.isArray(o.valorSub) ? o.valorSub : [o.valorSub]).filter(Boolean).map((x) => E("small", { text: x })))
      );
    },

    /** Linha de um lançamento do app (transactions[]). opts.comData: a data embaixo do valor (lista sem dias). */
    txRow(t, onClick, opts) {
      const cat = App.Cat.info(t.category);
      const entrada = t.amount < 0;
      // Bolinha = confiança na categoria; ✓ = confirmada pelo usuário; "sugestão" = parece ser outra (só muda se
      // ele confirmar)
      const confirmada = App.Classif.status(t).confirmada;
      const tags = [];
      // prevista: parcela de um dia que ainda não chegou (já diz que o banco ainda não cobrou)
      if (App.Finance.prevista(t)) tags.push({ texto: "prevista" });
      else if (t.pending) tags.push({ texto: "pendente", tom: "warn" });
      if (App.Classif.sugestao(t)) tags.push({ texto: "sugestão", tom: "brand" });
      // crédito numa parcela: o banco devolveu os juros de uma antecipação
      if (t.amount < 0 && t.parcela && t.category === "Tarifas e juros") tags.push({ texto: "desconto da antecipação", tom: "brand" });
      // Pix no crédito: o Pix é a compra; a cobrança no cartão só paga o crédito (não é gasto)
      if (t.pixNoCredito) tags.push({ texto: "Pix no crédito", tom: "brand" });
      else if (t.cobrancaDePix) tags.push({ texto: "paga um Pix no crédito" });
      // Pix/TED para outra pessoa ainda como Transferência: fora dos gastos até ganhar categoria
      if (App.Finance.transferenciaForaDosGastos && App.Finance.transferenciaForaDosGastos(t)) tags.push({ texto: "fora dos gastos", tom: "warn" });
      // marcado como atípico: fora de Gastos
      if (App.Finance.ehAtipico && App.Finance.ehAtipico(t)) tags.push({ texto: "atípico" });
      return C.row({
        icone: cat.icone, cor: cat.cor, titulo: App.Nomes.de(t), dica: App.Nomes.personalizado(t) ? App.Nomes.de(t) + " · no banco: " + t.title : null,
        sub: (confirmada ? "✓ " : "") + cat.nome + " · " + (t.card || "—") + (App.Recorrencia && App.Recorrencia.recorrente(t) ? " · recorrente" : ""), // recorrência: separada da categoria
        ponto: App.Classif.nivelDe(t), pontoTitulo: confirmada ? "Confirmada por você" : null,
        valor: (entrada ? "+ " : "− ") + UI.money(Math.abs(t.amount)).replace("-", ""),
        valorSub: [opts && opts.comData && t.date ? new Date(t.date + "T12:00:00").toLocaleDateString("pt-BR") : null, App.Finance.totalDaCompra(t) ? "total " + UI.money(App.Finance.totalDaCompra(t)) : null],
        entrada, tags,
        onClick,
      });
    },

    /** Barras horizontais. itens: [{nome, valor, cor, sub, ponto, pontoTitulo, onClick}] */
    hbars(itens, opts) {
      opts = opts || {};
      const max = Math.max(1, ...itens.map((i) => Math.abs(i.valor)));
      return E("div", { class: "hbar-list" }, itens.map((i) =>
        E("div", Object.assign({ class: "hbar" + (i.onClick ? " clickable" : ""), style: "--cat:" + (i.cor || "var(--brand)"), onclick: i.onClick || null }, teclado(i.onClick)),
          E("div", { class: "hbar-name" }, i.ponto ? C.ponto(i.ponto, i.pontoTitulo) : E("span", { class: "dot" }), E("span", { text: i.nome })),
          E("div", { class: "hbar-val" }, opts.formato ? opts.formato(i.valor) : UI.money(i.valor), i.sub ? E("small", { text: i.sub }) : null),
          E("div", { class: "hbar-track" }, E("div", { class: "hbar-fill", style: "width:" + Math.max(2, (Math.abs(i.valor) / max) * 100).toFixed(1) + "%" })))));
    },

    /** Chips de escolha única. opcoes: [{valor, rotulo}] */
    chips(opcoes, atual, aoMudar) {
      return E("div", { class: "chips" }, opcoes.map((o) => E("button", { class: "chip" + (o.valor === atual ? " active" : ""), text: o.rotulo, onclick: () => aoMudar(o.valor) })));
    },

    /** Sub-abas de uma aba principal (#/aba/sub). */
    subtabs(abas, atual, base) {
      return E("div", { class: "subtabs" }, abas.map((a) => E("button", { class: "subtab" + (a.key === atual ? " active" : ""), text: a.label, onclick: () => App.go(base + "/" + a.key) })));
    },

    card(opts, ...children) {
      opts = opts || {};
      const head =
        opts.title || opts.actions
          ? E("div", { class: "card-head" }, E("h3", { class: "card-title", text: opts.title || "" }), opts.actions ? E("div", { class: "card-actions" }, opts.actions) : null)
          : null;
      return E("section", { class: "card " + (opts.class || "") }, head, E("div", { class: "card-content" }, children));
    },

    stat(o) {
      const trend =
        o.trend != null
          ? E("span", { class: "stat-trend " + (o.trend >= 0 ? "up" : "down") }, (o.trend >= 0 ? "▲ " : "▼ ") + Math.abs(o.trend).toFixed(1) + "%")
          : null;
      return E(
        "div",
        { class: "stat tone-" + (o.tone || "default") },
        E("div", { class: "stat-icon", html: o.icon ? UI.icon(o.icon, 20) : "" }),
        E("div", { class: "stat-main" }, E("div", { class: "stat-label" }, o.label, trend), E("div", { class: "stat-value", text: o.value }), o.sub ? E("div", { class: "stat-sub", text: o.sub }) : null)
      );
    },

    grid(cls, ...children) {
      return E("div", { class: "grid " + (cls || "") }, children);
    },

    badge(text, tone) {
      return E("span", { class: "badge tone-" + (tone || "default"), text: text });
    },

    progress(value, max, opts) {
      opts = opts || {};
      const p = max > 0 ? Math.min(100, (value / max) * 100) : 0;
      return E(
        "div",
        { class: "progress-wrap" },
        E("div", { class: "progress-info" }, E("span", { text: opts.left || UI.money(value) }), E("span", { class: "muted", text: opts.right || UI.money(max) })),
        E("div", { class: "progress" }, E("div", { class: "progress-bar " + (opts.tone ? "tone-" + opts.tone : ""), style: "width:" + (p || 0) + "%" })),
        opts.caption ? E("div", { class: "progress-caption muted", text: opts.caption }) : null
      );
    },

    table(headers, rows, opts) {
      opts = opts || {};
      const thead = E("thead", null, E("tr", null, headers.map((h) => E("th", { class: typeof h === "object" && h.align ? "ta-" + h.align : "" }, typeof h === "object" ? h.label : h))));
      const tbody = E(
        "tbody",
        null,
        rows.length
          ? rows.map((r) => E("tr", null, r.map((cell) => E("td", null, cell == null ? "" : typeof cell === "object" ? cell : String(cell)))))
          : [E("tr", null, E("td", { colspan: headers.length, class: "empty-cell" }, opts.empty || "Nenhum registro."))]
      );
      return E("div", { class: "table-wrap" }, E("table", { class: "table" }, thead, tbody));
    },

    empty(text, icon) {
      return E("div", { class: "empty-state" }, E("div", { class: "empty-icon", html: UI.icon(icon || "wallet", 32) }), E("p", { text: text }));
    },

    chartBox(title, id, height, subtitle) {
      return this.card(
        { title: title },
        subtitle ? E("p", { class: "card-sub", text: subtitle }) : null,
        E("div", { class: "chart-box", style: "height:" + (height || 260) + "px" }, E("canvas", { id: id }))
      );
    },

    /** Um mês da projeção (item de F.futureCashFlow) aberto: de onde vem o número do gráfico. */
    fluxoDoMes(p) {
      const m = (v) => UI.money(v);
      const linha = (rotulo, valor, tom, forte) => E("div", { class: "info-row" + (forte ? " info-total" : "") }, E("span", { class: forte ? null : "muted", text: rotulo }), E("strong", { class: "num " + (tom || ""), text: valor }));
      const extras = (p.seasonalItems || []).concat(p.scenarioItems || []);
      UI.modal({
        title: App.util.monthLong(p.month),
        content: E("div", null,
          linha("Renda disponível", m(p.disposable), "pos"),
          linha("Gastos previstos", "− " + m(p.outflow), "neg"),
          extras.map((it) => linha(it.label, "+ " + m(it.amount), "pos")),
          linha("Resultado do mês", m(p.savings), p.savings >= 0 ? "pos" : "neg", true),
          p.earmarked > 0 ? linha("Carimbado para metas", "− " + m(p.earmarked), "neg") : null,
          linha("Dinheiro livre", m(p.free), p.free >= 0 ? "pos" : "neg"),
          linha("Nas contas no fim do mês", m(p.contas), p.contas >= 0 ? "pos" : "neg"),
          E("p", { class: "muted", style: "font-size:12.5px;margin-top:10px", text: "Previsão: renda cadastrada, gasto previsto pela conta, faturas e parcelas conhecidas, dívidas e os extras do mês (PLR, 13º, FGTS e, no cenário otimista, o bônus)." })),
        buttons: [{ label: "Fechar", variant: "ghost" }],
      });
    },

    iconBtn(iconName, onClick, title, cls) {
      return E("button", { class: "icon-btn " + (cls || ""), title: title || "", onclick: onClick, html: UI.icon(iconName, 16) });
    },

    btn(label, onClick, variant, iconName) {
      return E("button", { class: "btn " + (variant || "primary"), onclick: onClick, html: (iconName ? UI.icon(iconName, 16) : "") + "<span>" + UI.escapeHtml(label) + "</span>" });
    },

    /** Modal de formulário genérico. fields: [{name,label,type,options,step,min,hint,required}]; extraButtons: botões antes do Salvar */
    formModal(o) {
      const values = Object.assign({}, o.values || {});
      const inputs = {};
      const wrap = E("div", { class: "form-grid" });
      o.fields.forEach((f) => {
        let input;
        if (f.type === "select") {
          input = E("select", { class: "input" }, (f.options || []).map((op) => E("option", { value: op.value, selected: String(values[f.name]) === String(op.value) ? "selected" : null }, op.label)));
        } else if (f.type === "textarea") {
          input = E("textarea", { class: "input", rows: f.rows || 3 });
          input.value = values[f.name] != null ? values[f.name] : "";
        } else {
          input = E("input", { class: "input", type: f.type === "money" ? "number" : f.type || "text", step: f.step || (f.type === "money" ? "0.01" : null), min: f.min, max: f.max, placeholder: f.placeholder || "" });
          input.value = values[f.name] != null ? values[f.name] : "";
        }
        inputs[f.name] = input;
        wrap.appendChild(E("label", { class: "field " + (f.full ? "full" : "") }, E("span", { class: "field-label", text: f.label }), input, f.hint ? E("span", { class: "field-hint", text: f.hint }) : null));
      });

      App.UI.modal({
        title: o.title,
        content: wrap,
        buttons: [{ label: "Cancelar", variant: "ghost" }].concat(o.extraButtons || []).concat([
          {
            label: o.okText || "Salvar",
            variant: "primary",
            onClick: () => {
              const out = {};
              for (const f of o.fields) {
                let v = inputs[f.name].value;
                if (f.type === "money" || f.type === "number") v = v === "" ? 0 : parseFloat(v);
                out[f.name] = v;
              }
              if (o.onSave) o.onSave(out);
            },
          },
        ]),
      });
    },
  };

  App.C = C;
})();
