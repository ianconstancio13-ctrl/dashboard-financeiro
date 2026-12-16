/* =========================================================================
 * import.js  —  Importação de extrato (CSV) do Nubank / Porto Seguro
 * Faz parse, categoriza por palavra-chave e grava em state.transactions.
 * ========================================================================= */
(function () {
  "use strict";
  const UI = App.UI,
    C = App.C,
    E = UI.el,
    U = App.util;

  /* ---------- Parsing ---------- */
  function splitLine(line, delim) {
    const out = [];
    let cur = "",
      q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) {
        if (ch === '"') {
          if (line[i + 1] === '"') {
            cur += '"';
            i++;
          } else q = false;
        } else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === delim) {
        out.push(cur);
        cur = "";
      } else cur += ch;
    }
    out.push(cur);
    return out.map((s) => s.trim());
  }

  function parseAmount(str) {
    if (str == null) return 0;
    let s = String(str).replace(/r\$/i, "").replace(/\s/g, "");
    const neg = /^-/.test(s) || /-$/.test(s);
    s = s.replace(/[^\d.,]/g, "");
    if (s.includes(",") && s.includes(".")) s = s.replace(/\./g, "").replace(",", ".");
    else if (s.includes(",")) s = s.replace(",", ".");
    else if (s.includes(".")) {
      const p = s.split(".");
      if (p[p.length - 1].length === 3) s = p.join("");
    }
    const v = parseFloat(s);
    if (isNaN(v)) return 0;
    return neg ? -v : v;
  }

  function parseDate(str) {
    str = String(str).trim();
    let m = str.match(/(\d{4})-(\d{2})-(\d{2})/);
    if (m) return m[1] + "-" + m[2] + "-" + m[3];
    m = str.match(/(\d{2})\/(\d{2})\/(\d{4})/);
    if (m) return m[3] + "-" + m[2] + "-" + m[1];
    m = str.match(/(\d{2})\/(\d{2})\/(\d{2})\b/);
    if (m) return "20" + m[3] + "-" + m[2] + "-" + m[1];
    return null;
  }

  function detectDelim(line) {
    return (line.match(/;/g) || []).length > (line.match(/,/g) || []).length ? ";" : ",";
  }

  function colIndex(headers, keys) {
    for (let i = 0; i < headers.length; i++) {
      const h = headers[i].toLowerCase();
      if (keys.some((k) => h.indexOf(k) >= 0)) return i;
    }
    return -1;
  }

  function parseCSV(text) {
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l);
    if (!lines.length) return [];
    const delim = detectDelim(lines[0]);
    const first = splitLine(lines[0], delim).map((h) => h.toLowerCase());
    const hasHeader = first.some((h) => /date|data|valor|amount|title|descri|lan|hist|estabele/.test(h));
    let di = 0,
      ti = 1,
      ai = 2,
      start = 0;
    if (hasHeader) {
      di = colIndex(first, ["date", "data"]);
      ti = colIndex(first, ["title", "descri", "lan", "hist", "estabele"]);
      ai = colIndex(first, ["amount", "valor", "value"]);
      start = 1;
      if (di < 0) di = 0;
      if (ti < 0) ti = 1;
      if (ai < 0) ai = first.length - 1;
    }
    const rows = [];
    for (let i = start; i < lines.length; i++) {
      const cols = splitLine(lines[i], delim);
      const date = parseDate(cols[di] || "");
      const title = (cols[ti] || "").replace(/\s+/g, " ").trim();
      const amount = parseAmount(cols[ai]);
      if (!date && !title) continue;
      if (amount === 0 && !title) continue;
      rows.push({ date: date || "", title: title || "(sem descrição)", amount });
    }
    return rows;
  }

  /* ---------- Categorização por palavra-chave ---------- */
  // Lojas de roupa e calçado. Nomes de pessoa ficam de fora ("Marisa", "Melissa"): só a loja ("lojas marisa"),
  // para um Pix a alguém não virar roupa.
  const ROUPAS = /inditex|\bzara\b|renner|riachuelo|\bc ?& ?a\b|\bcea\b|hering|lojas marisa|pernambucanas|lojas torra|shein|dafiti|zattini|netshoes|centauro|authentic feet|\bnike\b|adidas|\bpuma\b|olympikus|\blupo|youcom|pull ?& ?bear|bershka|stradivarius|massimo dutti|lacoste|tommy hilfiger|calvin klein|\blevi'?s\b|osklen|arezzo|havaianas|\bmodas?\b/i;
  /* Serviços digitais pelo tipo. "Serviço digital" do banco não quer dizer
   * assinatura: a categoria vem do que foi (IA, entretenimento, anúncio); se repete é a recorrência
   * (recorrencia.js). Assinaturas fica para os serviços de assinatura por natureza (streaming, clubes). */
  const ENTRETENIMENTO_DIGITAL = /\bsteam\b|steampowered|playstation|\bxbox\b|nintendo|epic\s*games|riot\s*games|\broblox\b|blizzard|\btwitch\b/i;
  const IA_FERRAMENTAS = /anthropic|\bclaude\b|openai|chatgpt|midjourney|perplexity|copilot|github|jetbrains|\bcursor\b|elevenlabs|\bnotion\b|\bcanva\b|\bfigma\b|adobe|wondershare|grammarly|dropbox|google one|icloud/i;
  const MARKETING = /linkedin|facebk|facebook\s*ads|meta\s*ads|google\s*ads|tiktok\s*ads|impulsion/i;
  // assinatura por natureza: streaming e clubes ("Youtub": o banco corta o nome)
  const STREAMING = /spotify|netflix|prime|hbo|disney|youtub|kindle\s*unl|deezer|globoplay|crunchyroll|paramount|assinatura/i;
  function tipoDigital(titulo) {
    const s = titulo || "";
    if (ENTRETENIMENTO_DIGITAL.test(s)) return "Entretenimento digital";
    if (IA_FERRAMENTAS.test(s)) return "IA e ferramentas digitais";
    if (MARKETING.test(s)) return "Marketing e publicidade";
    if (STREAMING.test(s)) return "Assinaturas";
    return null;
  }
  const RULES = [
    [ENTRETENIMENTO_DIGITAL, "Entretenimento digital"],
    [IA_FERRAMENTAS, "IA e ferramentas digitais"],
    [MARKETING, "Marketing e publicidade"],
    [STREAMING, "Assinaturas"],
    [/drogasil|drogaria|farmac|pharma|raia|pacheco|pague menos|ultrafarma/i, "Saúde"],
    [/wellhub|gympass|smartfit|academia|bodytech/i, "Saúde"],
    [/azul seguros/i, "Veículo"],
    [/posto|shell|ipiranga|petrobras|combust|uber|99app|99 |moovit|estapar|estacion|\bpark|zona azul|metro|metrô|cptm|bilhete|veicular|sem parar|veloe|porto/i, "Transporte"],
    [/gelat|sorvet/i, "Alimentação"],
    [ROUPAS, "Roupas"],
    [/ifood|restaurante|rappi|mercado|super|padaria|lanche|burger|pizza|food|cafe|café|bar /i, "Alimentação"],
    [/samsung|magalu|amazon|shopee|mercadolivre|mercado livre|aliexpress|americanas|casas bahia|eletro|shopping|decathlon/i, "Compras"],
    [/claro|vivo|tim|oi |internet|net flex|telecom/i, "Contas"],
    [/faculdade|curso|udemy|alura|escola|universidade/i, "Educação"],
    [/pix|transfer|ted|doc /i, "Transferências"],
  ];
  function categorize(title) {
    for (const [re, cat] of RULES) if (re.test(title)) return cat;
    return "Outros";
  }
  // Categoria que veio de fora (Pluggy, PDF): sem ela, pela descrição; loja de roupa vale por cima da
  // genérica ("Compras", "Outros"): a Pluggy chama a Centauro de "Sports goods", que vira Compras.
  const GENERICAS = new Set(["Compras", "Outros"]);
  const ehRoupa = (titulo) => ROUPAS.test(titulo || "");
  // Categorias do banco que o nome de um serviço digital conhecido corrige: "Digital services" virava
  // Assinaturas; Anthropic chega como "Electronics"; Google Claude e YouTube, como "Internet" (Contas);
  // o Pix para uma loja de jogos, como transferência, mas é compra. "Pix no crédito" fica como está.
  const SOBREPOE_DIGITAL = new Set(["Assinaturas", "Serviços", "Compras", "Outros", "Transferências", "Eletrônicos", "Contas"]);
  // banco: a categoria original da Pluggy (t.categoriaBanco). Serviço digital sem tipo conhecido vai para
  // Serviços, não para Assinaturas (o servidor antigo ainda manda "Digital services" como Assinaturas).
  function refinar(categoria, titulo, banco) {
    if (!categoria) return categorize(titulo || "");
    const tipo = tipoDigital(titulo);
    if (tipo && SOBREPOE_DIGITAL.has(categoria)) return tipo;
    if (categoria === "Assinaturas" && banco === "Digital services") return "Serviços";
    return GENERICAS.has(categoria) && ehRoupa(titulo) ? "Roupas" : categoria;
  }
  // Lançamentos e parcelamentos guardados antes da categoria Roupas existir: loja de roupa que está em categoria
  // genérica passa para Roupas, menos o que o usuário escolheu à mão. Devolve quantos mudaram.
  function recategorizarRoupas(state) {
    const r = (state && state.categoryRules) || {};
    const escolhida = (t) => App.Cat.regraDe(t, r);
    let n = 0;
    ((state && state.transactions) || []).forEach((t) => {
      if ((!t.category || GENERICAS.has(t.category)) && ehRoupa(t.title) && !escolhida(t)) { t.category = "Roupas"; n++; }
    });
    ((state && state.installments) || []).forEach((i) => {
      if ((!i.category || GENERICAS.has(i.category)) && ehRoupa(i.name)) { i.category = "Roupas"; n++; }
    });
    return n;
  }

  /* Serviços digitais guardados antes dos tipos novos (idempotente):
   *   - categoria automática: vai para o tipo pelo nome; "Digital services" do banco sem
   *     tipo conhecido sai de Assinaturas para Serviços (é o que a importação faz agora);
   *   - com regra do usuário: NÃO muda. Uma vez só (categoryAudit.digitais), o que ele deixou em Assinaturas e
   *     é de um tipo novo pelo nome vira sugestão na lista de revisão. Nada muda até ele confirmar lá.
   * catAuto (o que o app sugeria, base da taxa de acerto) acompanha a lógica nova. Devolve quantos mudaram. */
  const REVISAO_DIGITAIS = "2026-11-07";
  function digitalAutomatico(categoria, t) {
    const tipo = tipoDigital(t.title);
    if (tipo && SOBREPOE_DIGITAL.has(categoria)) return tipo;
    if (categoria === "Assinaturas" && t.categoriaBanco === "Digital services") return "Serviços";
    return categoria;
  }
  function recategorizarDigitais(state) {
    if (!state || !Array.isArray(state.transactions)) return 0;
    const r = state.categoryRules || {};
    let n = 0;
    const paraRever = [];
    state.transactions.forEach((t) => {
      if (!App.Cat.regraDe(t, r)) {
        const c = digitalAutomatico(t.category || "Outros", t);
        if (c !== (t.category || "Outros")) { t.category = c; n++; }
        return;
      }
      if (t.catAuto !== undefined && t.catAuto !== null) {
        const c = digitalAutomatico(t.catAuto, t);
        if (c !== t.catAuto) { t.catAuto = c; n++; }
      }
      if (t.category === "Assinaturas" && t.amount > 0) paraRever.push(t);
    });
    const a = state.categoryAudit;
    if (a && a.digitais) return n;
    const regraAssinatura = (k) => Boolean((r.futuras && r.futuras[k] && r.futuras[k].categoria === "Assinaturas") || (r.porNome && r.porNome[k] === "Assinaturas"));
    const grupos = new Map();
    const juntar = (k, g, t) => { if (!grupos.has(k)) grupos.set(k, Object.assign(g, { ids: [] })); grupos.get(k).ids.push(t.id); };
    // Plano que se repete pode ficar em Assinaturas: IA e ferramentas só entra se for avulsa (créditos, tokens).
    // Entretenimento digital e Marketing ficam no tipo mesmo quando se repetem; a recorrência mostra isso à parte.
    const recorrente = (t) => App.Recorrencia && App.Recorrencia.pelasCobrancas(t, state.transactions) === "recorrente";
    paraRever.slice().sort((x, y) => ((x.date || "") < (y.date || "") ? 1 : -1)).forEach((t) => {
      const k = App.Cat.chave(t.title);
      const tipo = tipoDigital(t.title);
      if (tipo === "IA e ferramentas digitais" && recorrente(t)) return;
      if (tipo && tipo !== "Assinaturas") {
        const futuras = regraAssinatura(k);
        juntar(k + "§" + tipo, { titulo: t.title, para: tipo, nivel: "alta", futuras,
          motivo: "Pelo nome, é " + tipo + " (categoria nova). Assinaturas fica para planos que se repetem; se este se repete ou não aparece em Recorrência, no lançamento." + (futuras ? " Hoje sua regra manda as próximas com esta descrição para Assinaturas." : "") }, t);
      }
    });
    state.categoryAudit = a || { em: REVISAO_DIGITAIS, grupos: [] };
    state.categoryAudit.digitais = REVISAO_DIGITAIS;
    state.categoryAudit.grupos = (state.categoryAudit.grupos || []).concat([...grupos.values()]);
    return n + 1;
  }

  /* ---------- Importação ---------- */
  function importText(text, cardName) {
    const s = App.store.state;
    if (!Array.isArray(s.transactions)) s.transactions = [];
    const rows = parseCSV(text);
    const existing = new Set(s.transactions.map((t) => t.date + "|" + t.title + "|" + t.amount + "|" + t.card));
    let added = 0,
      dup = 0;
    rows.forEach((r) => {
      const key = r.date + "|" + r.title + "|" + r.amount + "|" + cardName;
      if (existing.has(key)) {
        dup++;
        return;
      }
      existing.add(key);
      s.transactions.push({ id: U.uid(), date: r.date, title: r.title, amount: r.amount, card: cardName, category: categorize(r.title) });
      added++;
    });
    App.store.save();
    return { added, dup, total: rows.length };
  }

  function clear(cardName) {
    const s = App.store.state;
    if (!cardName) s.transactions = [];
    else s.transactions = (s.transactions || []).filter((t) => t.card !== cardName);
    App.store.save();
  }

  /* ---------- Card de UI reutilizável ---------- */
  function renderCard() {
    const s = App.store.state;
    const cardSel = E("select", { class: "input" }, App.Finance.cards().map((c) => E("option", { value: c.name }, c.name)));
    const file = E("input", { class: "input", type: "file", accept: ".csv,text/csv" });
    const status = E("div", { class: "muted", style: "margin-top:8px" }, (s.transactions || []).length + " transação(ões) importada(s).");

    const btn = C.btn("Importar CSV", () => {
      const f = file.files && file.files[0];
      if (!f) return UI.toast("Escolha um arquivo .csv.", "error");
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const r = importText(String(reader.result), cardSel.value);
          UI.toast(r.added + " importadas" + (r.dup ? " · " + r.dup + " já existiam" : ""));
          App.refresh();
        } catch (e) {
          console.error(e);
          UI.toast("Não consegui ler esse CSV.", "error");
        }
      };
      reader.readAsText(f, "utf-8");
    }, "primary", "upload");

    return C.card(
      { title: "Importar extrato (CSV)" },
      E("p", { class: "card-sub" }, "Baixe o extrato em CSV no app do banco e importe aqui. Funciona com o formato do Nubank (data, título, valor) e arquivos genéricos."),
      E("div", { class: "sim-grid" }, field("Cartão", cardSel), field("Arquivo .csv", file)),
      E("div", { class: "btn-row", style: "margin-top:12px" }, btn, C.btn("Limpar transações", () => {
        UI.confirm("Apagar todas as transações importadas?", { danger: true, okText: "Apagar" }).then((ok) => {
          if (!ok) return;
          clear();
          App.refresh();
          UI.toast("Transações apagadas.");
        });
      }, "ghost", "trash")),
      status
    );
  }
  function field(label, input) {
    return E("label", { class: "field" }, E("span", { class: "field-label", text: label }), input);
  }

  App.Import = { parseCSV, parseAmount, parseDate, categorize, refinar, tipoDigital, recategorizarRoupas, recategorizarDigitais, importText, clear, renderCard };
})();
