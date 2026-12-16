// Alterações com o servidor fora do ar: o que ele muda fica guardado no aparelho e é enviado quando o servidor
// volta; se os dados mudaram em outro aparelho nesse meio-tempo, nada some: fica a versão do servidor e a daqui é
// guardada para ele escolher. Antes, a versão do servidor apagava as alterações sem avisar. Servidor e navegador
// falsos, dados sintéticos. Rodar: node server/test/rodar.mjs
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

let falhas = 0;
const confere = (n, c, d = "") => { console.log(`${c ? "PASSOU" : "FALHOU"}  ${n}${!c && d ? "  -> " + d : ""}`); if (!c) falhas++; };

const JS = fileURLToPath(new URL("../../assets/js/", import.meta.url));
const dataJs = fs.readFileSync(path.join(JS, "data.js"), "utf8");
const mem = new Map(); // o localStorage do navegador: sobrevive a "fechar e abrir o app"
global.window = global;
global.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); }, removeItem: (k) => { mem.delete(k); } };
global.document = { addEventListener() {} };

// servidor falso: guarda o estado, dá uma versão a cada gravação e recusa (409) quem parte de versão antiga
const srv = { state: null, updatedAt: null, fora: false, recusa: 0, n: 0 };
global.fetch = async (url, op = {}) => {
  if (srv.fora) throw new Error("servidor fora do ar");
  if ((op.method || "GET") === "GET") return { ok: true, status: 200, json: async () => ({ state: srv.state ? JSON.parse(JSON.stringify(srv.state)) : null, updatedAt: srv.updatedAt }) };
  if (srv.recusa) return { ok: false, status: srv.recusa, json: async () => ({}) };
  const corpo = JSON.parse(op.body);
  if (srv.state && "baseUpdatedAt" in corpo && corpo.baseUpdatedAt !== srv.updatedAt) return { ok: false, status: 409, json: async () => ({ updatedAt: srv.updatedAt }) };
  srv.state = corpo.state;
  srv.updatedAt = "v" + ++srv.n;
  return { ok: true, status: 200, json: async () => ({ ok: true, updatedAt: srv.updatedAt }) };
};
// outro aparelho grava no servidor
const outroAparelho = (nome) => { srv.state = JSON.parse(JSON.stringify(srv.state)); srv.state.profile.name = nome; srv.updatedAt = "v" + ++srv.n; };
// fechar e abrir o app: módulo novo, mesmo navegador
let avisos = 0;
const abrir = async () => { vm.runInThisContext(dataJs, { filename: "data.js" }); const s = global.App.store; s.aoMudarSync = () => { avisos++; }; await s.load(); return s; };
// alterar e esperar o envio (sem os 400 ms do agendamento)
const alterar = async (s, nome) => { s.state.profile.name = nome; s.save(); clearTimeout(s._pushTimer); s._pushTimer = null; await s._pushNow(); };
const noServidor = () => srv.state && srv.state.profile.name;

/* ---------- tudo no ar ---------- */
let s = await abrir();
confere("primeira abertura: o servidor recebe o estado e nada fica pendente", s.online && srv.state && !s.pendente() && s.updatedAt === srv.updatedAt);
await alterar(s, "Alteração 1");
confere("alteração com o servidor no ar: enviada, nada pendente", noServidor() === "Alteração 1" && !s.pendente() && !s.naoEnviado());

/* ---------- servidor fora do ar: guarda e envia quando volta ---------- */
srv.fora = true;
const versaoAntes = srv.updatedAt;
await alterar(s, "Alteração offline");
confere("servidor fora do ar: a alteração fica pendente neste aparelho", !s.online && s.pendente() && s.pendente().base === versaoAntes && noServidor() === "Alteração 1");
s = await abrir(); // fecha e abre o app ainda sem servidor
confere("reabrir sem servidor: mostra a cópia do aparelho, com a alteração", !s.online && s.state.profile.name === "Alteração offline" && s.pendente() && s.updatedAt === versaoAntes);
srv.fora = false;
const voltou = await s.reconectar();
confere("o servidor volta sem ter mudado: a alteração é enviada sozinha", voltou && s.online && noServidor() === "Alteração offline" && !s.pendente() && !s.naoEnviado());

srv.fora = true;
await alterar(s, "Outra offline");
srv.fora = false;
s = await abrir(); // o servidor já voltou quando o app abre
confere("reabrir com o servidor de volta: a alteração local vence e é enviada", s.state.profile.name === "Outra offline" && noServidor() === "Outra offline" && !s.pendente());

/* ---------- mudou aqui (offline) e em outro aparelho: nada some ---------- */
srv.fora = true;
await alterar(s, "Minha, offline");
srv.fora = false;
outroAparelho("Do outro aparelho");
s = await abrir();
confere("mudou aqui e lá: fica a versão do servidor", s.state.profile.name === "Do outro aparelho" && noServidor() === "Do outro aparelho");
confere("e a alteração daqui fica guardada, não some", s.naoEnviado() && !s.pendente());
await s.usarNaoEnviado();
confere("usar as minhas: a alteração guardada vai para o servidor", s.state.profile.name === "Minha, offline" && noServidor() === "Minha, offline" && !s.naoEnviado() && !s.pendente());

/* ---------- conflito com o app aberto (409) ---------- */
outroAparelho("Mudou em outro aparelho");
await alterar(s, "Minha, com o app aberto");
confere("o outro aparelho salvou antes: carrega a versão dele e guarda a minha", s.state.profile.name === "Mudou em outro aparelho" && noServidor() === "Mudou em outro aparelho" && s.naoEnviado() && !s.pendente());
s.descartarNaoEnviado();
confere("descartar: some o que estava guardado e o servidor não muda", !s.naoEnviado() && noServidor() === "Mudou em outro aparelho");

/* ---------- não troca o que está pendente; servidor que recusa ---------- */
srv.fora = true;
await alterar(s, "Pendente");
srv.fora = false;
s.online = true; // o app acha que está no ar, mas a alteração ainda não foi
const trocou = await s.atualizarDoServidor();
confere("atualizar do servidor não passa por cima de alteração pendente", trocou === false && s.state.profile.name === "Pendente");
await s.reconectar();
srv.recusa = 500;
await alterar(s, "Recusada");
confere("servidor recusa o envio: fica pendente e o erro aparece", s.pendente() && s.erroEnvio === 500 && noServidor() === "Pendente");
srv.recusa = 0;
await s.reconectar();
confere("quando aceita de novo: enviada", noServidor() === "Recusada" && !s.pendente() && !s.erroEnvio);
confere("o app é avisado para redesenhar o aviso", avisos > 5);

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
