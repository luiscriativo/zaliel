// Inspeção: o que os devs precisam de cada camada — medidas, cores, texto e o CSS equivalente.
import {
  parseHex,
  resolvePaint,
  findVariable,
  findStyle,
  radii,
  type Paint,
  type SceneNode,
  type ContainerNode,
  type TextNode,
  type ZalDocument,
  type Effect,
  type Rect,
} from '@zaliel/core';
import type { Entry } from './doc';

export interface CssLine {
  prop: string;
  value: string;
  comment?: string;
}

export interface ColorInfo {
  /** Para que serve: preenchimento, contorno, texto, sombra. */
  role: string;
  css: string;
  hex: string;
  opacity: number;
  /** Nome da variável ou do estilo ligado. */
  token?: string;
}

const px = (n: number) => `${Math.round(n * 100) / 100}px`;
const num = (n: number) => String(Math.round(n * 100) / 100);

export const TYPE_LABEL: Record<string, string> = {
  frame: 'Frame',
  group: 'Grupo',
  rect: 'Retângulo',
  ellipse: 'Elipse',
  line: 'Linha',
  polygon: 'Polígono',
  star: 'Estrela',
  path: 'Vetor',
  text: 'Texto',
  component: 'Componente',
  'component-set': 'Conjunto de variantes',
  boolean: 'Booleana',
  instance: 'Instância',
};

export const WEIGHT_NAME: Record<number, string> = {
  100: 'Thin',
  200: 'ExtraLight',
  300: 'Light',
  400: 'Regular',
  500: 'Medium',
  600: 'SemiBold',
  700: 'Bold',
  800: 'ExtraBold',
  900: 'Black',
};

export function weightName(w: number): string {
  const k = Math.round(w / 100) * 100;
  return WEIGHT_NAME[k] ?? String(w);
}

/** Cor CSS: hex quando opaca, rgba quando tem transparência. */
export function cssColor(hex: string, opacity = 1): string {
  const c = parseHex(hex);
  const a = Math.round(c.a * opacity * 1000) / 1000;
  const h = hex.slice(0, 7).toLowerCase();
  if (a >= 1) return h;
  return `rgba(${Math.round(c.r * 255)}, ${Math.round(c.g * 255)}, ${Math.round(c.b * 255)}, ${a})`;
}

const visible = <T extends { visible?: boolean }>(list: T[] | undefined) => (list ?? []).filter((x) => x.visible !== false);

function variableName(doc: ZalDocument, id: string | undefined): string | undefined {
  return id ? findVariable(doc, id)?.variable.name : undefined;
}

function gradientAngle(p: Extract<Paint, { stops: unknown }>, n: SceneNode): number {
  const h = p.handles ?? { from: { x: 0.5, y: 0 }, to: { x: 0.5, y: 1 } };
  const dx = (h.to.x - h.from.x) * n.width, dy = (h.to.y - h.from.y) * n.height;
  return Math.round(((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360);
}

/** Uma camada de fundo em CSS (as cores sólidas de uma lista viram gradientes de uma cor só). */
function paintCss(doc: ZalDocument, p: Paint, n: SceneNode, layered: boolean, modes: Record<string, string>): string {
  const r = resolvePaint(doc, p, modes);
  const op = r.opacity ?? 1;
  if (r.type === 'solid') {
    const c = cssColor(r.color, op);
    return layered ? `linear-gradient(${c}, ${c})` : c;
  }
  if (r.type === 'image') {
    const size = r.scaleMode === 'fit' ? 'contain' : r.scaleMode === 'stretch' ? '100% 100%' : r.scaleMode === 'tile' ? 'auto' : 'cover';
    return `url(imagem.png) center / ${size} ${r.scaleMode === 'tile' ? 'repeat' : 'no-repeat'}`;
  }
  const stops = r.stops.map((s) => `${cssColor(s.color, op)} ${Math.round(s.offset * 1000) / 10}%`).join(', ');
  if (r.type === 'linear') return `linear-gradient(${gradientAngle(r, n)}deg, ${stops})`;
  if (r.type === 'radial') return `radial-gradient(50% 50% at 50% 50%, ${stops})`;
  return `conic-gradient(from ${gradientAngle(r, n)}deg at 50% 50%, ${stops})`;
}

function shadowCss(e: Extract<Effect, { color: string }>): string {
  return `${e.type === 'inner-shadow' ? 'inset ' : ''}${px(e.x)} ${px(e.y)} ${px(e.blur)}${e.spread ? ` ${px(e.spread)}` : ''} ${cssColor(e.color)}`;
}

function padding(p: [number, number, number, number]): string {
  const [t, r, b, l] = p.map(px);
  if (t === b && r === l) return t === r ? t : `${t} ${r}`;
  if (r === l) return `${t} ${r} ${b}`;
  return `${t} ${r} ${b} ${l}`;
}

const JUSTIFY: Record<string, string> = { start: 'flex-start', center: 'center', end: 'flex-end', 'space-between': 'space-between' };
const ALIGN: Record<string, string> = { start: 'flex-start', center: 'center', end: 'flex-end', stretch: 'stretch', baseline: 'baseline' };

/** CSS que reproduz a camada. `parent`: o pai como aparece na tela (para posição e auto layout). */
export function cssFor(doc: ZalDocument, e: Entry, parent: SceneNode | undefined): CssLine[] {
  const n = e.node;
  const modes = doc.settings?.modes ?? {};
  const out: CssLine[] = [];
  const add = (prop: string, value: string, comment?: string) => out.push({ prop, value, comment });
  const inFlow = !!parent && 'layout' in parent && !!(parent as ContainerNode).layout && !n.absolute;
  const pl = inFlow ? (parent as ContainerNode).layout! : null;

  // tamanho e posição
  const sizing = n.sizing;
  if (pl && sizing?.horizontal === 'fill') pl.direction === 'horizontal' ? add('flex', '1 0 0') : add('align-self', 'stretch');
  else if (!(sizing?.horizontal === 'hug')) add('width', px(n.width));
  else add('width', 'fit-content', `${num(n.width)}px agora`);
  if (pl && sizing?.vertical === 'fill') pl.direction === 'vertical' ? add('flex', '1 0 0') : add('align-self', 'stretch');
  else if (!(sizing?.vertical === 'hug')) add('height', px(n.height));
  else add('height', 'fit-content', `${num(n.height)}px agora`);
  if (parent && !inFlow) {
    add('position', 'absolute');
    add('left', px(n.x));
    add('top', px(n.y));
  }
  if (n.rotation) add('transform', `rotate(${num(n.rotation)}deg)`);

  // auto layout
  const c = n as ContainerNode;
  if ('children' in n && c.layout) {
    const l = c.layout;
    add('display', 'flex');
    add('flex-direction', l.direction === 'horizontal' ? 'row' : 'column');
    if (l.wrap) add('flex-wrap', 'wrap');
    add('justify-content', JUSTIFY[l.justify] ?? 'flex-start');
    add('align-items', ALIGN[l.align] ?? 'flex-start');
    if (l.justify !== 'space-between' && l.gap) add('gap', l.wrap && l.crossGap !== undefined && l.crossGap !== l.gap ? `${px(l.crossGap)} ${px(l.gap)}` : px(l.gap));
    if (l.padding.some((p) => p)) add('padding', padding(l.padding));
  }

  const fills = visible(n.fills);
  const fillStyle = n.styles?.fill ? findStyle(doc, n.styles.fill)?.name : undefined;
  if (n.type === 'text') {
    const t = n as TextNode;
    const s = t.style;
    const solid = fills.find((f) => f.type === 'solid');
    if (solid) {
      const r = resolvePaint(doc, solid, modes) as Extract<Paint, { type: 'solid' }>;
      add('color', cssColor(r.color, r.opacity ?? 1), variableName(doc, solid.variable) ?? fillStyle);
    } else if (fills.length) add('background', fills.map((f) => paintCss(doc, f, n, true, modes)).reverse().join(', '), 'texto com gradiente: use background-clip: text');
    const textStyle = n.styles?.text ? findStyle(doc, n.styles.text)?.name : undefined;
    add('font-family', `'${s.family}'`, textStyle);
    add('font-size', px(s.size));
    add('font-weight', String(s.weight));
    if (s.italic) add('font-style', 'italic');
    add('line-height', typeof s.lineHeight === 'number' ? px(s.lineHeight) : 'normal');
    if (s.letterSpacing) add('letter-spacing', px(s.letterSpacing));
    if (s.align && s.align !== 'left') add('text-align', s.align);
    if (s.case && s.case !== 'none') add('text-transform', s.case === 'upper' ? 'uppercase' : s.case === 'lower' ? 'lowercase' : 'capitalize');
    if (s.decoration && s.decoration !== 'none') add('text-decoration', s.decoration === 'underline' ? 'underline' : 'line-through');
    if (s.maxLines && s.maxLines > 0) {
      add('display', '-webkit-box');
      add('-webkit-line-clamp', String(s.maxLines));
      add('-webkit-box-orient', 'vertical');
      add('overflow', 'hidden');
    }
  } else if (fills.length && n.type !== 'group') {
    const layered = fills.length > 1;
    const value = fills.map((f) => paintCss(doc, f, n, layered, modes)).reverse().join(', ');
    const solid = fills.length === 1 && fills[0].type === 'solid' ? fills[0] : undefined;
    add('background', value, (solid && variableName(doc, solid.variable)) ?? fillStyle);
  }

  // contorno
  const strokes = visible(n.strokes).filter((s) => s.paint.visible !== false);
  if (strokes.length && n.type !== 'text') {
    const s = strokes[strokes.length - 1];
    const r = resolvePaint(doc, s.paint, modes);
    const color = r.type === 'solid' ? cssColor(r.color, r.opacity ?? 1) : 'currentColor';
    const style = s.dash?.length ? 'dashed' : 'solid';
    const token = (s.paint.type === 'solid' && variableName(doc, s.paint.variable)) || (n.styles?.stroke ? findStyle(doc, n.styles.stroke)?.name : undefined);
    if (n.type === 'path' || n.type === 'line' || n.type === 'polygon' || n.type === 'star') add('stroke', color, `${num(s.width)}px — desenhe como SVG`);
    else if (s.sides) {
      for (const side of ['top', 'right', 'bottom', 'left'] as const) if (s.sides[side]) add(`border-${side}`, `${px(s.sides[side])} ${style} ${color}`, token);
    } else if (s.align === 'outside') add('outline', `${px(s.width)} ${style} ${color}`, token);
    else add('border', `${px(s.width)} ${style} ${color}`, token);
    if (s.align === 'inside' || s.sides) add('box-sizing', 'border-box');
  }

  // cantos
  if (n.type === 'ellipse') add('border-radius', '50%');
  else if (n.type !== 'text' && n.type !== 'group' && n.type !== 'line') {
    const r = radii(n);
    if (r.some((x) => x > 0)) add('border-radius', r.every((x) => x === r[0]) ? px(r[0]) : r.map(px).join(' '));
  }

  // efeitos
  const effects = visible(n.effects);
  const shadows = effects.filter((x): x is Extract<Effect, { color: string }> => x.type === 'drop-shadow' || x.type === 'inner-shadow');
  const effectStyle = n.styles?.effect ? findStyle(doc, n.styles.effect)?.name : undefined;
  if (shadows.length) {
    if (n.type === 'text') add('text-shadow', shadows.filter((s) => s.type === 'drop-shadow').map((s) => `${px(s.x)} ${px(s.y)} ${px(s.blur)} ${cssColor(s.color)}`).join(', '), effectStyle);
    else add('box-shadow', shadows.map(shadowCss).join(', '), effectStyle);
  }
  for (const x of effects) {
    if (x.type === 'layer-blur') add('filter', `blur(${px(x.radius / 2)})`);
    if (x.type === 'background-blur') add('backdrop-filter', `blur(${px(x.radius / 2)})`);
  }
  if ('children' in n && c.clip && n.type !== 'group') add('overflow', 'hidden');
  if (n.opacity !== undefined && n.opacity < 1) add('opacity', num(n.opacity));
  if (n.blendMode && n.blendMode !== 'normal') add('mix-blend-mode', n.blendMode);
  return out;
}

export function cssText(name: string, lines: CssLine[]): string {
  const sel = `.${name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'camada'}`;
  const body = lines.map((l) => `  ${l.prop}: ${l.value};${l.comment ? ` /* ${l.comment} */` : ''}`).join('\n');
  return `${sel} {\n${body}\n}`;
}

/** Cores usadas pela camada (preenchimento, contorno, sombras), com o nome do token quando houver. */
export function colorsOf(doc: ZalDocument, n: SceneNode): ColorInfo[] {
  const modes = doc.settings?.modes ?? {};
  const out: ColorInfo[] = [];
  const push = (role: string, p: Paint, token?: string) => {
    const r = resolvePaint(doc, p, modes);
    if (r.type === 'solid') out.push({ role, css: cssColor(r.color, r.opacity ?? 1), hex: r.color.slice(0, 7).toUpperCase(), opacity: Math.round(parseHex(r.color).a * (r.opacity ?? 1) * 100), token: variableName(doc, p.type === 'solid' ? p.variable : undefined) ?? token });
    else if (r.type !== 'image') for (const s of r.stops) out.push({ role: `${role} (gradiente)`, css: cssColor(s.color), hex: s.color.slice(0, 7).toUpperCase(), opacity: Math.round(parseHex(s.color).a * 100) });
  };
  const fillStyle = n.styles?.fill ? findStyle(doc, n.styles.fill)?.name : undefined;
  for (const f of visible(n.fills)) push(n.type === 'text' ? 'Texto' : 'Preenchimento', f, fillStyle);
  const strokeStyle = n.styles?.stroke ? findStyle(doc, n.styles.stroke)?.name : undefined;
  for (const s of visible(n.strokes)) push('Contorno', s.paint, strokeStyle);
  for (const e of visible(n.effects)) if ('color' in e) out.push({ role: 'Sombra', css: cssColor(e.color), hex: e.color.slice(0, 7).toUpperCase(), opacity: Math.round(parseHex(e.color).a * 100) });
  if (n.type === 'text') {
    for (const r of (n as TextNode).runs ?? []) if (r.color) out.push({ role: 'Trecho do texto', css: cssColor(r.color), hex: r.color.slice(0, 7).toUpperCase(), opacity: Math.round(parseHex(r.color).a * 100) });
  }
  return out;
}

/** Posição relativa a outra caixa (a tela). */
export function relative(r: Rect, to: Rect): Rect {
  return { x: r.x - to.x, y: r.y - to.y, width: r.width, height: r.height };
}
