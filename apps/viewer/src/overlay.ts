// Desenho por cima do canvas (2D): nome das telas, contorno do que está sob o mouse,
// a seleção com o tamanho e as distâncias até a camada sob o mouse (como as réguas do Figma).
import { featuresOf, parseHex, type Rect } from '@zaliel/core';
import type { Viewer } from './viewer';

const SEL = '#b5822f';
const MEASURE = '#d9583b';

const fmt = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');

function pill(ctx: CanvasRenderingContext2D, text: string, cx: number, cy: number, bg: string) {
  ctx.font = '500 10.5px Inter, system-ui, sans-serif';
  const w = ctx.measureText(text).width + 10, h = 17;
  const x = Math.round(cx - w / 2), y = Math.round(cy - h / 2);
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 3);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillText(text, cx, y + h / 2 + 0.5);
}

export function drawOverlay(v: Viewer, ctx: CanvasRenderingContext2D): void {
  const { dpr, viewport: vp } = v;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const toScreen = (r: Rect): Rect => ({ x: r.x * vp.zoom + vp.x, y: r.y * vp.zoom + vp.y, width: r.width * vp.zoom, height: r.height * vp.zoom });
  const map = v.entries();
  const sel = v.entry(v.selection);
  const hov = v.entry(v.hover);

  // funcionalidade escolhida: o que não é dela fica apagado e as telas dela ganham o contorno na cor
  const feature = v.activeFeature;
  const doc = v.doc?.doc;
  if (feature) {
    for (const e of map.values()) {
      if (e.parent) continue;
      // nada é desenhado em cima das telas da funcionalidade (para não parecer parte da interface):
      // só o resto fica apagado, e a marca vai no nome
      if (feature.nodes.includes(e.id)) continue;
      const r = toScreen(e.bounds);
      ctx.fillStyle = (v.page?.background ?? '#ffffff').slice(0, 7);
      ctx.globalAlpha = 0.8;
      ctx.fillRect(r.x, r.y, r.width, r.height);
      ctx.globalAlpha = 1;
    }
  }

  // nome das telas, com contraste sobre o fundo da página (não o tema da interface)
  const bg = parseHex(v.page?.background ?? '#ffffff');
  const darkBg = 0.299 * bg.r + 0.587 * bg.g + 0.114 * bg.b < 0.5;
  v.labels = [];
  ctx.font = '500 11px Inter, system-ui, sans-serif';
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  for (const e of map.values()) {
    if (e.parent) continue;
    const r = toScreen(e.bounds);
    if (r.x > v.width || r.y > v.height + 20 || r.x + r.width < 0 || r.y + r.height < -20 || r.width < 24) continue;
    const name = e.node.name || 'Tela';
    let text = name;
    // funcionalidades da tela: bolinha antes do nome (a escolhida, ou a primeira)
    // só as em andamento marcam as telas (e a escolhida, mesmo entregue ou arquivada)
    const feats = doc ? featuresOf(doc, e.id).filter((f) => !f.status || f.status === 'active' || f.id === feature?.id) : [];
    const off = !!feature && !feature.nodes.includes(e.id);
    // uma bolinha por funcionalidade (a escolhida primeiro)
    const marks = off ? [] : [...feats].sort((a, b) => Number(b.id === feature?.id) - Number(a.id === feature?.id)).slice(0, 4);
    const dotW = marks.length ? marks.length * 8 + 3 : 0;
    const max = Math.max(20, r.width - dotW);
    while (text.length > 1 && ctx.measureText(text).width > max) text = text.slice(0, -2);
    if (text !== name) text = `${text.slice(0, -1)}…`;
    const active = sel?.screen === e.id || hov?.id === e.id;
    if (marks.length) {
      // bolinha pequena antes do nome: marca sem chamar mais atenção que ele
      marks.forEach((f, k) => {
        ctx.fillStyle = f.color.slice(0, 7);
        ctx.beginPath();
        ctx.arc(r.x + 3 + k * 8, r.y - 10.5, 3, 0, Math.PI * 2);
        ctx.fill();
      });
    }
    ctx.fillStyle = active ? SEL : off ? (darkBg ? '#5d5a54' : '#b9b3a8') : darkBg ? '#a8a399' : '#6b655b';
    ctx.fillText(text, r.x + dotW, r.y - 7);
    v.labels.push({ id: e.id, x: r.x, y: r.y - 20, width: Math.min(max, ctx.measureText(text).width) + dotW, height: 18 });
  }

  // camada sob o mouse
  if (hov && hov.id !== sel?.id) {
    const r = toScreen(hov.bounds);
    ctx.strokeStyle = SEL;
    ctx.globalAlpha = 0.75;
    ctx.lineWidth = 1;
    ctx.strokeRect(Math.round(r.x) + 0.5, Math.round(r.y) + 0.5, Math.round(r.width), Math.round(r.height));
    ctx.globalAlpha = 1;
  }

  // seleção e o tamanho dela
  if (sel) {
    const r = toScreen(sel.bounds);
    ctx.strokeStyle = SEL;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(Math.round(r.x) + 0.5, Math.round(r.y) + 0.5, Math.round(r.width), Math.round(r.height));
    pill(ctx, `${fmt(sel.node.width)} × ${fmt(sel.node.height)}`, r.x + r.width / 2, r.y + r.height + 14, SEL);
  }

  // distâncias entre a seleção e a camada sob o mouse
  if (v.measuring && sel && hov && hov.id !== sel.id) measure(ctx, toScreen, sel.bounds, hov.bounds);
}

function measure(ctx: CanvasRenderingContext2D, toScreen: (r: Rect) => Rect, a: Rect, b: Rect) {
  const lines: { x1: number; y1: number; x2: number; y2: number; value: number }[] = [];
  const contains = (o: Rect, i: Rect) => i.x >= o.x - 0.01 && i.y >= o.y - 0.01 && i.x + i.width <= o.x + o.width + 0.01 && i.y + i.height <= o.y + o.height + 0.01;
  const inner = contains(b, a) ? a : contains(a, b) ? b : null;
  if (inner) {
    const outer = inner === a ? b : a;
    const cx = inner.x + inner.width / 2, cy = inner.y + inner.height / 2;
    lines.push({ x1: outer.x, y1: cy, x2: inner.x, y2: cy, value: inner.x - outer.x });
    lines.push({ x1: inner.x + inner.width, y1: cy, x2: outer.x + outer.width, y2: cy, value: outer.x + outer.width - inner.x - inner.width });
    lines.push({ x1: cx, y1: outer.y, x2: cx, y2: inner.y, value: inner.y - outer.y });
    lines.push({ x1: cx, y1: inner.y + inner.height, x2: cx, y2: outer.y + outer.height, value: outer.y + outer.height - inner.y - inner.height });
  } else {
    // horizontal: no meio da parte em comum (ou no meio da seleção)
    const oy0 = Math.max(a.y, b.y), oy1 = Math.min(a.y + a.height, b.y + b.height);
    const y = oy1 > oy0 ? (oy0 + oy1) / 2 : a.y + a.height / 2;
    if (a.x + a.width <= b.x) lines.push({ x1: a.x + a.width, y1: y, x2: b.x, y2: y, value: b.x - a.x - a.width });
    else if (b.x + b.width <= a.x) lines.push({ x1: b.x + b.width, y1: y, x2: a.x, y2: y, value: a.x - b.x - b.width });
    const ox0 = Math.max(a.x, b.x), ox1 = Math.min(a.x + a.width, b.x + b.width);
    const x = ox1 > ox0 ? (ox0 + ox1) / 2 : a.x + a.width / 2;
    if (a.y + a.height <= b.y) lines.push({ x1: x, y1: a.y + a.height, x2: x, y2: b.y, value: b.y - a.y - a.height });
    else if (b.y + b.height <= a.y) lines.push({ x1: x, y1: b.y + b.height, x2: x, y2: a.y, value: a.y - b.y - b.height });
  }
  ctx.strokeStyle = MEASURE;
  ctx.lineWidth = 1;
  for (const l of lines) {
    if (l.value < 0.01) continue;
    const p = toScreen({ x: l.x1, y: l.y1, width: l.x2 - l.x1, height: l.y2 - l.y1 });
    const x1 = p.x, y1 = p.y, x2 = p.x + p.width, y2 = p.y + p.height;
    ctx.beginPath();
    ctx.moveTo(Math.round(x1) + 0.5, Math.round(y1) + 0.5);
    ctx.lineTo(Math.round(x2) + 0.5, Math.round(y2) + 0.5);
    ctx.stroke();
    pill(ctx, fmt(l.value), (x1 + x2) / 2, (y1 + y2) / 2, MEASURE);
  }
  // contorno da referência
  const r = toScreen(b);
  ctx.setLineDash([3, 3]);
  ctx.strokeRect(Math.round(r.x) + 0.5, Math.round(r.y) + 0.5, Math.round(r.width), Math.round(r.height));
  ctx.setLineDash([]);
}
