/* =========================================================================
 * charts.js  —  Fábrica de gráficos (Chart.js), com cores que seguem o tema
 * ========================================================================= */
(function () {
  "use strict";
  const UI = App.UI;

  const Charts = {
    registry: {},

    colors() {
      const v = UI.cssVar;
      return {
        brand: v("--brand") || "#8a05be",
        brand2: v("--brand-2") || "#00b4a0",
        success: v("--success") || "#16a34a",
        danger: v("--danger") || "#dc2626",
        warn: v("--warn") || "#d97706",
        text: v("--text") || "#1a1a1a",
        muted: v("--muted") || "#6b7280",
        grid: v("--chart-grid") || "rgba(120,120,120,.15)",
        surface: v("--surface") || "#fff",
      };
    },

    palette() {
      const c = this.colors();
      return [c.brand, c.brand2, c.warn, c.success, c.danger, "#6366f1", "#ec4899", "#0ea5e9", "#a855f7", "#f59e0b", "#10b981", "#64748b"];
    },

    destroy(id) {
      if (this.registry[id]) {
        this.registry[id].destroy();
        delete this.registry[id];
      }
    },
    destroyAll() {
      Object.keys(this.registry).forEach((id) => this.destroy(id));
    },

    _register(canvas, config) {
      if (!canvas) return null;
      const id = canvas.id || (canvas.id = "cv_" + Math.random().toString(36).slice(2, 8));
      this.destroy(id);
      const ch = new Chart(canvas.getContext("2d"), config);
      this.registry[id] = ch;
      return ch;
    },

    baseOptions(extra) {
      const c = this.colors();
      const base = {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { labels: { color: c.muted, usePointStyle: true, boxWidth: 8, font: { size: 12 } } },
          tooltip: {
            backgroundColor: c.surface,
            titleColor: c.text,
            bodyColor: c.text,
            borderColor: c.grid,
            borderWidth: 1,
            padding: 10,
            cornerRadius: 8,
            footerColor: c.muted,
            footerFont: { size: 11, weight: "normal" },
            callbacks: { label: (ctx) => " " + (ctx.dataset.label ? ctx.dataset.label + ": " : "") + UI.money(ctx.parsed.y != null ? ctx.parsed.y : ctx.parsed) },
          },
        },
        scales: {
          x: { ticks: { color: c.muted, font: { size: 11 } }, grid: { display: false } },
          y: { ticks: { color: c.muted, font: { size: 11 }, callback: (v) => UI.moneyShort(v) }, grid: { color: c.grid }, beginAtZero: true },
        },
      };
      // plugins: um nível a mais, para { legend: { display: false } } não apagar o tooltip em R$
      const plugins = base.plugins;
      const out = Object.assign(base, extra || {});
      if (extra && extra.plugins) out.plugins = Object.assign({}, plugins, extra.plugins);
      return out;
    },

    // Barra clicável: tocar numa barra, ou na coluna dela, chama aoClicar(i) com o índice do rótulo. O tooltip
    // ganha a dica do que acontece.
    _clicavel(o, aoClicar, dica) {
      // A ação roda DEPOIS que o Chart.js termina de tratar o clique: ela pode redesenhar a tela (App.refresh
      // destrói o gráfico) e o Chart.js ainda ia usar o tooltip dele ("handleEvent" de undefined).
      o.onClick = (evt, els, chart) => {
        const el = (els && els[0]) || chart.getElementsAtEventForMode(evt, "index", { intersect: false }, true)[0];
        if (!el) return;
        const i = el.index;
        Promise.resolve().then(() => aoClicar(i));
      };
      o.onHover = (evt, els, chart) => { if (chart && chart.canvas) chart.canvas.style.cursor = els && els.length ? "pointer" : "default"; };
      const tip = o.plugins.tooltip || {};
      o.plugins.tooltip = Object.assign({}, tip, { callbacks: Object.assign({}, tip.callbacks, { footer: () => dica || "Toque para ver os lançamentos" }) });
      return o;
    },

    line(canvas, labels, datasets, opts) {
      const c = this.colors();
      const ds = datasets.map((d, i) => {
        const col = d.color || this.palette()[i];
        return Object.assign(
          {
            tension: 0.35,
            borderColor: col,
            backgroundColor: d.fill ? this._grad(canvas, col) : "transparent",
            fill: !!d.fill,
            borderWidth: 2.5,
            pointRadius: 0,
            pointHoverRadius: 5,
            pointBackgroundColor: col,
          },
          d
        );
      });
      // opts.aoClicar(i) / opts.dicaClique: pontos clicáveis, como nas barras (ver _clicavel)
      const { aoClicar, dicaClique, ...resto } = opts || {};
      const o = this.baseOptions(resto);
      if (aoClicar) this._clicavel(o, aoClicar, dicaClique);
      return this._register(canvas, { type: "line", data: { labels, datasets: ds }, options: o });
    },

    _grad(canvas, color) {
      try {
        const ctx = canvas.getContext("2d");
        const g = ctx.createLinearGradient(0, 0, 0, canvas.height || 240);
        g.addColorStop(0, this._alpha(color, 0.35));
        g.addColorStop(1, this._alpha(color, 0));
        return g;
      } catch (e) {
        return this._alpha(color, 0.15);
      }
    },
    _alpha(hex, a) {
      if (hex.indexOf("#") !== 0) return hex;
      const n = parseInt(hex.slice(1), 16);
      return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
    },

    // opts.aoClicar(i) / opts.dicaClique: barras clicáveis (ver _clicavel)
    bar(canvas, labels, datasets, opts) {
      const ds = datasets.map((d, i) => Object.assign({ backgroundColor: d.color || this.palette()[i], borderRadius: 6, maxBarThickness: 42 }, d));
      const { aoClicar, dicaClique, ...resto } = opts || {};
      const o = this.baseOptions(resto);
      if (aoClicar) this._clicavel(o, aoClicar, dicaClique);
      return this._register(canvas, { type: "bar", data: { labels, datasets: ds }, options: o });
    },

    doughnut(canvas, labels, values) {
      const c = this.colors();
      const o = {
        responsive: true,
        maintainAspectRatio: false,
        cutout: "62%",
        plugins: {
          legend: { position: "right", labels: { color: c.muted, usePointStyle: true, boxWidth: 8, padding: 12, font: { size: 12 } } },
          tooltip: {
            backgroundColor: c.surface,
            titleColor: c.text,
            bodyColor: c.text,
            borderColor: c.grid,
            borderWidth: 1,
            padding: 10,
            cornerRadius: 8,
            callbacks: {
              label: (ctx) => {
                const total = ctx.dataset.data.reduce((a, b) => a + b, 0) || 1;
                return " " + ctx.label + ": " + UI.money(ctx.parsed) + " (" + ((ctx.parsed / total) * 100).toFixed(1) + "%)";
              },
            },
          },
        },
      };
      return this._register(canvas, {
        type: "doughnut",
        data: { labels, datasets: [{ data: values, backgroundColor: this.palette(), borderColor: c.surface, borderWidth: 2, hoverOffset: 6 }] },
        options: o,
      });
    },
  };

  App.Charts = Charts;
})();
