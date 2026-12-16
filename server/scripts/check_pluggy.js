/* =========================================================================
 * check_pluggy.js — Teste de conexão com a API da Pluggy (uso pessoal,
 * conector MeuPluggy).
 *
 * O que faz: autentica, lê cada item de PLUGGY_ITEM_IDS e conta o que veio
 * (contas, transações, faturas, investimentos, empréstimos e os recursos que
 * o banco declarou no consentimento). Só leitura: POST /auth e GET.
 *
 * Privacidade: não imprime saldos, valores, números de conta, documentos nem
 * descrições de transações. Só contagens, tipos, status e datas.
 *
 * Credenciais: lê o .env da pasta de dados, fora do OneDrive
 * (padrão C:\Users\<voce>\dashboard-financeiro-dados\.env; ver src/pluggy/config.js).
 *
 * Uso:
 *   node server\scripts\check_pluggy.js
 *   node server\scripts\check_pluggy.js --sem-transacoes
 *   node server\scripts\check_pluggy.js --mostrar-nomes
 *
 * Códigos de saída: 0 = tudo certo, 1 = erro de API ou de rede,
 * 2 = configuração incompleta (.env).
 *
 * As mensagens impressas vão sem acento de propósito: assim nada sai
 * truncado em terminais do Windows que usam outra codificação.
 * ========================================================================= */
import { parseArgs } from "node:util";
import { URL_OFICIAL, DADOS_DIR, urlPermitida, lerCredenciais } from "../src/pluggy/config.js";
import { chamar, listar, percorrerTransacoes, autenticar, ErroApi, ErroRede } from "../src/pluggy/client.js";

const ID_CONECTOR_MEUPLUGGY = 200;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const TIPOS_DE_CREDITO = new Set(["LOAN", "FINANCING", "INVOICE_FINANCING", "UNARRANGED_ACCOUNT_OVERDRAFT"]);

const AJUDA = `Testa a conexao com a Pluggy sem imprimir valores nem dados pessoais.

  --sem-transacoes   pula a contagem de transacoes (mais rapido)
  --mostrar-nomes    mostra tambem o nome de cada conta
  --base-url URL     so para testes com um servidor simulado em localhost

Credenciais: ${DADOS_DIR}\\.env`;

const log = (s = "") => console.log(s);

/* ---------------- contagens ---------------- */
function contar(lista, chave) {
  const c = new Map();
  for (const x of lista) {
    const k = chave(x);
    c.set(k, (c.get(k) || 0) + 1);
  }
  return c;
}

function contagem(c) {
  if (!c.size) return "nenhum";
  return [...c.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, n]) => `${k}: ${n}`)
    .join(", ");
}

// Mostra só o código de cada aviso, sem o texto livre.
function codigosDeAviso(avisos) {
  const codigos = new Set();
  for (const a of avisos || []) codigos.add(a && typeof a === "object" ? String(a.code || "sem codigo") : "sem codigo");
  return [...codigos].sort().join(", ");
}

/* ---------------- datas ---------------- */
// Converte data ISO 8601 da API em { data, comFuso }. Sem fuso, vale como UTC.
function lerData(texto) {
  if (!texto || typeof texto !== "string") return { data: null, comFuso: false };
  const s = texto.trim();
  const comFuso = /(Z|[+-]\d{2}:?\d{2})$/i.test(s);
  const soData = /^\d{4}-\d{2}-\d{2}$/.test(s); // new Date("AAAA-MM-DD") já é UTC
  const data = new Date(comFuso || soData ? s : s + "Z");
  return Number.isNaN(data.getTime()) ? { data: null, comFuso: false } : { data, comFuso };
}

const diasEntre = (inicio, fim) => Math.floor((fim - inicio) / 86400000);

// Dia no fuso do computador. Data que veio sem fuso é mostrada como veio,
// para um "dia 20 à meia-noite" não virar dia 19 no horário de Brasília.
function dataLocal({ data, comFuso }) {
  if (!comFuso) return data.toISOString().slice(0, 10);
  const p = (n) => String(n).padStart(2, "0");
  return `${data.getFullYear()}-${p(data.getMonth() + 1)}-${p(data.getDate())}`;
}

/* ---------------- transações ---------------- */
async function resumirTransacoes(baseUrl, accountId, apiKey) {
  const r = { total: 0, pendentes: 0, comCategoria: 0, comProviderId: 0, maisAntiga: null, maisRecente: null };
  const { cortado } = await percorrerTransacoes(baseUrl, accountId, apiKey, (t) => {
    r.total++;
    if (t.status === "PENDING") r.pendentes++;
    if (t.category) r.comCategoria++;
    if (t.providerId) r.comProviderId++;
    const dia = String(t.date || "").slice(0, 10);
    if (dia.length === 10) {
      if (r.maisAntiga === null || dia < r.maisAntiga) r.maisAntiga = dia;
      if (r.maisRecente === null || dia > r.maisRecente) r.maisRecente = dia;
    }
  });
  r.cortado = cortado;
  return r;
}

/* ---------------- item ---------------- */
async function checarItem(baseUrl, apiKey, itemId, contarTx, mostrarNomes) {
  const agora = new Date();
  const resultado = { ok: false, emprestimos: 0 };
  const avisos = [];
  const idUrl = encodeURIComponent(itemId);
  const imprimirAvisos = () => avisos.forEach((a) => log(`  [aviso] ${a}`));

  let item;
  try {
    item = await chamar(baseUrl, "GET", `/items/${idUrl}`, { apiKey });
  } catch (erro) {
    if (!(erro instanceof ErroApi)) throw erro;
    log(`  [erro] nao consegui ler o item: ${erro.resumo()}`);
    if ([400, 403, 404].includes(erro.status)) {
      log("         Confira se o id foi copiado inteiro e se o item e desta aplicacao");
      log("         (Dashboard > Aplicacoes > sua aplicacao > Demo > Itens Conectados).");
    }
    return resultado;
  }

  const conector = item.connector || {};
  const produtosConector = [...(conector.products || [])];
  const produtosItem = [...(item.products || [])];
  log(`  conector: ${conector.name || "?"} (id ${conector.id ?? "?"})`);
  if (conector.isSandbox) {
    avisos.push("este item e do Sandbox: os dados sao ficticios");
  } else if (conector.id !== ID_CONECTOR_MEUPLUGGY) {
    avisos.push("este item nao e do conector MeuPluggy (id 200); no uso pessoal gratuito o item precisa ser criado escolhendo MeuPluggy");
  }

  log(`  status: ${item.status ?? "?"} / execucao: ${item.executionStatus ?? "?"}`);
  if (item.error && typeof item.error === "object") avisos.push(`o item reporta erro: ${item.error.code}`);
  if (item.userAction) avisos.push("o item esta esperando uma acao sua no banco (userAction)");

  const atualizado = lerData(item.lastUpdatedAt);
  if (atualizado.data) {
    const dias = diasEntre(atualizado.data, agora);
    log(`  ultima atualizacao: ${dataLocal(atualizado)} (ha ${dias} dia(s))`);
    if (dias > 2) avisos.push(`sem atualizacao ha ${dias} dias; o esperado e a cada 24h. Veja a conexao em meu.pluggy.ai`);
  } else {
    log("  ultima atualizacao: nao informada");
  }

  const expira = lerData(item.consentExpiresAt);
  if (expira.data) {
    const faltam = diasEntre(agora, expira.data);
    if (faltam < 0) {
      log(`  consentimento: EXPIRADO em ${dataLocal(expira)}`);
      avisos.push("o consentimento expirou; refaca a conexao em meu.pluggy.ai");
    } else {
      log(`  consentimento expira em: ${dataLocal(expira)} (faltam ${faltam} dia(s))`);
      if (faltam < 30) avisos.push(`o consentimento expira em ${faltam} dia(s); renove em meu.pluggy.ai`);
    }
  } else {
    log("  consentimento expira em: nao informado");
  }

  log(`  produtos do conector: ${produtosConector.join(", ") || "nao informado"}`);
  log(`  produtos do item:     ${produtosItem.join(", ") || "nao informado"}`);

  const detalhe = item.statusDetail;
  if (detalhe && typeof detalhe === "object") {
    for (const produto of Object.keys(detalhe).sort()) {
      const info = detalhe[produto];
      if (!info || typeof info !== "object") continue;
      if (info.isUpdated === false || (info.warnings && info.warnings.length)) {
        const codigos = codigosDeAviso(info.warnings);
        avisos.push(`produto ${produto}: atualizado=${info.isUpdated}` + (codigos ? `, avisos: ${codigos}` : ""));
      }
    }
  }

  // Contas, transações e faturas
  let contas;
  try {
    ({ itens: contas } = await listar(baseUrl, "/accounts", { itemId }, apiKey));
  } catch (erro) {
    if (!(erro instanceof ErroApi)) throw erro;
    log(`  [erro] contas: ${erro.resumo()}`);
    imprimirAvisos();
    return resultado;
  }

  log(`  contas: ${contas.length}`);
  if (!contas.length) {
    avisos.push("nenhuma conta veio. Se acabou de conectar, espere alguns minutos; se persistir, refaca a autorizacao do conector MeuPluggy");
  }
  for (const conta of contas) {
    let rotulo = `${conta.type} / ${conta.subtype}`;
    if (mostrarNomes && conta.name) rotulo += ` (${conta.name})`;
    log(`    - ${rotulo}`);
    if (!conta.id) continue;
    if (contarTx) {
      try {
        const tx = await resumirTransacoes(baseUrl, conta.id, apiKey);
        const periodo = tx.maisAntiga ? `de ${tx.maisAntiga} a ${tx.maisRecente} (datas em UTC)` : "sem datas";
        log(`        transacoes: ${tx.total}${tx.cortado ? " (parei no limite de paginas)" : ""}, ${periodo}`);
        log(`        pendentes: ${tx.pendentes} | com categoria: ${tx.comCategoria} | com providerId: ${tx.comProviderId}`);
      } catch (erro) {
        if (!(erro instanceof ErroApi)) throw erro;
        log(`        transacoes: [erro] ${erro.resumo()}`);
      }
    }
    if (conta.type === "CREDIT") {
      try {
        const { total } = await listar(baseUrl, "/bills", { accountId: conta.id }, apiKey);
        log(`        faturas: ${total}`);
      } catch (erro) {
        if (!(erro instanceof ErroApi)) throw erro;
        log(`        faturas: [erro] ${erro.resumo()}`);
      }
    }
  }

  // Investimentos
  try {
    const { itens, total } = await listar(baseUrl, "/investments", { itemId }, apiKey);
    const tipos = contar(itens, (i) => String(i.type || "?"));
    log(`  investimentos: ${total}` + (tipos.size ? ` (${contagem(tipos)})` : ""));
  } catch (erro) {
    if (!(erro instanceof ErroApi)) throw erro;
    log(`  investimentos: [erro] ${erro.resumo()}`);
  }

  // Empréstimos
  let emprestimosLidos = true;
  try {
    const { itens, total } = await listar(baseUrl, "/loans", { itemId }, apiKey);
    const familias = contar(itens, (e) => String(e.kind || "?"));
    resultado.emprestimos = total;
    log(`  emprestimos: ${total}` + (familias.size ? ` (${contagem(familias)})` : ""));
  } catch (erro) {
    if (!(erro instanceof ErroApi)) throw erro;
    emprestimosLidos = false;
    log(`  emprestimos: [erro] ${erro.resumo()}`);
  }

  // Recursos que o banco declarou para este consentimento
  let recursos = null;
  try {
    ({ itens: recursos } = await listar(baseUrl, `/items/${idUrl}/resources`, {}, apiKey));
  } catch (erro) {
    if (!(erro instanceof ErroApi)) throw erro;
    log(`  recursos do consentimento: [erro] ${erro.resumo()}`);
  }
  if (recursos !== null) {
    const porTipo = contar(recursos, (r) => `${r.type}=${r.status}`);
    const situacao = item.resourcesCollectedAt ? "lista lida" : "lista nunca lida para este item";
    log(`  recursos do consentimento (${situacao}): ${contagem(porTipo)}`);
    if (item.hasResourcesPendingAuthorization) avisos.push("ha recursos esperando a sua autorizacao no app do banco");
  }

  if (emprestimosLidos && resultado.emprestimos === 0) diagnosticarEmprestimo(item, produtosConector, recursos);

  imprimirAvisos();
  resultado.ok = true;
  return resultado;
}

// Explica por que /loans veio vazio, até onde a API permite saber.
function diagnosticarEmprestimo(item, produtosConector, recursos) {
  log("  se voce tem emprestimo neste banco, por que ele nao veio:");
  if (produtosConector.length && !produtosConector.includes("LOANS")) {
    log("    - o conector deste item nao lista LOANS entre os produtos. Por este");
    log("      caminho a API provavelmente nao entrega emprestimo, mesmo que ele");
    log("      apareca no portal do Meu Pluggy.");
  }
  if (recursos === null || !item.resourcesCollectedAt) {
    log("    - a lista de recursos do consentimento nao esta disponivel para este");
    log("      item, entao a API nao mostra o que o banco compartilhou. Confira no");
    log("      app do banco se o emprestimo entrou no compartilhamento.");
  } else {
    const deCredito = contar(recursos.filter((r) => TIPOS_DE_CREDITO.has(r.type)), (r) => String(r.status));
    if (!deCredito.size) {
      log("    - o banco nao declarou nenhum contrato de credito neste consentimento.");
      log("      O ajuste e no app do banco: inclua o emprestimo no compartilhamento");
      log("      com a Pluggy, ou refaca a conexao marcando essa opcao.");
    }
    if (deCredito.get("PENDING_AUTHORISATION")) {
      log("    - o banco declarou o contrato, mas falta voce autorizar no app do banco.");
    }
    if (deCredito.get("AVAILABLE")) {
      log("    - o banco compartilha o contrato, mas a Pluggy nao trouxe os dados.");
      log("      E falha de coleta: reporte no Discord da Pluggy com o id do item.");
    }
    if (deCredito.get("UNAVAILABLE") || deCredito.get("TEMPORARILY_UNAVAILABLE")) {
      log("    - o banco informou o contrato como indisponivel; tente de novo depois.");
    }
  }
  log("    - conexao feita ha menos de um dia? Emprestimo e coletado na criacao e");
  log("      depois uma vez por dia: rode este teste de novo amanha.");
}

/* ---------------- principal ---------------- */
async function main() {
  let args;
  try {
    ({ values: args } = parseArgs({
      options: {
        "sem-transacoes": { type: "boolean", default: false },
        "mostrar-nomes": { type: "boolean", default: false },
        "base-url": { type: "string", default: URL_OFICIAL },
        help: { type: "boolean", short: "h", default: false },
      },
    }));
  } catch (erro) {
    log(`[erro] ${erro.message}`);
    log(AJUDA);
    return 2;
  }
  if (args.help) {
    log(AJUDA);
    return 0;
  }

  const baseUrl = args["base-url"].replace(/\/+$/, "");
  if (!urlPermitida(baseUrl)) {
    log("[erro] --base-url so aceita a URL oficial ou um servidor em localhost.");
    return 2;
  }
  if (baseUrl !== URL_OFICIAL) log(`[aviso] usando servidor de teste: ${baseUrl}`);

  const { achouEnv, clientId, clientSecret, itemIds } = lerCredenciais();
  const faltando = [["PLUGGY_CLIENT_ID", clientId], ["PLUGGY_CLIENT_SECRET", clientSecret]].filter(([, v]) => !v).map(([n]) => n);
  if (faltando.length) {
    if (!achouEnv) {
      log(`[erro] nao encontrei o arquivo .env em ${DADOS_DIR}`);
      log("       Ele fica fora do OneDrive de proposito: crie o arquivo la e preencha.");
    }
    log(`[erro] faltam no .env: ${faltando.join(", ")}`);
    return 2;
  }

  log("1) Autenticacao");
  let apiKey;
  try {
    apiKey = await autenticar(baseUrl, clientId, clientSecret);
  } catch (erro) {
    if (erro instanceof ErroApi) {
      log(`  [erro] a Pluggy recusou as credenciais: ${erro.resumo()}`);
      log("         Confira o Client ID e o Client Secret em dashboard.pluggy.ai:");
      log("         Aplicacoes, na linha da sua aplicacao (copie de novo, sem espacos).");
      return 1;
    }
    if (erro instanceof ErroRede) {
      log(`  [erro] nao consegui falar com a Pluggy: ${erro.message}`);
      log("         Confira a internet, proxy ou VPN e tente de novo.");
      return 1;
    }
    throw erro;
  }
  if (!apiKey) {
    log("  [erro] a resposta de /auth veio sem apiKey.");
    return 1;
  }
  log("  [ok] credenciais aceitas (a chave de API vale 2 horas)");

  if (!itemIds.length) {
    log();
    log("[erro] PLUGGY_ITEM_IDS esta vazio no .env.");
    log("       Em dashboard.pluggy.ai: Aplicacoes > sua aplicacao > Demo >");
    log("       Itens Conectados > copie o id de cada banco, separados por virgula.");
    return 2;
  }

  let falhas = 0;
  let emprestimos = 0;
  for (const [i, itemId] of itemIds.entries()) {
    const numero = i + 1;
    log();
    log(`${numero + 1}) Item ${numero} de ${itemIds.length} (id termina em ${itemId.slice(-6)})`);
    // id da Pluggy: 36 caracteres no formato 8-4-4-4-12. Erro comum: dois ids sem a vírgula.
    const achados = itemId.match(UUID) || [];
    if (achados.length !== 1 || achados[0] !== itemId) {
      log(`  [erro] este id nao tem o formato de id da Pluggy (36 caracteres, 8-4-4-4-12); este tem ${itemId.length}.`);
      if (achados.length > 1) log(`         Parecem ${achados.length} ids grudados: falta uma virgula entre eles no PLUGGY_ITEM_IDS.`);
      else log("         Copie de novo em Demo > Itens Conectados (botao de copiar ao lado do id).");
      falhas++;
      continue;
    }
    let r;
    try {
      r = await checarItem(baseUrl, apiKey, itemId, !args["sem-transacoes"], args["mostrar-nomes"]);
    } catch (erro) {
      if (!(erro instanceof ErroRede)) throw erro;
      log(`  [erro] falha de rede: ${erro.message}`);
      r = { ok: false, emprestimos: 0 };
    }
    if (!r.ok) falhas++;
    emprestimos += r.emprestimos;
  }

  log();
  log("Resumo");
  log(`  itens lidos com sucesso: ${itemIds.length - falhas} de ${itemIds.length}`);
  log(`  contratos de credito vindos pela API: ${emprestimos}`);
  if (falhas) {
    log("  [erro] houve falha em pelo menos um item; veja as mensagens acima.");
    return 1;
  }
  log("  [ok] conexao funcionando. Pode seguir para a ingestao.");
  return 0;
}

process.on("SIGINT", () => {
  log("\n[aviso] interrompido.");
  process.exit(130);
});

main().then(
  (codigo) => { process.exitCode = codigo; },
  (erro) => {
    log(`[erro] inesperado: ${(erro && erro.message) || erro}`);
    process.exitCode = 1;
  }
);
