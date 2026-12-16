/* =========================================================================
 * pluggy/client.js — Cliente mínimo da API REST da Pluggy (somente leitura)
 *
 * Só faz POST /auth e GET. Nunca chame endpoints de pagamento nem
 * PATCH/DELETE em items. Sem dependências: usa o fetch do Node.
 * A apiKey vale 2 horas: autentique uma vez por execução e reutilize.
 * Limite da API: 360 requisições/min por IP; no 429 respeita o Retry-After.
 * ========================================================================= */
import { urlPermitida } from "./config.js";

const TIMEOUT_MS = 30000;
export const MAX_PAGINAS = 40; // 40 páginas x 500 = 20 mil registros por consulta

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

// Resposta HTTP de erro da Pluggy: {code, codeDescription, message}.
export class ErroApi extends Error {
  constructor(status, corpo) {
    super();
    this.name = "ErroApi";
    this.status = status;
    this.codigo = "";
    this.mensagem = "";
    try {
      const dados = JSON.parse(corpo);
      if (dados && typeof dados === "object" && !Array.isArray(dados)) {
        this.codigo = String(dados.codeDescription || "");
        this.mensagem = String(dados.message || "");
      }
    } catch {}
    this.message = this.resumo();
  }

  resumo() {
    const partes = [`HTTP ${this.status}`];
    if (this.codigo) partes.push(this.codigo);
    if (this.mensagem) partes.push(this.mensagem.slice(0, 200));
    return partes.join(" - ");
  }
}

// Falha de conexão, ou resposta que não é da API.
export class ErroRede extends Error {
  constructor(mensagem) {
    super(mensagem);
    this.name = "ErroRede";
  }
}

function motivoDeRede(erro) {
  if (erro && erro.name === "TimeoutError") return `sem resposta em ${TIMEOUT_MS / 1000}s`;
  const causa = erro && erro.cause;
  if (causa && (causa.code || causa.message)) return [causa.code, causa.message].filter(Boolean).join(": ");
  return String((erro && erro.message) || erro);
}

// Faz uma chamada à API e devolve o JSON. Nunca imprime o corpo enviado.
export async function chamar(baseUrl, metodo, caminho, { apiKey, corpo, tentativas = 3, aviso = console.log } = {}) {
  const url = baseUrl + caminho;
  const dados = corpo !== undefined ? JSON.stringify(corpo) : undefined;
  const cabecalhos = { Accept: "application/json", "User-Agent": "dashboard-financeiro/1.0" };
  if (dados !== undefined) cabecalhos["Content-Type"] = "application/json";
  if (apiKey) cabecalhos["X-API-KEY"] = apiKey;

  for (let tentativa = 1; tentativa <= tentativas; tentativa++) {
    const ultima = tentativa === tentativas;
    let resp, texto;
    try {
      // redirect manual: as credenciais nunca seguem um redirecionamento para outro lugar
      resp = await fetch(url, { method: metodo, headers: cabecalhos, body: dados, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
      texto = await resp.text();
    } catch (erro) {
      if (!ultima) { await dormir(2000 * tentativa); continue; }
      throw new ErroRede(motivoDeRede(erro));
    }

    if (resp.status >= 300 && resp.status < 400) {
      throw new ErroRede(`a API respondeu com redirecionamento (HTTP ${resp.status}); por seguranca nao foi seguido`);
    }
    if (!resp.ok) {
      if (resp.status === 429 && !ultima) {
        const n = Number(resp.headers.get("retry-after") || 60);
        const espera = Math.max(1, Math.min(Number.isInteger(n) ? n : 60, 90));
        aviso(`    [aviso] limite de requisicoes atingido; aguardando ${espera}s`);
        await dormir(espera * 1000);
        continue;
      }
      if (resp.status >= 500 && !ultima) { await dormir(2000 * tentativa); continue; }
      throw new ErroApi(resp.status, texto);
    }

    if (!texto.trim()) return {};
    try {
      return JSON.parse(texto);
    } catch {
      throw new ErroRede("a resposta nao veio em JSON (proxy ou bloqueio no caminho?)");
    }
  }
  throw new ErroRede("sem resposta");
}

// POST /auth -> apiKey (ou null se a resposta vier sem ela).
export async function autenticar(baseUrl, clientId, clientSecret) {
  if (!urlPermitida(baseUrl)) throw new ErroRede("endereco da API nao permitido para enviar credenciais");
  const resp = await chamar(baseUrl, "POST", "/auth", { corpo: { clientId, clientSecret } });
  return (resp && typeof resp === "object" && resp.apiKey) || null;
}

// Lista paginada por número de página ({total, totalPages, page, results}).
// Devolve { itens, total }. A primeira chamada vai sem `page`.
export async function listar(baseUrl, caminho, params, apiKey) {
  const montar = (extra = {}) => {
    const q = new URLSearchParams({ ...params, ...extra }).toString();
    return q ? `${caminho}?${q}` : caminho;
  };
  const resp = await chamar(baseUrl, "GET", montar(), { apiKey });
  if (Array.isArray(resp)) return { itens: resp, total: resp.length };

  const itens = [...(resp.results || [])];
  const paginas = resp.totalPages || 1;
  for (let pagina = 2; Number.isInteger(paginas) && pagina <= paginas && pagina <= MAX_PAGINAS; pagina++) {
    const r = await chamar(baseUrl, "GET", montar({ page: pagina }), { apiKey });
    const lote = (r && r.results) || [];
    if (!lote.length) break;
    itens.push(...lote);
  }
  return { itens, total: Number.isInteger(resp.total) ? resp.total : itens.length };
}

// GET /v2/transactions de uma conta, seguindo o cursor `next` exatamente como
// vem ("?accountId=...&after=...") até ser null. Sempre 500 por página.
// Chama aoReceber(transacao) para cada uma e devolve { paginas, cortado }.
export async function percorrerTransacoes(baseUrl, accountId, apiKey, aoReceber, { maxPaginas = MAX_PAGINAS, filtros = {} } = {}) {
  let caminho = "/v2/transactions?" + new URLSearchParams({ accountId, ...filtros }).toString();
  let paginas = 0;
  while (caminho) {
    if (paginas >= maxPaginas) return { paginas, cortado: true };
    const resp = await chamar(baseUrl, "GET", caminho, { apiKey });
    paginas++;
    for (const t of resp.results || []) aoReceber(t);
    const proximo = resp.next;
    caminho = typeof proximo === "string" && proximo.startsWith("?") ? "/v2/transactions" + proximo : null;
  }
  return { paginas, cortado: false };
}
