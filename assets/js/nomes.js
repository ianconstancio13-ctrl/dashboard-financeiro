/* =========================================================================
 * nomes.js — Nome que o usuário dá a um lançamento
 * "MercadoLivre*Mercado 2/10" vira "Monitor". O nome do banco (t.title) não muda: aparece no
 * detalhe e continua valendo para categoria, regras e busca. Só o lançamento renomeado muda; numa
 * compra parcelada ele pode escolher todas as parcelas da mesma compra, inclusive as que ainda vão
 * entrar (identidade da compra: App.Cat.compraDe). O nome sobrevive à atualização do Open Finance e
 * ao PDF da Porto, que recriam os lançamentos.
 *   state.nameRules = { porId: {id: {nome, digital}}, porCompra: [{card, chave, n, data, valor, nome}] }
 *   digital: acha o mesmo lançamento se o banco trocar o id (pendente que vira lançado, prints da
 *   Porto trocados pelo PDF). Só vale se exatamente um lançamento sem nome próprio bater.
 * ========================================================================= */
(function () {
  "use strict";

  const regras = () => {
    const s = App.store.state;
    s.nameRules = s.nameRules || {};
    s.nameRules.porId = s.nameRules.porId || {};
    s.nameRules.porCompra = s.nameRules.porCompra || [];
    return s.nameRules;
  };
  const lidas = () => (App.store.state && App.store.state.nameRules) || null;
  const digital = (t) => [t.card || "", App.Cat.chave(t.title), t.parcela || "", t.dataCompra || t.date || "", Math.round(Math.abs(Number(t.amount) || 0) * 100)].join("|");
  // a 1ª parcela costuma vir com centavos de diferença das outras (como em categorias.js)
  const valorParecido = (a, b) => Math.abs(a - b) <= Math.max(0.5, 0.02 * Math.max(a, b));

  /* ---------- índice: id do lançamento -> {nome, escopo} ---------- */
  let idx = null;
  function limpar() { idx = null; }
  function indice() {
    const s = App.store.state || {};
    const txs = s.transactions || [];
    const r = lidas();
    if (idx && idx.txs === txs && idx.len === txs.length && idx.r === r) return idx;
    const m = new Map();
    if (r) {
      const porId = r.porId || {};
      const compras = r.porCompra || [];
      txs.forEach((t) => { const x = porId[t.id]; if (x && x.nome) m.set(t.id, { nome: x.nome, escopo: "este" }); });
      const ids = new Set(txs.map((t) => t.id));
      const orfaos = Object.keys(porId).filter((id) => !ids.has(id) && porId[id] && porId[id].nome && porId[id].digital);
      if (orfaos.length) {
        const porDigital = new Map();
        txs.forEach((t) => { if (porId[t.id]) return; const d = digital(t); if (!porDigital.has(d)) porDigital.set(d, []); porDigital.get(d).push(t); });
        orfaos.forEach((id) => { const c = porDigital.get(porId[id].digital); if (c && c.length === 1 && !m.has(c[0].id)) m.set(c[0].id, { nome: porId[id].nome, escopo: "este" }); });
      }
      if (compras.length) {
        txs.forEach((t) => {
          if (m.has(t.id)) return;
          const c = App.Cat.compraDe(t);
          const x = c && compras.find((y) => App.Cat.mesmaCompra(y, c));
          if (x && x.nome) m.set(t.id, { nome: x.nome, escopo: "compra" });
        });
      }
    }
    idx = { txs, len: txs.length, r, m };
    return idx;
  }

  /* ---------- leitura ---------- */
  const personalizado = (t) => (t && indice().m.get(t.id)) || null;
  // O nome que aparece nas listas, buscas e relatórios. Parcela: o número continua à vista, como no nome do banco,
  // a não ser que o nome dado já traga um
  const de = (t) => {
    const p = personalizado(t);
    if (!p) return (t && t.title) || "";
    return t.parcela && !/\d+\s*\/\s*\d+/.test(p.nome) ? p.nome + " " + t.parcela : p.nome;
  };
  // Busca: pelo nome dado ou pelo nome do banco
  function casa(t, termo) {
    termo = String(termo || "").trim().toLowerCase();
    if (!termo) return true;
    return (t.title || "").toLowerCase().includes(termo) || de(t).toLowerCase().includes(termo);
  }
  // Parcelamento (state.installments) da compra que ganhou nome em todas as parcelas
  function doPlano(i) {
    const r = lidas();
    if (!i || !r || !r.porCompra || !r.porCompra.length) return (i && i.name) || "";
    const k = App.Cat.chave(i.name);
    const achadas = r.porCompra.filter((x) => x.nome && x.card === i.card && x.chave === k && x.n === i.total && valorParecido(x.valor, i.value));
    return achadas.length && achadas.every((x) => x.nome === achadas[0].nome) ? achadas[0].nome : i.name;
  }

  /* ---------- escrita ----------
   * escopo "este" (padrão): só o lançamento. "compra": as parcelas da mesma compra, inclusive as que
   * ainda vão entrar; compra sem identidade ou ambígua (duas iguais): só o lançamento. Nome vazio tira
   * o nome. Devolve {escopo, n}: n = quantos lançamentos ficaram com o nome. */
  function aplicar(t, nome, escopo) {
    nome = String(nome || "").replace(/\s+/g, " ").trim().slice(0, 80);
    if (!nome) return remover(t, escopo);
    const r = regras();
    const g = escopo === "compra" ? App.Cat.parcelasDaCompra(t) : null;
    if (g && !g.ambigua) {
      r.porCompra = r.porCompra.filter((x) => !App.Cat.mesmaCompra(x, g.compra)).concat([Object.assign({}, g.compra, { nome })]);
      g.itens.forEach((x) => { delete r.porId[x.id]; }); // a compra inteira passa a ter um nome só
      limpar();
      return { escopo: "compra", n: g.itens.length };
    }
    r.porId[t.id] = { nome, digital: digital(t) };
    limpar();
    return { escopo: "este", n: 1 };
  }
  function remover(t, escopo) {
    const r = regras();
    if (escopo === "compra") {
      const c = App.Cat.compraDe(t);
      if (c) r.porCompra = r.porCompra.filter((x) => !App.Cat.mesmaCompra(x, c));
      const g = App.Cat.parcelasDaCompra(t);
      (g ? g.itens : [t]).forEach((x) => { delete r.porId[x.id]; });
    } else {
      delete r.porId[t.id];
    }
    limpar();
    return { escopo: escopo === "compra" ? "compra" : "este", n: 0 };
  }

  App.Nomes = { de, personalizado, casa, doPlano, aplicar, remover, limpar, original: (t) => (t && t.title) || "" };
})();
