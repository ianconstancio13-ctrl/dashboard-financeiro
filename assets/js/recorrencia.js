/* =========================================================================
 * recorrencia.js — Recorrente x avulsa, separado da categoria
 *   A categoria diz o TIPO do gasto (IA e ferramentas digitais, Entretenimento digital, Marketing...);
 *   a recorrência diz se ele SE REPETE. Só é "recorrente" com indício de cobrança periódica: a mesma
 *   descrição cobrada mês a mês (ou ano a ano) com valor parecido. Nunca pela categoria, nem por ser
 *   serviço digital, nem pela confiança da categoria. Sem indício: avulsa. Parcela: compra parcelada.
 *   state.recurrenceRules = { porId: {id: "recorrente"|"avulsa"}, futuras: {chave: {tipo, desde, vistos}} }
 *   A escolha do usuário vale só para o lançamento; para os próximos com a descrição, só se ele marcar.
 * ========================================================================= */
(function () {
  "use strict";
  const TIPOS = { recorrente: "Recorrente (assinatura)", avulsa: "Avulsa", parcelada: "Compra parcelada" };
  const dinheiro = (v) => (App.UI && App.UI.money ? App.UI.money(v) : "R$ " + Number(v).toFixed(2));
  const hojeISO = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  const diasEntre = (a, b) => Math.round((new Date(b + "T12:00:00") - new Date(a + "T12:00:00")) / 86400000);
  const mesesEntre = (a, b) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));
  const mediana = (v) => { const o = v.slice().sort((a, b) => a - b); return o.length % 2 ? o[(o.length - 1) / 2] : (o[o.length / 2 - 1] + o[o.length / 2]) / 2; };

  // Saída que pode se repetir: gasto de consumo ou Pix/transferência para alguém (não fatura, aplicação...)
  const aplica = (t) => Boolean(t) && t.amount > 0 && (App.Finance.isConsumo(t) || t.category === "Transferências");

  /* ---------- índice: as cobranças de cada estabelecimento ---------- */
  // O mesmo serviço chega com nomes de cobrança diferentes ("EBW*Spotify", "Dm *Spotify", "Compra no débito
  // via NuPay|EBW*Spotify"; "Google Youtube" e "Dl*Google Youtub"): o estabelecimento é o que vem depois do
  // "|" e do "*", sem "Pix enviado" e afins, sem número nem acento, nas 12 primeiras letras.
  const GENERICO = /^(pagamento de pix qr code|transferencia enviada pelo pix|transferencia enviada|pix enviado|compra no debito via nupay|compra no debito|pagamento)\s+/;
  function chaveDe(titulo) {
    let s = String(titulo || "");
    if (s.includes("|")) s = s.slice(s.lastIndexOf("|") + 1);
    if (s.includes("*")) { const depois = s.slice(s.lastIndexOf("*") + 1); if (App.Cat.chave(depois).length >= 3) s = depois; }
    return App.Cat.chave(s).replace(GENERICO, "").replace(/\s+/g, "").slice(0, 12);
  }
  let idx = null;
  let versao = 0; // muda a cada escolha do usuário: quem guarda cálculo (recurringCharges) refaz
  function limpar() { idx = null; }
  function montar(txs) {
    const porChave = new Map();
    txs.forEach((t) => {
      if (!(t.amount > 0) || t.parcela || !t.date) return;
      const k = chaveDe(t.title);
      if (k.length < 3) return;
      if (!porChave.has(k)) porChave.set(k, []);
      porChave.get(k).push(t);
    });
    return { txs, len: txs.length, porChave, evid: new Map() };
  }
  // txs: outra lista (a migração roda antes de o estado novo virar App.store.state); sem ela, a do app
  function indice(txs) {
    if (txs) return montar(txs);
    const doApp = (App.store.state && App.store.state.transactions) || [];
    if (!idx || idx.txs !== doApp || idx.len !== doApp.length) idx = montar(doApp);
    return idx;
  }

  /* Indício de cobrança periódica numa descrição. recorrente:
   *   3 ou mais meses, quase todos seguidos (75%), no máximo ~1 por mês, 75% dos valores perto da mediana
   *: mensalidade, plano, aluguel;
   *   2 cobranças com ~1 mês (25 a 40 dias) ou ~1 ano (330 a 400 dias) de intervalo e o mesmo valor (10%).
   * Senão avulsa, com o motivo. Mesma loja com valores diferentes (compra de créditos, aluguel de filme) ou
   * em meses soltos (padaria) não é recorrente. */
  function evidencia(k, i) {
    i = i || indice();
    if (i.evid.has(k)) return i.evid.get(k);
    const g = (i.porChave.get(k) || []).slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    const n = g.length;
    const meses = [...new Set(g.map((t) => t.date.slice(0, 7)))];
    const vals = g.map((t) => t.amount);
    const med = n ? mediana(vals) : 0;
    const estavel = n ? vals.filter((v) => Math.abs(v - med) <= Math.max(2, med * 0.25)).length / n : 0;
    const seguidos = n ? meses.length / (mesesEntre(meses[0], meses[meses.length - 1]) + 1) : 0;
    const parecido = (a, b) => Math.abs(a - b) <= Math.max(1, 0.1 * Math.max(a, b));
    let out = null;
    if (n >= 3 && meses.length >= 3 && n <= meses.length * 1.5 && estavel >= 0.75 && seguidos >= 0.75) {
      out = { recorrente: true, motivo: "Cobrada em " + meses.length + " meses, quase todos seguidos, com valor parecido (cerca de " + dinheiro(med) + ")." };
    } else if (n === 2 && parecido(vals[0], vals[1])) {
      const d = diasEntre(g[0].date, g[1].date);
      if (d >= 25 && d <= 40) out = { recorrente: true, motivo: "Duas cobranças com um mês de intervalo e o mesmo valor: indício de cobrança mensal." };
      else if (d >= 330 && d <= 400) out = { recorrente: true, motivo: "Duas cobranças com um ano de intervalo e o mesmo valor: indício de cobrança anual." };
    }
    if (!out) {
      const motivo = n <= 1 ? "Só uma cobrança com esta descrição até agora."
        : estavel < 0.75 ? "Os valores mudam a cada vez (de " + dinheiro(Math.min(...vals)) + " a " + dinheiro(Math.max(...vals)) + "): compras avulsas no mesmo lugar."
          : n > meses.length * 1.5 ? "Várias cobranças no mesmo mês: compras repetidas, não uma cobrança periódica."
            : "As cobranças não seguem um intervalo regular de um mês ou um ano.";
      out = { recorrente: false, motivo };
    }
    Object.assign(out, { n, meses: meses.length, valor: med });
    i.evid.set(k, out);
    return out;
  }

  /* ---------- escolha do usuário ---------- */
  function regras(s) {
    s = s || App.store.state;
    s.recurrenceRules = s.recurrenceRules || {};
    s.recurrenceRules.porId = s.recurrenceRules.porId || {};
    s.recurrenceRules.futuras = s.recurrenceRules.futuras || {};
    return s.recurrenceRules;
  }
  // A regra dos próximos vale pelo ESTABELECIMENTO (chaveDe), como o indício: o mesmo serviço
  // com outro nome de cobrança ("Dm *Spotify" x "EBW*Spotify") segue a mesma regra. As regras gravadas antes
  // disso eram pela descrição (App.Cat.chave): continuam valendo.
  const chaveDaRegra = (titulo) => { const k = chaveDe(titulo); return k.length >= 3 ? k : App.Cat.chave(titulo); };
  const regraFutura = (r, titulo) => (r && r.futuras && (r.futuras[chaveDaRegra(titulo)] || r.futuras[App.Cat.chave(titulo)])) || null;
  function regraDe(t) {
    const r = App.store.state && App.store.state.recurrenceRules;
    if (!r) return null;
    if (r.porId && r.porId[t.id]) return { tipo: r.porId[t.id], origem: "voce" };
    const fu = regraFutura(r, t.title);
    if (fu && (t.dataCompra || t.date || "") >= fu.desde && !(fu.vistos || []).includes(t.id)) return { tipo: fu.tipo, origem: "regra", desde: fu.desde };
    return null;
  }
  // Regra para os próximos do estabelecimento (para mostrar no detalhe), ou null
  function futuraDe(t) {
    const fu = regraFutura(App.store.state && App.store.state.recurrenceRules, t.title);
    return fu ? { tipo: fu.tipo, desde: fu.desde } : null;
  }

  /* Recorrência de um lançamento: { tipo: recorrente|avulsa|parcelada, origem: voce|regra|auto,
   * rotulo, motivo (o indício das cobranças), auto (o que o app diria sozinho) }. */
  function de(t) {
    if (t && t.parcela) return { tipo: "parcelada", origem: "auto", rotulo: TIPOS.parcelada, motivo: "Uma compra só, paga em parcelas: não é cobrança recorrente." };
    const e = evidencia(chaveDe(t && t.title));
    const auto = e.recorrente ? "recorrente" : "avulsa";
    const r = regraDe(t);
    const tipo = r ? r.tipo : auto;
    return { tipo, origem: r ? r.origem : "auto", rotulo: TIPOS[tipo], motivo: e.motivo, auto, n: e.n, meses: e.meses, desde: r && r.desde };
  }
  const recorrente = (t) => aplica(t) && de(t).tipo === "recorrente";

  /* Marca o lançamento como recorrente ou avulsa (tipo null = volta para o automático).
   * op.futuras: também os próximos com esta descrição, a partir de hoje (os que já existem não mudam);
   * com tipo null, tira a regra dos próximos. Devolve { tipo, futuras }. */
  function marcar(t, tipo, op) {
    op = op || {};
    const r = regras();
    const k = chaveDaRegra(t.title);
    if (tipo) r.porId[t.id] = tipo;
    else delete r.porId[t.id];
    if (op.futuras) {
      delete r.futuras[App.Cat.chave(t.title)]; // regra antiga, pela descrição: a nova (ou nenhuma) fica no lugar
      if (tipo) {
        const hoje = hojeISO();
        const txs = (App.store.state && App.store.state.transactions) || [];
        r.futuras[k] = { tipo, desde: hoje, vistos: txs.filter((x) => x.id !== t.id && chaveDaRegra(x.title) === k && (x.dataCompra || x.date || "") >= hoje).map((x) => x.id) };
      } else delete r.futuras[k];
    }
    versao++;
    limpar();
    return { tipo, futuras: Boolean(op.futuras) };
  }

  // Só pelas cobranças, numa lista qualquer: a migração (import.js) usa antes de o estado novo virar o do app
  let externo = null; // o índice da última lista de fora (montado uma vez para a migração inteira)
  function pelasCobrancas(t, txs) {
    if (t.parcela) return "parcelada";
    if (txs && (!externo || externo.txs !== txs || externo.len !== txs.length)) externo = montar(txs);
    return evidencia(chaveDe(t.title), txs ? externo : indice()).recorrente ? "recorrente" : "avulsa";
  }

  App.Recorrencia = { de, recorrente, aplica, pelasCobrancas, chaveDe, marcar, futuraDe, limpar, versao: () => versao, TIPOS };
})();
