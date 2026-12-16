// Aviso de atraso da Pluggy (import-pluggy.js): quando o sino e a tela Conexões avisam que a
// Pluggy passou de 30 h sem atualizar um banco. Dados sintéticos. Rodar: node server/test/rodar.mjs
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

let falhas = 0;
const confere = (n, c, d = "") => { console.log(`${c ? "PASSOU" : "FALHOU"}  ${n}${!c && d ? "  -> " + d : ""}`); if (!c) falhas++; };

const JS = fileURLToPath(new URL("../../assets/js/", import.meta.url));
global.window = global;
global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
global.document = { addEventListener() {}, visibilityState: "hidden" };
const intervalo = global.setInterval;
global.setInterval = () => 0; // o módulo agenda a busca a cada 30 min
vm.runInThisContext(fs.readFileSync(path.join(JS, "data.js"), "utf8"), { filename: "data.js" });
const App = global.App;
App.UI = { el() {} };
App.C = {};
vm.runInThisContext(fs.readFileSync(path.join(JS, "import-pluggy.js"), "utf8"), { filename: "import-pluggy.js" });
global.setInterval = intervalo;
const P = App.Pluggy;

const H = 36e5;
const agora = Date.now();
const iso = (msAtras) => new Date(agora - msAtras).toISOString();
const item = (banco, horasAtras, extra) => Object.assign({ banco, status: "UPDATED", executionStatus: "SUCCESS", lastUpdatedAt: iso(horasAtras * H) }, extra);

const buscaAgora = { fim: iso(0.1 * H), ok: true };
let a = P._atrasoDe(item("Nubank", 60), buscaAgora, agora);
confere("60 h sem atualizar e o servidor acabou de buscar -> atrasado", a && a.banco === "Nubank" && Math.round(a.horas) === 60, JSON.stringify(a));
confere("10 h sem atualizar -> em dia", P._atrasoDe(item("Nubank", 10), buscaAgora, agora) === null);
confere("29 h -> em dia (a Pluggy atualiza 1x por dia)", P._atrasoDe(item("Nubank", 29), buscaAgora, agora) === null);
const servidorDesligado = { fim: iso(55 * H), ok: true }; // última busca 5 h depois do dado
confere("servidor ficou desligado (última busca logo depois do dado) -> não acusa a Pluggy", P._atrasoDe(item("Nubank", 60), servidorDesligado, agora) === null);
confere("sem nenhuma busca registrada -> não acusa", P._atrasoDe(item("Nubank", 60), null, agora) === null);

let sinos = 0;
App.atualizarSino = () => sinos++;
const st = (itens, ultima = buscaAgora) => ({ disponivel: true, itens, ultima });
const atrasados = [item("Nubank", 60), item("Itaú", 61), item("Bradesco", 5)];
P._atualizarSituacao(st(atrasados));
let al = P.alertas();
confere("sino: um aviso de atraso com os bancos atrasados", al.length === 1 && al[0].level === "warn" && al[0].title === "Open Finance atrasado: Nubank e Itaú", JSON.stringify(al));
confere("aviso diz há quanto tempo e o que fazer", /\(2 dias\)/.test(al[0].text) && /meu\.pluggy\.ai/.test(al[0].text) && /Buscar agora/.test(al[0].text), al[0].text);
confere("o sino é redesenhado quando a situação muda", sinos === 1, sinos);
P._atualizarSituacao(st(atrasados.map((i) => Object.assign({}, i)), { fim: iso(0), ok: true }));
confere("mesma situação (só a busca e o relógio andaram) -> não redesenha de novo", sinos === 1, sinos);
P._atualizarSituacao(st([item("Nubank", 60), item("Itaú", 61), item("Bradesco", 5, { status: "OUTDATED", executionStatus: "ERROR" })]));
al = P.alertas();
confere("conexão com erro -> aviso vermelho separado", al.length === 2 && al[1].level === "danger" && /Bradesco/.test(al[1].title), JSON.stringify(al));
P._atualizarSituacao(st([item("Nubank", 1), item("Itaú", 1), item("Bradesco", 1)]));
confere("Pluggy voltou -> some o aviso e o sino é redesenhado", P.alertas().length === 0 && sinos === 3, sinos);
P._atualizarSituacao({ disponivel: false });
confere("sem cópia da Pluggy -> nada muda", P.alertas().length === 0 && sinos === 3);

// verificarAtraso: busca o status no servidor
App.store.online = true;
App.store.getApiBase = () => "http://teste";
let pedido = null;
global.fetch = async (url) => { pedido = url; return new Response(JSON.stringify(st([item("Nubank", 70)])), { status: 200 }); };
await P.verificarAtraso();
confere("verificarAtraso pergunta /api/pluggy/status e liga o aviso", pedido === "http://teste/api/pluggy/status" && P.alertas().length === 1 && /Nubank/.test(P.alertas()[0].title), pedido);
global.fetch = async () => { throw new Error("sem servidor"); };
await P.verificarAtraso();
confere("sem servidor -> mantém o último aviso", P.alertas().length === 1);

console.log(falhas ? `\n${falhas} falha(s)` : "\nok");
process.exitCode = falhas ? 1 : 0;
