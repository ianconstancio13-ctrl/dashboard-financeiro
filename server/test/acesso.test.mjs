// Regras de acesso da API (Host/Origin/CSRF) contra o servidor, com base sintética.
// Rodar: node server/test/rodar.mjs
import { spawn } from "node:child_process";
import http from "node:http";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SERVER = fileURLToPath(new URL("../src/server.js", import.meta.url));
const T = fs.mkdtempSync(path.join(os.tmpdir(), "fin-acesso-"));
const PORTA = 59994;
let falhas = 0;
const confere = (n, c, d = "") => { console.log(`${c ? "PASSOU" : "FALHOU"}  ${n}${!c && d ? "  -> " + d : ""}`); if (!c) falhas++; };

function req(metodo, caminho, { host = `127.0.0.1:${PORTA}`, origin, corpo, headers = {} } = {}) {
  return new Promise((ok, erro) => {
    const h = { Host: host, ...headers };
    if (origin !== undefined) h.Origin = origin;
    if (corpo !== undefined) h["Content-Type"] = headers["Content-Type"] || "application/json";
    const r = http.request({ host: "127.0.0.1", port: PORTA, method: metodo, path: caminho, headers: h }, (res) => {
      let s = ""; res.on("data", (d) => (s += d)); res.on("end", () => ok({ status: res.statusCode, headers: res.headers, body: s }));
    });
    r.on("error", erro);
    if (corpo !== undefined) r.write(typeof corpo === "string" ? corpo : JSON.stringify(corpo));
    r.end();
  });
}

// pasta de dados temporária: sem .env, a Pluggy fica desligada (e PLUGGY_AUTO=0 por garantia)
const srv = spawn(process.execPath, [SERVER], { env: { ...process.env, FINANCEIRO_DADOS: T, DB_PATH: path.join(T, "sintetica.db"), PORT: String(PORTA), PLUGGY_AUTO: "0", FINANCEIRO_ORIGENS: "https://meu-app.vercel.app/" } });
let errSrv = ""; srv.stderr.on("data", (d) => (errSrv += d));
for (let i = 0; i < 40; i++) { try { if ((await req("GET", "/api/health")).status === 200) break; } catch {} await new Promise((r) => setTimeout(r, 250)); }

const self = `http://127.0.0.1:${PORTA}`;
let r = await req("GET", "/api/health");
confere("health sem Origin -> 200", r.status === 200, r.status);
r = await req("PUT", "/api/state", { origin: self, corpo: { state: { sintetico: 1 } } });
confere("PUT da propria pagina -> 200", r.status === 200, r.body);
r = await req("GET", "/api/state", { origin: self });
confere("GET da propria pagina -> 200 + CORS da propria origem", r.status === 200 && r.headers["access-control-allow-origin"] === self && JSON.parse(r.body).state.sintetico === 1, JSON.stringify(r.headers));
r = await req("GET", "/api/state", { origin: "http://localhost:4321", host: `localhost:${PORTA}` });
confere("serve.ps1 (localhost:4321) -> 200", r.status === 200 && r.headers["access-control-allow-origin"] === "http://localhost:4321", r.status);
r = await req("OPTIONS", "/api/state", { origin: "http://localhost:4321", host: `localhost:${PORTA}`, headers: { "Access-Control-Request-Method": "PUT", "Access-Control-Request-Headers": "content-type,x-user-id" } });
confere("preflight do serve.ps1 -> 204 com metodos", r.status === 204 && /PUT/.test(r.headers["access-control-allow-methods"] || ""), JSON.stringify(r.headers));
r = await req("GET", "/api/state", { origin: "https://meu-app.vercel.app" });
confere("origem extra (FINANCEIRO_ORIGENS) -> 200", r.status === 200, r.status);
const cel = `192.168.0.10:${PORTA}`;
r = await req("GET", "/api/state", { host: cel });
confere("celular na rede (GET sem Origin) -> 200", r.status === 200, r.status);
r = await req("PUT", "/api/state", { host: cel, origin: `http://${cel}`, corpo: { state: { sintetico: 2 } } });
confere("celular na rede (PUT da propria pagina) -> 200", r.status === 200, r.body);
r = await req("GET", "/api/health", { host: `${os.hostname()}:${PORTA}` });
confere("nome do PC no Host -> 200", r.status === 200, r.status);
r = await req("GET", "/api/pluggy/status", { host: cel });
confere("status da Pluggy pelo celular -> 200 (sem copia: disponivel=false)", r.status === 200 && JSON.parse(r.body).disponivel === false, r.body);
// (o 403 para quem não é loopback não dá para simular daqui: o teste conecta por 127.0.0.1)
r = await req("POST", "/api/pluggy/sincronizar", { origin: self });
confere("buscar na Pluggy sem .env -> aviso, sem chamar a API", r.status === 200 && JSON.parse(r.body).ok === false && /\.env/.test(JSON.parse(r.body).erro), r.body);

r = await req("GET", "/api/state", { origin: "https://site-malicioso.com" });
confere("outro site lendo o estado -> 403 sem CORS", r.status === 403 && !r.headers["access-control-allow-origin"], r.status);
r = await req("PUT", "/api/state", { origin: "https://site-malicioso.com", corpo: { state: { hack: true } } });
confere("outro site gravando o estado -> 403", r.status === 403, r.status);
r = await req("DELETE", "/api/state", { origin: "https://site-malicioso.com" });
confere("outro site apagando o estado -> 403", r.status === 403, r.status);
r = await req("POST", "/api/pluggy/sincronizar", { origin: "https://site-malicioso.com", corpo: "x", headers: { "Content-Type": "text/plain" } });
confere("outro site disparando a Pluggy (CSRF) -> 403", r.status === 403, r.status);
r = await req("GET", "/api/state", { origin: "null" });
confere("Origin null (file:// / iframe) -> 403", r.status === 403, r.status);
r = await req("GET", "/api/state", { origin: "http://localhost:8080", host: `localhost:${PORTA}` });
confere("localhost em porta qualquer -> 403", r.status === 403, r.status);
r = await req("GET", "/api/state", { host: `ataque.com:${PORTA}` });
confere("DNS rebinding (Host de fora, sem Origin) -> 403", r.status === 403, r.status);
r = await req("GET", "/api/state", { host: `ataque.com:${PORTA}`, origin: `http://ataque.com:${PORTA}` });
confere("DNS rebinding (mesma origem falsa) -> 403", r.status === 403, r.status);
r = await req("GET", "/api/state", { host: `8.8.8.8:${PORTA}` });
confere("IP publico no Host -> 403", r.status === 403, r.status);
r = await req("GET", "/api/state", { origin: self });
confere("estado nao foi alterado pelos ataques", JSON.parse(r.body).state.sintetico === 2 && !JSON.parse(r.body).state.hack, r.body);
// dois aparelhos: quem salva em cima de uma versão velha recebe 409 e nada é gravado
const atual = JSON.parse((await req("GET", "/api/state", { origin: self })).body).updatedAt;
r = await req("PUT", "/api/state", { origin: self, corpo: { state: { sintetico: 3 }, baseUpdatedAt: atual } });
confere("PUT com a versao atual -> 200 e versao nova", r.status === 200 && JSON.parse(r.body).updatedAt !== atual, r.body);
r = await req("PUT", "/api/state", { origin: self, corpo: { state: { sintetico: 99 }, baseUpdatedAt: atual } });
confere("PUT com versao velha (outro aparelho salvou depois) -> 409", r.status === 409, r.status + " " + r.body);
r = await req("GET", "/api/state", { origin: self });
confere("versao velha nao sobrescreveu", JSON.parse(r.body).state.sintetico === 3, r.body);
r = await req("PUT", "/api/state", { origin: self, corpo: { state: { sintetico: 4 } } });
confere("PUT sem versao (scripts antigos) continua gravando", r.status === 200, r.status);
r = await req("POST", "/api/porto/fatura-pdf", { origin: self, corpo: "isto nao e um pdf", headers: { "Content-Type": "application/pdf" } });
confere("fatura Porto: arquivo que nao e PDF -> 400 com explicacao", r.status === 400 && /não é um PDF/.test(JSON.parse(r.body).error), r.status + " " + r.body);
r = await req("POST", "/api/porto/fatura-pdf", { origin: "https://site-malicioso.com", corpo: "%PDF-1.4", headers: { "Content-Type": "application/pdf" } });
confere("fatura Porto: outro site -> 403", r.status === 403, r.status);
r = await req("POST", "/api/porto/print", { origin: self, corpo: "nao sou imagem", headers: { "Content-Type": "image/png" } });
confere("print Porto: arquivo que nao e imagem -> 400 com explicacao", r.status === 400 && /não é uma imagem/.test(JSON.parse(r.body).error), r.status + " " + r.body);
r = await req("POST", "/api/porto/print", { host: cel, origin: "https://site-malicioso.com", corpo: "x", headers: { "Content-Type": "image/png" } });
confere("print Porto: outro site -> 403", r.status === 403, r.status);
r = await req("GET", "/", { host: `localhost:${PORTA}` });
confere("app (pagina) continua abrindo", r.status === 200 && /<html/i.test(r.body), r.status);

srv.kill();
await new Promise((r) => setTimeout(r, 300));
confere("servidor sem erros no stderr", !errSrv.trim(), errSrv);
fs.rmSync(T, { recursive: true, force: true });
console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTODOS OS TESTES PASSARAM");
process.exitCode = falhas ? 1 : 0;
