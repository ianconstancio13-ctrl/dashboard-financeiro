/* =========================================================================
 * pages/config.js  —  Configurações, perfil, backup e dados
 * ========================================================================= */
(function () {
  "use strict";
  const UI = App.UI,
    C = App.C,
    E = UI.el;

  function save(msg) {
    App.store.save();
    App.refresh();
    if (msg) UI.toast(msg);
  }

  App.pages = App.pages || {};
  App.pages.config = function () {
    const s = App.store.state;

    /* ---- Perfil ---- */
    const perfil = C.card(
      {
        title: "Perfil",
        actions: C.btn("Editar", () =>
          C.formModal({
            title: "Editar perfil",
            fields: [
              { name: "name", label: "Nome", full: true },
              { name: "birthYear", label: "Ano de nascimento", type: "number" },
              { name: "course", label: "Curso", full: true },
              { name: "university", label: "Instituição", full: true },
              { name: "payday", label: "Dia do salário", type: "number", min: 1, max: 31 },
              { name: "targetAge", label: "Idade-alvo (imóvel)", type: "number" },
            ],
            values: s.profile,
            onSave: (v) => {
              Object.assign(s.profile, v);
              save("Perfil atualizado.");
            },
          }), "ghost", "edit"),
      },
      infoRow("Nome", s.profile.name),
      infoRow("Idade", App.Finance.ageNow() + " anos"),
      infoRow("Curso", s.profile.course),
      infoRow("Instituição", s.profile.university),
      infoRow("Recebimento", "dia " + s.profile.payday),
      infoRow("Meta de imóvel aos", s.profile.targetAge + " anos")
    );

    /* ---- Preferências ---- */
    const seg = E(
      "div",
      { class: "segmented" },
      [
        { v: "light", icon: "sun", label: "Claro" },
        { v: "dark", icon: "moon", label: "Escuro" },
        { v: "auto", icon: "settings", label: "Auto" },
      ].map((opt) =>
        E("button", {
          class: "seg " + (s.settings.theme === opt.v ? "active" : ""),
          html: UI.icon(opt.icon, 16) + "<span>" + opt.label + "</span>",
          onclick: () => {
            s.settings.theme = opt.v;
            UI.applyTheme(opt.v);
            save();
          },
        })
      )
    );

    const retInput = E("input", { class: "input", type: "number", step: "0.5", value: (s.settings.assumedAnnualReturn * 100).toFixed(1) });
    retInput.addEventListener("change", () => {
      s.settings.assumedAnnualReturn = (parseFloat(retInput.value) || 0) / 100;
      save("Rendimento atualizado.");
    });

    const prefs = C.card(
      { title: "Preferências" },
      E("div", { class: "pref-row" }, E("span", { class: "field-label", text: "Tema" }), seg),
      E("div", { class: "pref-row" }, E("label", { class: "field" }, E("span", { class: "field-label", text: "Rendimento anual estimado dos investimentos (%)" }), retInput))
    );

    /* ---- Dados / backup ---- */
    const fileInput = E("input", { type: "file", accept: ".json", style: "display:none" });
    fileInput.addEventListener("change", (e) => {
      const file = e.target.files[0];
      if (!file) return;
      App.Export.importJSONFile(file)
        .then((obj) => {
          App.store.importData(obj);
          App.refresh();
          UI.toast("Dados restaurados do backup.");
        })
        .catch(() => UI.toast("Arquivo inválido.", "error"));
    });

    const dados = C.card(
      { title: "Dados e backup" },
      E("p", { class: "card-sub" }, "Sincronização: ", App.store.online ? C.badge("Servidor (SQLite)", "success") : C.badge("Somente neste navegador", "warn"), " · faça backups regularmente (ex.: pasta Documentos\\Dashboard Financeiro)."),
      E(
        "div",
        { class: "btn-row" },
        C.btn("Baixar backup (.json)", () => App.Export.backupJSON(), "primary", "download"),
        C.btn("Restaurar backup", () => fileInput.click(), "ghost", "upload"),
        fileInput,
        C.btn("Exportar Excel", () => App.Export.toExcel(), "ghost", "download")
      ),
      E("hr", { class: "sep" }),
      E("p", { class: "card-sub" }, "Restaurar os dados de exemplo apaga tudo o que você cadastrou."),
      C.btn("Restaurar dados de exemplo", () => {
        UI.confirm("Isso apaga seus dados atuais e volta ao exemplo. Continuar?", { danger: true, okText: "Restaurar exemplo" }).then((ok) => {
          if (!ok) return;
          App.store.reset();
          App.refresh();
          UI.toast("Dados de exemplo restaurados.");
        });
      }, "danger", "trash")
    );

    /* ---- Instalação / URL ---- */
    const urlInput = E("input", { class: "input", type: "url", placeholder: "https://seu-app.vercel.app", value: s.settings.appUrl || "" });
    urlInput.addEventListener("change", () => {
      s.settings.appUrl = urlInput.value.trim();
      save("URL salva.");
    });
    const instala = C.card(
      { title: "Instalar o app" },
      C.btn("Instalar como app (PWA)", () => {
        const dp = window.__deferredPrompt;
        if (dp) {
          dp.prompt();
          dp.userChoice.finally(() => (window.__deferredPrompt = null));
        } else UI.toast('No navegador: menu ⋮ → "Instalar app".', "info");
      }, "primary", "download"),
      E("p", { class: "card-sub", style: "margin-top:12px" }, "Instale na tela inicial do celular ou na área de trabalho para abrir como aplicativo (funciona offline)."),
      E("hr", { class: "sep" }),
      E("p", { class: "card-sub" }, "No Windows, você também pode criar um atalho rodando installer\\Instalar-Financeiro.ps1 (clique direito → Executar com PowerShell)."),
      E("label", { class: "field" }, E("span", { class: "field-label", text: "URL do app publicado (opcional)" }), urlInput),
      E("p", { class: "muted" }, "Se publicar na Vercel, cole a URL aqui e use Atualizar-URL.ps1 para apontar o atalho para o novo endereço.")
    );

    const node = E("div", { class: "page" }, C.pageHeader("Configurações", "Perfil, aparência e seus dados."), C.grid("two", perfil, prefs), C.grid("two", dados, instala));
    return { node };
  };

  function infoRow(label, value) {
    return E("div", { class: "info-row" }, E("span", { class: "muted", text: label }), E("strong", { text: value }));
  }
})();
