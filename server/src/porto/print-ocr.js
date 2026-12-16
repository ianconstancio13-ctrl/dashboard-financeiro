/* =========================================================================
 * porto/print-ocr.js — Lê prints da fatura ABERTA do cartão Porto (app Mundo Porto)
 *
 * Enquanto a fatura não fecha não há PDF. A imagem fica
 * só num arquivo temporário apagado logo depois; nome do titular não sai daqui.
 * ========================================================================= */
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { limparTitulo } from "./fatura-pdf.js";

const SCRIPT = fileURLToPath(new URL("./ocr.ps1", import.meta.url));
const MESES = ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"];
const RE_MES = new RegExp("^(" + MESES.join("|") + ")\\.?$", "i");
const RE_DIA_MES = new RegExp("^(\\d{1,2})\\s+(" + MESES.join("|") + ")\\.?$", "i");
// O OCR às vezes troca o "$" por "S" ou "5"
const DINHEIRO = "(-)?\\s*R\\s?[$S5]\\s?(\\d{1,3}(?:\\.\\d{3})*,\\d{2})";
const RE_VALOR = new RegExp("^" + DINHEIRO + "$");
const RE_VALOR_NO_FIM = new RegExp("^(.*?)\\s+" + DINHEIRO + "$");
const RE_PARCELA = /parcela\s*(\d{1,2})\s*de\s*(\d{1,2})/i;
const RE_CABECALHO = /^(subtotal|despesas|saldo da fatura|cr[eé]ditos e pagamentos|resumo da fatura|pagamento m[ií]nimo|fatura (aberta|fechada|parcial|futura)|vencimento em|antecipar|n[aã]o existem)/i;
const valor = (s) => Number(s.replace(/\./g, "").replace(",", "."));
const r2 = (n) => Math.round(n * 100) / 100;

function somarMeses(ym, k) {
  const [y, m] = ym.split("-").map(Number);
  const t = y * 12 + (m - 1) + k;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}

/* ---------- OCR (Windows) ---------- */
let fila = Promise.resolve(); // um OCR por vez

function extensao(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (buffer[0] === 0x89 && buffer.subarray(1, 4).toString("latin1") === "PNG") return ".png";
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return ".jpg";
  if (buffer.subarray(0, 4).toString("latin1") === "RIFF" && buffer.subarray(8, 12).toString("latin1") === "WEBP") return ".webp";
  return null;
}

/** Imagem (PNG, JPEG ou WebP) -> { largura, altura, linhas: [{texto, x, y, w, h}] } */
export function ocrImagem(buffer, { timeoutMs = 90000 } = {}) {
  const ext = extensao(buffer);
  if (!ext) return Promise.reject(new Error("O arquivo não é uma imagem PNG, JPEG ou WebP."));
  if (process.platform !== "win32") return Promise.reject(new Error("A leitura de prints usa o OCR do Windows."));
  const tarefa = fila.then(() => new Promise((resolve, reject) => {
    const tmp = path.join(os.tmpdir(), "fin-print-" + crypto.randomBytes(8).toString("hex") + ext);
    fs.writeFileSync(tmp, buffer);
    const ps = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", SCRIPT, "-Arquivo", tmp], { windowsHide: true });
    let saida = "", erro = "";
    const timer = setTimeout(() => ps.kill(), timeoutMs);
    ps.stdout.setEncoding("utf8").on("data", (d) => (saida += d));
    ps.stderr.setEncoding("utf8").on("data", (d) => (erro += d));
    ps.on("error", (e) => { clearTimeout(timer); fs.rm(tmp, { force: true }, () => {}); reject(e); });
    ps.on("close", (codigo) => {
      clearTimeout(timer);
      fs.rm(tmp, { force: true }, () => {});
      if (codigo !== 0) return reject(new Error("O OCR do Windows não conseguiu ler esta imagem." + (erro ? " (" + erro.split(/\r?\n/)[0].slice(0, 160) + ")" : "")));
      try { resolve(JSON.parse(saida.replace(/^﻿/, ""))); } catch { reject(new Error("O OCR do Windows devolveu uma resposta inesperada.")); }
    });
  }));
  fila = tarefa.catch(() => {});
  return tarefa;
}

/* ---------- Linhas do OCR -> compras ---------- */
// Confusões comuns do OCR nos números: "O" no lugar de 0, "I"/"l"/"|" no lugar de 1
const digitos = (s) => String(s).replace(/[Oo]/g, "0").replace(/[Il|]/g, "1");
function normalizar(texto) {
  let t = String(texto || "").replace(/\s+/g, " ").trim();
  if (/R\s?[$S5]/.test(t)) {

    for (let i = 0; i < 3; i++) t = t.replace(/([\d.,])[Oo]/g, "$10").replace(/[Oo]([\d.,])/g, "0$1");
  }
  return t;
}
const RE_PARCELA_OCR = /parcela\s*([0-9OIl|]{1,2})\s*de\s*([0-9OIl|]{1,2})/i;
const RE_CARTAO = /^(?:cart\S*|.*\bfinal)\s+([0-9OIl| ]{4,6})$/i;

/**
 * @param {{largura:number, altura:number, linhas:Array}} ocr
 * @param {{hoje?:Date, diaFechamento?:number}} opcoes
 * @returns {{mes, fechamento, vencimento, total, limite, itens, soma, cortados}}
 */
export function lerPrintPorto(ocr, { hoje = new Date(), diaFechamento = 21 } = {}) {
  const W = ocr.largura || 1440, H = ocr.altura || 3120;
  // linha que juntou loja + valor (ou loja + "Parcela k de N") vira duas
  const linhas = [];
  for (const l of ocr.linhas || []) {
    let texto = normalizar(l.texto);
    if (!texto) continue;
    const mp = texto.match(RE_PARCELA_OCR);
    if (mp && mp.index > 2) {
      const frac = mp.index / texto.length;
      linhas.push({ ...l, texto: texto.slice(mp.index).trim(), x: l.x + l.w * frac, w: l.w * (1 - frac) });
      texto = texto.slice(0, mp.index).trim();
      l = { ...l, w: l.w * frac };
    }
    const m = texto.match(RE_VALOR_NO_FIM);
    if (m && !RE_VALOR.test(texto) && m[1].length > 2) {
      const frac = m[1].length / texto.length;
      linhas.push({ ...l, texto: m[1].trim(), w: l.w * frac });
      linhas.push({ ...l, texto: texto.slice(m[1].length).trim(), x: l.x + l.w * frac, w: l.w * (1 - frac) });
    } else linhas.push({ ...l, texto });
  }
  linhas.sort((a, b) => a.y - b.y || a.x - b.x);
  const altura = linhas.length ? linhas.map((l) => l.h).sort((a, b) => a - b)[Math.floor(linhas.length / 2)] : 30;
  const esq = W * 0.15, centro = W * 0.78;
  const valorDe = (l) => { const m = l && l.texto.match(RE_VALOR); return m ? (m[1] ? -1 : 1) * valor(m[2]) : null; };
  // primeiro valor logo abaixo de um rótulo (na mesma coluna)
  const abaixo = (ref, mesmaColuna = true) => linhas.find((l) => l.y > ref.y && l.y < ref.y + altura * 5 && RE_VALOR.test(l.texto) &&
    (!mesmaColuna || (l.x < ref.x + ref.w + W * 0.1 && l.x + l.w > ref.x - W * 0.1)));

  // total da fatura aberta ("fatura aberta" na tela de faturas, "Sua fatura" na tela do cartão)
  let total = null, venc = null;
  const rotulo = linhas.find((l) => /^fatura aberta/i.test(l.texto)) || linhas.find((l) => /^sua fatura/i.test(l.texto));
  if (rotulo) { const v = abaixo(rotulo); if (v) total = valorDe(v); }
  let mv = null;
  const lv = linhas.find((l) => (mv = l.texto.match(/vencimento(?: em|:)?\s*(\d{1,2})\s*(?:de\s*)?([a-z]{3}|\/\s*\d{1,2})/i)));
  if (lv) {
    const mes = /^\//.test(mv[2]) ? Number(mv[2].replace(/\D/g, "")) : MESES.indexOf(mv[2].toUpperCase()) + 1;
    if (mes >= 1 && mes <= 12) venc = { dia: Number(mv[1]), mes };
  }
  // limite (tela do cartão): "Limite utilizado", "Disponível", "Total: R$ X"
  const limite = {};
  const lDisp = linhas.find((l) => /^dispon[ií]vel$/i.test(l.texto));
  if (lDisp) { const v = abaixo(lDisp); if (v) limite.disponivel = valorDe(v); }
  const lUso = linhas.find((l) => /^limite utilizado$/i.test(l.texto));
  if (lUso) { const v = abaixo(lUso); if (v) limite.utilizado = valorDe(v); }
  // total do cartão (a linha pode ter sido separada em "Total:" + valor ao lado)
  const lTot = linhas.find((l) => /^total:?$/i.test(l.texto));
  if (lTot) { const v = linhas.find((l) => l !== lTot && Math.abs(l.y - lTot.y) < altura && l.x > lTot.x && RE_VALOR.test(l.texto)); if (v) limite.total = valorDe(v); }
  // o OCR às vezes corta os centavos do utilizado: total − disponível
  if (limite.utilizado == null && limite.total != null && limite.disponivel != null) limite.utilizado = r2(limite.total - limite.disponivel);

  // Final do cartão: o do cabeçalho e o de cada seção
  const cartoes = [];
  linhas.forEach((l) => {
    const m = l.texto.match(RE_CARTAO);
    if (!m) return;
    const f = digitos(m[1]).replace(/\s/g, "");
    if (/^\d{4}$/.test(f)) cartoes.push({ y: l.y, final: f });
  });

  // selos de data (dia em cima, mês embaixo) marcam o começo de cada lançamento;
  // às vezes o OCR perde o dia e só o mês aparece: o lançamento entra sem dia
  const selos = [];
  const usados = new Set();
  linhas.forEach((l, i) => {
    if (l.x > esq) return;
    const m = l.texto.match(RE_DIA_MES);
    if (m) return selos.push({ y: l.y, dia: Number(m[1]), mes: MESES.indexOf(m[2].toUpperCase()) + 1 });
    if (!/^[0-9OIl|]{1,2}$/.test(l.texto) || !/\d/.test(l.texto)) return;
    const j = linhas.findIndex((o, k) => k !== i && o.x <= esq && RE_MES.test(o.texto) && o.y > l.y && o.y - l.y < altura * 4);
    if (j < 0) return;
    usados.add(j);
    const dia = Number(digitos(l.texto));
    if (dia >= 1 && dia <= 31) selos.push({ y: l.y, dia, mes: MESES.indexOf(linhas[j].texto.replace(".", "").toUpperCase()) + 1 });
  });
  linhas.forEach((l, j) => {
    if (l.x > esq || usados.has(j) || !RE_MES.test(l.texto)) return;
    // mês sem dia: só vale se houver um texto de lançamento ao lado (não é o eixo do gráfico)
    const aoLado = linhas.some((o) => o.x > esq && o.x < centro && Math.abs(o.y - l.y) < altura * 2.5 && !RE_VALOR.test(o.texto));
    if (aoLado) selos.push({ y: l.y - altura * 1.5, dia: null, mes: MESES.indexOf(l.texto.replace(".", "").toUpperCase()) + 1 });
  });
  selos.sort((a, b) => a.y - b.y);
  const cabecalhos = linhas.filter((l) => RE_CABECALHO.test(l.texto) || RE_CARTAO.test(l.texto)).map((l) => l.y);

  const itens = [];
  let cortados = 0;
  selos.forEach((s, i) => {
    const ini = s.y - altura * 0.6;
    const prox = Math.min(i + 1 < selos.length ? selos[i + 1].y - altura * 0.6 : H, ...cabecalhos.filter((y) => y > s.y + altura));
    const bloco = linhas.filter((l) => l.y >= ini && l.y < prox);
    const lv = bloco.find((l) => l.x > W * 0.5 && RE_VALOR.test(l.texto));
    // nome da loja: até duas linhas ao lado do selo (o resto é rodapé, ícone ou outro bloco)
    const textos = bloco.filter((l) => l.y < s.y + altura * 3.2 && l.x > esq && l.x < centro && !RE_VALOR.test(l.texto) && !RE_PARCELA_OCR.test(l.texto) && !RE_MES.test(l.texto) && !/^\S{1,2}$/.test(l.texto));
    if (!lv || !textos.length) { cortados++; return; }
    const pag = /^pagamento\b/i.test(textos[0].texto);
    const titulo = pag ? "Pagamento" : limparTitulo(textos.filter((l) => !/recebemos seu pagamento|obrigado/i.test(l.texto)).map((l) => l.texto).join(" ").replace(/\s+BR$/i, "").trim());
    const v = valorDe(lv);
    const p = bloco.map((l) => l.texto.match(RE_PARCELA_OCR)).find(Boolean);
    const k = p ? Number(digitos(p[1])) : 0, n = p ? Number(digitos(p[2])) : 0;
    const parcela = p && n >= 2 && k >= 1 && k <= n ? `${k}/${n}` : null;
    const cartao = cartoes.filter((c) => c.y < s.y).pop();
    itens.push({
      dia: s.dia, mes: s.mes, titulo, valor: r2(v), parcela, final: cartao ? cartao.final : null,
      tipo: pag ? "pagamento" : v < 0 ? "estorno" : /ANUIDADE|\bIOF\b|TARIFA|ENCARGO|JUROS/i.test(titulo) ? "tarifa" : "compra",
      pendente: bloco.some((l) => l.x > W * 0.5 && /^pendente$/i.test(l.texto)),
    });
  });

  // mês da fatura: o do vencimento lido; senão, o ciclo de hoje (fecha dia 21)
  let mes;
  if (venc) {
    const y = hoje.getFullYear() + (venc.mes < hoje.getMonth() + 1 - 6 ? 1 : venc.mes > hoje.getMonth() + 1 + 6 ? -1 : 0);
    mes = `${y}-${String(venc.mes).padStart(2, "0")}`;
  } else {
    const ym = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}`;
    mes = hoje.getDate() >= diaFechamento ? somarMeses(ym, 1) : ym;
  }
  const fechamento = `${mes}-${String(diaFechamento).padStart(2, "0")}`;
  const inicioCiclo = `${somarMeses(mes, -1)}-${String(diaFechamento).padStart(2, "0")}`;
  const comData = itens.map((it) => {
    let data = null;
    let mesCompra = null;
    let ano = Number(fechamento.slice(0, 4));
    if (`${ano}-${String(it.mes).padStart(2, "0")}` > fechamento.slice(0, 7)) ano--;
    mesCompra = `${ano}-${String(it.mes).padStart(2, "0")}`;
    if (it.dia) {
      data = `${mesCompra}-${String(it.dia).padStart(2, "0")}`;
      if (data > fechamento) { data = `${ano - 1}${data.slice(4)}`; mesCompra = data.slice(0, 7); }
    }
    const k = it.parcela ? Number(it.parcela.split("/")[0]) : 1;
    return {
      data: k > 1 ? inicioCiclo : data, dataCompra: data, mesCompra, titulo: it.titulo, valor: it.valor, tipo: it.tipo,
      parcela: it.parcela, final: it.final, pendente: it.pendente || undefined, semDia: it.dia ? undefined : true,
    };
  });
  const soma = r2(comData.filter((i) => i.valor > 0 && i.tipo !== "pagamento").reduce((s, i) => s + i.valor, 0));
  return {
    mes, fechamento, vencimento: venc ? `${mes}-${String(venc.dia).padStart(2, "0")}` : null,
    total, limite: Object.keys(limite).length ? limite : null, itens: comData, soma, cortados,
  };
}

/** Imagem -> compras da fatura aberta (OCR + leitura). */
export async function lerImagemPrintPorto(buffer, opcoes) {
  const ocr = await ocrImagem(buffer);
  const r = lerPrintPorto(ocr, opcoes);
  if (!r.itens.length && r.total == null && !r.limite) throw new Error("Não encontrei compras neste print. Ele é da lista de lançamentos da fatura aberta no app da Porto?");
  return r;
}
