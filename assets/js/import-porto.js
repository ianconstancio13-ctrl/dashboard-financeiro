/* =========================================================================
 * import-porto.js — Importa o PDF da fatura do cartão Porto Seguro
 *
 * O servidor lê o PDF (server/src/porto/fatura-pdf.js) e devolve só os dados
 * da fatura, sem nome, CPF ou endereço. Aqui o usuário vê a prévia com as
 * conferências e, ao aplicar, a fatura daquele mês é trocada pela do PDF:
 * - valor, datas, resumo e limites do cartão;
 * - lançamentos da fatura (os importados antes no mesmo ciclo saem, para não duplicar);
 * - parcelamentos da Porto pelos da fatura mais recente importada
 *.
 * Importar o mesmo PDF de novo dá o mesmo resultado.
 *
 * Fatura ainda aberta (sem PDF): prints da lista de compras do app Mundo Porto.
 * O servidor lê cada print com o OCR do Windows (server/src/porto/print-ocr.js);
 * aqui os prints que se sobrepõem são juntados, o usuário revisa e corrige numa
 * lista editável e as compras entram na fatura aberta. Quando o PDF chegar,
 * ele troca tudo daquela fatura.
 * ========================================================================= */
(function () {
  "use strict";
  const UI = App.UI, C = App.C, E = UI.el, U = App.util;
  const CARTAO = "Porto Seguro";

  const dataBR = (iso) => (iso ? iso.split("-").reverse().join("/") : "—");
  const somarMeses = (ym, k) => U.addMonths(ym, k);
  const inicioDoCiclo = (f) => { const d = Number(f.fechamento.slice(8, 10)); const ym = somarMeses(f.mes, -1); return ym + "-" + String(d).padStart(2, "0"); };

  async function lerPdf(arquivo) {
    const r = await fetch(App.store.getApiBase() + "/api/porto/fatura-pdf", { method: "POST", headers: { "Content-Type": "application/pdf" }, body: arquivo });
    let corpo = null;
    try { corpo = await r.json(); } catch (e) { /* resposta sem JSON */ }
    if (!r.ok) throw new Error((corpo && corpo.error) || "O servidor não conseguiu ler o PDF (" + r.status + ").");
    return corpo;
  }

  // Categoria: a que o Open Finance deu ao mesmo estabelecimento nas outras contas e cartões
  // (ex.: a mesma farmácia no Nubank); senão, as regras por palavra do app.
  const chave = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim()
    .replace(/^((mp|pg|pp|pag|ec|ebw|dl|ifd|iz|sumup|mercadopago)\s+)+/, "") // prefixos de maquininha
    .split(" ").slice(0, 2).join(" ");
  function categoriasConhecidas() {
    const conta = {};
    (App.store.state.transactions || []).forEach((t) => {
      if (t.source !== "pluggy" || !t.category || t.category === "Outros" || !App.Finance.isConsumo(t)) return;
      const k = chave(t.title);
      if (k.length < 4) return;
      (conta[k] = conta[k] || {})[t.category] = (conta[k][t.category] || 0) + 1;
    });
    return new Map(Object.entries(conta).map(([k, cs]) => [k, Object.entries(cs).sort((a, b) => b[1] - a[1])[0][0]]));
  }
  function categoria(l, conhecidas) {
    if (l.tipo === "pagamento") return "Pagamento de fatura";
    if (l.tipo === "tarifa") return "Tarifas e juros";
    // Crédito numa parcela: o banco devolve os juros das parcelas que o usuário antecipou
    if (l.valor < 0 && l.parcela) return "Tarifas e juros";
    return App.Import.refinar(conhecidas.get(chave(l.titulo)) || null, l.titulo);
  }

  /* ---------- aplica uma fatura no estado (não salva) ---------- */
  function aplicar(f, { planos = true } = {}) {
    const s = App.store.state;
    s.cards = s.cards || [];
    let card = s.cards.find((c) => c.name === CARTAO);
    if (!card) {
      card = { id: U.uid(), name: CARTAO, bank: CARTAO, type: "físico + virtual", color: "#0a4ea2", invoices: [] };
      s.cards.push(card);
    }
    card.invoices = (card.invoices || []).filter((i) => i.month !== f.mes);
    // Pago além da fatura anterior dentro do ciclo: a fatura cai, mas as compras não. Com compras + antecipado, o
    // app conta o gasto do mês pelas compras (comprasDaFatura).
    const r = f.resumo || {};
    // o que a loja devolveu (estorno, desconto de antecipação) não é pagamento nem gasto: sai do antecipado e das compras
    const devolvido = U.round2(-(f.lancamentos || []).filter((l) => l.valor < 0 && l.tipo === "estorno").reduce((a, l) => a + l.valor, 0));
    const antecipado = r.pagamentos != null && r.saldoAnterior != null ? U.round2(Math.max(0, r.pagamentos - devolvido - r.saldoAnterior)) : 0;
    card.invoices.push({
      month: f.mes, amount: f.total, closeDate: f.fechamento, dueDate: f.vencimento, minimo: f.minimo,
      compras: U.round2((Number(f.compras) || 0) - devolvido), antecipado, ...(devolvido > 0 ? { devolvido } : {}),
      resumo: f.resumo, finais: f.cartoes.map((c) => c.final), source: "porto-pdf", conferida: Boolean(f.conferencia.ok),
    });
    card.invoices.sort((a, b) => U.monthIndex(a.month) - U.monthIndex(b.month));
    const maisRecente = card.invoices[card.invoices.length - 1].month === f.mes;
    // fechamento e vencimento são os da fatura MAIS RECENTE: importar uma fatura antiga não pode trocá-los
    // (a data de cada parcela depende do dia de fechamento)
    if (maisRecente) { card.closeDay = Number(f.fechamento.slice(8, 10)); card.dueDay = Number(f.vencimento.slice(8, 10)); }
    if (maisRecente && f.limite) {
      if (f.limite.total != null) card.limit = f.limite.total;
      if (f.limite.disponivel != null) card.limitAvailable = f.limite.disponivel;
      if (f.limite.utilizado != null) card.limitUsed = f.limite.utilizado;
    }

    // lançamentos: troca os desta fatura (inclusive os importados de outra forma no mesmo ciclo)
    const ini = inicioDoCiclo(f);
    const conhecidas = categoriasConhecidas();
    const antes = (s.transactions || []).length;
    s.transactions = (s.transactions || []).filter((t) => !(t.card === CARTAO && (t.fatura === f.mes || (!t.fatura && t.date >= ini && t.date < f.fechamento))));
    const removidos = antes - s.transactions.length;
    f.lancamentos.forEach((l, i) => s.transactions.push({
      id: "porto-" + f.mes + "-" + i, date: l.data, title: l.titulo, amount: l.valor, card: CARTAO,
      category: categoria(l, conhecidas), source: "porto-pdf", fatura: f.mes, parcela: l.parcela || undefined, final: l.final,
      dataCompra: l.dataCompra !== l.data ? l.dataCompra : undefined,
    }));
    parcelasDoNome(s); // "PA/03" no nome: antes de trocar os planos, que dizem o total de parcelas
    App.Finance.normalizarDatasDeParcelas(s.transactions, s.cards); // parcela no dia da compra (finance.js)

    App.Cat.aplicarRegras(s.transactions); // categorias que o usuário escolheu
    marcarAdiantadas(s, f.mes); // antes de trocar os planos: eles dizem qual parcela é a do mês
    vincularEstornos(s);

    // parcelamentos: os da fatura mais recente valem para os próximos meses
    let trocados = 0;
    if (planos && maisRecente) {
      const antesP = (s.installments || []).length;
      s.installments = (s.installments || []).filter((i) => !(i.card === CARTAO && !i.earmark));
      trocados = antesP - s.installments.length;
      f.planos.filter((p) => !ehAdiantada(s, { nome: p.nome, k: p.k, n: p.n, valor: p.valor, fatura: f.mes })).forEach((p) => s.installments.push({
        id: U.uid(), name: p.nome, total: p.n, value: p.valor, firstMonth: p.primeiroMes,
        category: categoria({ tipo: p.tipo, titulo: p.nome }, conhecidas), card: CARTAO, earmark: null, source: "porto-pdf",
      }));
      // parcela que só vem no nome: a fatura não a lista como parcelamento, e as próximas sairiam da previsão
      s.transactions.filter((t) => t.card === CARTAO && t.fatura === f.mes && t.parcela && t.amount > 0 && RE_PARCELA_NO_NOME.test(t.title || "")).forEach((t) => {
        const [k, n] = t.parcela.split("/").map(Number);
        s.installments.push({ id: U.uid(), name: semParcelaNoNome(t.title), total: n, value: t.amount, firstMonth: U.addMonths(f.mes, -(k - 1)), category: t.category, card: CARTAO, earmark: null, source: "porto-pdf" });
      });
      App.Cat.aplicarRegrasPlanos(s.installments);
    }
    // "atualizado em" só muda com a fatura mais recente: importar uma antiga não deixa o cartão parecer em dia
    if (maisRecente) { card.lastSync = new Date().toISOString(); card.lastSyncSource = "porto-pdf"; }
    s.bankData = s.bankData || {};
    s.bankData.portoPdf = Object.assign({}, s.bankData.portoPdf, { [f.mes]: { importadoEm: new Date().toISOString(), conferida: Boolean(f.conferencia.ok) } });
    return { removidos, trocados, maisRecente };
  }

  /* ---------- prévia de uma ou mais faturas ---------- */
  function previa(faturas) {
    faturas.sort((a, b) => (a.mes < b.mes ? -1 : 1));
    const s = App.store.state;
    const card = (s.cards || []).find((c) => c.name === CARTAO);
    const ultimaNoApp = card && card.invoices && card.invoices.length ? card.invoices[card.invoices.length - 1].month : null;
    const okIcone = (b) => (b ? "✅" : "⚠️");
    const blocos = faturas.map((f) => {
      const atual = card && (card.invoices || []).find((i) => i.month === f.mes);
      const cf = f.conferencia;
      return E("div", { class: "porto-prev" },
        E("div", { class: "porto-prev-head" },
          E("strong", { text: "Fatura de " + U.monthLong(f.mes) }),
          E("span", { class: "badge", style: "--tone:" + (cf.ok ? "var(--success)" : "var(--warn)"), text: cf.ok ? "conferida" : "confira" })),
        E("div", { class: "info-row" }, E("span", { class: "muted", text: "Total" }), E("strong", { text: UI.money(f.total) + (atual ? "  (hoje no app: " + UI.money(atual.amount) + ")" : "") })),
        E("div", { class: "info-row" }, E("span", { class: "muted", text: "Fecha / vence" }), E("span", { text: dataBR(f.fechamento) + " / " + dataBR(f.vencimento) })),
        E("div", { class: "info-row" }, E("span", { class: "muted", text: "Lançamentos" }), E("span", { text: f.lancamentos.length + " (cartões final " + f.cartoes.map((c) => c.final).join(" e ") + ")" })),
        E("div", { class: "info-row" }, E("span", { class: "muted", text: "Parcelamentos ativos" }), E("span", { text: String(f.planos.length) })),
        E("ul", { class: "porto-checks" },
          f.cartoes.map((c) => E("li", { text: okIcone(c.bate) + " Cartão final " + c.final + ": " + c.lancamentos + " lançamentos somam o total impresso" })),
          E("li", { text: okIcone(cf.despesas) + " Compras somam as \"Despesas\" do resumo" }),
          E("li", { text: okIcone(cf.pagamentos) + " Pagamentos e créditos somam o resumo" }),
          E("li", { text: okIcone(cf.total) + " Saldo anterior − pagamentos + compras = total da fatura" })));
    });
    const recente = faturas[faturas.length - 1];
    const trocaPlanos = !ultimaNoApp || recente.mes >= ultimaNoApp;
    UI.modal({
      title: faturas.length > 1 ? "Importar " + faturas.length + " faturas da Porto" : "Importar fatura da Porto",
      content: E("div", null,
        blocos,
        E("p", { class: "muted", style: "margin-top:10px;font-size:12.5px" },
          "Ao aplicar, a fatura de cada mês é trocada pela do PDF (os lançamentos já importados no mesmo período saem, para não duplicar). " +
          (trocaPlanos ? "Os parcelamentos da Porto passam a ser os da fatura de " + U.monthLong(recente.mes) + "." : "Os parcelamentos não mudam, porque o app já tem uma fatura mais nova.") +
          " Nome, CPF e endereço do PDF não são guardados.")),
      buttons: [
        { label: "Cancelar", variant: "ghost" },
        {
          label: "Aplicar", variant: "primary",
          onClick: () => {
            let removidos = 0;
            faturas.forEach((f) => { removidos += aplicar(f).removidos; });
            App.store.save();
            App.refresh();
            UI.toast(faturas.length + (faturas.length > 1 ? " faturas da Porto importadas" : " fatura da Porto importada") + (removidos ? " (" + removidos + " lançamentos antigos trocados)" : "") + ".");
          },
        },
      ],
    });
  }

  /* ---------- escolher os PDFs ---------- */
  function escolher() {
    if (!App.store.online) return UI.toast("Abra o app pelo servidor (Abrir-Financeiro.cmd) para importar o PDF.", "error");
    const input = E("input", { type: "file", accept: "application/pdf,.pdf", multiple: "multiple", style: "display:none" });
    input.addEventListener("change", async () => {
      const arquivos = [...input.files];
      input.remove();
      if (!arquivos.length) return;
      UI.toast("Lendo " + (arquivos.length > 1 ? arquivos.length + " PDFs" : "o PDF") + "...");
      const faturas = [];
      for (const a of arquivos) {
        try { faturas.push(await lerPdf(a)); } catch (e) { UI.toast(a.name + ": " + e.message, "error"); }
      }
      if (faturas.length) previa(faturas);
    });
    document.body.appendChild(input);
    input.click();
  }

  /* ---------- prints da fatura aberta ---------- */
  async function lerPrint(arquivo) {
    const tipo = /^image\/(png|jpeg|webp)$/.test(arquivo.type) ? arquivo.type : "image/jpeg";
    const r = await fetch(App.store.getApiBase() + "/api/porto/print", { method: "POST", headers: { "Content-Type": tipo }, body: arquivo });
    let corpo = null;
    try { corpo = await r.json(); } catch (e) { /* resposta sem JSON */ }
    if (!r.ok) throw new Error((corpo && corpo.error) || "O servidor não conseguiu ler o print (" + r.status + ").");
    return corpo;
  }
  // A mesma compra em dois prints: mesma data, valor e parcela (o nome lido pelo OCR pode variar)
  const chaveItem = (i) => [i.dataCompra || i.data, i.valor, i.parcela || ""].join("|");
  /* A mesma compra vista PENDENTE num print e LANÇADA em outro: o banco ajusta centavos e o OCR muda letras, então a chave exata acima não casa. a, b = { data (da compra), valor, parcela, titulo }. */
  const diasEntre = (a, b) => Math.abs(new Date(a + "T12:00:00") - new Date(b + "T12:00:00")) / 864e5;
  const comecoDoNome = (t) => chave(t).replace(/^((pg|pag|pagto|mp|pp|ec)\s+)+/, "").replace(/\s+/g, "").slice(0, 5); // sem "PG ", "PP "...
  function mesmaCompraAjustada(a, b) {
    if ((a.parcela || "") !== (b.parcela || "") || !a.data || !b.data) return false;
    if (Math.abs(a.valor - b.valor) > Math.max(0.5, 0.02 * Math.max(Math.abs(a.valor), Math.abs(b.valor)))) return false;
    if (diasEntre(a.data, b.data) > 3) return false;
    const na = comecoDoNome(a.titulo), nb = comecoDoNome(b.titulo);
    return na.length >= 3 && na === nb;
  }
  const comoItem = (t) => ({ data: t.dataCompra || t.date, valor: t.amount, parcela: t.parcela, titulo: t.title });
  /* Parcela escrita só no nome ("SEGURADORA PA/03"), sem o "Parcela 3 de 4": o lançamento ficava sem
   * parcela, não casava com a versão pendente da mesma compra (ficava em dobro) e mantinha a data da compra em
   * todas as faturas. O total vem de outra parcela da mesma compra ou do plano;
   * sem saber o total, fica como está. */
  const RE_PARCELA_NO_NOME = /\bPA\s*\/\s*(\d{1,2})\b/i;
  const semParcelaNoNome = (t) => String(t || "").replace(/\s*\bPA\s*\/\s*\d{1,2}\b.*$/i, "").trim() || String(t || "");
  const valorPerto = (a, b) => Math.abs(a - b) <= Math.max(0.5, 0.02 * Math.max(Math.abs(a), Math.abs(b)));
  function parcelaDoNome(s, titulo, valor, ignorar) {
    const m = RE_PARCELA_NO_NOME.exec(titulo || "");
    const nome = comecoDoNome(titulo);
    if (!m || nome.length < 3) return null;
    const irma = ((s && s.transactions) || []).find((x) => x !== ignorar && x.card === CARTAO && x.parcela && comecoDoNome(x.title) === nome && valorPerto(x.amount, valor));
    const plano = irma ? null : ((s && s.installments) || []).find((i) => i.card === CARTAO && comecoDoNome(i.name) === nome && valorPerto(i.value, valor));
    const n = irma ? Number(irma.parcela.split("/")[1]) : plano ? Number(plano.total) : 0;
    const k = Number(m[1]);
    return n >= 2 && k >= 1 && k <= n ? k + "/" + n : null;
  }
  /* Parcela sem marca nenhuma no print (a anuidade vem sem "Parcela 3 de 12"; sem ela, o
   * app contava a parcela do plano do PDF como ainda por entrar e a anuidade como compra à vista): se um plano do
   * PDF com o mesmo nome e valor está ativo na fatura do lançamento e essa parcela ainda não está lá, é ela. */
  function parcelaDoPlano(s, t) {
    if (t.source !== "porto-print" || !t.fatura || !(t.amount > 0)) return null;
    const nome = chave(t.title);
    if (nome.length < 3) return null;
    const plano = ((s && s.installments) || []).find((i) => i.card === CARTAO && i.source === "porto-pdf" && chave(i.name) === nome && valorPerto(Number(i.value) || 0, t.amount));
    const n = plano ? Number(plano.total) : 0;
    const k = plano ? U.monthDiff(t.fatura, plano.firstMonth) + 1 : 0;
    if (!(n >= 2 && k >= 1 && k <= n)) return null;
    const p = k + "/" + n;
    return ((s && s.transactions) || []).some((x) => x !== t && x.card === CARTAO && x.fatura === t.fatura && x.parcela === p && chave(x.title) === nome) ? null : p;
  }
  // Idempotente. Da 2ª parcela em diante a data impressa é a da compra: normalizarDatasDeParcelas põe no ciclo
  function parcelasDoNome(s) {
    let n = 0;
    ((s && s.transactions) || []).forEach((t) => {
      if (t.parcela || t.card !== CARTAO) return;
      const p = parcelaDoNome(s, t.title, t.amount, t) || parcelaDoPlano(s, t);
      if (!p) return;
      t.parcela = p;
      if (Number(p.split("/")[0]) > 1 && !t.dataCompra) t.dataCompra = t.date;
      n++;
    });
    return n;
  }
  /* Parcelas adiantadas na Porto. Na mesma fatura
   * aparecem a parcela do mês e as seguintes da mesma compra: a do mês é a que o plano espera (sem plano, a menor); as
   * maiores são adiantadas e vão para state.parcelasAdiantadas (finance.js: o plano termina antes). Duas compras
   * iguais em meses diferentes têm cada uma o seu plano, e as duas são "do mês". Devolve quantos registros criou. */
  const kn = (t) => { const [k, n] = String((t && t.parcela) || "").split("/").map(Number); return n >= 2 && k >= 1 && k <= n ? { k, n } : null; };
  function marcarAdiantadas(s, mes) {
    if (!s || !mes) return 0;
    s.parcelasAdiantadas = Array.isArray(s.parcelasAdiantadas) ? s.parcelasAdiantadas : [];
    const grupos = [];
    (s.transactions || []).filter((t) => t.card === CARTAO && t.fatura === mes && t.amount > 0 && kn(t)).forEach((t) => {
      const { n } = kn(t), nome = comecoDoNome(t.title);
      if (nome.length < 3) return;
      const g = grupos.find((x) => x.nome === nome && x.n === n && valorPerto(x.valor, t.amount));
      if (g) g.itens.push(t);
      else grupos.push({ nome, n, valor: t.amount, itens: [t] });
    });
    let novos = 0;
    grupos.forEach((g) => {
      const ks = [...new Set(g.itens.map((t) => kn(t).k))].sort((a, b) => a - b);
      if (ks.length < 2) return;
      const planos = (s.installments || []).filter((i) => i.card === CARTAO && Number(i.total) === g.n && comecoDoNome(i.name) === g.nome && valorPerto(Number(i.value) || 0, g.valor));
      const esperada = (i) => U.monthDiff(mes, i.firstMonth) + 1;
      const doMes = new Set(planos.map(esperada).filter((k) => ks.includes(k)));
      if (!doMes.size) doMes.add(ks[0]);
      const min = Math.min(...doMes);
      const plano = planos.find((i) => esperada(i) === min) || planos[0];
      g.itens.forEach((t) => {
        const { k, n } = kn(t);
        if (doMes.has(k) || k < min) return;
        if (ehAdiantada(s, { nome: t.title, k, n, valor: t.amount, fatura: mes })) return;
        s.parcelasAdiantadas.push({ card: CARTAO, nome: plano ? plano.name : semParcelaNoNome(t.title), k, n, valor: t.amount, fatura: mes, data: t.date, titulo: t.title, origem: "fatura da Porto", em: new Date().toISOString().slice(0, 10) });
        novos++;
      });
    });
    return novos;
  }
  // a linha é de uma parcela adiantada já registrada nesta fatura?
  function ehAdiantada(s, { nome, k, n, valor, fatura }) {
    return (Array.isArray(s && s.parcelasAdiantadas) ? s.parcelasAdiantadas : []).some((a) => a.card === CARTAO && a.fatura === fatura && a.k === k && a.n === n && valorPerto(a.valor, valor) && comecoDoNome(a.nome) === comecoDoNome(nome));
  }
  /* Estorno de compra parcelada na Porto: a Porto devolve a compra inteira numa linha de CRÉDITO sem
   * parcela, com o nome da loja, depois de trazer todas as parcelas para a fatura. Vincula o
   * crédito às parcelas (reembolso), para Gastos contar zero. Só quando a soma das parcelas bate com o crédito.
   * Devolve quantas parcelas vinculou. */
  function vincularEstornos(s) {
    const txs = (s && s.transactions) || [];
    s.reimbursements = Array.isArray(s.reimbursements) ? s.reimbursements : [];
    const soma = (campo, id) => s.reimbursements.reduce((a, r) => a + (r[campo] === id ? Number(r.amount) || 0 : 0), 0);
    const r2 = (v) => Math.round(v * 100) / 100;
    let n = 0;
    txs.filter((c) => c.card === CARTAO && c.amount < 0 && !c.parcela && c.category !== "Pagamento de fatura" && !/^pagamento\b/i.test(c.title || "")).forEach((c) => {
      const livre = r2(Math.abs(c.amount) - soma("refundId", c.id));
      const nome = comecoDoNome(c.title);
      if (!(livre > 0.01) || nome.length < 3) return;
      const grupos = [];
      txs.filter((t) => t.card === CARTAO && t.amount > 0 && kn(t) && comecoDoNome(t.title) === nome && (!t.fatura || !c.fatura || t.fatura <= c.fatura)).forEach((t) => {
        const g = grupos.find((x) => x.n === kn(t).n && valorPerto(x.valor, t.amount));
        if (g) g.itens.push(t);
        else grupos.push({ n: kn(t).n, valor: t.amount, itens: [t] });
      });
      const g = grupos.find((x) => Math.abs(r2(x.itens.reduce((a, t) => a + t.amount, 0)) - Math.abs(c.amount)) <= 0.05);
      if (!g) return;
      g.itens.forEach((t) => {
        const falta = r2(t.amount - soma("expenseId", t.id));
        if (!(falta > 0.005)) return;
        s.reimbursements.push({ expenseId: t.id, refundId: c.id, amount: falta, linkedAt: new Date().toISOString(), auto: "estorno" });
        n++;
      });
    });
    return n;
  }
  // O que o usuário escolheu no lançamento que sai (categoria, nome, recorrência) passa para o que fica
  function herdarEscolhas(s, de, para) {
    [s.categoryRules && s.categoryRules.porId, s.nameRules && s.nameRules.porId, s.recurrenceRules && s.recurrenceRules.porId, s.categoryReviews].forEach((m) => {
      if (!m || m[de] === undefined) return;
      if (m[para] === undefined) m[para] = m[de];
      delete m[de];
    });
  }
  /* Limpa o que já ficou em dobro nos prints (idempotente): reconhece a parcela escrita só no nome e tira a
   * pendente quando a mesma compra já está lançada na mesma fatura. A fatura que era a soma das compras é
   * refeita. Devolve quantos lançamentos mudaram (parcela reconhecida + pendentes que saíram). */
  function limparPendentesRepetidas(s) {
    const doNome = parcelasDoNome(s);
    const txs = (s && s.transactions) || [];
    const prints = txs.filter((t) => t.source === "porto-print");
    const sair = new Map(); // pendente -> lançada
    const usadas = new Set();
    prints.filter((t) => t.pending).forEach((p) => {
      const g = prints.find((t) => !t.pending && !usadas.has(t) && t.card === p.card && t.fatura === p.fatura && mesmaCompraAjustada(comoItem(p), comoItem(t)));
      if (g) { sair.set(p, g); usadas.add(g); }
    });
    if (!sair.size) return doNome;
    const somaDe =(lista, mes) => Math.round(lista.filter((t) => t.card === CARTAO && t.fatura === mes && t.amount > 0 && t.category !== "Pagamento de fatura").reduce((a, t) => a + t.amount, 0) * 100) / 100;
    const meses = [...new Set([...sair.keys()].map((p) => p.fatura))];
    const antes = new Map(meses.map((m) => [m, somaDe(txs, m)]));
    sair.forEach((g, p) => { herdarEscolhas(s, p.id, g.id); if (g.category !== p.category && s.categoryRules && s.categoryRules.porId && s.categoryRules.porId[g.id]) g.category = s.categoryRules.porId[g.id]; });
    s.transactions = txs.filter((t) => !sair.has(t));
    const card = (s.cards || []).find((c) => c.name === CARTAO);
    meses.forEach((m) => {
      const inv = card && (card.invoices || []).find((i) => i.month === m);
      if (inv && inv.source === "porto-print" && Math.abs(inv.amount - antes.get(m)) < 0.01) inv.amount = somaDe(s.transactions, m);
    });
    return doNome + sair.size;
  }
  /* Desconto de juros da antecipação: ao antecipar parcelas, a Porto cobra cada
   * parcela inteira e devolve os juros numa linha de CRÉDITO com o mesmo nome e o mesmo número de parcela
   *. Antes ficava em "Outros", com a marca de parcela e um "total" sem sentido,
   * e o gasto contava a parcela cheia. Idempotente: a categoria vira "Tarifas e juros" e o crédito é ligado à cobrança que ele abate (reembolso: o gasto da cobrança fica líquido).
   * Devolve quantos lançamentos mudaram. */
  function descontosDeAntecipacao(s) {
    const txs = (s && s.transactions) || [];
    const creditos = txs.filter((t) => t.card === CARTAO && t.amount < 0 && t.parcela && t.category !== "Pagamento de fatura");
    if (!creditos.length) return 0;
    s.reimbursements = Array.isArray(s.reimbursements) ? s.reimbursements : [];
    const regras = (s.categoryRules && s.categoryRules.porId) || {};
    const ligado = (id) => s.reimbursements.reduce((a, r) => a + (r.refundId === id ? Number(r.amount) || 0 : 0), 0);
    const abatido = (id) => s.reimbursements.reduce((a, r) => a + (r.expenseId === id ? Number(r.amount) || 0 : 0), 0);
    let n = 0;
    creditos.forEach((c) => {
      if (!regras[c.id] && c.category !== "Tarifas e juros") { c.category = "Tarifas e juros"; n++; }
      const falta = Math.round((Math.abs(c.amount) - ligado(c.id)) * 100) / 100;
      if (!(falta > 0.005)) return;
      const nome = comecoDoNome(c.title);
      const cobranca = txs.find((t) => t.card === CARTAO && t.amount > 0 && t.fatura === c.fatura && t.parcela === c.parcela && comecoDoNome(t.title) === nome && t.amount - abatido(t.id) >= falta - 0.005);
      if (!cobranca) return;
      s.reimbursements.push({ expenseId: cobranca.id, refundId: c.id, amount: falta, linkedAt: new Date().toISOString(), auto: "antecipacao" });
      n++;
    });
    return n;
  }
  const mesmoSemDia =(a, b) => (a.mesCompra || (a.dataCompra || "").slice(0, 7)) === (b.mesCompra || (b.dataCompra || "").slice(0, 7)) && a.valor === b.valor && (a.parcela || "") === (b.parcela || "");

  // Prints que se sobrepõem mostram a mesma compra: de cada uma fica o maior número de vezes
  // que ela aparece num print só (duas compras iguais no mesmo dia continuam duas). O nome
  // escolhido é o mais lido entre os prints (empate: o mais longo).
  function juntar(resultados) {
    const vezes = new Map(), exemplo = new Map(), nomes = new Map();
    resultados.forEach((r) => {
      const local = new Map();
      r.itens.filter((i) => !i.semDia).forEach((i) => {
        const k = chaveItem(i);
        local.set(k, (local.get(k) || 0) + 1);
        if (!exemplo.has(k)) exemplo.set(k, i);
        const n = nomes.get(k) || new Map();
        n.set(i.titulo, (n.get(i.titulo) || 0) + 1);
        nomes.set(k, n);
      });
      local.forEach((n, k) => vezes.set(k, Math.max(vezes.get(k) || 0, n)));
    });
    const itens = [];
    vezes.forEach((n, k) => {
      const titulo = [...nomes.get(k).entries()].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)[0][0];
      for (let j = 0; j < n; j++) itens.push(Object.assign({}, exemplo.get(k), { titulo }));
    });
    // o OCR perdeu o dia: entra só se nenhum print mostrou o mesmo lançamento com data
    resultados.forEach((r) => r.itens.filter((i) => i.semDia).forEach((i) => {
      if (!itens.some((e) => mesmoSemDia(e, i))) itens.push(Object.assign({}, i));
    }));
    itens.sort((a, b) => ((a.dataCompra || a.mesCompra + "-00") < (b.dataCompra || b.mesCompra + "-00") ? 1 : -1));
    const contagem = {};
    resultados.forEach((r) => (contagem[r.mes] = (contagem[r.mes] || 0) + 1));
    const mes = Object.entries(contagem).sort((a, b) => b[1] - a[1])[0][0];
    const doMes = resultados.filter((r) => r.mes === mes);
    return {
      mes, prints: resultados.length,
      fechamento: doMes[0].fechamento,
      vencimento: (doMes.find((r) => r.vencimento) || {}).vencimento || null,
      total: (doMes.find((r) => r.total != null) || {}).total ?? null,
      limite: resultados.some((r) => r.limite) ? Object.assign({}, ...resultados.map((r) => r.limite).filter(Boolean)) : null,
      cortados: resultados.reduce((n, r) => n + (r.cortados || 0), 0),
      itens,
    };
  }

  function previaPrints(info) {
    const s = App.store.state;
    // "PA/03" no nome vira parcela antes de comparar: senão a compra já importada não seria reconhecida
    info.itens.forEach((i) => { if (!i.parcela) { const p = parcelaDoNome(s, i.titulo, i.valor); if (p) i.parcela = p; } });
    const card = (s.cards || []).find((c) => c.name === CARTAO);
    const fatura = card && (card.invoices || []).find((i) => i.month === info.mes);
    if (fatura && fatura.source === "porto-pdf") return UI.toast("A fatura de " + U.monthLong(info.mes) + " já veio pelo PDF; os prints não são necessários.", "error");
    const existentes = (s.transactions || []).filter((t) => t.card === CARTAO && t.source === "porto-print" && t.fatura === info.mes);
    const jaTem = new Map();
    existentes.forEach((t) => { const k = chaveItem({ data: t.dataCompra || t.date, valor: t.amount, parcela: t.parcela }); jaTem.set(k, (jaTem.get(k) || 0) + 1); });

    const linhas = [];
    const lista = E("div", { class: "print-lista" });
    const resumo = E("div", { class: "print-resumo" });
    const substituir = E("input", { type: "checkbox" });
    const ddmm = (iso) => (iso ? iso.slice(8, 10) + "/" + iso.slice(5, 7) : "");
    const deDdmm = (txt, ref) => {
      const m = String(txt).match(/^(\d{1,2})\/(\d{1,2})$/);
      if (!m) return null;
      let ano = Number((info.fechamento || ref).slice(0, 4));
      let iso = ano + "-" + m[2].padStart(2, "0") + "-" + m[1].padStart(2, "0");
      if (info.fechamento && iso > info.fechamento) iso = (ano - 1) + iso.slice(4);
      return iso;
    };

    function atualizarResumo() {
      const marcadas = linhas.filter((l) => l.usar.checked);
      const compras = marcadas.filter((l) => l.item.tipo !== "pagamento").reduce((a, l) => a + (parseFloat(l.valor.value) || 0), 0);
      // somando com as compras de prints já importadas (a menos que vá trocá-las)
      const somaJa = existentes.length && !substituir.checked ? existentes.filter((t) => t.amount > 0 && t.category !== "Pagamento de fatura").reduce((a, t) => a + t.amount, 0) : 0;
      const soma = Math.round((compras + somaJa) * 100) / 100;
      const bate = info.total != null && Math.abs(soma - info.total) < 0.01;
      UI.clear(resumo).appendChild(E("div", null,
        E("div", { class: "info-row" }, E("span", { class: "muted", text: "Fatura" }), E("strong", { text: U.monthLong(info.mes) + " (aberta)" + (info.vencimento ? " · vence " + ddmm(info.vencimento) : "") })),
        info.total != null ? E("div", { class: "info-row" }, E("span", { class: "muted", text: "Total no app da Porto" }), E("strong", { text: UI.money(info.total) })) : null,
        info.limite && info.limite.disponivel != null ? E("div", { class: "info-row" }, E("span", { class: "muted", text: "Limite disponível" }), E("strong", { text: UI.money(info.limite.disponivel) + (info.limite.total ? " de " + UI.money(info.limite.total) : "") })) : null,
        E("div", { class: "info-row" }, E("span", { class: "muted", text: "Soma das compras marcadas" + (somaJa ? " + já importadas" : "") }), E("strong", { text: UI.money(soma) })),
        info.total != null
          ? E("p", { class: bate ? "print-ok" : "print-aviso", text: bate ? "✅ As compras somam o total da fatura aberta." : "⚠️ Diferença de " + UI.money(Math.abs(info.total - soma)) + ". Falta algum print, ou o OCR leu algo errado? Corrija abaixo." })
          : E("p", { class: "muted", style: "font-size:12.5px", text: "Não vi o total da fatura nos prints (ele fica no topo da tela). Sem ele, o app usa a soma das compras." }),
        info.cortados ? E("p", { class: "muted", style: "font-size:12.5px", text: info.cortados + " lançamento(s) cortado(s) na borda de algum print ficaram de fora; se não aparecem completos em outro print, mande mais um." }) : null));
    }

    function novaLinha(item, marcado, tag) {
      const usar = E("input", { type: "checkbox" });
      usar.checked = marcado;
      const data = E("input", { class: "input", value: ddmm(item.dataCompra || item.data), placeholder: "dd/mm", inputmode: "numeric", title: "dia/mês da compra" });
      const titulo = E("input", { class: "input", value: item.titulo });
      const valor = E("input", { class: "input", type: "number", step: "0.01", value: String(item.valor) });
      [usar, valor].forEach((el) => el.addEventListener("input", atualizarResumo));
      usar.addEventListener("change", atualizarResumo);
      const l = { item, usar, data, titulo, valor };
      linhas.push(l);
      lista.appendChild(E("div", { class: "print-linha" + (item.tipo === "pagamento" ? " pag" : "") },
        usar, data, E("div", { class: "print-desc" }, titulo, E("div", { class: "print-tags" },
          item.parcela ? E("span", { class: "tag", text: "parcela " + item.parcela }) : null,
          item.tipo === "pagamento" ? E("span", { class: "tag", text: "pagamento" }) : null,
          item.final ? E("span", { class: "tag", text: "final " + item.final }) : null,
          item.pendente ? E("span", { class: "tag", text: "pendente" }) : null,
          item.semDia ? E("span", { class: "tag warn", text: "o print não mostrou o dia: preencha" }) : null,
          tag ? E("span", { class: "tag warn", text: tag }) : null)),
        valor));
    }

    const restantes = new Map(jaTem);
    const trocadas = new Set(); // pendentes já no app que uma compra lançada destes prints substitui
    const itemDe = (i) => ({ data: i.dataCompra || i.data, valor: i.valor, parcela: i.parcela, titulo: i.titulo });
    info.itens.forEach((i) => {
      const k = chaveItem(i);
      if ((restantes.get(k) || 0) > 0) { restantes.set(k, restantes.get(k) - 1); return novaLinha(i, false, "já no app"); }
      // a mesma compra com centavos ou letras diferentes: pendente num print, lançada em outro
      if (i.pendente && info.itens.some((x) => x !== i && !x.pendente && mesmaCompraAjustada(itemDe(i), itemDe(x)))) return novaLinha(i, false, "repetida: vale a lançada");
      const gemea = existentes.find((t) => !trocadas.has(t) && Boolean(t.pending) !== Boolean(i.pendente) && mesmaCompraAjustada(itemDe(i), comoItem(t)));
      if (gemea && i.pendente) return novaLinha(i, false, "já no app (lançada)");
      if (gemea) { trocadas.add(gemea); return novaLinha(Object.assign({}, i, { substitui: gemea.id }), true, "troca a pendente de " + UI.money(gemea.amount)); }
      novaLinha(i, true, null);
    });
    const adicionar = C.btn("Adicionar compra", () => {
      const hoje = U.hoje(); // o dia daqui, não o de Londres (toISOString vira amanhã depois das 21h)
      novaLinha({ data: hoje, dataCompra: hoje, titulo: "", valor: 0, tipo: "compra", parcela: null, final: null }, true, "manual");
      atualizarResumo();
    }, "ghost", "plus");
    substituir.addEventListener("change", atualizarResumo);
    atualizarResumo();

    UI.modal({
      title: "Compras da fatura aberta da Porto",
      content: E("div", null,
        E("p", { class: "muted", style: "font-size:12.5px;margin-bottom:8px" }, info.prints + " print(s) lido(s) com o OCR do Windows, aqui no seu PC. Confira cada linha: dá para corrigir data, nome e valor, ou desmarcar."),
        resumo, lista,
        E("div", { style: "margin-top:10px" }, adicionar),
        existentes.length ? E("label", { class: "print-subst" }, substituir, " Trocar as " + existentes.length + " compras de prints já importadas desta fatura por estas") : null,
        E("p", { class: "muted", style: "font-size:12px;margin-top:8px" }, "Quando a fatura fechar, importe o PDF: ele substitui tudo desta fatura.")),
      buttons: [
        { label: "Cancelar", variant: "ghost" },
        {
          label: "Aplicar", variant: "primary",
          onClick: () => {
            const escolhidas = [];
            for (const l of linhas.filter((x) => x.usar.checked)) {
              const data = deDdmm(l.data.value, l.item.dataCompra || l.item.data || info.fechamento);
              const v = parseFloat(l.valor.value);
              const titulo = l.titulo.value.trim();
              if (!data || !titulo || !(Math.abs(v) > 0)) { UI.toast("Confira a linha \"" + (titulo || "sem nome") + "\": precisa de data (dd/mm), nome e valor.", "error"); return false; }
              const k = l.item.parcela ? Number(l.item.parcela.split("/")[0]) : 1;
              const inicio = info.fechamento ? U.addMonths(info.mes, -1) + info.fechamento.slice(7) : data;
              escolhidas.push({ data: k > 1 ? inicio : data, dataCompra: data, titulo, valor: Math.round(v * 100) / 100, tipo: l.item.tipo, parcela: l.item.parcela, final: l.item.final, pendente: l.item.pendente, substitui: l.item.substitui });
            }
            if (!escolhidas.length) { UI.toast("Nenhuma compra marcada.", "error"); return false; }
            aplicarPrints(info, escolhidas, substituir.checked);
          },
        },
      ],
    });
  }

  function aplicarPrints(info, itens, substituir) {
    const s = App.store.state;
    s.cards = s.cards || [];
    let card = s.cards.find((c) => c.name === CARTAO);
    if (!card) {
      card = { id: U.uid(), name: CARTAO, bank: CARTAO, type: "físico + virtual", color: "#0a4ea2", invoices: [] };
      s.cards.push(card);
    }
    if (substituir) s.transactions = (s.transactions || []).filter((t) => !(t.card === CARTAO && t.source === "porto-print" && t.fatura === info.mes));
    const conhecidas = categoriasConhecidas();
    // A compra lançada entra no lugar da pendente que já estava no app, com o que o usuário tinha escolhido nela
    const saem = new Set(itens.map((i) => i.substitui).filter(Boolean));
    itens.forEach((i) => {
      const id = "porto-print-" + info.mes + "-" + U.uid();
      if (i.substitui) herdarEscolhas(s, i.substitui, id);
      s.transactions.push({
        id, date: i.data, title: i.titulo, amount: i.valor, card: CARTAO,
        category: categoria({ tipo: i.tipo, titulo: i.titulo }, conhecidas), source: "porto-print", fatura: info.mes,
        parcela: i.parcela || undefined, final: i.final || undefined, dataCompra: i.dataCompra !== i.data ? i.dataCompra : undefined,
        pending: i.pendente || undefined,
      });
    });
    if (saem.size) s.transactions = s.transactions.filter((t) => !saem.has(t.id));
    limparPendentesRepetidas(s); // rede de segurança: nada pendente junto da mesma compra lançada
    App.Finance.normalizarDatasDeParcelas(s.transactions, s.cards); // parcela no dia da compra (finance.js)
    // limite lido na tela do cartão
    if (info.limite) {
      if (info.limite.total != null) card.limit = info.limite.total;
      if (info.limite.disponivel != null) card.limitAvailable = info.limite.disponivel;
      if (info.limite.utilizado != null) card.limitUsed = info.limite.utilizado;
    }
    App.Cat.aplicarRegras(s.transactions);
    marcarAdiantadas(s, info.mes);
    vincularEstornos(s);
    planosDosPrints();
    App.Cat.aplicarRegrasPlanos(s.installments);
    // fatura aberta: o total que o app da Porto mostra; sem ele, a soma das compras desta fatura
    const doMes = s.transactions.filter((t) => t.card === CARTAO && t.fatura === info.mes);
    const soma = Math.round(doMes.filter((t) => t.amount > 0 && t.category !== "Pagamento de fatura").reduce((a, t) => a + t.amount, 0) * 100) / 100;
    const anterior = (card.invoices || []).find((i) => i.month === info.mes);
    card.invoices = (card.invoices || []).filter((i) => i.month !== info.mes);
    card.invoices.push({
      month: info.mes, amount: info.total != null ? info.total : soma, estimated: true, source: "porto-print",
      asOf: doMes.map((t) => t.dataCompra || t.date).sort().pop() || null,
      closeDate: info.fechamento || (anterior && anterior.closeDate) || undefined,
      dueDate: info.vencimento || (anterior && anterior.dueDate) || undefined,
    });
    card.invoices.sort((a, b) => U.monthIndex(a.month) - U.monthIndex(b.month));
    card.lastSync = new Date().toISOString();
    card.lastSyncSource = card.lastSyncSource || "porto-pdf";
    App.store.save();
    App.refresh();
    UI.toast(itens.length + " compra(s) na fatura aberta de " + U.monthLong(info.mes) + ".");
  }

  function escolherPrints() {
    if (!App.store.online) return UI.toast("Abra o app pelo servidor (Abrir-Financeiro.cmd) para enviar os prints.", "error");
    const input = E("input", { type: "file", accept: "image/png,image/jpeg,image/webp", multiple: "multiple", style: "display:none" });
    input.addEventListener("change", async () => {
      const arquivos = [...input.files];
      input.remove();
      if (!arquivos.length) return;
      const lidos = [];
      for (let n = 0; n < arquivos.length; n++) {
        UI.toast("Lendo print " + (n + 1) + " de " + arquivos.length + "...");
        try { lidos.push(await lerPrint(arquivos[n])); } catch (e) { UI.toast(arquivos[n].name + ": " + e.message, "error"); }
      }
      if (lidos.length) previaPrints(juntar(lidos));
    });
    document.body.appendChild(input);
    input.click();
  }

  function renderCard() {
    const card = (App.store.state.cards || []).find((c) => c.name === CARTAO);
    const ultima = card && (card.invoices || []).filter((i) => i.source === "porto-pdf").slice(-1)[0];
    const aberta = card && (card.invoices || []).find((i) => i.source === "porto-print");
    return C.card(
      { title: "Fatura do cartão Porto", actions: E("div", { class: "btn-row" }, C.btn("Prints da fatura aberta", escolherPrints, "ghost", "plus"), C.btn("Importar PDF", escolher, "primary", "download")) },
      E("p", { class: "card-sub" }, "Fatura fechada: importe o PDF (pode escolher vários). Fatura ainda aberta: mande prints da lista de compras do app Mundo Porto; o OCR do Windows lê aqui no PC e você confere antes de aplicar."),
      E("p", { class: "muted", style: "font-size:12.5px" }, (ultima ? "Último PDF: " + U.monthLong(ultima.month) + " · " + UI.money(ultima.amount) : "Nenhuma fatura importada por PDF ainda.") + (aberta ? " · Aberta por prints: " + U.monthLong(aberta.month) + " · " + UI.money(aberta.amount) : ""))
    );
  }

  /* Compra parcelada vista nos prints (ex.: "Parcela 1 de 4" na fatura aberta) vira um plano de
   * parcelas, para as próximas faturas já contarem com ela. Planos que o PDF já trouxe (mesmo nº
   * de parcelas e 1º mês, valor até 1% diferente) não se repetem. Quando o PDF da fatura chega, ele troca todos
   * os planos da Porto (aplicar), e os dos prints somem junto com as compras dos prints.
   * Devolve true se mudou algo (o app chama ao abrir, para bases que já tinham prints). */
  function planosDosPrints() {
    const s = App.store.state;
    if (!s || !Array.isArray(s.transactions)) return false;
    const chave = (n, v, ini) => n + "|" + Math.round(v * 100) + "|" + ini;
    const outros = (s.installments || []).filter((i) => !(i.card === CARTAO && i.source === "porto-print"));
    const antes = (s.installments || []).filter((i) => i.card === CARTAO && i.source === "porto-print");
    // Plano que o PDF já trouxe: mesmo nº de parcelas e 1º mês, valor igual ou quase igual (a última
    // parcela costuma vir com centavos a menos e o OCR troca um dígito; exigir o centavo exato criava plano em
    // dobro, e a fatura seguinte contava a parcela duas vezes)
    const doPdf = outros.filter((i) => i.card === CARTAO);
    const quase = (a, b) => Math.abs(a - b) <= Math.max(0.1, Math.abs(b) * 0.01);
    const jaNoPdf = (n, v, ini) => doPdf.some((i) => Number(i.total) === n && i.firstMonth === ini && quase(Number(i.value) || 0, v));
    const vistos = new Set();
    const novos = [];
    s.transactions.filter((t) => t.card === CARTAO && t.source === "porto-print" && t.parcela && t.amount > 0 && t.fatura).forEach((t) => {
      const [k, n] = t.parcela.split("/").map(Number);
      if (!(n >= 2 && k >= 1 && k <= n)) return;
      if (ehAdiantada(s, { nome: t.title, k, n, valor: t.amount, fatura: t.fatura })) return; // o plano dela é o da parcela do mês
      const ini = U.addMonths(t.fatura, -(k - 1));
      const ch = chave(n, t.amount, ini);
      if (vistos.has(ch) || jaNoPdf(n, t.amount, ini)) return;
      vistos.add(ch);
      const ja = antes.find((i) => chave(i.total, i.value, i.firstMonth) === ch);
      novos.push(ja || { id: U.uid(), name: semParcelaNoNome(t.title), total: n, value: t.amount, firstMonth: ini, category: t.category, card: CARTAO, earmark: null, source: "porto-print" });
    });
    const mudou = novos.length !== antes.length || novos.some((p) => antes.indexOf(p) < 0);
    if (mudou) s.installments = outros.concat(novos);
    return mudou;
  }

  App.ImportPorto = { escolher, escolherPrints, aplicar, previa, previaPrints, renderCard, lerPdf, lerPrint, juntar, planosDosPrints, limparPendentesRepetidas, mesmaCompraAjustada, parcelaDoNome, parcelasDoNome, descontosDeAntecipacao, marcarAdiantadas, vincularEstornos };
})();
