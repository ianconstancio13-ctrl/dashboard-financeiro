/* =========================================================================
 * server.js — Sobe o servidor (API + app na mesma porta)
 * ========================================================================= */
import { createApp } from "./app.js";
import { DB_PATH } from "./db.js";
import { iniciarAutomatico } from "./pluggy/servico.js";

const PORT = process.env.PORT || 3200;
const app = createApp();

app.listen(PORT, () => {
  console.log("");
  console.log("  Dashboard Financeiro");
  console.log("  App + API:  http://localhost:" + PORT + "/");
  console.log("  Banco:      " + DB_PATH);
  console.log("  (Ctrl+C para parar)");
  console.log("");
  // Open Finance: copia a Pluggy agora e a cada 6h (PLUGGY_AUTO=0 desliga)
  if (process.env.PLUGGY_AUTO !== "0") iniciarAutomatico();
});
