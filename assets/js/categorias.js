/* =========================================================================
 * categorias.js — Ícone e cor fixos por categoria (a mesma cor em todo o app)
 * e as regras de categoria que o usuário escolhe.
 * ========================================================================= */
(function () {
  "use strict";

  // categoria -> [ícone, cor]
  const CAT = {
    "Alimentação": ["🍽️", "#f97316"],
    "Transporte": ["🚗", "#0ea5e9"],
    "Veículo": ["🔧", "#0369a1"],
    "Saúde": ["💊", "#10b981"],
    "Assinaturas": ["📺", "#8b5cf6"],
    // Tipos de serviço digital: nem todo serviço digital é assinatura. A categoria diz o que foi; se repete ou não
    // é a recorrência (recorrencia.js)
    "IA e ferramentas digitais": ["🤖", "#4f46e5"],
    "Entretenimento digital": ["🎞️", "#db2777"],
    "Marketing e publicidade": ["📣", "#b45309"],
    "Compras": ["🛍️", "#ec4899"],
    "Roupas": ["👕", "#65a30d"],
    "Eletrônicos": ["💻", "#6366f1"],
    "Contas": ["🧾", "#64748b"],
    "Moradia": ["🏠", "#a16207"],
    "Educação": ["🎓", "#2563eb"],
    "Lazer": ["🎬", "#e11d48"],
    "Viagens": ["✈️", "#0891b2"],
    "Hospedagem": ["🏨", "#ca8a04"],
    "Serviços": ["🛠️", "#78716c"],
    "Pix no crédito": ["💸", "#c026d3"],
    "Doações": ["🤝", "#0d9488"],
    "Tarifas e juros": ["🏦", "#b91c1c"],
    "Empréstimos": ["📄", "#9f1239"],
    "Transferências": ["↔️", "#94a3b8"],
    "Transferência entre contas": ["🔁", "#94a3b8"],
    "Pagamento de fatura": ["💳", "#94a3b8"],
    "Investimentos": ["📈", "#16a34a"],
    "Rendimentos": ["🌱", "#16a34a"],
    "Receitas": ["💰", "#16a34a"],
  };
  const OUTROS = ["🏷️", "#a1a1aa"];

  const info = (nome) => {
    const c = CAT[nome] || OUTROS;
    return { nome: nome || "Outros", icone: c[0], cor: c[1] };
  };

  /* Categoria escolhida pelo usuário, reaplicada depois de cada atualização do Open Finance e do PDF.
   * Da regra mais específica para a mais geral (state.categoryRules):
   *   porId[id]        um lançamento;
   *   porCompra[]      todas as parcelas de uma compra, inclusive as que ainda vão entrar;
   *   futuras[chave]   compras novas com a descrição, a partir da data em que a regra foi criada;
   *   porNome[chave]   a descrição inteira: regra antiga, que pegava compras diferentes da mesma loja
   *                    (Mercado Livre). Continua valendo até o usuário rever; o app não cria mais.
   * A descrição é comparada sem números, sem o mês ("SET/26") e sem acentos. */
  const chave = (titulo) => String(titulo || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/\b(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)\/?\d{2,4}\b/g, " ") // "SET/26" de mensalidade
    .replace(/\d+/g, " ").replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
  const todas = () => (App.store.state && App.store.state.transactions) || [];
  function regras() {
    const s = App.store.state;
    s.categoryRules = s.categoryRules || {};
    s.categoryRules.porId = s.categoryRules.porId || {};
    s.categoryRules.porNome = s.categoryRules.porNome || {};
    return s.categoryRules;
  }

  /* ---------- identidade de uma compra parcelada ---------- */
  const parcelaDe = (t) => { const m = /^(\d+)\/(\d+)$/.exec(String((t && t.parcela) || "")); return m ? { k: Number(m[1]), n: Number(m[2]) } : null; };
  // a 1ª parcela costuma diferir em centavos das outras
  const valorParecido = (a, b) => Math.abs(a - b) <= Math.max(0.5, 0.02 * Math.max(a, b));
  // Cartão, descrição, data da compra, nº de parcelas e valor. Mesma loja no mesmo dia com outro nº de
  // parcelas ou outro valor é OUTRA compra. Sem a data da compra não dá para afirmar nada: null.
  function compraDe(t) {
    const p = parcelaDe(t);
    if (!p || p.n < 2 || !(t.amount > 0)) return null;
    const data = t.dataCompra || (p.k === 1 ? t.date : null);
    return data ? { card: t.card, chave: chave(t.title), n: p.n, data, valor: t.amount } : null;
  }
  const mesmaCompra = (a, b) => a.card === b.card && a.chave === b.chave && a.n === b.n && a.data === b.data && valorParecido(a.valor, b.valor);
  // Lançamentos de uma descrição, agrupados por compra. ambigua = duas compras idênticas no mesmo grupo
  // (a mesma parcela aparece duas vezes): não dá para separar uma da outra.
  function porCompra(lista) {
    const out = [];
    lista.sort((a, b) => ((a.date || "") < (b.date || "") ? -1 : (a.date || "") > (b.date || "") ? 1 : 0)).forEach((x) => {
      const c = compraDe(x);
      const g = c && out.find((y) => y.compra && mesmaCompra(y.compra, c));
      if (g) g.itens.push(x);
      else out.push({ compra: c, itens: [x] });
    });
    out.forEach((g) => {
      const ks = g.itens.map((x) => (parcelaDe(x) || {}).k);
      g.ambigua = Boolean(g.compra) && new Set(ks).size !== ks.length;
      g.total = g.itens.reduce((s, x) => s + x.amount, 0);
    });
    return out;
  }
  function grupos(k) { return porCompra(todas().filter((x) => chave(x.title) === k)); }
  // As compras parceladas do extrato inteiro numa passada só (id -> grupo, os mesmos grupos de grupos()):
  // para quem olha muitas descrições de uma vez, como o "Agrupar compras iguais" do Extrato
  function comprasPorId() {
    const porChave = new Map();
    todas().forEach((x) => { const c = compraDe(x); if (!c) return; if (!porChave.has(c.chave)) porChave.set(c.chave, []); porChave.get(c.chave).push(x); });
    const m = new Map();
    porChave.forEach((lista) => porCompra(lista).forEach((g) => g.itens.forEach((x) => m.set(x.id, g))));
    return m;
  }
  const grupoDe = (t) => grupos(chave(t.title)).find((g) => g.itens.some((x) => x.id === t.id)) || null;
  // Parcelas da mesma compra (o grupo) ou null quando não é parcelado ou não dá para identificar
  function parcelasDaCompra(t) {
    if (!compraDe(t)) return null;
    const g = grupoDe(t);
    return g && g.compra ? g : null;
  }
  // Marketplace: a mesma descrição cobre itens de tipos diferentes
  const MARKETPLACE = /mercado ?livre|mercadol\b|amazon|amzn|shopee|shpstecnologia|magalu|magazine ?luiza|aliexpress|americanas|casas ?bahia|submarino|\btemu\b|\bolx\b/i;
  const ehMarketplace = (titulo) => MARKETPLACE.test(titulo || "");

  /* ---------- aplicar as regras ---------- */
  function regraDe(t, r) {
    r = r || (App.store.state && App.store.state.categoryRules);
    if (!r) return null;
    if (r.porId && r.porId[t.id]) return { tipo: "id", categoria: r.porId[t.id] };
    if (r.porCompra && r.porCompra.length) {
      const c = compraDe(t);
      const m = c && r.porCompra.find((x) => mesmaCompra(x, c));
      if (m) return { tipo: "compra", categoria: m.categoria };
    }
    const k = chave(t.title);
    const fu = r.futuras && r.futuras[k];
    if (fu && (t.dataCompra || t.date || "") >= fu.desde && !(fu.vistos || []).includes(t.id)) return { tipo: "futura", categoria: fu.categoria, chave: k };
    if (r.porNome && r.porNome[k]) return { tipo: "nome", categoria: r.porNome[k], chave: k };
    return null;
  }
  // catAuto guarda a categoria automática de quem tem regra (para saber o que o app sugeria).
  // recemImportado(t): a categoria atual de t acabou de vir do banco, mesmo se for igual à da regra.
  function aplicarRegras(lista, recemImportado) {
    const r = App.store.state && App.store.state.categoryRules;
    if (!r) return lista;
    (lista || []).forEach((t) => {
      const regra = regraDe(t, r);
      if (!regra) return;
      if (t.catAuto === undefined && (t.category !== regra.categoria || (recemImportado && recemImportado(t)))) t.catAuto = t.category;
      t.category = regra.categoria;
    });
    return lista;
  }
  // Parcelamento (state.installments) de uma compra com regra: cartão, descrição, nº de parcelas e valor.
  // Duas compras iguais com categorias diferentes: não dá para saber de qual é o plano, fica como está.
  function aplicarRegrasPlanos(lista) {
    const r = App.store.state && App.store.state.categoryRules;
    if (!r || !r.porCompra || !r.porCompra.length) return lista;
    (lista || []).forEach((i) => {
      const k = chave(i.name);
      const achadas = r.porCompra.filter((x) => x.card === i.card && x.chave === k && x.n === i.total && valorParecido(x.valor, i.value));
      if (achadas.length && achadas.every((x) => x.categoria === achadas[0].categoria)) i.category = achadas[0].categoria;
    });
    return lista;
  }
  // Categoria automática de um lançamento; null = já tinha regra antes de o app guardar isso
  const autoDe = (t) => (t.catAuto !== undefined ? t.catAuto : regraDe(t) ? null : t.category || "Outros");

  /* ---------- escolha do usuário ---------- */
  const hojeISO = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  // Revisão: o que o app sugeria x o que o usuário escolheu. É a base da taxa de acerto (classificacao.js).
  // origem "lista": decidido na lista de sugestões, que só tem o que parecia errado. Fica fora da taxa.
  function registrarRevisao(t, escolhida, origem) {
    const sugerida = autoDe(t);
    if (!sugerida) return;
    const s = App.store.state;
    s.categoryReviews = s.categoryReviews || {};
    s.categoryReviews[t.id] = Object.assign({ sugerida, escolhida, data: t.date || null, em: hojeISO(), chave: chave(t.title) }, origem ? { origem } : null);
  }
  function trocar(x, categoria, auto) {
    if (x.catAuto === undefined && auto != null) x.catAuto = auto;
    x.category = categoria;
  }
  /* Aplica a categoria escolhida. op.escopo:
   *   "este" (padrão)  só o lançamento;
   *   "compra"         as parcelas da mesma compra, inclusive as próximas (identidade ambígua: só o lançamento);
   *   "descricao"      os grupos de op.ids (ids de lançamentos marcados na prévia), mais o do próprio lançamento.
   * op.futuras: também vale para compras novas com esta descrição; o que já existe só muda se estava na prévia.
   * Conta como uma revisão por compra. Devolve os lançamentos alterados. */
  function aplicar(t, categoria, op) {
    op = op || {};
    const r = regras();
    const alterados = [];
    const k = chave(t.title);
    const aplicarGrupo = (g) => {
      registrarRevisao(g.itens.find((x) => x.id === t.id) || g.itens[g.itens.length - 1], categoria, op.origem);
      const autos = g.itens.map(autoDe);
      if (g.compra && !g.ambigua) {
        r.porCompra = (r.porCompra || []).filter((x) => !mesmaCompra(x, g.compra)).concat([Object.assign({}, g.compra, { categoria })]);
        g.itens.forEach((x) => { delete r.porId[x.id]; });
        (App.store.state.installments || []).filter((i) => i.card === g.compra.card && chave(i.name) === g.compra.chave && i.total === g.compra.n && valorParecido(i.value, g.compra.valor))
          .forEach((i) => { i.category = categoria; });
      } else {
        g.itens.forEach((x) => { r.porId[x.id] = categoria; });
      }
      g.itens.forEach((x, i) => { trocar(x, categoria, autos[i]); alterados.push(x); });
    };
    const soEste = () => aplicarGrupo({ compra: null, itens: [t] });
    if (op.escopo === "compra") {
      const g = parcelasDaCompra(t);
      if (g && !g.ambigua) aplicarGrupo(g);
      else soEste();
    } else if (op.escopo === "descricao") {
      const ids = new Set(op.ids || []);
      ids.add(t.id);
      grupos(k).filter((g) => g.itens.some((x) => ids.has(x.id))).forEach((g) => {
        if (g.compra && !g.ambigua) aplicarGrupo(g);
        else g.itens.filter((x) => ids.has(x.id)).forEach((x) => aplicarGrupo({ compra: null, itens: [x] }));
      });
    } else {
      soEste();
    }
    if (op.futuras) {
      const hoje = hojeISO();
      r.futuras = r.futuras || {};
      const mudou = new Set(alterados.map((x) => x.id));
      r.futuras[k] = { categoria, desde: hoje, vistos: todas().filter((x) => chave(x.title) === k && (x.dataCompra || x.date || "") >= hoje && !mudou.has(x.id)).map((x) => x.id) };
    }
    if (App.Classif) App.Classif.decididos(alterados);
    return alterados;
  }
  // Remove a regra da descrição: quem não tem regra mais específica volta para a categoria automática.
  // Sem a categoria automática guardada (regra antiga, antes de atualizar), ela volta na próxima atualização.
  function removerRegraDescricao(k) {
    const r = regras();
    delete r.porNome[k];
    if (r.futuras) delete r.futuras[k];
    let voltaram = 0, depois = 0;
    todas().filter((x) => chave(x.title) === k && !regraDe(x, r)).forEach((x) => {
      if (x.catAuto !== undefined) { x.category = x.catAuto; delete x.catAuto; voltaram++; } else depois++;
    });
    if (App.Classif) App.Classif.limpar();
    return { voltaram, depois };
  }

  App.Cat = {
    info, nomes: () => Object.keys(CAT).concat("Outros"), chave, aplicarRegras, aplicarRegrasPlanos, regraDe, autoDe,
    parcelaDe, compraDe, mesmaCompra, valorParecido, grupos, comprasPorId, grupoDe, parcelasDaCompra, ehMarketplace, aplicar, removerRegraDescricao,
  };
})();
