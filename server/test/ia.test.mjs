// Assistente com IA local: o que o servidor repassa ao Ollama (formato e limites), as rotas
// contra um Ollama falso, e as ferramentas do navegador (ia-local.js) com dados sintéticos.
// Nada aqui chama o Ollama de verdade. Rodar: node server/test/rodar.mjs
import http from "node:http";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

let falhas = 0;
const confere = (n, c, d = "") => { console.log(`${c ? "PASSOU" : "FALHOU"}  ${n}${!c && d ? "  -> " + d : ""}`); if (!c) falhas++; };

/* ---------------- Servidor: o que vai para o Ollama ---------------- */
process.env.OLLAMA_URL = "http://exemplo.com:11434";
const ia = await import("../src/ia/ollama.js?externo");
confere("OLLAMA_URL de outro computador é ignorado (fica no 127.0.0.1)", ia.OLLAMA_URL === "http://127.0.0.1:11434", ia.OLLAMA_URL);

const p = ia.montarPedido({
  messages: [
    { role: "system", content: "regras" },
    { role: "user", content: "oi", segredo: "não vai" },
    { role: "assistant", content: "", tool_calls: [{ id: "x", function: { index: 0, name: "dividas", arguments: { a: 1 } } }] },
    { role: "tool", tool_name: "dividas", content: "{}" },
  ],
  tools: [{ type: "function", function: { name: "dividas" } }, { type: "outra" }, null],
});
confere("pedido: modelo, sem 'pensar', em pedaços, contexto 8192", p.model === ia.MODELO && p.think === false && p.stream === true && p.options.num_ctx === 8192);
confere("pedido: campos extras das mensagens não passam", !("segredo" in p.messages[1]) && p.messages[1].content === "oi");
confere("pedido: chamada de ferramenta só com nome e argumentos", JSON.stringify(p.messages[2].tool_calls) === JSON.stringify([{ function: { name: "dividas", arguments: { a: 1 } } }]));
confere("pedido: resposta de ferramenta mantém tool_name", p.messages[3].tool_name === "dividas");
confere("pedido: só ferramentas válidas", p.tools.length === 1 && p.tools[0].function.name === "dividas");
let erro = null;
try { ia.montarPedido({ messages: [{ role: "admin", content: "x" }] }); } catch (e) { erro = e.message; }
confere("pedido: papel desconhecido é recusado", erro === "mensagem inválida", erro);
erro = null;
try { ia.montarPedido({ messages: [] }); } catch (e) { erro = e.message; }
confere("pedido: conversa vazia é recusada", erro === "conversa vazia", erro);
const longa = ia.montarPedido({ messages: Array.from({ length: 60 }, () => ({ role: "user", content: "x".repeat(30000) })) });
confere("pedido: no máximo 40 mensagens de até 24 mil caracteres", longa.messages.length === 40 && longa.messages[0].content.length === 24000);
const aq = ia.montarPedido({ aquecer: true, messages: [{ role: "user", content: "não vai" }] });
confere("aquecer: só carrega o modelo (conversa vazia, sem pedaços)", aq.messages.length === 0 && aq.stream === false && aq.keep_alive === "15m");
confere("erro 404 do Ollama vira instrução de instalar o modelo", /ollama pull/.test(ia.erroAmigavel(404, '{"error":"model not found"}')));
confere("erro de memória vira aviso para fechar programas", /memória/.test(ia.erroAmigavel(500, '{"error":"model requires more system memory"}')));

/* ---------------- Rotas, com um Ollama falso ---------------- */
const P_OLLAMA = 59972, P_APP = 59971;
const recebidos = [];
const falso = http.createServer((req, res) => {
  let s = "";
  req.on("data", (d) => (s += d));
  req.on("end", () => {
    if (req.url === "/api/version") return res.end(JSON.stringify({ version: "0.0.0-teste" }));
    if (req.url === "/api/tags") return res.end(JSON.stringify({ models: [{ name: "qwen3.5:4b" }] }));
    if (req.url === "/api/ps") return res.end(JSON.stringify({ models: [] }));
    if (req.url === "/api/chat") {
      const corpo = JSON.parse(s);
      recebidos.push(corpo);
      if (!corpo.stream) return res.end(JSON.stringify({ done: true }));
      res.writeHead(200, { "Content-Type": "application/x-ndjson" });
      res.write(JSON.stringify({ message: { role: "assistant", content: "Olá" }, done: false }) + "\n");
      setTimeout(() => res.end(JSON.stringify({ message: { role: "assistant", content: ", tudo certo." }, done: true }) + "\n"), 30);
      return;
    }
    res.writeHead(404).end();
  });
});
await new Promise((ok) => falso.listen(P_OLLAMA, "127.0.0.1", ok));

const T = fs.mkdtempSync(path.join(os.tmpdir(), "fin-ia-"));
const srv = spawn(process.execPath, [fileURLToPath(new URL("../src/server.js", import.meta.url))], {
  env: { ...process.env, FINANCEIRO_DADOS: T, DB_PATH: path.join(T, "sintetica.db"), PORT: String(P_APP), PLUGGY_AUTO: "0", OLLAMA_URL: `http://127.0.0.1:${P_OLLAMA}`, OLLAMA_MODELO: "qwen3.5:4b" },
});
function req(metodo, caminho, { corpo, origin } = {}) {
  return new Promise((ok, falha) => {
    const h = { Host: `127.0.0.1:${P_APP}` };
    if (origin) h.Origin = origin;
    if (corpo !== undefined) h["Content-Type"] = "application/json";
    const r = http.request({ host: "127.0.0.1", port: P_APP, method: metodo, path: caminho, headers: h }, (res) => {
      let s = ""; res.on("data", (d) => (s += d)); res.on("end", () => ok({ status: res.statusCode, headers: res.headers, body: s }));
    });
    r.on("error", falha);
    if (corpo !== undefined) r.write(JSON.stringify(corpo));
    r.end();
  });
}
try {
  for (let i = 0; i < 40; i++) { try { if ((await req("GET", "/api/health")).status === 200) break; } catch {} await new Promise((r) => setTimeout(r, 250)); }
  let r = await req("GET", "/api/ia/status");
  let j = JSON.parse(r.body);
  confere("status: Ollama rodando e modelo instalado", r.status === 200 && j.ok && j.instalado && j.carregado === false && j.versao === "0.0.0-teste", r.body);
  r = await req("POST", "/api/ia/chat", { corpo: { messages: [{ role: "system", content: "regras" }, { role: "user", content: "oi", extra: 1 }], tools: [] } });
  const linhas = r.body.trim().split("\n").map((l) => JSON.parse(l));
  confere("chat: resposta em pedaços (NDJSON) repassada inteira", r.status === 200 && /ndjson/.test(r.headers["content-type"]) && linhas.map((l) => l.message.content).join("") === "Olá, tudo certo.", r.body);
  const ult = recebidos[recebidos.length - 1];
  confere("chat: o Ollama recebeu o pedido limpo", ult.model === "qwen3.5:4b" && ult.think === false && ult.messages.length === 2 && !("extra" in ult.messages[1]), JSON.stringify(ult));
  r = await req("POST", "/api/ia/chat", { corpo: { aquecer: true } });
  confere("aquecer: carrega o modelo sem conversa", r.status === 200 && recebidos[recebidos.length - 1].messages.length === 0 && recebidos[recebidos.length - 1].stream === false, r.body);
  r = await req("POST", "/api/ia/chat", { corpo: { messages: [{ role: "root", content: "x" }] } });
  confere("chat: mensagem inválida -> 400", r.status === 400, r.status + " " + r.body);
  r = await req("POST", "/api/ia/chat", { corpo: { messages: [{ role: "user", content: "x" }] }, origin: "https://site-qualquer.com" });
  confere("chat: outro site -> 403", r.status === 403, r.status);
} finally {
  srv.kill();
  falso.close();
}

process.env.OLLAMA_URL = "http://127.0.0.1:59979"; // ninguém escutando
const iaFora = await import("../src/ia/ollama.js?desligado");
const st = await iaFora.status();
confere("status: Ollama fechado -> aviso para abrir", st.ok === false && /Abra o Ollama/.test(st.erro), JSON.stringify(st));

/* ---------------- Navegador: ferramentas e conversa (ia-local.js) ---------------- */
const JS = fileURLToPath(new URL("../../assets/js/", import.meta.url));
global.window = global;
global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
for (const f of ["data.js", "categorias.js", "finance.js", "ia-local.js"]) vm.runInThisContext(fs.readFileSync(path.join(JS, f), "utf8"), { filename: f });
const App = global.App;
App.store._pushNow = async () => {};
App.store._schedulePush = () => {};
const s = App.store.reset();
const U = App.util;
const ym = U.currentMonth(), ant = U.addMonths(ym, -1);
s.transactions = [
  { id: "t1", date: ym + "-02", title: "IFD*LOJA FICTICIA", amount: 40, category: "Alimentação", card: "Cartão Teste" },
  { id: "t2", date: ym + "-03", title: "Mercado Ficticio", amount: 100, category: "Mercado", card: "Banco Teste Conta" },
  { id: "t3", date: ant + "-10", title: "Mercado Ficticio", amount: 50, category: "Mercado", card: "Banco Teste Conta" },
  { id: "t4", date: ym + "-05", title: "Salario Ficticio", amount: -1000, category: "Receitas", card: "Banco Teste Conta" },
  { id: "t5", date: U.addMonths(ym, -12) + "-01", title: "Compra antiga", amount: 10, category: "Outros", card: "Cartão Teste" },
];
const IA = App.IA;
const ano = ym.slice(0, 4);
const setembroRecente = (ym.slice(5) >= "09" ? ano : String(+ano - 1)) + "-09";
confere("mês: 'setembro' = setembro deste ano", IA._lerMes("setembro", null) === ano + "-09");
confere("mês: ano antes dos dados ('2024-09') vira o setembro mais recente", IA._lerMes("2024-09", null) === setembroRecente, IA._lerMes("2024-09", null));
confere("mês: '10/2026' e vazio", IA._lerMes("10/2026", null) === "2026-10" && IA._lerMes("", "padrao") === "padrao");
confere("número: 'R$ 4.000', '3 mil', '1.234,56', 2500", IA._lerNumero("R$ 4.000") === 4000 && IA._lerNumero("3 mil") === 3000 && IA._lerNumero("1.234,56") === 1234.56 && IA._lerNumero(2500) === 2500);

let x = IA.executar("buscar_lancamentos", { texto: "iFood" });
confere("busca: 'iFood' acha o 'IFD*' do banco", x.encontrados === 1 && x.total_saidas === "R$ 40,00", JSON.stringify(x));
x = IA.executar("buscar_lancamentos", JSON.stringify({ tipo: "entradas" }));
confere("busca: entradas (argumentos em texto JSON)", x.encontrados === 1 && x.total_entradas === "R$ 1.000,00", JSON.stringify(x));
x = IA.executar("gastos_por_categoria", { mes_inicio: ym });
const mercado = x.categorias && x.categorias.find((c) => c.categoria === "Mercado");
confere("gastos: total do mês e variação contra o mês anterior", x.total === "R$ 140,00" && mercado && /^\+100,0% em relação a /.test(mercado.variacao) && /não o ano anterior/.test(x.comparado_com.periodo), JSON.stringify(x));
x = IA.executar("simular_compra", { valor: "R$ 3.000", parcelas: "10x" });
confere("simulação: 'R$ 3.000' em '10x'", x.forma === "10x de R$ 300,00", JSON.stringify(x));
confere("ferramenta desconhecida devolve erro com a lista", /Ferramenta desconhecida/.test(IA.executar("apagar_tudo", {}).erro));
const quebradas = IA.ferramentas.map((t) => t.function.name).filter((n) => n !== "simular_compra" && IA.executar(n, {}).erro);
confere("todas as ferramentas rodam sem argumentos", !quebradas.length, quebradas.join(", "));
confere("ferramentas no formato do Ollama", IA.ferramentas.every((t) => t.type === "function" && t.function.parameters.type === "object"));

confere("chamada escrita como texto é aproveitada", IA._chamadaNoTexto('<tool_call>{"name":"dividas","arguments":{}}</tool_call>')[0].function.name === "dividas" && IA._chamadaNoTexto('{"name":"apagar","arguments":{}}').length === 0);
const html = IA.formatar('<img src=x onerror=alert(1)>\n**R$ 10,00**\n- item\n| a | b |\n|---|---|\n| 1 | 2 |');
confere("formatar: HTML escapado, negrito, lista e tabela", !/<img/.test(html) && /&lt;img/.test(html) && /<strong>R\$ 10,00<\/strong>/.test(html) && /<ul><li>item<\/li><\/ul>/.test(html) && /<th>a<\/th>/.test(html) && /<td>2<\/td>/.test(html) && !/---/.test(html), html);

// conversa: pedidos ao servidor com um fetch falso
const pedidos = [];
let respostas = [];
App.store.getApiBase = () => "http://teste";
global.fetch = async (url, op) => {
  pedidos.push(JSON.parse(op.body));
  const r = respostas.shift();
  if (r instanceof Error) throw r;
  return new Response(r.map((l) => JSON.stringify(l)).join("\n") + "\n", { status: 200 });
};
respostas = [
  [{ message: { role: "assistant", content: "", tool_calls: [{ id: "c1", function: { index: 0, name: "buscar_lancamentos", arguments: { texto: "ifood" } } }] }, done: true }],
  [{ message: { content: "Você gastou " } }, { message: { content: "**R$ 40,00**." }, done: true }],
];
const parciais = [];
let rr = await IA.responder("Quanto gastei com iFood?", { aoEscrever: (t) => parciais.push(t) });
confere("conversa: consulta a ferramenta e responde", rr.texto === "Você gastou **R$ 40,00**." && rr.usadas.join() === "buscar_lancamentos" && parciais.includes("Você gastou"), JSON.stringify(rr));
const tool = pedidos[1].messages.find((m) => m.role === "tool");
confere("conversa: resultado da ferramenta vai na 2ª ida", tool && tool.tool_name === "buscar_lancamentos" && /R\$ 40,00/.test(tool.content) && pedidos[1].tools.length === IA.ferramentas.length);
respostas = [[{ message: { content: "Ok." }, done: true }]];
await IA.responder("E no mês passado?");
const a = pedidos[1].messages, b = pedidos[2].messages;
confere("conversa: a pergunta seguinte continua a anterior (o Ollama reaproveita)", b.length === a.length + 2 && JSON.stringify(b.slice(0, a.length)) === JSON.stringify(a) && b[a.length].content === "Você gastou **R$ 40,00**." && b[a.length + 1].content === "E no mês passado?");
respostas = [new Error("interrompida")];
erro = null;
try { await IA.responder("Pergunta que vai falhar"); } catch (e) { erro = e.message; }
respostas = [[{ message: { content: "Ok de novo." }, done: true }]];
await IA.responder("Outra pergunta");
const c = pedidos[pedidos.length - 1].messages;
confere("conversa: pergunta que falhou não fica na conversa", erro === "interrompida" && !c.some((m) => m.content === "Pergunta que vai falhar") && c.length === b.length + 2);
IA.novaConversa();
respostas = [[{ message: { content: "Do zero." }, done: true }]];
await IA.responder("Começando de novo");
const d = pedidos[pedidos.length - 1].messages;
confere("nova conversa: só as instruções e a pergunta", d.length === 2 && d[0].role === "system" && d[1].content === "Começando de novo");

console.log(falhas ? `\n${falhas} falha(s)` : "\nok");
process.exitCode = falhas ? 1 : 0;
