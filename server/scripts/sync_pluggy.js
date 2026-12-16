/* =========================================================================
 * sync_pluggy.js — Copia os dados da Pluggy para dashboard-financeiro-dados\pluggy.db
 *
 * Roda uma vez por dia (Agendador de Tarefas) ou quando você quiser. A Pluggy
 * só atualiza os dados a cada 24h, então rodar várias vezes no dia não traz
 * nada novo: o script percebe e pula ("sem novidade").
 *
 * Uso:
 *   node server\scripts\sync_pluggy.js
 *   node server\scripts\sync_pluggy.js --forcar   (copia de novo mesmo sem novidade)
 *
 * Mostra só contagens e avisos, nunca valores. Saída: 0 = ok, 1 = erro de
 * API/rede ou banco com problema, 2 = configuração incompleta (.env).
 * ========================================================================= */
import { parseArgs } from "node:util";
import { URL_OFICIAL, DADOS_DIR, urlPermitida, lerCredenciais } from "../src/pluggy/config.js";
import { ErroApi, ErroRede } from "../src/pluggy/client.js";
import { abrir, PLUGGY_DB } from "../src/pluggy/store.js";
import { sincronizar } from "../src/pluggy/sync.js";

const log = (s = "") => console.log(s);

async function main() {
  let args;
  try {
    ({ values: args } = parseArgs({
      options: {
        forcar: { type: "boolean", default: false },
        "base-url": { type: "string", default: URL_OFICIAL },
      },
    }));
  } catch (erro) {
    log(`[erro] ${erro.message}`);
    return 2;
  }
  const baseUrl = args["base-url"].replace(/\/+$/, "");
  if (!urlPermitida(baseUrl)) {
    log("[erro] --base-url so aceita a URL oficial ou um servidor em localhost.");
    return 2;
  }
  const { achouEnv, clientId, clientSecret, itemIds } = lerCredenciais();
  if (!clientId || !clientSecret || !itemIds.length) {
    log(achouEnv ? "[erro] o .env esta incompleto (Client ID, Client Secret e PLUGGY_ITEM_IDS)." : `[erro] nao encontrei o .env em ${DADOS_DIR}`);
    return 2;
  }

  const inicio = Date.now();
  const db = abrir();
  let resumo;
  try {
    resumo = await sincronizar(db, { baseUrl, clientId, clientSecret, itemIds, forcar: args.forcar });
  } catch (erro) {
    if (erro instanceof ErroApi) log(`[erro] a Pluggy recusou: ${erro.resumo()}`);
    else if (erro instanceof ErroRede) log(`[erro] nao consegui falar com a Pluggy: ${erro.message}`);
    else throw erro;
    return 1;
  } finally {
    db.close();
  }

  log(`Copia local: ${PLUGGY_DB}`);
  for (const r of resumo.itens) {
    log(`- ${r.banco || "?"} (id termina em ${r.item}): ${r.situacao}`);
    if (r.contagens) {
      const n = r.contagens;
      log(`    lancamentos: ${n.novas} novos, ${n.alteradas} alterados, ${n.reativadas} reativados, ${n.removidas} marcados como removidos`);
      log(`    contas: ${n.contas} | faturas: ${n.faturas} | investimentos: ${n.investimentos}${n.investimentosRemovidos ? ` (${n.investimentosRemovidos} sairam)` : ""}`);
    }
    for (const a of r.avisos) log(`    [aviso] ${a}`);
  }
  log(`${resumo.ok ? "[ok]" : "[erro]"} terminou em ${((Date.now() - inicio) / 1000).toFixed(1)}s`);
  return resumo.ok ? 0 : 1;
}

main().then(
  (codigo) => { process.exitCode = codigo; },
  (erro) => {
    log(`[erro] inesperado: ${(erro && erro.message) || erro}`);
    process.exitCode = 1;
  }
);
