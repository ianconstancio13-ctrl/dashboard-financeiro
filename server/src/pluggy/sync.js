/* =========================================================================
 * pluggy/sync.js — Copia os dados da Pluggy para a base local (store.js)
 *
 * Estratégia (docs/pluggy-notas.md):
 * 1. Lê o item. Se não estiver UPDATED com SUCCESS (ou PARTIAL_SUCCESS, com
 *    aviso), registra o aviso e não mexe nos dados já gravados desse banco.
 * 2. Se lastUpdatedAt for o mesmo da última cópia completa, não há dado novo.
 * 3. Baixa tudo de cada conta (cursor `next`) e faz upsert pelo id.
 * 4. Reconcilia: o que está na base, dentro do período devolvido, e não veio
 *    mais, é marcado como removido (nunca apagado). Não reconcilia com
 *    resposta vazia, cortada ou com o produto de transações desatualizado.
 * 5. O que é mais antigo que o período devolvido fica: é o histórico.
 * Só leitura na Pluggy: POST /auth e GET.
 * ========================================================================= */
import { autenticar, chamar, listar, percorrerTransacoes, ErroApi, ErroRede } from "./client.js";
import { gravador, linhaConta, linhaTransacao, linhaFatura, linhaInvestimento, rotuloBanco, valorEmReais } from "./store.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EXECUCOES_OK = new Set(["SUCCESS", "PARTIAL_SUCCESS"]);

async function sincronizarItem(g, baseUrl, apiKey, itemId, forcar) {
  const r = { item: itemId.slice(-6), banco: null, situacao: null, avisos: [] };
  if (!UUID.test(itemId)) {
    r.situacao = "id invalido";
    r.avisos.push("o id nao tem o formato de id da Pluggy (falta uma virgula entre dois ids?)");
    return r;
  }

  const agora = new Date().toISOString();
  const salvo = g.itemSalvo(itemId);
  r.banco = salvo.banco || null;
  const item = await chamar(baseUrl, "GET", `/items/${encodeURIComponent(itemId)}`, { apiKey });
  const saudavel = item.status === "UPDATED" && EXECUCOES_OK.has(item.executionStatus);
  g.registrarItem({
    id: itemId, banco: null, status: item.status ?? null, execution_status: item.executionStatus ?? null,
    last_updated_at: item.lastUpdatedAt ?? null, consent_expires_at: item.consentExpiresAt ?? null,
    erro: (item.error && item.error.code) || null, lido_em: agora,
  });
  if (!saudavel) {
    r.situacao = "com problema";
    r.avisos.push(`status ${item.status} / execucao ${item.executionStatus}: dados deste banco nao foram alterados`);
    return r;
  }
  if (item.executionStatus === "PARTIAL_SUCCESS") r.avisos.push("a ultima coleta da Pluggy foi parcial");
  if (!forcar && item.lastUpdatedAt && item.lastUpdatedAt === salvo.sincronizado_ate) {
    r.situacao = "sem novidade";
    return r;
  }

  // Baixa tudo antes de gravar: falha de rede no meio não deixa o banco pela metade.
  const { itens: contasApi } = await listar(baseUrl, "/accounts", { itemId }, apiKey);
  r.banco = rotuloBanco(contasApi);
  const txDesatualizadas = item.statusDetail && item.statusDetail.transactions && item.statusDetail.transactions.isUpdated === false;
  if (txDesatualizadas) r.avisos.push("a Pluggy marcou as transacoes como desatualizadas: nada foi marcado como removido");

  const porConta = [];
  const faturas = [];
  for (const c of contasApi) {
    const linhas = [];
    const moedaConta = c.currencyCode || "BRL";
    let semConversao = 0;
    const { cortado } = await percorrerTransacoes(baseUrl, c.id, apiKey, (t) => {
      if (valorEmReais(t, moedaConta).semConversao) semConversao++;
      linhas.push(linhaTransacao(t, c.id, itemId, moedaConta));
    });
    if (cortado) r.avisos.push(`conta ${c.type}/${c.subtype}: limite de paginas atingido, nada foi marcado como removido`);
    if (semConversao) r.avisos.push(`conta ${c.type}/${c.subtype}: ${semConversao} lancamento(s) em moeda estrangeira sem valor em reais (gravados no valor original)`);
    porConta.push({ contaId: c.id, linhas, completo: !cortado });
    if (c.type === "CREDIT") {
      const { itens } = await listar(baseUrl, "/bills", { accountId: c.id }, apiKey);
      for (const f of itens) faturas.push(linhaFatura(f, c.id, agora));
    }
  }
  const { itens: invApi } = await listar(baseUrl, "/investments", { itemId }, apiKey);

  const n = g.gravarItem({
    itemId,
    sincronizadoAte: item.lastUpdatedAt ?? null,
    contas: contasApi.map((c) => linhaConta(c, itemId, agora)),
    porConta,
    faturas,
    investimentos: invApi.map((i) => linhaInvestimento(i, itemId, agora)),
    reconciliar: !txDesatualizadas,
    agora,
  });
  g.registrarItem({
    id: itemId, banco: r.banco, status: item.status ?? null, execution_status: item.executionStatus ?? null,
    last_updated_at: item.lastUpdatedAt ?? null, consent_expires_at: item.consentExpiresAt ?? null,
    erro: null, lido_em: agora,
  });
  r.situacao = "atualizado";
  r.contagens = n;
  return r;
}

// Sincroniza todos os itens. Devolve { ok, itens: [...] } só com contagens e avisos.
export async function sincronizar(db, { baseUrl, clientId, clientSecret, itemIds, forcar = false }) {
  const g = gravador(db);
  const execucao = g.iniciarExecucao(new Date().toISOString());
  const resumo = { ok: false, itens: [] };
  try {
    const apiKey = await autenticar(baseUrl, clientId, clientSecret);
    if (!apiKey) throw new ErroRede("a resposta de /auth veio sem apiKey");
    for (const itemId of itemIds) {
      try {
        resumo.itens.push(await sincronizarItem(g, baseUrl, apiKey, itemId, forcar));
      } catch (erro) {
        if (!(erro instanceof ErroApi || erro instanceof ErroRede)) throw erro;
        resumo.itens.push({ item: itemId.slice(-6), banco: null, situacao: "erro", avisos: [erro.message] });
      }
    }
    resumo.ok = resumo.itens.every((i) => i.situacao === "atualizado" || i.situacao === "sem novidade");
  } catch (erro) {
    resumo.erro = (erro && erro.message) || String(erro);
    throw erro;
  } finally {
    g.concluirExecucao(execucao, resumo.ok, resumo);
  }
  return resumo;
}
