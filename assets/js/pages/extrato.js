/* =========================================================================
 * pages/extrato.js — Todas as movimentações num lugar só
 * Conta (débito, Pix, transferências) separada de Cartão (crédito), com
 * filtros por período, conta/cartão, categoria, entrada/saída e busca.
 * ========================================================================= */
(function () {
  "use strict";
  const UI = App.UI, C = App.C, E = UI.el, F = App.Finance, U = App.util;

  // Filtros lembrados entre visitas (outras telas podem abrir o Extrato já filtrado) filtros que vêm dos gráficos
  // de Gastos: mês, dia da semana, só consumo e forma recorrencia: "recorrente" | "avulsa" (App.Recorrencia),
  // separada da categoria
  const PADRAO_EXTRAS = { mes: "", diaSemana: null, soConsumo: false, forma: "", recorrencia: "" };
  App._extrato = App._extrato || Object.assign({ tipo: "tudo", periodo: "mes", conta: "", categoria: "", classif: "", direcao: "todos", busca: "", limite: 150, ordem: "data", agrupar: false }, PADRAO_EXTRAS);
  const DIAS = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];
  const temDia = (f) => f.diaSemana !== null && f.diaSemana !== undefined && f.diaSemana !== "";
  const abertos = new Set(); // grupos abertos no "Agrupar compras iguais"
  // Ordem da lista
  const ORDENS = [["data", "Mais recentes"], ["maior", "Maior valor"], ["menor", "Menor valor"]];

  // conta corrente/poupança x cartão de crédito, pelo rótulo do lançamento
  const tipoDe = (t) => (/\b(Conta|Poupança)$/.test(t.card || "") ? "conta" : "cartao");
  App.Extrato = { tipoDe, periodo: (p) => inicioDoPeriodo(p), filtrar: (todas, f) => filtrar(todas, f), detalhe: (t) => detalhe(t), verConfiabilidade: () => verConfiabilidade(), abrir: (filtros) => { Object.assign(App._extrato, { tipo: "tudo", periodo: "12m", conta: "", categoria: "", classif: "", direcao: "todos", busca: "", limite: 150, ordem: "data" }, PADRAO_EXTRAS, filtros); abertos.clear(); if (App.current === "extrato") App.refresh(); else App.go("extrato"); } };

  function inicioDoPeriodo(p) {
    const ref = U.currentMonth();
    if (p === "mes") return { de: ref + "-01", ate: null };
    if (p === "mespassado") return { de: U.addMonths(ref, -1) + "-01", ate: ref + "-01" };
    if (p === "3m") return { de: U.addMonths(ref, -2) + "-01", ate: null };
    if (p === "12m") return { de: U.addMonths(ref, -11) + "-01", ate: null };
    return { de: null, ate: null };
  }
  const diaLongo = (d) => {
    const s = new Date(d + "T12:00:00").toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "short" }).replace(/\./g, "");
    return s.charAt(0).toUpperCase() + s.slice(1);
  };
  const valorTx = (t) => (t.amount < 0 ? "+ " : "− ") + UI.money(Math.abs(t.amount));
  function situacaoDoLancamento(t) {
    const quitacao = App.store.state && App.store.state.settings && App.store.state.settings.lancamentosQuitados && App.store.state.settings.lancamentosQuitados[t.id];
    if (quitacao && quitacao.excluirDoConsumo) return "Quitada; fora dos gastos do mês (confirmado por você)";
    if (quitacao) return "Fatura quitada (confirmado por você)";
    if (F.prevista(t)) return "Prevista: já está na fatura e entra nos gastos em " + dataBR(t.date);
    if (t.pending) return "Pendente (o banco ainda pode ajustar)";
    return "Lançado";
  }
  const FILTROS_CLASSIF = [["alta", "🟢 Confiança alta"], ["media", "🟡 Confiança média"], ["baixa", "🔴 Confiança baixa"], ["confirmada", "✓ Confirmadas por você"], ["sugestao", "Automáticas, sem confirmar"], ["comsugestao", "Com sugestão de categoria"]];
  function passaClassif(t, c) {
    if (!c) return true;
    if (c === "confirmada") return App.Classif.status(t).confirmada;
    if (c === "sugestao") return !App.Classif.status(t).confirmada;
    if (c === "comsugestao") return Boolean(App.Classif.sugestao(t));
    return App.Classif.nivelDe(t) === c;
  }

  function filtrar(todas, f) {
    const { de, ate } = f.mes ? { de: f.mes + "-01", ate: U.addMonths(f.mes, 1) + "-01" } : inicioDoPeriodo(f.periodo);
    const dia = temDia(f) ? Number(f.diaSemana) : null;
    const busca = f.busca.trim().toLowerCase();
    return todas.filter((t) =>
      (f.tipo === "tudo" || tipoDe(t) === f.tipo) &&
      (!de || (t.date || "") >= de) && (!ate || (t.date || "") < ate) &&
      (!f.conta || t.card === f.conta) &&
      (!f.categoria || (t.category || "Outros") === f.categoria) &&
      (f.direcao === "todos" || (f.direcao === "saidas" ? t.amount > 0 : t.amount < 0)) &&
      (!busca || App.Nomes.casa(t, busca)) &&
      (dia === null || new Date((t.date || "") + "T12:00:00").getDay() === dia) &&
      (!f.soConsumo || (F.isConsumo(t) && F.consumptionAmount(t) > 0 && !F.ehAtipico(t))) && // igual a Gastos: atípico fica fora
      (!f.forma || (f.forma === "avista" ? !t.parcela : Boolean(t.parcela))) &&
      (!f.recorrencia || (App.Recorrencia.aplica(t) && App.Recorrencia.de(t).tipo === f.recorrencia)) &&
      passaClassif(t, f.classif)
    ).sort((a, b) => ((a.date || "") < (b.date || "") ? 1 : (a.date || "") > (b.date || "") ? -1 : 0));
  }

  function vincularReembolso(expense, onDone) {
    const candidates = App.Features.reimbursementCandidates(expense);
    if (!candidates.length) return UI.toast("Não achei uma entrada disponível até quatro meses depois da despesa.", "error");
    const optionFor = (x) => E("option", { value: x.transaction.id, text: (x.transaction.date || "") + " · " + App.Nomes.de(x.transaction) + " · disponível " + UI.money(x.available) });
    const refundSelect = E("select", { class: "input" }, candidates.map(optionFor));
    const refundAmount = E("input", { class: "input", type: "number", min: "0.01", step: "0.01" });
    const syncAmount = () => {
      const candidate = candidates.find((x) => x.transaction.id === refundSelect.value) || candidates[0];
      const remaining = Math.max(0, F.consumptionAmount(expense));
      refundAmount.max = String(candidate.available);
      refundAmount.value = Math.min(remaining, candidate.available).toFixed(2);
    };
    refundSelect.addEventListener("change", syncAmount);
    syncAmount();
    UI.modal({
      title: "Vincular reembolso à despesa",
      content: E("div", null,
        E("p", { class: "card-sub", text: "Escolha a entrada recebida e o valor que ela devolveu desta compra. O vínculo só ajusta os relatórios do app." }),
        E("label", { class: "field" }, E("span", { class: "field-label", text: "Entrada recebida" }), refundSelect),
        E("label", { class: "field", style: "margin-top:12px" }, E("span", { class: "field-label", text: "Valor do reembolso (R$)" }), refundAmount)),
      buttons: [
        { label: "Cancelar", variant: "ghost" },
        { label: "Vincular", variant: "primary", onClick: () => {
          const candidate = candidates.find((x) => x.transaction.id === refundSelect.value);
          const result = App.Features.addReimbursement(expense, candidate && candidate.transaction, parseFloat(refundAmount.value));
          if (!result.ok) { UI.toast(result.message, "error"); return false; }
          if (onDone) onDone();
        } },
      ],
    });
  }

  /* ---------- classificação: confirmada x sugestão, confiança do item e histórico da categoria ---------- */
  const dataBR = (d) => (d ? d.split("-").reverse().join("/") : "—");
  const plural = (n, um, varios) => n + " " + (n === 1 ? um : varios);
  const somaItens = (itens) => UI.money(itens.reduce((s, x) => s + x.amount, 0));

  function blocoClassificacao(t, aoUsarSugestao, aoReverRegra) {
    const st = App.Classif.status(t);
    const conf = App.Classif.confianca(t);
    const sug = App.Classif.sugestao(t);
    const cat = t.category || "Outros";
    const daCategoria = App.Classif.categoria(cat);
    return E("div", { class: "classif-box" },
      E("div", { class: "classif-topo" },
        st.confirmada ? C.ponto("alta", st.rotulo) : null,
        C.badge((st.confirmada ? "✓ " : "") + st.rotulo, st.confirmada ? "success" : "brand"),
        st.confirmada ? E("span", { class: "muted", text: st.como }) : null),
      st.chave ? E("div", { class: "classif-linha" }, C.linkBtn("Rever esta regra (" + plural(App.Cat.grupos(st.chave).reduce((s, g) => s + g.itens.length, 0), "lançamento", "lançamentos") + ")", () => aoReverRegra(st.chave))) : null,
      !st.confirmada ? E("div", { class: "classif-linha" },
        E("strong", { class: "classif-nivel" }, C.ponto(conf.nivel), "Confiança na categoria (o tipo do gasto): " + conf.rotulo),
        E("ul", { class: "classif-fatores" }, conf.fatores.map((x) => E("li", { text: x.texto }))),
        // a confiança é sobre o tipo; se o gasto se repete é outra coisa (Recorrência, abaixo)
        E("small", { class: "muted", text: (sug && sug.revisao ? "Opinião de uma revisão, não é uma taxa de acerto." : "Estimativa por regras, não é uma taxa de acerto.") + " Não diz se o gasto se repete: isso fica em Recorrência." })) : null,
      daCategoria ? E("div", { class: "classif-linha" },
        E("strong", { class: "classif-nivel" }, C.ponto(daCategoria.nivel, "Confiabilidade " + App.Classif.NIVEIS[daCategoria.nivel].toLowerCase()), "Confiabilidade de " + cat + ": " + App.Classif.NIVEIS[daCategoria.nivel] + " (" + daCategoria.base + ")"),
        E("small", { class: "muted", text: daCategoria.texto + "." })) : null,
      E("div", { class: "classif-linha" },
        E("strong", { text: "Taxa de acerto observada em " + cat }),
        E("small", { class: "muted", text: App.Classif.textoHistorico(App.Classif.confiabilidade(cat)) })),
      sug ? E("div", { class: "classif-sugestao" },
        E("div", null,
          E("strong", { text: sug.categoria ? "Sugestão: " + App.Cat.info(sug.categoria).icone + " " + sug.categoria + " (confiança " + App.Classif.NIVEIS[sug.nivel].toLowerCase() + ")" : "Não deu para saber o que foi" }),
          E("small", { class: "muted", text: sug.motivo })),
        sug.categoria ? C.btn("Usar sugestão", () => aoUsarSugestao(sug.categoria), "ghost") : null) : null);
  }

  // Linha da prévia: uma compra (as parcelas juntas) ou um lançamento avulso
  function descreverGrupo(g) {
    const ultimo = g.itens[g.itens.length - 1];
    const quando = g.compra ? dataBR(g.compra.data) + " · " + g.compra.n + "x de " + UI.money(ultimo.amount) + " · " + plural(g.itens.length, "lançamento", "lançamentos") : dataBR(ultimo.date) + " · " + UI.money(ultimo.amount);
    return { quando, categorias: [...new Set(g.itens.map((x) => x.category || "Outros"))].join(", ") };
  }

  /* Escopo da troca de categoria, sempre com a prévia do que muda antes de salvar. Padrão: as parcelas
   * da mesma compra, quando dá para identificar a compra; senão, só este lançamento. Marketplace: a
   * mesma descrição cobre compras diferentes, então só a compra deste lançamento vem marcada. */
  function seletorDeEscopo(t, sel, aoMudar, aoReverRegra) {
    const k = App.Cat.chave(t.title);
    const grupos = App.Cat.grupos(k);
    const meu = grupos.find((g) => g.itens.some((x) => x.id === t.id)) || { compra: null, itens: [t] };
    const daCompra = meu.compra && !meu.ambigua ? meu : null;
    const qtdDescricao = grupos.reduce((s, g) => s + g.itens.length, 0);
    const marketplace = App.Cat.ehMarketplace(t.title);
    const marcados = new Set(grupos.filter((g) => !marketplace || g === meu));
    const regraAntiga = ((App.store.state.categoryRules || {}).porNome || {})[k];
    // regra para compras novas com esta descrição: trocar só este lançamento não muda as próximas
    const regraFutura = ((App.store.state.categoryRules || {}).futuras || {})[k];
    let escolha = daCompra ? "compra" : "este";
    let mexeu = false;
    const nome = "escopo-" + U.uid();
    const previa = E("div", { class: "previa" });
    const futuras = E("input", { type: "checkbox" });

    const opcao = (valor, titulo, detalheTxt, desligada) => {
      const input = E("input", { type: "radio", name: nome, value: valor, checked: valor === escolha ? "checked" : null, disabled: desligada ? "disabled" : null, onchange: () => { escolha = valor; mexeu = true; desenhar(); } });
      return E("label", { class: "escopo-op" + (desligada ? " off" : "") }, input, E("span", null, titulo, detalheTxt ? E("small", { text: detalheTxt }) : null));
    };
    const faltam = daCompra ? Math.max(0, daCompra.compra.n - daCompra.itens.length) : 0;

    function selecionados() {
      if (escolha === "compra" && daCompra) return daCompra.itens;
      if (escolha === "descricao") return grupos.filter((g) => marcados.has(g)).reduce((a, g) => a.concat(g.itens), []);
      return [t];
    }
    function desenhar() {
      UI.clear(previa);
      const destino = sel.value;
      previa.style.display = escolha === "este" ? "none" : "";
      if (escolha !== "este") {
        const itens = selecionados();
        previa.appendChild(E("p", { class: "previa-titulo", text: "Vai para " + destino + ": " + plural(itens.length, "lançamento", "lançamentos") + " (" + somaItens(itens) + ")" + (escolha === "compra" && faltam ? " e as " + plural(faltam, "parcela", "parcelas") + " que ainda vão entrar" : "") }));
        const lista = E("div", { class: "previa-lista" });
        if (escolha === "compra") {
          daCompra.itens.forEach((x) => lista.appendChild(E("div", { class: "previa-item" }, E("div", null, dataBR(x.date) + " · parcela " + x.parcela + " · " + UI.money(x.amount), E("small", { class: "muted", text: "agora em " + (x.category || "Outros") })))));
        } else {
          grupos.forEach((g) => {
            const d = descreverGrupo(g);
            const proprio = g === meu;
            lista.appendChild(E("label", { class: "previa-item" },
              E("input", { type: "checkbox", checked: marcados.has(g) ? "checked" : null, disabled: proprio ? "disabled" : null, onchange: (e) => { if (e.target.checked) marcados.add(g); else marcados.delete(g); desenhar(); } }),
              E("div", null, d.quando + (proprio ? " (este)" : ""), E("small", { class: "muted", text: "agora em " + d.categorias }))));
          });
        }
        previa.appendChild(lista);
      }
      aoMudar();
    }

    const node = E("div", { class: "field", style: "margin-top:8px" },
      E("span", { class: "field-label", text: "Aplicar em" }),
      opcao("este", "Somente este lançamento"),
      meu.compra ? opcao("compra", "Todas as parcelas desta compra",
        meu.ambigua ? "Há outra compra idêntica (mesma data, loja e valor): não dá para separar as duas."
          : dataBR(meu.compra.data) + " · " + meu.compra.n + "x de " + UI.money(t.amount) + " · " + plural(meu.itens.length, "lançamento", "lançamentos") + " no extrato", meu.ambigua) : null,
      qtdDescricao > 1 ? opcao("descricao", "Lançamentos com a mesma descrição",
        plural(qtdDescricao, "lançamento", "lançamentos") + " em " + plural(grupos.length, "compra", "compras") + (marketplace ? ". Marketplace: podem ser itens diferentes, marque na lista só os que valem." : ". Você pode desmarcar na lista.")) : null,
      previa,
      E("label", { class: "escopo-op" }, futuras, E("span", null, "Aplicar também a compras futuras com esta descrição",
        marketplace ? E("small", { text: "Cada compra aqui pode ser um item diferente: só marque se todas as novas forem desta categoria." }) : null)),
      regraFutura ? E("div", { class: "classif-linha" }, E("small", { class: "muted", text: "Hoje as compras novas com esta descrição vão para " + regraFutura.categoria + " (sua regra de " + dataBR(regraFutura.desde) + "). Trocar só este lançamento não muda as próximas; para mudar, marque a opção acima." })) : null,
      regraAntiga ? E("div", { class: "classif-linha" }, E("small", { class: "muted", text: "Já existe uma regra: esta descrição vai para " + regraAntiga + "." }), C.linkBtn("Rever regra", () => aoReverRegra(k))) : null);

    return {
      node, atualizar: desenhar, mexeu: () => mexeu || futuras.checked, contagem: () => selecionados().length,
      valor: () => ({ escopo: escolha, futuras: futuras.checked, ids: grupos.filter((g) => marcados.has(g)).reduce((a, g) => a.concat(g.itens.map((x) => x.id)), []) }),
    };
  }

  // Regra por descrição: mostra o que ela pega e permite remover (nada muda sem este clique)
  function reverRegra(k) {
    const r = App.store.state.categoryRules || {};
    const categoria = (r.futuras && r.futuras[k] && r.futuras[k].categoria) || (r.porNome || {})[k];
    // só o que esta regra decide: quem você confirmou por lançamento ou por compra não muda
    const doNome = (x) => { const tipo = (App.Cat.regraDe(x) || {}).tipo; return tipo === "nome" || tipo === "futura"; };
    const afetados = App.Cat.grupos(k).map((g) => ({ compra: g.compra, itens: g.itens.filter(doNome) })).filter((g) => g.itens.length);
    const marketplace = App.Cat.ehMarketplace(afetados[0] && afetados[0].itens[0].title);
    UI.modal({
      title: "Regra por descrição",
      content: E("div", null,
        E("p", { class: "card-sub", text: "“" + k + "” vai para " + categoria + ". Se remover, os lançamentos abaixo voltam para a categoria automática e compras novas deixam de seguir esta regra. Quem você confirmou em separado não muda." }),
        marketplace ? E("p", { class: "classif-aviso", text: "Marketplace: esta regra junta compras que podem ser de itens diferentes." }) : null,
        E("p", { class: "previa-titulo", text: plural(afetados.reduce((s, g) => s + g.itens.length, 0), "lançamento", "lançamentos") + " em " + plural(afetados.length, "compra", "compras") }),
        E("div", { class: "previa-lista" }, afetados.map((g) => {
          const d = descreverGrupo(g);
          const volta = [...new Set(g.itens.map((x) => x.catAuto).filter(Boolean))].join(", ");
          return E("div", { class: "previa-item" }, E("div", null, d.quando, E("small", { class: "muted", text: "agora em " + d.categorias + (volta ? " · volta para " + volta : " · volta para a categoria do banco na próxima atualização") })));
        }))),
      buttons: [
        { label: "Fechar", variant: "ghost" },
        { label: "Remover regra", variant: "danger", onClick: () => {
          const res = App.Cat.removerRegraDescricao(k);
          App.store.save();
          App.refresh();
          UI.toast("Regra removida: " + plural(res.voltaram, "lançamento voltou", "lançamentos voltaram") + " para a categoria automática" + (res.depois ? "; " + res.depois + " na próxima atualização." : "."));
        } },
      ],
    });
  }

  /* Sugestões de categoria: nada muda até confirmar. Uma linha por grupo, com o que muda, para onde e por quê.
   * Erro claro já vem marcado; o resto, não. O destino de cada linha pode ser trocado. */
  const SECOES_REVISAO = { alta: "Erros claros (já marcados)", media: "Prováveis", baixa: "Só você sabe" };
  function revisarSugestoes() {
    const grupos = App.Classif.gruposDeSugestao();
    if (!grupos.length) return UI.toast("Não há sugestões para revisar.");
    const marcados = new Set(grupos.filter((g) => g.clara));
    const destino = new Map();
    const resumo = E("p", { class: "previa-titulo" });
    let m = null;
    const textoEfeito = (d) => (Math.abs(d) < 0.005 ? "total de gastos igual" : d > 0 ? "soma " + UI.money(d) + " ao total de gastos" : "tira " + UI.money(-d) + " do total de gastos");
    const atualizar = () => {
      const e = grupos.filter((g) => marcados.has(g));
      const itens = e.reduce((a, g) => a.concat(g.itens), []);
      const efeito = e.reduce((s, g) => s + App.Classif.efeitoNosGastos(g.itens, destino.has(g) ? destino.get(g).value : g.para), 0);
      resumo.textContent = plural(e.length, "linha marcada", "linhas marcadas") + ": " + plural(itens.length, "lançamento", "lançamentos") + " · " + textoEfeito(efeito);
      const botao = m && m.card.querySelector(".modal-footer .btn.primary");
      if (botao) botao.textContent = itens.length ? "Aplicar em " + plural(itens.length, "lançamento", "lançamentos") : "Aplicar";
    };
    const marcar = (g, sim) => { if (sim) marcados.add(g); else marcados.delete(g); atualizar(); };
    // os próximos com a descrição só mudam se ele marcar: começa desmarcado
    const proximas = new Map();
    const linha = (g) => {
      const de = [...new Set(g.itens.map((x) => x.category || "Outros"))];
      const total = g.itens.reduce((s, x) => s + Math.abs(x.amount), 0);
      const dados = E("small");
      const descrever = (dest) => { dados.textContent = plural(g.itens.length, "lançamento", "lançamentos") + " · " + UI.money(total) + " · hoje em " + de.join(", ") + " · " + textoEfeito(App.Classif.efeitoNosGastos(g.itens, dest)); };
      const caixa = E("input", { type: "checkbox", checked: marcados.has(g) ? "checked" : null, onchange: (e) => marcar(g, e.target.checked) });
      const sel = E("select", { class: "input", "aria-label": "Categoria de " + g.titulo, onchange: () => { descrever(sel.value); caixa.checked = true; marcar(g, true); } },
        App.Cat.nomes().map((n) => E("option", { value: n, text: App.Cat.info(n).icone + " " + n })));
      sel.value = g.para || de[0];
      destino.set(g, sel);
      descrever(sel.value);
      const futuras = g.futuras ? E("input", { type: "checkbox" }) : null;
      if (futuras) proximas.set(g, futuras);
      return E("div", { class: "revisao-item" },
        E("label", { class: "revisao-marca" }, caixa, E("span", { text: g.titulo })),
        E("div", { class: "revisao-corpo" },
          dados,
          E("div", { class: "revisao-destino" }, E("span", { text: g.para ? "Mover para" : "É o quê?" }), sel),
          E("small", { text: g.motivo }),
          futuras ? E("label", { class: "escopo-op" }, futuras, E("span", null, "Também as próximas com esta descrição", E("small", { text: "Sem marcar, só os lançamentos desta linha mudam; os próximos seguem a regra de hoje." }))) : null,
          E("details", null, E("summary", { text: "Ver lançamentos" }),
            g.itens.slice().sort((a, b) => ((a.date || "") < (b.date || "") ? 1 : -1)).map((x) => E("div", { text: dataBR(x.date) + " · " + UI.money(Math.abs(x.amount)) + " · " + (App.Nomes.personalizado(x) ? App.Nomes.de(x) + " (" + x.title + ")" : x.title) + " · " + (x.card || "") })))));
    };
    const decidir = (manter) => {
      const e = grupos.filter((g) => marcados.has(g));
      if (!e.length) { UI.toast("Marque ao menos uma linha.", "error"); return false; }
      const n = e.reduce((s, g) => s + App.Classif.decidir(g, manter ? null : destino.get(g).value, { futuras: Boolean(proximas.get(g) && proximas.get(g).checked) }), 0);
      App.store.save();
      App.refresh();
      UI.toast(plural(n, "lançamento", "lançamentos") + (manter ? " mantidos na categoria atual." : " atualizados."));
    };
    const a = App.Classif.auditoria();
    m = UI.modal({
      title: "Revisão das categorias",
      content: E("div", null,
        E("p", { class: "card-sub", text: (a && a.descricoes ? "Li as " + a.descricoes + " descrições do seu extrato em " + dataBR(a.em) + ". " : "") +
          (a && a.digitais ? "Em " + dataBR(a.digitais) + ", com as categorias novas de serviços digitais, entrou aqui o que você tinha deixado em Assinaturas e é de outro tipo. " : "") +
          "Nada muda até você confirmar. Para desfazer depois, é só trocar a categoria no lançamento." }),
        resumo,
        Object.keys(SECOES_REVISAO).map((nivel) => {
          const daqui = grupos.filter((g) => g.nivel === nivel);
          return daqui.length ? [E("h4", { class: "revisao-secao" }, C.ponto(nivel), SECOES_REVISAO[nivel] + " · " + daqui.length), daqui.map(linha)] : null;
        })),
      buttons: [
        { label: "Fechar", variant: "ghost" },
        { label: "Manter como está", variant: "ghost", onClick: () => decidir(true) },
        { label: "Aplicar", variant: "primary", onClick: () => decidir(false) },
      ],
    });
    atualizar();
  }

  // Confiabilidade por categoria e as regras por descrição
  function verConfiabilidade() {
    const cats = App.Classif.confiabilidades();
    const r = App.store.state.categoryRules || {};
    const chaves = [...new Set(Object.keys(r.porNome || {}).concat(Object.keys(r.futuras || {})))];
    const regras = chaves.map((k) => ({ k, n: App.Cat.grupos(k).reduce((s, g) => s + g.itens.length, 0), categoria: (r.futuras && r.futuras[k] && r.futuras[k].categoria) || r.porNome[k] })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n);
    let m = null;
    m = UI.modal({
      title: "Confiabilidade das categorias",
      content: E("div", null,
        E("p", { class: "card-sub", text: "O quanto dá para confiar no que está em cada categoria. Observada: das classificações automáticas que você revisou no lançamento, quantas estavam certas (a partir de " + App.Classif.MIN_REVISADOS + " revisadas). Estimada: ainda não há revisões suficientes, então a cor vem da confiança dos lançamentos da categoria, um cálculo por regras que não é taxa de acerto. O que você decide na lista de sugestões não entra na taxa, porque ela só tem o que parecia errado." }),
        C.legendaConfianca(true),
        E("div", { class: "list classif-categorias" }, cats.map((c) => {
          const i = App.Cat.info(c.categoria);
          return C.row({
            icone: i.icone, cor: i.cor, titulo: c.categoria,
            sub: c.texto,
            valor: C.nivel(c.nivel),
            valorSub: c.base,
            onClick: () => { if (m) m.close(); App.Extrato.abrir({ categoria: c.categoria, periodo: "tudo" }); },
          });
        })),
        regras.length ? E("h4", { class: "detalhe-sub", text: "Suas regras por descrição" }) : null,
        regras.length ? E("div", { class: "list" }, regras.map((x) => C.row({
          icone: App.Cat.ehMarketplace(x.k) ? "⚠️" : App.Cat.info(x.categoria).icone, cor: App.Cat.info(x.categoria).cor, titulo: x.k,
          sub: x.categoria + " · " + plural(x.n, "lançamento", "lançamentos") + (App.Cat.ehMarketplace(x.k) ? " · marketplace" : ""),
          valor: "Rever", onClick: () => { if (m) m.close(); reverRegra(x.k); },
        }))) : null),
      buttons: [{ label: "Fechar", variant: "ghost" }],
    });
  }

  /* Nome que o usuário dá ao lançamento. O nome do banco fica sempre
   * à mostra. Compra parcelada: escolhe se vale só para esta parcela ou para todas da mesma compra. */
  // Um "Salvar" só no detalhe: cada bloco devolve { node, mudou(), aplicar() }; aplicar() grava no estado e
  // devolve o texto do que fez. Quem salva e avisa é o botão do rodapé.
  function blocoNome(t, aoEnter) {
    const atual = App.Nomes.personalizado(t);
    const g = App.Cat.parcelasDaCompra(t);
    const daCompra = g && !g.ambigua ? g : null;
    const escopoInicial = atual && atual.escopo === "compra" && daCompra ? "compra" : "este";
    let escopo = escopoInicial;
    const faltam = daCompra ? Math.max(0, daCompra.compra.n - daCompra.itens.length) : 0;
    const input = E("input", { class: "input", type: "text", maxlength: "80", value: atual ? atual.nome : "", placeholder: "Ex.: Monitor", "aria-label": "Nome personalizado" });
    const aviso = E("small", { class: "nome-aviso" });
    const desenharAviso = () => {
      aviso.textContent = escopo === "compra"
        ? "Vale para as " + plural(daCompra.itens.length, "parcela", "parcelas") + " desta compra que já entraram" + (faltam ? " e para as " + plural(faltam, "parcela", "parcelas") + " que ainda vão entrar" : "") + ". Outras compras na mesma loja não mudam."
        : "Só este lançamento. Outros com a mesma descrição ou categoria não mudam.";
      aviso.classList.toggle("compra", escopo === "compra");
    };
    const nomeRadio = "nome-" + U.uid();
    const opcao = (v, rotulo) => E("label", { class: "escopo-op" },
      E("input", { type: "radio", name: nomeRadio, value: v, checked: escopo === v ? "checked" : null, onchange: () => { escopo = v; desenharAviso(); } }), E("span", null, rotulo));
    const nomeAtual = atual ? atual.nome : "";
    const mudou = () => input.value.trim() !== nomeAtual || (Boolean(input.value.trim()) && escopo !== escopoInicial);
    const aplicar = () => {
      const nome = input.value.trim();
      const res = App.Nomes.aplicar(t, nome, escopo);
      return !nome ? "nome tirado (volta o do banco)" : res.escopo === "compra" ? "nome nas " + res.n + " parcelas desta compra e nas próximas" : "nome só neste lançamento";
    };
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); aoEnter(); } });
    desenharAviso();
    const node = E("div", { class: "nome-box" },
      E("div", { class: "info-row" }, E("span", { class: "muted", text: "Nome no banco" }), E("span", { class: "nome-banco", text: t.title })),
      E("label", { class: "field", style: "margin-top:10px" }, E("span", { class: "field-label", text: "Nome personalizado" + (atual && atual.escopo === "compra" ? " (de todas as parcelas desta compra)" : "") }), input),
      daCompra ? E("div", { class: "nome-escopo" }, opcao("este", "Só esta parcela (" + t.parcela + ")"), opcao("compra", "Todas as parcelas desta compra (" + daCompra.compra.n + "x)")) : null,
      aviso,
      atual ? E("div", { class: "nome-acoes" }, C.btn("Tirar nome", () => { input.value = ""; input.focus(); UI.toast("Nome apagado do campo: toque em Salvar para valer."); }, "ghost")) : null);
    return { node, mudou, aplicar };
  }

  /* Recorrência, separada da categoria: o app só diz "recorrente" com indício
   * de cobrança periódica (App.Recorrencia). Ele marca recorrente ou avulsa só neste lançamento ou, se
   * escolher, também nos próximos com a descrição. A categoria e a confiança dela não mudam com isso. */
  function blocoRecorrencia(t) {
    const R = App.Recorrencia;
    if (!R || !R.aplica(t)) return null;
    const rec = R.de(t);
    if (rec.tipo === "parcelada") {
      return { mudou: () => false, aplicar: () => "", node: E("div", { class: "recorrencia-box" },
        E("div", { class: "info-row" }, E("span", { class: "muted", text: "Recorrência" }), E("strong", { text: R.TIPOS.parcelada })),
        E("small", { class: "muted", text: rec.motivo })) };
    }
    const fu = R.futuraDe(t);
    const marcado = rec.origem === "auto" ? null : rec.tipo;
    let escolha = marcado || "auto";
    const nomeRadio = "rec-" + U.uid();
    const futuras = E("input", { type: "checkbox" });
    const aviso = E("small", { class: "nome-aviso" });
    const desenharAviso = () => {
      const tiraRegra = escolha === "auto" && (futuras.checked || rec.origem === "regra");
      aviso.textContent = tiraRegra ? "Este volta para o automático e a sua regra para os próximos deste estabelecimento sai."
        : !futuras.checked ? "Só este lançamento. Outros com a mesma descrição não mudam."
          : "Este e os próximos deste estabelecimento, a partir de hoje. Os que já existem não mudam.";
      aviso.classList.toggle("compra", futuras.checked || tiraRegra);
    };
    futuras.addEventListener("change", desenharAviso);
    const opcao = (v, rotulo, detalheTxt) => E("label", { class: "escopo-op" },
      E("input", { type: "radio", name: nomeRadio, value: v, checked: escolha === v ? "checked" : null, onchange: () => { escolha = v; desenharAviso(); } }),
      E("span", null, rotulo, detalheTxt ? E("small", { text: detalheTxt }) : null));
    // num lançamento que segue a regra dos próximos, "Automática" só vale tirando a regra: marca a caixa junto
    const tipoEscolhido = () => (escolha === "auto" ? null : escolha);
    const mudou = () => tipoEscolhido() !== marcado || futuras.checked;
    const aplicar = () => {
      const tipo = tipoEscolhido();
      const tirarRegra = !tipo && rec.origem === "regra";
      R.marcar(t, tipo, { futuras: futuras.checked || tirarRegra });
      return "recorrência " + (tipo ? (tipo === "recorrente" ? "recorrente" : "avulsa") : "automática") + (futuras.checked || tirarRegra ? (tipo ? " neste e nos próximos deste estabelecimento" : " (a regra dos próximos saiu)") : " só neste lançamento");
    };
    desenharAviso();
    const deOnde = rec.origem === "voce" ? "Marcada por você." : rec.origem === "regra" ? "Pela sua regra para os próximos deste estabelecimento (desde " + dataBR(rec.desde) + ")." : "Automática.";
    const porque = rec.origem === "auto" ? rec.motivo : "Pelas cobranças, o app diria " + rec.auto + ": " + rec.motivo.charAt(0).toLowerCase() + rec.motivo.slice(1);
    const node = E("div", { class: "recorrencia-box" },
      E("div", { class: "info-row" }, E("span", { class: "muted", text: "Recorrência" }), E("strong", { text: rec.rotulo })),
      E("small", { class: "recorrencia-motivo", text: deOnde + " " + porque }),
      E("div", { class: "recorrencia-opcoes" },
        opcao("auto", "Automática (" + rec.auto + ")", rec.origem === "regra" ? "Tira a sua regra dos próximos deste estabelecimento: o app volta a decidir pelas cobranças." : "Recorrente só com indício de cobrança periódica: o mesmo estabelecimento, mês a mês, com valor parecido."),
        opcao("recorrente", R.TIPOS.recorrente),
        opcao("avulsa", R.TIPOS.avulsa),
        E("label", { class: "escopo-op" }, futuras, E("span", null, "Aplicar também aos próximos lançamentos deste estabelecimento")),
        fu ? E("small", { class: "muted", text: "Hoje os próximos deste estabelecimento ficam como " + R.TIPOS[fu.tipo].toLowerCase() + " (sua regra de " + dataBR(fu.desde) + ")." }) : null,
        aviso),
      E("small", { class: "muted", text: "Não muda a categoria nem a confiança dela: a categoria diz o tipo do gasto; a recorrência, se ele se repete." }));
    return { node, mudou, aplicar };
  }

  // Detalhe de um lançamento, com a classificação e a troca de categoria (escopo + prévia) Pix no crédito: não é
  // categoria, é a forma de pagamento. No Pix da conta (a compra): como foi pago e quanto custou em juros e taxas.
  // Na cobrança do cartão e nos juros: de qual Pix são.
  function blocoPixNoCredito(t, abrir) {
    const todos = F.transactions();
    const linha = (k, v, forte) => E("div", { class: "info-row" }, E("span", { class: "muted", text: k }), E(forte ? "strong" : "span", { text: v }));
    const doPix = (pix) => App.Nomes.de(pix) + " · " + dataBR(pix.date) + " · " + UI.money(pix.amount);
    if (t.pixNoCredito) {
      const p = t.pixNoCredito;
      const pct = t.amount > 0 && p.juros > 0 ? " (" + String(Math.round((p.juros / t.amount) * 1000) / 10).replace(".", ",") + "% do Pix)" : "";
      return C.card({ title: "Pago com Pix no crédito" },
        linha("Forma de pagamento", "Pix no crédito" + (p.cartao ? ", cartão " + p.cartao : "") + (p.parcelas > 1 ? ", em " + p.parcelas + " parcelas" : ", à vista")),
        linha("Cobrado no cartão", UI.money(p.cobrado) + (p.parcelas > 1 ? " (" + p.parcelas + "x de " + UI.money(p.cobrado / p.parcelas) + ")" : "")),
        linha("Juros e taxas", UI.money(p.juros) + pct, true),
        E("p", { class: "card-sub", style: "margin-top:8px" }, "O gasto conta aqui, na categoria deste Pix. A cobrança no cartão só paga o crédito e não entra de novo nos gastos; os juros entram em Tarifas e juros."));
    }
    const pixId = t.cobrancaDePix || t.jurosDePix;
    if (!pixId) return null;
    const pix = todos.find((x) => x.id === pixId);
    const juros = t.cobrancaDePix ? todos.find((x) => x.id === t.id + "-juros") : null;
    return C.card({ title: t.cobrancaDePix ? "Cobrança de um Pix no crédito" : "Juros de um Pix no crédito" },
      pix ? linha("Pix", doPix(pix)) : null,
      juros ? linha("Juros desta cobrança", UI.money(juros.amount)) : null,
      E("p", { class: "card-sub", style: "margin-top:8px" }, t.cobrancaDePix
        ? "Não conta como gasto: o gasto é o Pix, na categoria dele. Este valor só paga o crédito pela fatura" + (juros ? "; os juros entram em Tarifas e juros." : ".")
        : "Conta como gasto em Tarifas e juros: é o custo de ter pago o Pix com o cartão."),
      pix ? E("div", { class: "btn-row", style: "margin-top:8px" }, C.btn("Abrir o Pix", () => abrir(pix), "ghost")) : null);
  }

  function detalhe(t) {
    const atual = t.category || "Outros";
    const foraDosGastos = (n) => F.contaComoGasto && !F.contaComoGasto(n) ? " (não conta como gasto)" : "";
    const sel = E("select", { class: "input" }, App.Cat.nomes().map((n) => { const i = App.Cat.info(n); return E("option", { value: n, selected: n === atual ? "selected" : null, text: i.icone + " " + n + foraDosGastos(n) }); }));
    const origem = t.source === "pluggy" ? "Open Finance (Pluggy)" : t.source === "porto-pdf" ? "PDF da fatura" : "Importação";
    let detalheModal = null;
    const abrirRegra = (k) => { if (detalheModal) detalheModal.close(); reverRegra(k); };
    const confirmada = App.Classif.status(t).confirmada;
    // Um "Salvar" só: a categoria entra se ele trocou, mexeu no alcance ou marcou "confirmar".
    // Sem isso, salvar o nome ou a recorrência não confirma a categoria (nem cria regra) por tabela.
    const confirmar = confirmada ? null : E("input", { type: "checkbox" });
    const categoriaMudou = () => sel.value !== atual || escopo.mexeu() || Boolean(confirmar && confirmar.checked);
    const atualizarBotao = () => {
      const botao = detalheModal && detalheModal.card.querySelector(".modal-footer .btn.primary");
      if (!botao) return;
      const n = escopo.contagem();
      botao.textContent = categoriaMudou() && n > 1 ? "Salvar (categoria em " + n + " lançamentos)" : "Salvar";
    };
    const escopo = seletorDeEscopo(t, sel, atualizarBotao, abrirRegra);
    if (confirmar) confirmar.addEventListener("change", atualizarBotao);
    sel.addEventListener("change", () => escopo.atualizar());
    const classificacao = blocoClassificacao(t, (c) => { sel.value = c; escopo.atualizar(); }, abrirRegra);
    const linked = App.Features.reimbursements().filter((r) => r.expenseId === t.id);
    const sugerida = !linked.length && App.Features.sugestaoDeReembolso ? App.Features.sugestaoDeReembolso(t) : null; // entrada do mesmo valor logo depois
    const reimbursePanel = F.isConsumo(t) ? C.card({ title: "Reembolsos" },
      E("p", { class: "card-sub", text: "Vincule uma entrada para que os gastos mostrem o valor que ficou no seu bolso." }),
      linked.length ? E("div", { class: "reimbursement-links" }, linked.map((link) => {
        const refund = F.transactions().find((x) => x.id === link.refundId);
        return E("div", { class: "reimbursement-link" },
          E("div", null, E("strong", { text: UI.money(link.amount) }), E("span", { class: "muted", text: refund ? " · " + App.Nomes.de(refund) + " · " + refund.date : " · entrada não encontrada" })),
          C.iconBtn("trash", () => {
            App.Features.removeReimbursement(link);
            if (detalheModal) detalheModal.close();
            App.refresh();
            UI.toast("Vínculo de reembolso removido.");
          }, "Desvincular", "danger"));
      })) : sugerida ? E("div", { class: "reimbursement-link" },
        E("div", null, E("strong", { text: "Parece reembolso: + " + UI.money(Math.abs(sugerida.amount)) }), E("span", { class: "muted", text: " · " + App.Nomes.de(sugerida) + " · " + sugerida.date })),
        C.btn("Vincular", () => {
          const r = App.Features.addReimbursement(t, sugerida, t.amount);
          if (!r.ok) return UI.toast(r.message, "error");
          if (detalheModal) detalheModal.close();
          App.refresh();
          UI.toast("Reembolso vinculado; relatórios atualizados.");
        }, "primary")) : E("p", { class: "muted", text: "Nenhum reembolso vinculado." }),
      E("div", { class: "info-row info-total" }, E("span", { text: "Despesa líquida" }), E("strong", { text: UI.money(F.consumptionAmount(t)) })),
      C.btn("Vincular reembolso", () => vincularReembolso(t, () => {
        if (detalheModal) detalheModal.close();
        App.refresh();
        UI.toast("Reembolso vinculado; relatórios atualizados.");
      }), "ghost", "plus")) : null;
    // Gasto atípico: fora de Gastos, com um toque
    const atipicoPanel = F.isConsumo(t) && t.amount > 0 ? (() => {
      const marcado = F.ehAtipico(t);
      const alternar = () => {
        const s = App.store.state;
        s.atipicos = Object.assign({}, s.atipicos || {});
        if (marcado) delete s.atipicos[t.id];
        else s.atipicos[t.id] = { em: U.hoje() };
        App.store.save();
        if (detalheModal) detalheModal.close();
        App.refresh();
        UI.toast(marcado ? "Voltou a contar em Gastos." : "Marcado como atípico: fora do total, da comparação e das médias de Gastos.");
      };
      return C.card({ title: "Gasto atípico" },
        E("p", { class: "card-sub", text: marcado
          ? "Fora de Gastos: não entra no total, na comparação com o mês passado nem nas médias. Continua no extrato, no saldo e na previsão."
          : "Compra fora do comum, como um eletrodoméstico ou um conserto grande? Marque para ela não distorcer o total, a comparação com o mês passado e as médias em Gastos. Ela continua no extrato, no saldo e na previsão." }),
        C.btn(marcado ? "Voltar a contar em Gastos" : "Marcar como atípico", alternar, "ghost"));
    })() : null;
    // nome, categoria e recorrência: um botão só. Devolve false (o detalhe fica aberto) se não há o que salvar.
    const salvarTudo = () => {
      const feito = [];
      if (nomeBox.mudou()) feito.push(nomeBox.aplicar());
      if (categoriaMudou()) {
        const op = escopo.valor();
        const alterados = App.Cat.aplicar(t, sel.value, op);
        feito.push("categoria " + sel.value + (alterados.length > 1 ? " em " + alterados.length + " lançamentos" : "") + (op.futuras ? " e nas compras novas com esta descrição" : ""));
      }
      if (recorrenciaBox && recorrenciaBox.mudou()) feito.push(recorrenciaBox.aplicar());
      if (!feito.length) { UI.toast("Nada para salvar: nenhum campo mudou."); return false; }
      App.store.save();
      App.refresh();
      UI.toast("Salvo: " + feito.join("; ") + ".");
      return true;
    };
    const nomeBox = blocoNome(t, () => { if (salvarTudo() && detalheModal) detalheModal.close(); });
    const recorrenciaBox = blocoRecorrencia(t);
    const pixCredito = blocoPixNoCredito(t, (outro) => { if (detalheModal) detalheModal.close(); detalhe(outro); });
    detalheModal = UI.modal({
      title: App.Nomes.de(t),
      content: E("div", null,
        E("div", { class: "kpi-value", style: "margin-bottom:" + (F.totalDaCompra(t) ? "4px" : "12px") + ";color:" + (t.amount < 0 ? "var(--success)" : "inherit"), text: valorTx(t) }),
        // Parcela: o valor total da compra junto do valor da parcela
        F.totalDaCompra(t) ? E("p", { class: "detalhe-total" }, "Parcela " + t.parcela.replace("/", " de ") + " · valor total da compra ", E("strong", { text: UI.money(F.totalDaCompra(t)) })) : null,
        nomeBox.node,
        [["Data", new Date(t.date + "T12:00:00").toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long", year: "numeric" })],
          [tipoDe(t) === "conta" ? "Conta" : "Cartão", (t.card || "—") + (t.final ? " · final " + t.final : "")],
          t.parcela ? ["Parcela", t.parcela + (t.dataCompra ? " · compra em " + new Date(t.dataCompra + "T12:00:00").toLocaleDateString("pt-BR") : "")] : null,
          // parcela: o app usa o dia da compra; compra em loja: o Nubank lança no dia seguinte
          t.dataLancamento && t.dataLancamento !== t.date ? (t.parcela && Number(String(t.parcela).split("/")[0]) > 1
            ? ["Data do banco", dataBR(t.dataLancamento) + " (muda quando a fatura fecha; o app usa o dia da compra, na fatura em que ela foi cobrada)"]
            : ["Lançada na fatura em", new Date(t.dataLancamento + "T12:00:00").toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long" }) + " (o banco lança no dia seguinte)"]) : null,
          ["Situação", situacaoDoLancamento(t)],
          ["Origem", origem]]
          .filter(Boolean).map(([k, v]) => E("div", { class: "info-row" }, E("span", { class: "muted", text: k }), E("span", { text: v }))),
        pixCredito,
        classificacao,
        // Pix/TED ainda como Transferência: diz com todas as letras que está fora dos gastos e o que fazer
        F.transferenciaForaDosGastos && F.transferenciaForaDosGastos(t) ? E("div", { class: "aviso-gasto" }, E("div", null,
          E("strong", { text: "Este lançamento não está nos seus gastos" }),
          E("p", { text: "Ele está como Transferência, e transferência fica fora dos gastos porque o app não sabe se foi um pagamento ou só dinheiro mudando de mão. Se foi um pagamento, escolha abaixo a categoria do que você pagou. Se foi para uma conta sua, escolha Transferência entre contas." }))) : null,
        E("label", { class: "field", style: "margin-top:14px" }, E("span", { class: "field-label", text: "Categoria" }), sel),
        confirmar ? E("label", { class: "escopo-op" }, confirmar, E("span", null, "Confirmar que a categoria está certa", E("small", { text: "Fica marcada como conferida por você (✓). Trocar a categoria acima já confirma." }))) : null,
        escopo.node,
        E("p", { class: "muted", style: "font-size:12.5px;margin-top:8px" }, "Não contam como gasto: Transferências (Pix e TED para outras pessoas, até você escolher a categoria), Transferência entre contas, Pagamento de fatura, Investimentos, Empréstimos e Receitas."),
        recorrenciaBox ? recorrenciaBox.node : null,
        reimbursePanel,
        atipicoPanel),
      buttons: [
        { label: "Fechar", variant: "ghost" },
        { label: "Salvar", variant: "primary", onClick: salvarTudo },
      ],
    });
    escopo.atualizar();
  }

  /* Filtros em uso, cada um com ✕ para tirar. O período dos botões e a ordem
   * não entram: já aparecem marcados. O mês escolhido num gráfico entra (os botões ficam desmarcados). */
  function filtrosAtivos(f) {
    const out = [];
    const tira = (mudar) => () => { mudar(); f.limite = 150; App.refresh(); };
    if (f.agrupar) out.push({ rotulo: "Agrupando compras iguais", tirar: tira(() => { f.agrupar = false; abertos.clear(); }) });
    if (f.tipo !== "tudo") out.push({ rotulo: f.tipo === "conta" ? "Conta (débito e Pix)" : "Cartão de crédito", tirar: tira(() => { f.tipo = "tudo"; f.conta = ""; }) });
    if (f.mes) out.push({ rotulo: "Mês: " + U.monthLong(f.mes).toLowerCase(), tirar: tira(() => { f.mes = ""; }) });
    if (temDia(f)) out.push({ rotulo: "Dia: " + DIAS[Number(f.diaSemana)], tirar: tira(() => { f.diaSemana = null; }) });
    if (f.soConsumo) out.push({ rotulo: "Só consumo", dica: "Como em Gastos: sem transferências, aplicações, pagamento de fatura, empréstimos e gastos atípicos", tirar: tira(() => { f.soConsumo = false; }) });
    if (f.forma) out.push({ rotulo: f.forma === "avista" ? "Só à vista" : "Só parcelas", tirar: tira(() => { f.forma = ""; }) });
    if (f.recorrencia) out.push({ rotulo: f.recorrencia === "recorrente" ? "Só recorrentes" : "Só avulsas", dica: "Recorrente: com indício de cobrança periódica ou marcado por você", tirar: tira(() => { f.recorrencia = ""; }) });
    if (f.conta) out.push({ rotulo: f.conta, tirar: tira(() => { f.conta = ""; }) });
    if (f.categoria) out.push({ rotulo: "Categoria: " + f.categoria, tirar: tira(() => { f.categoria = ""; }) });
    if (f.direcao !== "todos") out.push({ rotulo: f.direcao === "saidas" ? "Só saídas" : "Só entradas", tirar: tira(() => { f.direcao = "todos"; }) });
    if (f.classif) { const c = FILTROS_CLASSIF.find(([v]) => v === f.classif); out.push({ rotulo: c ? c[1] : f.classif, tirar: tira(() => { f.classif = ""; }) }); }
    if ((f.busca || "").trim()) out.push({ rotulo: "Busca: “" + f.busca.trim() + "”", tirar: tira(() => { f.busca = ""; }) });
    return out;
  }
  function barraDeFiltros(f) {
    const ativos = filtrosAtivos(f);
    if (!ativos.length) return null;
    const limpar = () => { Object.assign(f, { tipo: "tudo", conta: "", categoria: "", classif: "", direcao: "todos", busca: "", agrupar: false }, PADRAO_EXTRAS); abertos.clear(); f.limite = 150; App.refresh(); };
    return E("div", { class: "filtros-ativos" },
      E("span", { class: "muted", text: "Filtros:" }),
      ativos.map((a) => E("button", { class: "filtro-ativo", type: "button", title: (a.dica ? a.dica + ". " : "") + "Toque para tirar este filtro", onclick: a.tirar }, a.rotulo, E("span", { class: "filtro-x", "aria-hidden": "true", text: "✕" }))),
      ativos.length > 1 ? E("button", { class: "legenda-link", type: "button", text: "Limpar filtros", onclick: limpar }) : null);
  }

  /* ---------- Agrupar compras iguais: uma linha por compra (F.agruparCompras) ---------- */
  const dataCurta = (d, comAno) => (d ? d.slice(8, 10) + "/" + d.slice(5, 7) + (comAno ? "/" + d.slice(2, 4) : "") : "");
  // "Loja - Parcela 4/10" -> "Loja": a linha do grupo cobre várias parcelas
  const semParcela = (s) => String(s || "").replace(/[\s\-–(]*(parcela|parc\.?)?\s*\d{1,3}\s*(\/|de)\s*\d{1,3}\)?\s*$/i, "").trim() || String(s || "");
  // "parcela 4 de 10", "parcelas 3 a 5 de 10", "parcelas 2, 5 e 7 de 10"
  function descreverParcelas(ks) {
    const nums = [...new Set(ks.map((k) => k.k))].sort((a, b) => a - b);
    const ult = nums[nums.length - 1];
    if (nums.length === 1) return "parcela " + ult + " de " + ks[0].n;
    return "parcelas " + (ult - nums[0] === nums.length - 1 ? nums[0] + " a " + ult : nums.slice(0, -1).join(", ") + " e " + ult) + " de " + ks[0].n;
  }
  // A soma no período e, ao tocar, os lançamentos que a compõem (cada um abre o detalhe, como sempre)
  function linhaGrupo(g, destino, aoMudar) {
    if (g.itens.length === 1) { destino.appendChild(C.txRow(g.itens[0], () => detalhe(g.itens[0]), { comData: true })); return; }
    const t0 = g.itens[0];
    const p = App.Nomes.personalizado(t0) || g.itens.map((x) => App.Nomes.personalizado(x)).find(Boolean);
    const ks = g.itens.map((x) => App.Cat.parcelaDe(x));
    const parcelado = ks.every((k) => k && k.n === ks[0].n);
    const titulo = parcelado ? semParcela(p ? p.nome : t0.title) : p ? p.nome : t0.title || "";
    const cat = App.Cat.info(t0.category);
    // repetida: o mesmo número de parcela mais de uma vez (lançamento repetido, com ou sem centavos de
    // diferença, ou duas compras iguais); à vista, lançamentos idênticos
    const rep = parcelado ? g.itens.length - new Set(ks.map((k) => k.k)).size : g.repetidos;
    const repetidas = rep ? " · " + rep + (rep === 1 ? " repetida" : " repetidas") : "";
    const qual = parcelado ? descreverParcelas(ks) + repetidas : rep === g.itens.length - 1 ? g.itens.length + " lançamentos iguais" : g.itens.length + " lançamentos";
    const anos = (g.primeira || "").slice(0, 4) !== (g.ultima || "").slice(0, 4);
    const quando = g.primeira === g.ultima ? dataBR(g.ultima) : dataCurta(g.primeira, anos) + " a " + dataCurta(g.ultima, anos);
    const totais = [...new Set(g.itens.map((x) => F.totalDaCompra(x)))];
    const soPrevistas = g.previstas === g.itens.length;
    const aberto = abertos.has(g.chave);
    destino.appendChild(C.row({
      icone: cat.icone, cor: cat.cor, titulo,
      dica: (parcelado ? g.itens.length + " parcelas da mesma compra" : g.itens.length + " lançamentos") + " no período: toque para ver cada um",
      sub: cat.nome + " · " + (t0.card || "—") + " · " + qual,
      ponto: App.Classif.nivelDe(t0),
      valor: (g.valor < 0 ? "+ " : "− ") + UI.money(Math.abs(g.valor)), entrada: g.valor < 0, apagado: soPrevistas,
      valorSub: [quando,
        parcelado && !rep && totais.length === 1 && totais[0] ? "compra " + UI.money(totais[0]) : null,
        g.previstas && !soPrevistas ? g.previstas + (g.previstas === 1 ? " prevista, fora da soma" : " previstas, fora da soma") : null],
      tags: [{ texto: (aberto ? "▴ " : "▾ ") + g.itens.length, tom: "brand" }].concat(soPrevistas ? [{ texto: "prevista" }] : []),
      onClick: () => { if (aberto) abertos.delete(g.chave); else abertos.add(g.chave); aoMudar(); },
    }));
    if (aberto) destino.appendChild(E("div", { class: "grupo-itens" }, g.itens.map((x) => C.txRow(x, () => detalhe(x), { comData: true }))));
  }

  App.pages = App.pages || {};
  App.pages.extrato = function () {
    const f = App._extrato;
    const todas = F.transactions();
    const lista = E("div");
    const resumo = E("div", { class: "summary-bar" });
    const historico = E("p", { class: "card-sub" });
    const barra = E("div");
    const qtdSugestoes = App.Classif.gruposDeSugestao().length;

    function atualizar() {
      // com uma categoria filtrada: o grau dela e a taxa de acerto observada
      const daCategoria = f.categoria && App.Classif.categoria(f.categoria);
      UI.clear(historico);
      if (daCategoria) historico.append(C.nivel(daCategoria.nivel, " (" + daCategoria.base + ")"), " · " + daCategoria.texto + ". Taxa de acerto observada: " + App.Classif.textoHistorico(App.Classif.confiabilidade(f.categoria)));
      historico.style.display = daCategoria ? "" : "none";
      const itens = filtrar(todas, f);
      // por valor: maior (ou menor) primeiro, empate pelo mais recente; sem os cabeçalhos de dia
      const porValor = f.ordem === "maior" || f.ordem === "menor";
      if (porValor) itens.sort((a, b) => (f.ordem === "maior" ? Math.abs(b.amount) - Math.abs(a.amount) : Math.abs(a.amount) - Math.abs(b.amount)) || ((a.date || "") < (b.date || "") ? 1 : -1));
      // agrupar compras iguais: uma linha por compra, com a soma dos lançamentos do período
      const grupos = f.agrupar ? F.agruparCompras(itens) : null;
      if (grupos) {
        if (porValor) grupos.sort((a, b) => (f.ordem === "maior" ? Math.abs(b.valor) - Math.abs(a.valor) : Math.abs(a.valor) - Math.abs(b.valor)) || (a.ultima < b.ultima ? 1 : -1));
        else grupos.sort((a, b) => (a.ultima < b.ultima ? 1 : a.ultima > b.ultima ? -1 : 0));
      }
      // parcela prevista (dia que ainda não chegou) aparece na lista, mas fica fora das somas, como em Gastos
      const feitos = itens.filter((t) => F.jaAconteceu(t));
      const previstas = itens.length - feitos.length;
      const saidas = feitos.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0);
      const entradas = feitos.filter((t) => t.amount < 0).reduce((s, t) => s - t.amount, 0);
      const consumo = feitos.filter((t) => F.isConsumo(t)).reduce((s, t) => s + F.consumptionAmount(t), 0);
      UI.clear(resumo).append(...[ // append escreveria "null" no lugar do que falta
        E("span", null, E("strong", { text: String(feitos.length) }), (feitos.length === 1 ? " lançamento" : " lançamentos") + (grupos ? " em " + grupos.length + (grupos.length === 1 ? " linha" : " linhas") : "")),
        E("span", null, "Saídas ", E("strong", { text: UI.money(saidas) })),
        E("span", null, "Entradas ", E("strong", { text: UI.money(entradas) })),
        E("span", { title: "Saídas sem transferências entre contas, aplicações, pagamento de fatura e de empréstimos" }, "Consumo ", E("strong", { text: UI.money(consumo) })),
        previstas ? E("span", { title: "Parcelas que o banco já mandou para a fatura, mas que caem num dia que ainda não chegou: entram nas somas nesse dia" }, E("strong", { text: String(previstas) }), previstas === 1 ? " parcela prevista, fora das somas" : " parcelas previstas, fora das somas") : null
      ].filter(Boolean));
      // filtros ativos: refeitos aqui porque a busca muda sem redesenhar a página
      UI.clear(barra);
      const b = barraDeFiltros(f);
      if (b) barra.appendChild(b);
      UI.clear(lista);
      if (!itens.length) return lista.appendChild(C.empty("Nenhum lançamento com esses filtros.", "receipt"));
      const card = E("div", { class: "list" });
      if (grupos) {
        grupos.slice(0, f.limite).forEach((g) => linhaGrupo(g, card, atualizar));
        lista.appendChild(E("div", { class: "card flush" }, E("div", { class: "card-content" }, card)));
        if (grupos.length > f.limite) lista.appendChild(E("div", { style: "text-align:center;margin-top:14px" }, C.btn("Mostrar mais " + Math.min(150, grupos.length - f.limite), () => { f.limite += 150; atualizar(); }, "ghost")));
        return;
      }
      let dia = null;
      itens.slice(0, f.limite).forEach((t) => {
        if (!porValor && t.date !== dia) {
          dia = t.date;
          const doDia = itens.filter((x) => x.date === dia);
          const liquido = doDia.reduce((s, x) => s - x.amount, 0);
          card.appendChild(E("div", { class: "day-head" }, E("span", { text: diaLongo(dia) }), E("span", { text: (liquido >= 0 ? "+ " : "− ") + UI.money(Math.abs(liquido)) })));
        }
        card.appendChild(C.txRow(t, () => detalhe(t), porValor ? { comData: true } : null));
      });
      lista.appendChild(E("div", { class: "card flush" }, E("div", { class: "card-content" }, card)));
      if (itens.length > f.limite) {
        lista.appendChild(E("div", { style: "text-align:center;margin-top:14px" }, C.btn("Mostrar mais " + Math.min(150, itens.length - f.limite), () => { f.limite += 150; atualizar(); }, "ghost")));
      }
    }

    const set = (k, v) => { f[k] = v; f.limite = 150; App.refresh(); };
    const rotulos = [...new Set(todas.map((t) => t.card).filter(Boolean))].filter((r) => f.tipo === "tudo" || tipoDe({ card: r }) === f.tipo).sort();
    const categorias = [...new Set(todas.map((t) => t.category || "Outros"))].sort((a, b) => a.localeCompare(b));
    const select = (valor, opcoes, vazio, aoMudar, rotulo) => {
      const s = E("select", { class: "input", onchange: (e) => aoMudar(e.target.value) }, E("option", { value: "", text: vazio }), opcoes.map((o) => E("option", { value: o, text: rotulo ? rotulo(o) : o, selected: o === valor ? "selected" : null })));
      return s;
    };
    const comBolinha = (nome) => { const c = App.Classif.categoria(nome); return (c ? App.Classif.BOLINHAS[c.nivel] + " " : "") + nome; };
    const busca = E("input", { class: "input", type: "search", placeholder: "Buscar estabelecimento ou descrição", value: f.busca });
    let espera;
    busca.addEventListener("input", () => { clearTimeout(espera); espera = setTimeout(() => { f.busca = busca.value; f.limite = 150; atualizar(); }, 200); });

    const node = E("div", { class: "page" },
      C.pageHeader("Extrato", "Tudo o que entrou e saiu das suas contas e cartões."),
      E("div", { class: "segmented full", style: "margin-bottom:14px" },
        [["tudo", "Tudo"], ["conta", "Conta<span class=\"seg-extra\"> (débito e Pix)</span>"], ["cartao", "Cartão<span class=\"seg-extra\"> de crédito</span>"]].map(([v, r]) =>
          E("button", { class: "seg" + (f.tipo === v ? " active" : ""), html: r, onclick: () => { f.conta = ""; set("tipo", v); } }))),
      E("div", { class: "filters" },
        C.chips([{ valor: "mes", rotulo: "Este mês" }, { valor: "mespassado", rotulo: "Mês passado" }, { valor: "3m", rotulo: "3 meses" }, { valor: "12m", rotulo: "12 meses" }, { valor: "tudo", rotulo: "Tudo" }], f.mes ? null : f.periodo, (v) => { f.mes = ""; set("periodo", v); })),
      E("div", { class: "filters" },
        E("div", { class: "search", html: UI.icon("search", 16) }, busca),
        select(f.conta, rotulos, f.tipo === "cartao" ? "Todos os cartões" : f.tipo === "conta" ? "Todas as contas" : "Contas e cartões", (v) => set("conta", v)),
        select(f.categoria, categorias, "Todas as categorias", (v) => set("categoria", v), comBolinha),
        (() => { const s = E("select", { class: "input", onchange: (e) => set("direcao", e.target.value) }, [["todos", "Entradas e saídas"], ["saidas", "Só saídas"], ["entradas", "Só entradas"]].map(([v, r]) => E("option", { value: v, text: r, selected: f.direcao === v ? "selected" : null }))); return s; })(),
        E("select", { class: "input", onchange: (e) => set("classif", e.target.value) }, E("option", { value: "", text: "Toda classificação" }), FILTROS_CLASSIF.map(([v, r]) => E("option", { value: v, text: r, selected: f.classif === v ? "selected" : null }))),
        E("select", { class: "input", "aria-label": "Recorrência", onchange: (e) => set("recorrencia", e.target.value) },
          [["", "Recorrentes e avulsas"], ["recorrente", "Só recorrentes"], ["avulsa", "Só avulsas"]].map(([v, r]) => E("option", { value: v, text: r, selected: (f.recorrencia || "") === v ? "selected" : null }))),
        E("select", { class: "input", "aria-label": "Ordem da lista", onchange: (e) => set("ordem", e.target.value) }, ORDENS.map(([v, r]) => E("option", { value: v, text: r, selected: (f.ordem || "data") === v ? "selected" : null }))),
        E("label", { class: "filtro-check" + (f.agrupar ? " on" : ""), title: "Junta as parcelas da mesma compra, os lançamentos com o mesmo nome que você deu e os repetidos. Não muda nenhum dado." },
          E("input", { type: "checkbox", checked: f.agrupar ? "checked" : null, onchange: (e) => { abertos.clear(); set("agrupar", e.target.checked); } }), "Agrupar compras iguais")),
      barra,
      E("div", { class: "classif-barra" },
        E("div", { class: "legenda-confianca", style: "margin:0" },
          "Confiança na categoria:",
          ["alta", "media", "baixa"].map((n) => E("span", null, C.ponto(n), App.Classif.NIVEIS[n])),
          E("span", null, "✓ confirmada por você")),
        E("div", { class: "classif-acoes" },
          qtdSugestoes ? C.btn("Revisar " + plural(qtdSugestoes, "sugestão", "sugestões"), revisarSugestoes, "ghost") : null,
          C.btn("Confiabilidade", verConfiabilidade, "ghost"))),
      resumo,
      historico,
      lista
    );
    atualizar();
    return { node };
  };
})();
