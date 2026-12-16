/* =========================================================================
 * pages/gamificacao.js  —  Conquistas, níveis e linha do tempo financeira
 * ========================================================================= */
(function () {
  "use strict";
  const UI = App.UI,
    C = App.C,
    E = UI.el,
    F = App.Finance,
    U = App.util;

  App.pages = App.pages || {};
  App.pages.gamificacao = function () {
    const s = App.store.state;
    const lvl = F.level();
    const achievements = F.achievements();
    const unlocked = achievements.filter((a) => a.done).length;

    // ----- Central de Conquistas (badges-chave, Épico 11) -----
    const badges = F.badges();
    const badgesUnlocked = badges.filter((b) => b.done).length;
    const badgesCard = C.card(
      { title: "Central de Conquistas (" + badgesUnlocked + "/" + badges.length + ")" },
      E("div", { class: "badge-grid" }, badges.map((b) =>
        E("div", { class: "ach-badge " + (b.done ? "unlocked" : "locked") },
          E("div", { class: "badge-ico", text: b.done ? b.icon : "🔒" }),
          E("strong", { text: b.name }),
          E("p", { class: "muted", text: b.desc }),
          E("span", { class: "badge-status", text: b.done ? "Desbloqueada ✓" : "Bloqueada" }))))
    );

    // ----- nível -----
    const levelCard = C.card(
      { class: "level-card" },
      E(
        "div",
        { class: "level-top" },
        E("div", { class: "level-badge", text: "Nv " + lvl.level }),
        E("div", null, E("h3", { class: "level-name", text: lvl.name }), E("p", { class: "muted", text: "Patrimônio: " + UI.money(lvl.netWorth) + " · Score " + lvl.score + "/100" }))
      ),
      lvl.next
        ? E(
            "div",
            { style: "margin-top:14px" },
            E("div", { class: "progress" }, E("div", { class: "progress-bar", style: "width:" + (lvl.progress * 100).toFixed(0) + "%" })),
            E("p", { class: "muted", style: "margin-top:6px" }, "Faltam " + UI.money(lvl.next.min - lvl.netWorth) + " para o nível " + lvl.next.n + " — " + lvl.next.name)
          )
        : E("p", { class: "muted", style: "margin-top:10px" }, "Nível máximo atingido! 🏆")
    );

    // ----- conquistas -----
    const grid = E(
      "div",
      { class: "ach-grid" },
      achievements.map((a) =>
        E(
          "div",
          { class: "ach" + (a.done ? " done" : "") },
          E("div", { class: "ach-icon", text: a.done ? a.icon : "🔒" }),
          E("div", null, E("strong", { text: a.name }), E("p", { class: "muted", text: a.desc }))
        )
      )
    );
    const achCard = C.card({ title: "Conquistas (" + unlocked + "/" + achievements.length + ")" }, grid);

    // ----- linha do tempo -----
    const sched = F.debtPayoffSchedule();
    const fire = F.fire();
    const events = [
      { date: String(new Date().getFullYear()), label: "Começo do controle financeiro", icon: "📊", done: true },
    ];
    if (sched.freeMonth) events.push({ date: sched.freeMonth, label: "Livre de todas as dívidas", icon: "🏁", done: false });
    events.push({ date: F.targetMonth(), label: "Meta: imóvel (" + s.goals.property.location + ")", icon: "🏠", done: false });
    if (fire.reach.reached) events.push({ date: fire.reach.month, label: "Rumo ao 1º milhão (" + UI.moneyShort(fire.target) + ")", icon: "💰", done: false });
    const key = (d) => (d.length === 4 ? Number(d) * 12 : U.monthIndex(d));
    events.sort((a, b) => key(a.date) - key(b.date));
    const fmt = (d) => (d.length === 4 ? d : U.monthLong(d));

    const timeline = C.card(
      { title: "Linha do tempo financeira" },
      E(
        "div",
        { class: "timeline" },
        events.map((ev) =>
          E(
            "div",
            { class: "tl-item" + (ev.done ? " done" : "") },
            E("div", { class: "tl-dot", text: ev.icon }),
            E("div", { class: "tl-body" }, E("strong", { text: fmt(ev.date) }), E("p", { class: "muted", text: ev.label }))
          )
        )
      )
    );

    const node = E("div", { class: "page" }, C.pageHeader("Conquistas", "Sua evolução financeira em níveis e marcos."), levelCard, badgesCard, achCard, timeline);
    return { node };
  };
})();
