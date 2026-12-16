// Roda todos os testes do servidor (dados sintéticos, pastas temporárias; nada
// toca dashboard-financeiro-dados nem chama a Pluggy de verdade).
// Uso: node server\test\rodar.mjs
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const pasta = path.dirname(fileURLToPath(import.meta.url));
const arquivos = fs.readdirSync(pasta).filter((f) => f.endsWith(".test.mjs")).sort();
let falhou = 0;
for (const f of arquivos) {
  const r = spawnSync(process.execPath, [path.join(pasta, f)], { encoding: "utf8", env: { ...process.env, PLUGGY_AUTO: "0" } });
  const saida = (r.stdout || "") + (r.stderr || "");
  const passou = (saida.match(/^PASSOU/gm) || []).length;
  const falhas = saida.match(/^FALHOU.*$/gm) || [];
  console.log(`${r.status === 0 ? "ok  " : "ERRO"} ${f}: ${passou} passaram${falhas.length ? `, ${falhas.length} falharam` : ""}`);
  if (r.status !== 0) {
    falhou++;
    for (const l of falhas.length ? falhas : saida.trim().split("\n").slice(-15)) console.log("     " + l);
  }
}
console.log(falhou ? `\n${falhou} arquivo(s) com falha` : "\nTodos os testes passaram.");
process.exitCode = falhou ? 1 : 0;
