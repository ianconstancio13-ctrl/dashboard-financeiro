/* =========================================================================
 * classificacao.js — De onde veio a categoria de cada lançamento
 *   status: confirmada por ele x sugestão automática;
 *   confianca: nível estimado POR REGRAS para aquele lançamento (alta/média/baixa, com os fatores).
 *     Nunca um percentual: não há como medir isso, e não é taxa de acerto;
 *   sugestao: categoria que o app acha melhor, que só vale depois de confirmada;
 *   confiabilidade: taxa de acerto OBSERVADA nas classificações que ele já revisou, por categoria;
 *   categoria: o grau de cada categoria (a bolinha verde, amarela ou vermelha): a taxa observada quando
 *     há revisões suficientes, senão uma estimativa pelos lançamentos da categoria;
 *   state.categoryAudit: revisão feita lendo as descrições uma a uma. Só sugere: cada decisão do usuário tira
 *     o lançamento da lista. { em, lancamentos, descricoes, grupos: [{ titulo, para, nivel, motivo, futuras, ids }] }
 *     para: null = não deu para saber o que foi, só ele pode dizer.
 * ========================================================================= */
(function () {
  "use strict";
  const MIN_REVISADOS = 10; // abaixo disso, um erro muda demais o percentual: "sem histórico suficiente"
  const NIVEIS = { alta: "Alta", media: "Média", baixa: "Baixa" };
  const BOLINHAS = { alta: "🟢", media: "🟡", baixa: "🔴" }; // para <option>, que não aceita outro elemento dentro
  const ORDEM = { baixa: 0, media: 1, alta: 2 };

  // Categorias amplas da Pluggy: dizem pouco sobre o que foi comprado. "Digital services" diz que é
  // digital, não o tipo (IA, entretenimento, anúncio...) nem se é assinatura
  const BANCO_AMPLO = new Set(["Shopping", "Online shopping", "Services", "Digital services", "Transfers", "Transfer - PIX", "Transfer - TED", "Transfer - Bank Slip", "Non-recurring income", "Entrepreneurial activities"]);
  const ACOMODACAO = new Set(["Accomodation", "Accommodation"]);
  // Comparados com a descrição normalizada (App.Cat.chave: minúscula, sem acento, número nem pontuação)
  const HOSPEDAGEM_CLARA = /\b(hotel|hoteis|pousada|hostel|albergue|resort|ibis|novotel|mercure|hilton|marriott|wyndham)\b/;
  const VIAGEM = /\b(airbnb|booking|decolar|expedia|hurb|hoteis com|maxmilhas|latam|gol linhas|azul linhas)\b/; // Airbnb e agências ficam em Viagens
  const SEM_INFORMACAO = /\b(ltda|me|epp|eireli|sa|comercio|servicos|empreendimentos|pagamento|pix|qr|code|compra|debito|credito|cartao|sao paulo|brasil|de|da|do|dos|das|e)\b/g;
  const PIX = /^(pix|pagamento de pix|transferencia enviada)\b/;
  const dataBR = (d) => (d ? d.split("-").reverse().join("/") : "");

  /* ---------- confirmada x sugestão ---------- */
  const COMO = { id: "neste lançamento", compra: "nas parcelas desta compra", nome: "por uma regra para esta descrição", futura: "por uma regra para compras novas com esta descrição" };
  function status(t) {
    const regra = App.Cat.regraDe(t);
    if (!regra) return { confirmada: false, rotulo: "Sugestão automática" };
    return { confirmada: true, rotulo: "Confirmada por você", tipo: regra.tipo, como: COMO[regra.tipo], chave: regra.chave || null };
  }

  /* ---------- índice: categorias automáticas, revisões de cada descrição e a revisão manual ---------- */
  let idx = null;
  function limpar() { idx = null; }
  const auditoria = () => (App.store.state && App.store.state.categoryAudit) || null;
  function indice() {
    const txs = (App.store.state && App.store.state.transactions) || [];
    const audit = auditoria();
    if (idx && idx.txs === txs && idx.len === txs.length && idx.audit === audit) return idx;
    const autos = new Map();
    txs.forEach((t) => {
      const auto = App.Cat.autoDe(t);
      if (!auto) return;
      const k = App.Cat.chave(t.title);
      if (!autos.has(k)) autos.set(k, new Set());
      autos.get(k).add(auto);
    });
    const revisados = new Map();
    if (audit) (audit.grupos || []).forEach((g) => (g.ids || []).forEach((id) => revisados.set(id, g)));
    idx = { txs, len: txs.length, audit, autos, revisados, categorias: null };
    return idx;
  }
  const revisoes = () => Object.values((App.store.state && App.store.state.categoryReviews) || {});

  // Linha da revisão manual que ainda vale para este lançamento (null se a categoria já é a sugerida)
  function revisaoDe(t) {
    const g = indice().revisados.get(t.id);
    return g && g.para !== (t.category || "Outros") ? g : null;
  }
  // O usuário decidiu, aqui ou no detalhe do lançamento: sai da lista da revisão
  function decididos(lista) {
    const a = auditoria();
    if (a && a.grupos) {
      const ids = new Set((lista || []).map((x) => x.id));
      a.grupos.forEach((g) => { g.ids = (g.ids || []).filter((id) => !ids.has(id)); });
      a.grupos = a.grupos.filter((g) => g.ids.length);
    }
    limpar();
  }

  /* ---------- sugestão: nunca muda nada sozinha ---------- */
  function sugestao(t) {
    const rev = revisaoDe(t);
    if (rev) return { categoria: rev.para || null, clara: rev.nivel === "alta", nivel: rev.nivel, motivo: rev.motivo, revisao: rev };
    if (status(t).confirmada || t.category === "Hospedagem" || !App.Finance.isConsumo(t)) return null;
    const k = App.Cat.chave(t.title);
    if (VIAGEM.test(k)) return null;
    if (HOSPEDAGEM_CLARA.test(k)) return { categoria: "Hospedagem", clara: true, nivel: "alta", motivo: "O nome do estabelecimento diz que é hospedagem." };
    if (ACOMODACAO.has(t.categoriaBanco)) return { categoria: "Hospedagem", clara: false, nivel: "baixa", motivo: "O banco classificou como “" + t.categoriaBanco + "”, mas o nome não diz se é hotel, pousada ou outra coisa." };
    return null;
  }
  // Mais recentes primeiro
  function sugestoes() {
    return ((App.store.state && App.store.state.transactions) || []).map((t) => ({ t, sugestao: sugestao(t) })).filter((x) => x.sugestao)
      .sort((a, b) => ((a.t.date || "") < (b.t.date || "") ? 1 : -1));
  }
  // Quanto os gastos mudam se estes lançamentos forem para a categoria (positivo = passam a contar)
  function efeitoNosGastos(itens, categoria) {
    return itens.reduce((s, t) => {
      const hoje = App.Finance.isConsumo(t) ? t.amount : 0;
      const depois = !categoria ? hoje : App.Finance.isConsumo(Object.assign({}, t, { category: categoria })) ? t.amount : 0;
      return s + depois - hoje;
    }, 0);
  }
  // Para revisar: uma linha por grupo da revisão manual; as automáticas, por descrição.
  // As mais certas primeiro e, dentro delas, as que mais mudam os gastos.
  function gruposDeSugestao() {
    const m = new Map();
    sugestoes().forEach(({ t, sugestao: sug }) => {
      const k = sug.revisao || App.Cat.chave(t.title) + "§" + sug.categoria;
      if (!m.has(k)) m.set(k, { titulo: sug.revisao ? sug.revisao.titulo : t.title, para: sug.categoria, nivel: sug.nivel, clara: sug.clara, motivo: sug.motivo, futuras: Boolean(sug.revisao && sug.revisao.futuras), itens: [] });
      m.get(k).itens.push(t);
    });
    const peso = (g) => Math.abs(efeitoNosGastos(g.itens, g.para));
    const soma = (g) => g.itens.reduce((s, t) => s + Math.abs(t.amount), 0);
    return [...m.values()].sort((a, b) => ORDEM[b.nivel] - ORDEM[a.nivel] || peso(b) - peso(a) || soma(b) - soma(a));
  }
  /* Decide uma linha de gruposDeSugestao: categoria escolhida, ou null para manter cada lançamento onde está.
   * Muda só os lançamentos listados (e as outras parcelas da mesma compra). op.futuras: o usuário marcou "também
   * as próximas" na lista (sem op, vale o g.futuras da revisão). Devolve quantos foram alterados. */
  function decidir(g, categoria, op) {
    const porDescricao = new Map();
    g.itens.forEach((t) => {
      const alvo = categoria || t.category || "Outros";
      const k = App.Cat.chave(t.title) + "§" + alvo;
      if (!porDescricao.has(k)) porDescricao.set(k, { alvo, itens: [] });
      porDescricao.get(k).itens.push(t);
    });
    const futuras = op && op.futuras !== undefined ? Boolean(op.futuras && categoria) : Boolean(g.futuras && categoria && categoria === g.para);
    let n = 0;
    porDescricao.forEach(({ alvo, itens }) => {
      n += App.Cat.aplicar(itens[0], alvo, { escopo: "descricao", ids: itens.map((x) => x.id), futuras, origem: "lista" }).length;
    });
    return n;
  }

  /* ---------- confiança estimada de um lançamento ---------- */
  function poucoClara(k) {
    return k.replace(SEM_INFORMACAO, " ").replace(/\b[a-z]\b/g, " ").replace(/\s+/g, "").length <= 4;
  }
  function confianca(t) {
    if (status(t).confirmada) return { nivel: null, rotulo: null, fatores: [] };
    const cat = t.category || "Outros";
    const rev = revisaoDe(t);
    if (rev) return { nivel: "baixa", rotulo: NIVEIS.baixa, fatores: [{ sinal: "-", texto: "Revisão de " + dataBR(auditoria().em) + ": " + rev.motivo }] };
    if (cat === "Outros") return { nivel: "baixa", rotulo: NIVEIS.baixa, fatores: [{ sinal: "-", texto: "Nem o banco nem o nome do estabelecimento indicaram uma categoria." }] };
    const fatores = [];
    let pontos = 0;
    const somar = (p, texto) => { pontos += p; fatores.push({ sinal: p > 0 ? "+" : "-", texto }); };
    const k = App.Cat.chave(t.title);
    const banco = t.categoriaBanco;
    const peloNome = App.Import ? App.Import.categorize(t.title || "") : null;
    if (banco && BANCO_AMPLO.has(banco)) {
      somar(1, "O banco usou uma categoria ampla (“" + banco + "”).");
      if (peloNome === cat) somar(1, "O nome do estabelecimento também indica " + cat + ".");
    } else if (banco) somar(2, "O banco classificou como “" + banco + "”.");
    else if (peloNome === cat) somar(2, "O nome do estabelecimento indica " + cat + ".");
    else somar(1, "Sem categoria do banco: veio da fatura ou de compras parecidas.");

    if (App.Cat.ehMarketplace(t.title)) somar(-1, "Marketplace: a mesma descrição cobre itens de tipos diferentes.");
    else if (peloNome !== cat && poucoClara(k)) somar(-1, "Descrição curta ou genérica: não dá para saber o que foi.");
    if (PIX.test(k) && App.Finance.isConsumo(t)) somar(-1, "Pagamento por Pix: a categoria é deduzida pelo recebedor.");
    const sug = sugestao(t);
    if (sug) somar(sug.clara ? -2 : -1, sug.clara ? "O nome indica hospedagem, não " + cat + "." : "“" + t.categoriaBanco + "” pode ser hotel, pousada ou outra coisa.");

    const outras = [...(indice().autos.get(k) || [])].filter((c) => c !== cat);
    if (outras.length) somar(-1, "Esta descrição também aparece em: " + outras.slice(0, 3).join(", ") + ".");
    const minhas = revisoes().filter((r) => r.chave === k);
    const iguais = minhas.filter((r) => r.escolhida === cat).length;
    const diferentes = minhas.filter((r) => r.escolhida !== cat);
    if (diferentes.length) somar(-2, "Você escolheu " + diferentes[diferentes.length - 1].escolhida + " em " + diferentes.length + " lançamento(s) com esta descrição.");
    else if (iguais) somar(1, "Você confirmou " + cat + " em " + iguais + " lançamento(s) com esta descrição.");

    const nivel = pontos >= 2 ? "alta" : pontos === 1 ? "media" : "baixa";
    return { nivel, rotulo: NIVEIS[nivel], fatores };
  }
  // A cor da bolinha de um lançamento: o que ele confirmou conta como alta
  const nivelDe = (t) => (status(t).confirmada ? "alta" : confianca(t).nivel);

  /* ---------- taxa de acerto observada, por categoria ---------- */
  // Entre as classificações automáticas nesta categoria que o usuário revisou, quantas estavam certas. As escolhas
  // anteriores a esta versão não entram: o app não guardava o que sugeria na época. As da lista de sugestões
  // também não: ela só tem o que parecia errado, e a taxa cairia sem a categoria piorar.
  function confiabilidade(categoria) {
    const lista = revisoes().filter((r) => r.sugerida === categoria && r.origem !== "lista");
    const certos = lista.filter((r) => r.escolhida === categoria).length;
    const datas = lista.map((r) => r.data).filter(Boolean).sort();
    const suficiente = lista.length >= MIN_REVISADOS;
    return { categoria, revisados: lista.length, certos, suficiente, taxa: suficiente ? certos / lista.length : null, de: datas[0] || null, ate: datas[datas.length - 1] || null, minimo: MIN_REVISADOS };
  }
  const mesCurto = (d) => { const [a, m] = d.split("-"); return ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"][Number(m) - 1] + "/" + a.slice(2); };
  const periodo = (c) => (!c.de ? "" : c.de.slice(0, 7) === c.ate.slice(0, 7) ? "lançamentos de " + mesCurto(c.de) : "lançamentos de " + mesCurto(c.de) + " a " + mesCurto(c.ate));
  function textoHistorico(c) {
    if (!c.revisados) return "Ainda não há histórico: nenhum lançamento revisado nesta categoria.";
    if (!c.suficiente) return "Ainda não há histórico suficiente: " + c.revisados + " revisado(s), o mínimo são " + c.minimo + " (" + periodo(c) + ").";
    return c.certos + " de " + c.revisados + " revisados estavam certos (" + Math.round(c.taxa * 100) + "%), " + periodo(c) + ".";
  }

  /* ---------- grau de cada categoria (a bolinha) ---------- */
  // Com revisões suficientes vale a taxa observada: 90% ou mais é verde, 70% ou mais é amarela.
  // Sem elas, é estimativa pela média dos lançamentos (confirmado ou alta = 1, média = 0,5, baixa = 0):
  // 0,8 ou mais é verde, 0,4 ou mais é amarela. O texto mostra as contagens, nunca um percentual.
  function grau(c) {
    if (c.suficiente) {
      return { nivel: c.taxa >= 0.9 ? "alta" : c.taxa >= 0.7 ? "media" : "baixa", base: "observada", texto: c.certos + " de " + c.revisados + " revisados estavam certos (" + Math.round(c.taxa * 100) + "%)" };
    }
    const solidos = c.confirmados + c.alta;
    const media = (solidos + c.media * 0.5) / c.lancamentos;
    let nivel = media >= 0.8 ? "alta" : media >= 0.4 ? "media" : "baixa";
    let texto = solidos + " de " + c.lancamentos + (c.lancamentos === 1 ? " lançamento confirmado" : " lançamentos confirmados") + " ou com confiança alta" + (c.baixa ? "; " + c.baixa + " com confiança baixa" : "");
    // Ele corrigiu a maior parte do que revisou nesta categoria: não pode ficar verde
    if (c.revisados >= 3 && c.certos / c.revisados < 0.5) {
      if (nivel === "alta") nivel = "media";
      texto += "; você corrigiu " + (c.revisados - c.certos) + " de " + c.revisados + " que revisou";
    }
    return { nivel, base: "estimada", texto };
  }
  // Todas as categorias com lançamentos. Fica guardado até alguma categoria mudar (limpar).
  function categorias() {
    const i = indice();
    if (i.categorias) return i.categorias;
    const m = new Map();
    i.txs.forEach((t) => {
      const c = t.category || "Outros";
      if (!m.has(c)) m.set(c, { lancamentos: 0, confirmados: 0, alta: 0, media: 0, baixa: 0 });
      const x = m.get(c);
      x.lancamentos++;
      if (status(t).confirmada) x.confirmados++;
      else x[confianca(t).nivel]++;
    });
    i.categorias = new Map([...m.entries()].map(([nome, x]) => {
      const c = Object.assign(confiabilidade(nome), x, { sugestoes: x.lancamentos - x.confirmados });
      return [nome, Object.assign(c, grau(c))];
    }));
    return i.categorias;
  }
  const categoria = (nome) => categorias().get(nome || "Outros") || null;
  // As mais fracas primeiro: é onde vale olhar
  const confiabilidades = () => [...categorias().values()].sort((a, b) => ORDEM[a.nivel] - ORDEM[b.nivel] || b.lancamentos - a.lancamentos);

  App.Classif = {
    status, confianca, nivelDe, sugestao, sugestoes, gruposDeSugestao, efeitoNosGastos, decidir, decididos, auditoria, confiabilidade, confiabilidades,
    categoria, textoHistorico, limpar, MIN_REVISADOS, NIVEIS, BOLINHAS,
  };
})();
