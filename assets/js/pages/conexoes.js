/* =========================================================================
 * pages/conexoes.js — De onde vêm os dados: Open Finance, PDF/prints e arquivos
 * ========================================================================= */
(function () {
  "use strict";
  const UI = App.UI, C = App.C, E = UI.el;

  App.pages = App.pages || {};
  App.pages.conexoes = function () {
    const node = E("div", { class: "page" },
      C.pageHeader("Conexões", "De onde vêm os seus dados e como atualizá-los."),
      C.section("Open Finance"),
      App.Pluggy.renderCard(),
      C.section("Cartão Porto Seguro"),
      E("p", { class: "muted", style: "margin:-4px 0 12px" }, "Para quem não tem este cartão no Open Finance. O jeito mais completo é importar o PDF da fatura."),
      App.ImportPorto.renderCard(),
      C.section("Importar arquivos"),
      App.Import.renderCard()
    );
    return { node };
  };
})();
