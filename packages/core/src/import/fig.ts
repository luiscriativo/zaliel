// Importação de arquivos .fig (contêiner "fig-kiwi").
// O arquivo traz o próprio esquema; aqui os nós são convertidos para o modelo do Zaliel.
import type {
  AutoLayout,
  BlendMode,
  ComponentProperty,
  Constraints,
  ContainerNode,
  Effect,
  Expr,
  ExprOp,
  InstanceNode,
  InstanceOverride,
  Interaction,
  InteractionStep,
  LayoutGrid,
  LinkedLibrary,
  OverlayPosition,
  Page,
  Paint,
  PathNode,
  SceneNode,
  ShapeNode,
  Stroke,
  Style,
  TextNode,
  TextStyle,
  TextRun,
  Transition,
  Variable,
  VariableCollection,
  VariableValue,
} from '../types';
import { decodeMessage, decodeSchema, type KiwiValue } from './kiwi';
import { bakePath, countNodes, imageMime, makeAsset, newDocument, placement, rgbaHex, r2, weightFromStyle, Warnings, type FigmaLibraryInfo, type ImportResult, type ProgressFn } from './common';
import { walk } from '../document';
import { hashText } from '../file';
import { invert, parseHex, toHex } from '../util';
import { normalizeRuns, type RunAttrs } from '../text';
import { variantName } from '../components';
import { textStyleOf } from '../styles';
import { eachStep } from '../prototype';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = Record<string, any>;

export interface FigContainer {
  /** Esquema Kiwi já descomprimido. */
  schema: Uint8Array;
  /** Mensagem Kiwi já descomprimida. */
  data: Uint8Array;
  /** Imagens do arquivo: hash (hex) → bytes. */
  images: Record<string, Uint8Array>;
  /** Fundo da tela, quando o arquivo informa. */
  background?: string;
}

export interface Decompressors {
  inflateRaw: (b: Uint8Array) => Uint8Array;
  zstd?: (b: Uint8Array) => Uint8Array;
}

const ZIP = 0x04034b50;

/** Separa o arquivo .fig (solto ou dentro do .zip) em esquema, dados e imagens. */
export function readFigContainer(bytes: Uint8Array, z: Decompressors, readZip: (b: Uint8Array, inflate: (b: Uint8Array) => Uint8Array) => Map<string, Uint8Array>): FigContainer {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let fig = bytes;
  const images: Record<string, Uint8Array> = {};
  let background: string | undefined;
  if (bytes.length > 4 && view.getUint32(0, true) === ZIP) {
    const files = readZip(bytes, z.inflateRaw);
    const canvas = files.get('canvas.fig');
    if (!canvas) throw new Error('o arquivo compactado não tem o desenho (canvas.fig)');
    fig = canvas;
    for (const [name, data] of files) if (name.startsWith('images/')) images[name.slice(7)] = data;
    const meta = files.get('meta.json');
    if (meta) {
      try {
        const m = JSON.parse(new TextDecoder().decode(meta));
        if (m?.client_meta?.background_color) background = rgbaHex(m.client_meta.background_color);
      } catch {
        /* meta opcional */
      }
    }
  }
  const head = new TextDecoder().decode(fig.subarray(0, 8));
  if (head !== 'fig-kiwi' && head !== 'fig-jam.') throw new Error('não é um arquivo .fig reconhecido');
  const fv = new DataView(fig.buffer, fig.byteOffset, fig.byteLength);
  const chunks: Uint8Array[] = [];
  let off = 12;
  while (off + 4 <= fig.length) {
    const len = fv.getUint32(off, true);
    chunks.push(fig.subarray(off + 4, off + 4 + len));
    off += 4 + len;
  }
  if (chunks.length < 2) throw new Error('arquivo .fig incompleto');
  const unpack = (c: Uint8Array) => {
    if (c[0] === 0x28 && c[1] === 0xb5 && c[2] === 0x2f && c[3] === 0xfd) {
      if (!z.zstd) throw new Error('este arquivo usa compressão zstd, que não está disponível aqui');
      return z.zstd(c);
    }
    return z.inflateRaw(c);
  };
  return { schema: unpack(chunks[0]), data: unpack(chunks[1]), images, background };
}

// ── Conversão ────────────────────────────────────────────────────────────────

const key = (g: any): string => (g ? `${g.sessionID}:${g.localID}` : '');
const r4 = (v: number) => Math.round(v * 10000) / 10000;
const BLEND: Record<string, BlendMode> = {
  NORMAL: 'normal', PASS_THROUGH: 'normal', MULTIPLY: 'multiply', SCREEN: 'screen', OVERLAY: 'overlay', DARKEN: 'darken', LIGHTEN: 'lighten',
  COLOR_DODGE: 'color-dodge', LINEAR_DODGE: 'color-dodge', COLOR_BURN: 'color-burn', LINEAR_BURN: 'color-burn', HARD_LIGHT: 'hard-light', SOFT_LIGHT: 'soft-light',
  DIFFERENCE: 'difference', EXCLUSION: 'exclusion', HUE: 'hue', SATURATION: 'saturation', COLOR: 'color', LUMINOSITY: 'luminosity',
};
const H_CONSTRAINT: Record<string, Constraints['horizontal']> = { MIN: 'left', MAX: 'right', CENTER: 'center', STRETCH: 'left-right', SCALE: 'scale' };
const V_CONSTRAINT: Record<string, Constraints['vertical']> = { MIN: 'top', MAX: 'bottom', CENTER: 'center', STRETCH: 'top-bottom', SCALE: 'scale' };
const TRANSITIONS: Record<string, Transition> = {
  INSTANT_TRANSITION: 'instant', DISSOLVE: 'dissolve', SMART_ANIMATE: 'dissolve', SCROLL_ANIMATE: 'dissolve',
  SLIDE_FROM_RIGHT: 'slide-left', SLIDE_FROM_LEFT: 'slide-right', SLIDE_FROM_BOTTOM: 'slide-up', SLIDE_FROM_TOP: 'slide-down',
  PUSH_FROM_RIGHT: 'slide-left', PUSH_FROM_LEFT: 'slide-right', PUSH_FROM_BOTTOM: 'slide-up', PUSH_FROM_TOP: 'slide-down',
  MOVE_FROM_RIGHT: 'slide-left', MOVE_FROM_LEFT: 'slide-right', MOVE_FROM_BOTTOM: 'slide-up', MOVE_FROM_TOP: 'slide-down',
};
// campos de um estilo de texto do Figma que valem para a camada ligada a ele
const TEXT_STYLE_FIELDS = ['fontName', 'fontSize', 'lineHeight', 'letterSpacing', 'textCase', 'textDecoration', 'paragraphSpacing', 'leadingTrim'];

// campos de override que mudam o estilo do texto, o auto layout, os cantos e o contorno
const TEXT_KEYS = ['fontSize', 'fontName', 'letterSpacing', 'lineHeight', 'textAlignHorizontal', 'textAlignVertical', 'textDecoration', 'textCase', 'maxLines', 'textTruncation'];
const LAYOUT_KEYS = ['stackMode', 'stackSpacing', 'stackHorizontalPadding', 'stackVerticalPadding', 'stackPaddingRight', 'stackPaddingBottom', 'stackPrimaryAlignItems', 'stackCounterAlignItems', 'stackWrap', 'stackCounterSpacing', 'stackReverseZIndex'];
const RADIUS_KEYS = ['cornerRadius', 'rectangleCornerRadiiIndependent', 'rectangleTopLeftCornerRadius', 'rectangleTopRightCornerRadius', 'rectangleBottomRightCornerRadius', 'rectangleBottomLeftCornerRadius'];
const STROKE_KEYS = ['strokeWeight', 'strokeAlign', 'borderStrokeWeightsIndependent', 'borderTopWeight', 'borderRightWeight', 'borderBottomWeight', 'borderLeftWeight'];

// valor de um campo que o conversor omite quando é o padrão (o override precisa dele explícito)
const DEFAULTS: Record<string, unknown> = { align: 'left', verticalAlign: 'top', decoration: 'none', case: 'none', italic: false, letterSpacing: 0, maxLines: 0, wrap: false, crossGap: 0 };

/** Campos de `after` diferentes de `before` (undefined se nada mudou). */
function changed<T extends object>(before: T, after: T): Partial<T> | undefined {
  const out: Partial<T> = {};
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)]) as Set<keyof T>) {
    if (JSON.stringify(before[k]) === JSON.stringify(after[k])) continue;
    const v = after[k] === undefined ? DEFAULTS[k as string] : after[k];
    if (v !== undefined) out[k] = v as T[keyof T];
  }
  return Object.keys(out).length ? out : undefined;
}

// gatilhos do Figma → Zaliel (mouse down/up viram pressionar/clicar)
const TRIGGERS: Record<string, Interaction['trigger']> = {
  ON_CLICK: 'click', ON_PRESS: 'press', ON_HOVER: 'hover', MOUSE_ENTER: 'mouse-enter', MOUSE_LEAVE: 'mouse-leave',
  AFTER_TIMEOUT: 'after-delay', MOUSE_DOWN: 'press', MOUSE_UP: 'click', DRAG: 'drag',
};
// id que o Figma usa para "nenhum destino"
const NO_NODE = 4294967295;
// funções das expressões de variáveis do Figma → Zaliel
const EXPR_OPS: Record<string, ExprOp> = {
  ADDITION: 'add', SUBTRACTION: 'subtract', MULTIPLICATION: 'multiply', DIVISION: 'divide', EQUALS: 'equals', NOT_EQUAL: 'not-equals',
  LESS_THAN: 'less', LESS_THAN_OR_EQUAL: 'less-equal', GREATER_THAN: 'greater', GREATER_THAN_OR_EQUAL: 'greater-equal',
  AND: 'and', OR: 'or', NOT: 'not', NEGATE: 'negate', IS_TRUTHY: 'truthy', STRINGIFY: 'text',
};
// propriedades com variável ligada (variableConsumptionMap) que a apresentação acompanha
const BIND_FIELDS: Record<string, string> = { VISIBLE: 'visible', TEXT_DATA: 'text', WIDTH: 'width', HEIGHT: 'height' };
const OVERLAY_POSITION: Record<string, OverlayPosition> = {
  CENTER: 'center', TOP_LEFT: 'top-left', TOP_CENTER: 'top', TOP_RIGHT: 'top-right', LEFT: 'left', RIGHT: 'right',
  BOTTOM_LEFT: 'bottom-left', BOTTOM_CENTER: 'bottom', BOTTOM_RIGHT: 'bottom-right',
};

/** Caminho SVG a partir de um blob de comandos de geometria (comando + floats LE). */
export function commandsToPath(blob: Uint8Array): string {
  const v = new DataView(blob.buffer, blob.byteOffset, blob.byteLength);
  const out: string[] = [];
  const f = (o: number) => String(Math.round(v.getFloat32(o, true) * 1000) / 1000);
  let i = 0;
  while (i < blob.length) {
    const cmd = blob[i++];
    if (cmd === 0) out.push('Z');
    else if (cmd === 1) { out.push(`M${f(i)} ${f(i + 4)}`); i += 8; }
    else if (cmd === 2) { out.push(`L${f(i)} ${f(i + 4)}`); i += 8; }
    else if (cmd === 3) { out.push(`Q${f(i)} ${f(i + 4)} ${f(i + 8)} ${f(i + 12)}`); i += 16; }
    else if (cmd === 4) { out.push(`C${f(i)} ${f(i + 4)} ${f(i + 8)} ${f(i + 12)} ${f(i + 16)} ${f(i + 20)}`); i += 24; }
    else break;
  }
  return out.join(' ');
}

/**
 * Caminho central de uma rede de vetores (vértices + segmentos com tangentes),
 * escalado para o tamanho da camada. Usado para traços abertos.
 */
export function vectorNetworkToPath(blob: Uint8Array, sx: number, sy: number): string {
  const v = new DataView(blob.buffer, blob.byteOffset, blob.byteLength);
  const nv = v.getUint32(0, true), ns = v.getUint32(4, true);
  if (12 + nv * 12 + ns * 28 > blob.length) return '';
  const vx: number[] = [], vy: number[] = [];
  let o = 12;
  for (let i = 0; i < nv; i++, o += 12) {
    vx.push(v.getFloat32(o + 4, true) * sx);
    vy.push(v.getFloat32(o + 8, true) * sy);
  }
  const r = (n: number) => String(Math.round(n * 1000) / 1000);
  const out: string[] = [];
  let last = -1, first = -1;
  for (let i = 0; i < ns; i++, o += 28) {
    const a = v.getUint32(o + 4, true), b = v.getUint32(o + 16, true);
    if (a >= nv || b >= nv) continue;
    const t1x = v.getFloat32(o + 8, true) * sx, t1y = v.getFloat32(o + 12, true) * sy;
    const t2x = v.getFloat32(o + 20, true) * sx, t2y = v.getFloat32(o + 24, true) * sy;
    if (a !== last) {
      out.push(`M${r(vx[a])} ${r(vy[a])}`);
      first = a;
    }
    if (t1x || t1y || t2x || t2y) out.push(`C${r(vx[a] + t1x)} ${r(vy[a] + t1y)} ${r(vx[b] + t2x)} ${r(vy[b] + t2y)} ${r(vx[b])} ${r(vy[b])}`);
    else out.push(`L${r(vx[b])} ${r(vy[b])}`);
    if (b === first) out.push('Z');
    last = b;
  }
  return out.join(' ');
}

/**
 * Campos que a conversão não usa: dados derivados (glifos, layout pré-calculado), histórico
 * e dados de plugins. Pulá-los na leitura deixa arquivos grandes várias vezes mais rápidos.
 */
export const FIG_SKIP = [
  'derivedTextData', 'derivedSymbolData', 'editInfo', 'pluginData', 'pluginRelaunchData', 'fontMetaData', 'glyphs', 'baselines',
  'decorations', 'minimalGlyphs', 'emojiImageSet', 'libraryMoveHistory', 'parameterConsumptionMap', 'fontVariations', 'layoutSize',
  'logicalIndexToCharacterOffsetMap', 'fallbackFonts', 'ancestorPathBeforeDeletion', 'sharedPluginData', 'annotations', 'measurements',
];

/** Converte um .fig já separado (veja `readFigContainer`) num documento do Zaliel. */
export function figToDocument(input: FigContainer, name: string, progress?: ProgressFn): ImportResult {
  progress?.({ stage: 'decode' });
  const schema = decodeSchema(input.schema);
  const msg = decodeMessage(schema, input.data, 'Message', FIG_SKIP) as N;
  return convertMessage(msg, input.images, name, input.background, progress);
}

export function convertMessage(msg: N, images: Record<string, Uint8Array>, name: string, background?: string, progress?: ProgressFn): ImportResult {
  const warn = new Warnings();
  // camada sendo convertida: cada aviso guarda onde aconteceu (para localizar depois)
  let currentNode: string | undefined;
  const note = (text: string) => warn.add(text, currentNode);
  const fonts = new Set<string>();
  const counts: Record<string, number> = {};
  const blobs: Uint8Array[] = ((msg.blobs ?? []) as N[]).map((b) => b.bytes as Uint8Array);
  const all = ((msg.nodeChanges ?? []) as N[]).filter((n) => n.phase !== 'REMOVED' && n.guid);
  const byId = new Map<string, N>();
  for (const n of all) byId.set(key(n.guid), n);
  const kids = new Map<string, N[]>();
  for (const n of all) {
    const p = key(n.parentIndex?.guid);
    if (!p) continue;
    let l = kids.get(p);
    if (!l) kids.set(p, (l = []));
    l.push(n);
  }
  for (const l of kids.values()) l.sort((a, b) => (a.parentIndex.position < b.parentIndex.position ? -1 : a.parentIndex.position > b.parentIndex.position ? 1 : 0));
  const childrenOf = (n: N) => kids.get(key(n.guid)) ?? [];
  // chaves de biblioteca (assetRef) → guid local
  const byAssetKey = new Map<string, string>();
  for (const n of all) if (typeof n.key === 'string') byAssetKey.set(n.key, key(n.guid));
  const refId = (r: any): string | undefined => (r?.guid ? key(r.guid) : r?.assetRef?.key ? byAssetKey.get(r.assetRef.key) : undefined);

  // ── Bibliotecas externas ──
  // O Figma guarda dentro do arquivo uma cópia dos componentes e variáveis de bibliotecas que ele usa.
  // Cada cópia traz o id que tem no arquivo de origem (publishID; overrideKey nas camadas de dentro):
  // com ele os ids ficam iguais em todos os arquivos que usam a mesma biblioteca.
  const ids = new Map<string, string>(); // guid → id no Zaliel (só o que muda)
  const symbolLib = new Map<string, string>(); // guid do componente → chave da biblioteca
  const libIdOf = (lk: string) => `figma-${lk.replace(/^lk-/, '').slice(0, 16)}`;
  // cópias de versões diferentes do mesmo componente recebem o mesmo id (fica a mais nova, veja abaixo)
  const assignLib = (n: N, lk: string, src: any) => {
    const tag = lk.replace(/^lk-/, '').slice(0, 8);
    ids.set(key(n.guid), src ? `${tag}~${key(src)}` : `${tag}~g${key(n.guid)}`);
  };
  const libDescendants = (n: N, lk: string) => {
    for (const c of childrenOf(n)) {
      if (c.sourceLibraryKey === lk && c.publishID) assignLib(c, lk, c.publishID);
      else assignLib(c, lk, c.overrideKey);
      if (c.type === 'SYMBOL') symbolLib.set(key(c.guid), lk);
      libDescendants(c, lk);
    }
  };
  for (const n of all) {
    const lk = n.sourceLibraryKey as string | undefined;
    if (!lk) continue;
    if (n.type === 'VARIABLE' || n.type === 'VARIABLE_SET') assignLib(n, lk, n.publishID);
    else if ((n.type === 'SYMBOL' || n.type === 'FRAME') && !byId.get(key(n.parentIndex?.guid))?.sourceLibraryKey) {
      assignLib(n, lk, n.publishID);
      if (n.type === 'SYMBOL') symbolLib.set(key(n.guid), lk);
      libDescendants(n, lk);
    }
  }
  const nid = (guid: string) => ids.get(guid) ?? guid;
  /** Biblioteca de um componente (pelo guid); undefined = componente do próprio arquivo. */
  const libOfSymbol = (guid: string) => {
    const lk = symbolLib.get(guid);
    return lk ? libIdOf(lk) : undefined;
  };
  // biblioteca da camada que está sendo convertida (as instâncias de dentro não repetem a própria biblioteca)
  let convertingLib: string | undefined;
  const instanceLib = (guid: string) => {
    const lib = libOfSymbol(guid);
    return lib && lib !== convertingLib ? lib : undefined;
  };

  // ── Variáveis ──
  const collections = new Map<string, VariableCollection>();
  const collectionLib = new Map<VariableCollection, string>(); // coleção → chave da biblioteca de origem
  for (const n of all) {
    if (n.type !== 'VARIABLE_SET') continue;
    const modes = ((n.variableSetModes ?? []) as N[]).map((m) => ({ id: key(m.id), name: String(m.name ?? 'Modo') }));
    if (!modes.length) modes.push({ id: 'padrao', name: 'Padrão' });
    // cópias da mesma coleção de biblioteca (versões diferentes) viram uma só
    const same = [...collections.values()].find((c) => c.id === nid(key(n.guid)));
    if (same) {
      for (const m of modes) if (!same.modes.some((x) => x.id === m.id)) same.modes.push(m);
      collections.set(key(n.guid), same);
      continue;
    }
    const col: VariableCollection = { id: nid(key(n.guid)), name: n.name || 'Variáveis', modes, defaultMode: modes[0].id, variables: [] };
    collections.set(key(n.guid), col);
    if (n.sourceLibraryKey) collectionLib.set(col, n.sourceLibraryKey);
  }
  const variableIds = new Set<string>();
  const variableVersion = new Map<string, number[]>();
  const varRef = (r: any) => {
    const g = refId(r);
    return g ? nid(g) : undefined;
  };
  for (const n of all) {
    if (n.type !== 'VARIABLE') continue;
    const setId = refId(n.variableSetID);
    const col = setId ? collections.get(setId) : undefined;
    if (!col) continue;
    const type = n.variableResolvedType === 'COLOR' ? 'color' : n.variableResolvedType === 'FLOAT' ? 'number' : n.variableResolvedType === 'BOOLEAN' ? 'boolean' : 'string';
    const values: Record<string, VariableValue> = {};
    for (const e of (n.variableDataValues?.entries ?? []) as N[]) {
      const val = e.variableData?.value ?? {};
      let out: VariableValue | undefined;
      if (val.alias) {
        const a = varRef(val.alias);
        if (a) out = { alias: a };
      } else if (val.colorValue) out = rgbaHex(val.colorValue);
      else if (typeof val.floatValue === 'number') out = r2(val.floatValue);
      else if (typeof val.boolValue === 'boolean') out = val.boolValue;
      else if (typeof val.textValue === 'string') out = val.textValue;
      if (out !== undefined) values[key(e.modeID)] = out;
    }
    if (!Object.keys(values).length) continue;
    // modo padrão sempre preenchido
    if (!(col.defaultMode in values)) values[col.defaultMode] = Object.values(values)[0];
    const v = { id: nid(key(n.guid)), name: n.name || 'variável', type, values } as Variable;
    // versões diferentes da mesma variável de biblioteca: fica a mais nova
    const ver = (/^(\d+):(\d+)$/.exec(String(n.version ?? '')) ?? [0, 0, 0]).slice(1).map(Number);
    const at = col.variables.findIndex((x) => x.id === v.id);
    if (at >= 0) {
      const old = variableVersion.get(v.id) ?? [0, 0];
      if (ver[0] > old[0] || (ver[0] === old[0] && ver[1] > old[1])) {
        col.variables[at] = v;
        variableVersion.set(v.id, ver);
      }
      continue;
    }
    col.variables.push(v);
    variableVersion.set(v.id, ver);
    variableIds.add(v.id);
  }

  // ── Imagens ──
  const assets: Record<string, ReturnType<typeof makeAsset> & object> = {};
  const assetFor = (hash: unknown): string | null => {
    if (!(hash instanceof Uint8Array)) return null;
    const hex = Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('');
    if (assets[hex]) return hex;
    const bytes = images[hex];
    if (!bytes || !imageMime(bytes)) return null;
    const a = makeAsset(bytes);
    if (!a) return null;
    assets[hex] = a;
    return hex;
  };

  // ── Pinturas, contornos e efeitos ──
  const paint = (p: N, colorAlias = true): Paint | null => {
    const common: Partial<Paint> = {};
    if (p.visible === false) common.visible = false;
    if (typeof p.opacity === 'number' && p.opacity < 1) common.opacity = r2(p.opacity * 1000) / 1000;
    if (p.blendMode && BLEND[p.blendMode] && BLEND[p.blendMode] !== 'normal') common.blendMode = BLEND[p.blendMode];
    switch (p.type) {
      case 'SOLID': {
        const out: Paint = { type: 'solid', color: rgbaHex(p.color), ...common } as Paint;
        const v = colorAlias ? varRef(p.colorVar?.value?.alias) : undefined;
        if (v && variableIds.has(v)) (out as Extract<Paint, { type: 'solid' }>).variable = v;
        return out;
      }
      case 'GRADIENT_LINEAR':
      case 'GRADIENT_RADIAL':
      case 'GRADIENT_ANGULAR':
      case 'GRADIENT_DIAMOND': {
        const t = p.transform ?? { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 };
        const inv = invert([t.m00, t.m10, t.m01, t.m11, t.m02, t.m12]);
        const at = (x: number, y: number) => ({ x: r2((inv[0] * x + inv[2] * y + inv[4]) * 1000) / 1000, y: r2((inv[1] * x + inv[3] * y + inv[5]) * 1000) / 1000 });
        const linear = p.type === 'GRADIENT_LINEAR';
        const handles = linear ? { from: at(0, 0.5), to: at(1, 0.5) } : { from: at(0.5, 0.5), to: at(1, 0.5) };
        const stops = ((p.stops ?? []) as N[]).map((s) => ({ offset: r2((s.position ?? 0) * 1000) / 1000, color: rgbaHex(s.color) }));
        if (p.type === 'GRADIENT_DIAMOND') note('Gradientes em losango viraram radiais');
        return { type: linear ? 'linear' : p.type === 'GRADIENT_ANGULAR' ? 'angular' : 'radial', stops, handles, ...common } as Paint;
      }
      case 'IMAGE': {
        const asset = assetFor(p.image?.hash);
        if (!asset) {
          note('Imagens que não estavam guardadas no arquivo ficaram de fora');
          return null;
        }
        const mode = p.imageScaleMode === 'FIT' ? 'fit' : p.imageScaleMode === 'TILE' ? 'tile' : p.imageScaleMode === 'STRETCH' ? 'stretch' : 'fill';
        // "Crop" do Figma: STRETCH com matriz que leva a caixa (0..1) para a parte da imagem que aparece
        const t = p.transform;
        const crop = mode === 'stretch' && t && !t.m01 && !t.m10 && t.m00 > 0 && t.m11 > 0 && (t.m00 !== 1 || t.m11 !== 1 || Math.abs(t.m02) > 1e-6 || Math.abs(t.m12) > 1e-6)
          ? { x: r4(t.m02), y: r4(t.m12), width: r4(t.m00), height: r4(t.m11) }
          : undefined;
        return { type: 'image', asset, scaleMode: mode, ...(crop ? { crop } : {}), ...common } as Paint;
      }
      default:
        if (p.type) note(`Pinturas do tipo ${String(p.type).toLowerCase()} foram ignoradas`);
        return null;
    }
  };
  const paints = (list: unknown): Paint[] => ((list ?? []) as N[]).map((p) => paint(p)).filter(Boolean) as Paint[];
  const strokes = (n: N): Stroke[] | undefined => {
    const list = paints(n.strokePaints);
    const independent = n.borderStrokeWeightsIndependent && (n.borderTopWeight || n.borderRightWeight || n.borderBottomWeight || n.borderLeftWeight);
    if (!list.length || (!n.strokeWeight && !independent)) return undefined;
    const align = n.strokeAlign === 'INSIDE' ? 'inside' : n.strokeAlign === 'OUTSIDE' ? 'outside' : 'center';
    const cap = n.strokeCap === 'ROUND' ? 'round' : n.strokeCap === 'SQUARE' ? 'square' : undefined;
    const join = n.strokeJoin === 'ROUND' ? 'round' : n.strokeJoin === 'BEVEL' ? 'bevel' : undefined;
    const dash = Array.isArray(n.dashPattern) && n.dashPattern.length ? (n.dashPattern as number[]).map(r2) : undefined;
    // "Individual strokes" do Figma: espessura própria em cada lado
    const sides = n.borderStrokeWeightsIndependent
      ? { top: r2(n.borderTopWeight ?? 0), right: r2(n.borderRightWeight ?? 0), bottom: r2(n.borderBottomWeight ?? 0), left: r2(n.borderLeftWeight ?? 0) }
      : undefined;
    return list.map((p) => ({ paint: p, width: r2(n.strokeWeight), align, ...(sides ? { sides } : {}), ...(cap ? { cap } : {}), ...(join ? { join } : {}), ...(dash ? { dash } : {}) }) as Stroke);
  };
  const effects = (list: unknown): Effect[] | undefined => {
    const out: Effect[] = [];
    for (const e of (list ?? []) as N[]) {
      const visible = e.visible === false ? { visible: false as const } : {};
      if (e.type === 'DROP_SHADOW' || e.type === 'INNER_SHADOW') {
        out.push({ type: e.type === 'DROP_SHADOW' ? 'drop-shadow' : 'inner-shadow', color: rgbaHex(e.color), x: r2(e.offset?.x ?? 0), y: r2(e.offset?.y ?? 0), blur: r2(e.radius ?? 0), ...(e.spread ? { spread: r2(e.spread) } : {}), ...visible });
      } else if (e.type === 'FOREGROUND_BLUR' || e.type === 'BACKGROUND_BLUR') {
        out.push({ type: e.type === 'FOREGROUND_BLUR' ? 'layer-blur' : 'background-blur', radius: r2(e.radius ?? 0), ...visible });
      }
    }
    return out.length ? out : undefined;
  };

  // ── Estilos ──
  const styles: Style[] = [];
  for (const n of all) {
    if (!n.styleType) continue;
    const id = key(n.guid);
    const nameS = n.name || 'Estilo';
    if (n.styleType === 'FILL') {
      const list = paints(n.fillPaints);
      if (list.length) styles.push({ id, name: nameS, type: 'color', paints: list });
    } else if (n.styleType === 'TEXT') styles.push({ id, name: nameS, type: 'text', text: textStyleOf(textStyle(n)) });
    else if (n.styleType === 'EFFECT') {
      const fx = effects(n.effects);
      if (fx) styles.push({ id, name: nameS, type: 'effect', effects: fx });
    }
  }
  const styleRef = (r: any) => {
    const id = refId(r);
    return id && styles.some((s) => s.id === id) ? id : undefined;
  };

  /**
   * O Figma desenha pelo estilo ligado, não pela cópia guardada na camada (que pode estar
   * desatualizada): os campos do estilo valem por cima. Estilos que não vieram no arquivo deixam a cópia.
   */
  const styleNode = (r: any): N | undefined => {
    const id = refId(r);
    const s = id ? byId.get(id) : undefined;
    return s?.styleType ? s : undefined;
  };
  const withStyles = (n: N): N => {
    let out = n;
    const fill = styleNode(n.styleIdForFill);
    if (fill?.fillPaints) out = { ...out, fillPaints: fill.fillPaints };
    const stroke = styleNode(n.styleIdForStrokeFill);
    if (stroke?.fillPaints) out = { ...out, strokePaints: stroke.fillPaints };
    const effect = styleNode(n.styleIdForEffect);
    if (effect?.effects) out = { ...out, effects: effect.effects };
    const text = styleNode(n.styleIdForText);
    if (text) for (const k of TEXT_STYLE_FIELDS) if (text[k] !== undefined) out = { ...out, [k]: text[k] };
    return out;
  };

  function textStyle(n: N): TextStyle {
    const size = n.fontSize ?? 12;
    const st: TextStyle = { family: n.fontName?.family || 'Inter', weight: weightFromStyle(n.fontName?.style), size: r2(size) };
    if (/italic|oblique/i.test(n.fontName?.style ?? '')) st.italic = true;
    const lh = n.lineHeight;
    if (lh && lh.units === 'PIXELS' && lh.value) st.lineHeight = r2(lh.value);
    else if (lh && lh.units === 'PERCENT' && lh.value && lh.value !== 100) st.lineHeight = r2((size * lh.value) / 100);
    else if (lh && lh.units === 'RAW' && lh.value) st.lineHeight = r2(size * lh.value);
    else st.lineHeight = 'auto';
    const ls = n.letterSpacing;
    if (ls?.value) st.letterSpacing = r2(ls.units === 'PERCENT' ? (size * ls.value) / 100 : ls.value);
    const align = { LEFT: 'left', CENTER: 'center', RIGHT: 'right', JUSTIFIED: 'justify' }[n.textAlignHorizontal as string];
    if (align && align !== 'left') st.align = align as TextStyle['align'];
    const valign = { TOP: 'top', CENTER: 'middle', BOTTOM: 'bottom' }[n.textAlignVertical as string];
    if (valign && valign !== 'top') st.verticalAlign = valign as TextStyle['verticalAlign'];
    if (n.textDecoration === 'UNDERLINE') st.decoration = 'underline';
    if (n.textDecoration === 'STRIKETHROUGH') st.decoration = 'strikethrough';
    const kase = { UPPER: 'upper', LOWER: 'lower', TITLE: 'title' }[n.textCase as string];
    if (kase) st.case = kase as TextStyle['case'];
    // “Truncate text”: corta com reticências no limite de linhas ou, sem limite, no que cabe na altura da caixa
    if (n.textTruncation === 'ENDING') {
      const line = typeof st.lineHeight === 'number' ? st.lineHeight : st.size * 1.2;
      const fit = n.textAutoResize === 'HEIGHT' || n.textAutoResize === 'WIDTH_AND_HEIGHT' ? 0 : Math.max(1, Math.floor(((n.size?.y ?? line) + 1) / line));
      const lines = n.maxLines > 0 ? n.maxLines : fit;
      if (lines > 0) st.maxLines = lines;
    }
    return st;
  }

  /** Trechos com estilo próprio: cada letra aponta (characterStyleIDs) para uma linha da tabela de estilos. */
  function textRuns(n: N, base: TextStyle, text: string): TextRun[] {
    const ids = (n.textData?.characterStyleIDs ?? []) as number[];
    const table = (n.textData?.styleOverrideTable ?? []) as N[];
    if (!ids.length || !table.length) return [];
    const byStyle = new Map(table.map((o) => [o.styleID as number, o]));
    const runs: TextRun[] = [];
    const end = Math.min(ids.length, text.length);
    for (let i = 0; i < end; ) {
      let j = i + 1;
      while (j < end && ids[j] === ids[i]) j++;
      const o = ids[i] ? byStyle.get(ids[i]) : undefined;
      if (o) runs.push({ start: i, end: j, ...runAttrs(o, base) });
      i = j;
    }
    return normalizeRuns(runs, text.length, base);
  }

  function runAttrs(o: N, base: TextStyle): RunAttrs {
    const a: RunAttrs = {};
    if (o.fontName?.family) {
      a.family = o.fontName.family;
      fonts.add(a.family!);
    }
    if (o.fontName?.style) {
      a.weight = weightFromStyle(o.fontName.style);
      a.italic = /italic|oblique/i.test(o.fontName.style);
    }
    if (typeof o.fontSize === 'number') a.size = r2(o.fontSize);
    if (o.textDecoration) a.decoration = o.textDecoration === 'UNDERLINE' ? 'underline' : o.textDecoration === 'STRIKETHROUGH' ? 'strikethrough' : 'none';
    const ls = o.letterSpacing;
    if (typeof ls?.value === 'number') a.letterSpacing = r2(ls.units === 'PERCENT' ? ((a.size ?? base.size) * ls.value) / 100 : ls.value);
    if (o.fillPaints) {
      const list = paints(o.fillPaints).filter((p) => p.visible !== false);
      const solid = list.find((p) => p.type === 'solid') as Extract<Paint, { type: 'solid' }> | undefined;
      if (solid) {
        const c = parseHex(solid.color);
        a.color = toHex({ ...c, a: c.a * (solid.opacity ?? 1) });
      }
      if (list.some((p) => p.type !== 'solid')) note('Trechos de texto com degradê ou imagem ficaram com cor sólida');
    }
    return a;
  }

  // ── Propriedades de componente (ids de definições filhas apontam para a do conjunto) ──
  const propAlias = new Map<string, string>();
  for (const n of all) for (const d of (n.componentPropDefs ?? []) as N[]) if (d.parentPropDefId) propAlias.set(key(d.id), key(d.parentPropDefId));
  const propId = (g: any) => {
    let k = key(g);
    for (let i = 0; i < 8 && propAlias.has(k); i++) k = propAlias.get(k)!;
    return k;
  };
  const propDefs = (n: N): ComponentProperty[] | undefined => {
    const out: ComponentProperty[] = [];
    for (const d of (n.componentPropDefs ?? []) as N[]) {
      if (d.parentPropDefId || !d.name) continue;
      const id = key(d.id);
      const iv = d.initialValue ?? {};
      if (d.type === 'BOOL') out.push({ id, name: d.name, type: 'boolean', default: iv.boolValue !== false });
      else if (d.type === 'TEXT') out.push({ id, name: d.name, type: 'text', default: iv.textValue?.characters ?? '' });
      else if (d.type === 'INSTANCE_SWAP' && iv.guidValue) {
        const lib = instanceLib(key(iv.guidValue));
        out.push({ id, name: d.name, type: 'swap', default: nid(key(iv.guidValue)), ...(lib ? { library: lib } : {}) });
      }
    }
    return out.length ? out : undefined;
  };

  // overrideKey → guid, por componente (para levar os overrides das instâncias)
  const overrideMaps = new Map<string, Map<string, string>>();
  const overrideMap = (symbolId: string) => {
    let m = overrideMaps.get(symbolId);
    if (m) return m;
    m = new Map();
    const sym = byId.get(symbolId);
    const visit = (n: N) => childrenOf(n).forEach((c) => {
      m!.set(key(c.overrideKey ?? c.guid), key(c.guid));
      m!.set(key(c.guid), key(c.guid));
      visit(c);
    });
    if (sym) visit(sym);
    overrideMaps.set(symbolId, m);
    return m;
  };
  /** Caminho do override: guids das camadas (no arquivo) e o mesmo caminho com os ids do Zaliel. */
  const overridePath = (symbolId: string, guids: N[]): { last: string; path: string } | null => {
    const found: string[] = [];
    let cur = symbolId;
    for (let i = 0; i < guids.length; i++) {
      const id = overrideMap(cur).get(key(guids[i]));
      if (!id) return null;
      found.push(id);
      const n = byId.get(id);
      if (i < guids.length - 1) {
        if (n?.type !== 'INSTANCE') return null;
        cur = key(n.symbolData?.symbolID);
      }
    }
    return { last: found[found.length - 1], path: found.map(nid).join('/') };
  };

  // ── Nós ──
  const screens = new Set<string>(); // frames do topo das páginas (destinos do protótipo)

  const base = (n: N, w: number, h: number, parentLayout: boolean): Partial<SceneNode> & { x: number; y: number; width: number; height: number } => {
    const t = n.transform ?? { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 };
    const pl = placement([t.m00, t.m10, t.m01, t.m11, t.m02, t.m12], w, h);
    const out: Partial<SceneNode> & { x: number; y: number; width: number; height: number } = { x: pl.x, y: pl.y, width: r2(w), height: r2(h) };
    if (pl.rotation) out.rotation = pl.rotation;
    if (pl.flipped) out.flipX = true; // vetores levam o espelhamento para o desenho (veja pathFrom)
    if (n.visible === false) out.visible = false;
    if (n.locked) out.locked = true;
    if (typeof n.opacity === 'number' && n.opacity < 1) out.opacity = r2(n.opacity * 1000) / 1000;
    const blend = BLEND[n.blendMode as string];
    if (blend && blend !== 'normal') out.blendMode = blend;
    const fx = effects(n.effects);
    if (fx) out.effects = fx;
    if (parentLayout && n.stackPositioning === 'ABSOLUTE') out.absolute = true;
    const hc = H_CONSTRAINT[n.horizontalConstraint as string], vc = V_CONSTRAINT[n.verticalConstraint as string];
    if ((hc && hc !== 'left') || (vc && vc !== 'top')) out.constraints = { horizontal: hc ?? 'left', vertical: vc ?? 'top' };
    const fill = styleRef(n.styleIdForFill), stroke = styleRef(n.styleIdForStrokeFill), text = styleRef(n.styleIdForText), effect = styleRef(n.styleIdForEffect);
    if (fill || stroke || text || effect) out.styles = { ...(fill ? { fill } : {}), ...(stroke ? { stroke } : {}), ...(text ? { text } : {}), ...(effect ? { effect } : {}) };
    const refs: Record<string, string> = {};
    for (const r of (n.componentPropRefs ?? []) as N[]) {
      if (r.isDeleted) continue;
      const slot = r.componentPropNodeField === 'VISIBLE' ? 'visible' : r.componentPropNodeField === 'TEXT_DATA' ? 'text' : r.componentPropNodeField === 'OVERRIDDEN_SYMBOL_ID' ? 'component' : null;
      if (slot) refs[slot] = propId(r.defID);
    }
    if (Object.keys(refs).length) out.propRefs = refs;
    const bound = bindingsOf(n.variableConsumptionMap);
    if (bound) out.bindings = bound;
    return out;
  };

  const radius = (n: N): number | [number, number, number, number] | undefined => {
    if (n.rectangleCornerRadiiIndependent) {
      const r: [number, number, number, number] = [n.rectangleTopLeftCornerRadius ?? 0, n.rectangleTopRightCornerRadius ?? 0, n.rectangleBottomRightCornerRadius ?? 0, n.rectangleBottomLeftCornerRadius ?? 0].map(r2) as [number, number, number, number];
      return r.every((v) => v === r[0]) ? r[0] || undefined : r;
    }
    return n.cornerRadius ? r2(n.cornerRadius) : undefined;
  };

  const geometryPath = (list: unknown): { d: string; evenodd: boolean } | null => {
    const parts: string[] = [];
    let evenodd = false;
    for (const g of (list ?? []) as N[]) {
      const b = blobs[g.commandsBlob];
      if (!b) continue;
      const d = commandsToPath(b);
      if (d) parts.push(d);
      if (g.windingRule === 'ODD' || g.windingRule === 'EVENODD') evenodd = true;
    }
    return parts.length ? { d: parts.join(' '), evenodd } : null;
  };

  const layoutOf = (n: N): AutoLayout | undefined => {
    if (n.stackMode !== 'HORIZONTAL' && n.stackMode !== 'VERTICAL') return undefined;
    const left = n.stackHorizontalPadding ?? 0, top = n.stackVerticalPadding ?? 0;
    const L: AutoLayout = {
      direction: n.stackMode === 'HORIZONTAL' ? 'horizontal' : 'vertical',
      gap: r2(n.stackSpacing ?? 0),
      padding: [r2(top), r2(n.stackPaddingRight ?? left), r2(n.stackPaddingBottom ?? top), r2(left)],
      justify: n.stackPrimaryAlignItems === 'CENTER' ? 'center' : n.stackPrimaryAlignItems === 'MAX' ? 'end' : n.stackPrimaryAlignItems === 'SPACE_BETWEEN' || n.stackPrimaryAlignItems === 'SPACE_EVENLY' ? 'space-between' : 'start',
      align: n.stackCounterAlignItems === 'CENTER' ? 'center' : n.stackCounterAlignItems === 'MAX' ? 'end' : n.stackCounterAlignItems === 'BASELINE' ? 'baseline' : 'start',
    };
    if (n.stackWrap === 'WRAP') {
      L.wrap = true;
      if (typeof n.stackCounterSpacing === 'number') L.crossGap = r2(n.stackCounterSpacing);
    }
    // empilhamento "primeiro por cima"
    if (n.stackReverseZIndex) L.reverseZIndex = true;
    return L;
  };

  /** Tamanho dentro do auto layout (do próprio nó e como filho). */
  const sizingOf = (n: N, parent: N | null, own: AutoLayout | undefined): SceneNode['sizing'] => {
    const pl = parent ? layoutOf(parent) : undefined;
    let horizontal: 'fixed' | 'hug' | 'fill' = 'fixed', vertical: 'fixed' | 'hug' | 'fill' = 'fixed';
    if (own) {
      // no eixo principal, sem o campo = abraçar o conteúdo (é o padrão do Figma; só "fixo" vem gravado)
      const hugPrimary = n.stackPrimarySizing !== 'FIXED';
      const hugCounter = n.stackCounterSizing === 'RESIZE_TO_FIT' || n.stackCounterSizing === 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE';
      if (own.direction === 'horizontal') {
        if (hugPrimary) horizontal = 'hug';
        if (hugCounter) vertical = 'hug';
      } else {
        if (hugPrimary) vertical = 'hug';
        if (hugCounter) horizontal = 'hug';
      }
    }
    if (pl && n.stackPositioning !== 'ABSOLUTE') {
      const grow = (n.stackChildPrimaryGrow ?? 0) > 0;
      const stretch = n.stackChildAlignSelf === 'STRETCH';
      if (pl.direction === 'horizontal') {
        if (grow) horizontal = 'fill';
        if (stretch) vertical = 'fill';
      } else {
        if (grow) vertical = 'fill';
        if (stretch) horizontal = 'fill';
      }
    }
    return horizontal === 'fixed' && vertical === 'fixed' ? undefined : { horizontal, vertical };
  };

  const grids = (n: N): LayoutGrid[] | undefined => {
    const out: LayoutGrid[] = [];
    for (const g of (n.layoutGrids ?? []) as N[]) {
      const type = g.pattern === 'GRID' ? 'grid' : g.axis === 'Y' || g.type === 'ROWS' ? 'rows' : 'columns';
      const alignment = g.type === 'STRETCH' ? 'stretch' : g.type === 'CENTER' ? 'center' : g.type === 'MAX' ? 'end' : g.type === 'MIN' ? 'start' : 'stretch';
      out.push({ type, count: Math.max(1, g.numSections ?? 1), size: r2(g.sectionSize ?? 10), gutter: r2(g.gutterSize ?? 0), margin: r2(g.offset ?? 0), alignment, color: rgbaHex(g.color), ...(g.visible === false ? { visible: false } : {}) });
    }
    return out.length ? out : undefined;
  };

  const variantOf = (nameV: string): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const part of nameV.split(',')) {
      const i = part.indexOf('=');
      if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
    }
    return Object.keys(out).length ? out : { Variante: nameV.trim() || 'Padrão' };
  };

  function convert(n: N, parent: N | null): SceneNode | null {
    const prev = currentNode;
    currentNode = nid(key(n.guid));
    try {
      return convertNode(n, parent);
    } finally {
      currentNode = prev;
    }
  }

  function convertNode(raw: N, parent: N | null): SceneNode | null {
    const n = withStyles(raw);
    const type = n.type as string;
    if (n.styleType || ['VARIABLE', 'VARIABLE_SET', 'SLICE'].includes(type)) return null;
    counts[type] = (counts[type] ?? 0) + 1;
    const w = n.size?.x ?? 0, h = n.size?.y ?? 0;
    const parentLayout = !!(parent && layoutOf(parent));
    const id = nid(key(n.guid));
    const nm = (n.name as string) || type.toLowerCase();
    const b = base(n, w, h, parentLayout);
    const fills = paints(n.fillPaints);
    const st = strokes(n);
    // máscara: recorta as camadas acima dela no mesmo pai (alfa, só a forma ou pela luminância)
    const mask = n.mask ? (n.maskType === 'LUMINANCE' ? 'luminance' : n.maskType === 'OUTLINE' ? 'outline' : 'alpha') : undefined;
    const common = { id, name: nm, ...b, ...(fills.length ? { fills } : {}), ...(st ? { strokes: st } : {}), ...(mask ? { mask } : {}) } as SceneNode;
    const proto = interactions(n);
    if (proto) common.interactions = proto;
    const sizing = sizingOf(n, parent, layoutOf(n));
    if (sizing) common.sizing = sizing;

    switch (type) {
      case 'FRAME':
      case 'SECTION':
      case 'SYMBOL':
      case 'GROUP': {
        const isSet = type === 'FRAME' && (n.isStateGroup || ((n.componentPropDefs ?? []) as N[]).some((d) => d.type === 'VARIANT')) && childrenOf(n).some((c) => c.type === 'SYMBOL');
        const isGroup = type === 'GROUP' || (type === 'FRAME' && n.resizeToFit && !fills.length && !st);
        const children = childrenOf(n).map((c) => convert(c, n)).filter(Boolean) as SceneNode[];
        const kind = isSet ? 'component-set' : type === 'SYMBOL' ? 'component' : isGroup ? 'group' : 'frame';
        const out = { ...common, type: kind, children } as ContainerNode;
        if (kind !== 'group') {
          out.clip = n.frameMaskDisabled !== true;
          const r = radius(n);
          if (r) out.cornerRadius = r;
          const L = layoutOf(n);
          if (L) out.layout = L;
          const g = grids(n);
          if (g) out.grids = g;
        }
        if (kind === 'component' || kind === 'component-set') {
          const defs = propDefs(n);
          if (defs) out.properties = defs;
          if (n.symbolDescription || n.description) out.description = String(n.symbolDescription ?? n.description).slice(0, 2000);
          // versão publicada na biblioteca de origem: decide qual cópia fica ao juntar arquivos
          const v = n.sourceLibraryKey ? n.sharedSymbolVersion ?? n.version : undefined;
          if (typeof v === 'string' && v) out.meta = { figmaVersion: v };
        }
        if (kind === 'component' && parent && byId.get(key(parent.guid)) && parentIsSet(parent)) {
          out.variant = variantOf(nm);
          out.name = variantName(out.variant);
        }
        return out;
      }
      case 'INSTANCE': {
        const sid = key(n.symbolData?.symbolID);
        if (!byId.has(sid)) note('Instâncias de componentes que não vieram no arquivo aparecem como “componente ausente”');
        const out = { ...common, type: 'instance', componentId: nid(sid) } as InstanceNode;
        const lib = instanceLib(sid);
        if (lib) out.library = lib;
        const ov: Record<string, InstanceOverride> = {};
        for (const raw of (n.symbolData?.symbolOverrides ?? []) as N[]) {
          const o = withStyles(raw);
          const guids = o.guidPath?.guids as N[] | undefined;
          if (!guids?.length) continue;
          // override na raiz do componente (a própria instância): o tamanho vale para ela
          const sym = byId.get(sid);
          if (guids.length === 1 && sym && (key(guids[0]) === sid || key(guids[0]) === key(sym.overrideKey))) {
            if (o.size && typeof o.size.x === 'number') {
              out.width = r2(o.size.x);
              out.height = r2(o.size.y);
            }
            continue;
          }
          const op = overridePath(sid, guids);
          if (!op) continue;
          const { path } = op;
          const target = byId.get(op.last) ? withStyles(byId.get(op.last)!) : undefined;
          const patch: InstanceOverride = {};
          if (o.textData?.characters !== undefined) patch.text = String(o.textData.characters);
          if (o.fillPaints) patch.fills = paints(o.fillPaints);
          if (typeof o.visible === 'boolean') patch.visible = o.visible;
          if (o.overriddenSymbolID) {
            const to = key(o.overriddenSymbolID);
            patch.componentId = nid(to);
            // trocado para um componente de outra origem (outra biblioteca ou o próprio arquivo)
            const fromLib = target?.type === 'INSTANCE' ? libOfSymbol(key(target.symbolData?.symbolID)) : undefined;
            const toLib = libOfSymbol(to);
            if (toLib !== fromLib) patch.library = toLib ?? '';
          }
          const merged = { ...target, ...o };
          if (o.strokePaints || STROKE_KEYS.some((k) => k in o)) patch.strokes = strokes(merged) ?? [];
          // estilo do texto, auto layout e cantos: grava só o que mudou em relação ao componente
          if (target?.type === 'TEXT' && TEXT_KEYS.some((k) => k in o)) {
            const before = textStyle(target), after = textStyle(merged);
            const diff = changed(before, after);
            if (diff) {
              patch.style = diff;
              if (after.family) fonts.add(after.family);
            }
          }
          if (target && LAYOUT_KEYS.some((k) => k in o)) {
            const before = layoutOf(target), after = layoutOf(merged);
            const diff = before && after ? changed(before, after) : undefined;
            if (diff) patch.layout = diff;
          }
          if (target && RADIUS_KEYS.some((k) => k in o)) {
            const r = radius(merged);
            if (JSON.stringify(r) !== JSON.stringify(radius(target))) patch.cornerRadius = r ?? 0;
          }
          if (typeof o.opacity === 'number') patch.opacity = r2(o.opacity * 1000) / 1000;
          const bound = bindingsOf(o.variableConsumptionMap);
          if (bound) patch.bindings = bound;
          if (o.textAutoResize) patch.autoResize = o.textAutoResize === 'WIDTH_AND_HEIGHT' ? 'width' : o.textAutoResize === 'HEIGHT' ? 'height' : 'none';
          // crescer/esticar dentro do auto layout do pai (na instância)
          if (target && (o.stackChildPrimaryGrow !== undefined || o.stackChildAlignSelf !== undefined || o.stackPrimarySizing !== undefined || o.stackCounterSizing !== undefined)) {
            const s = sizingOf(merged, byId.get(key(target.parentIndex?.guid)) ?? null, layoutOf(merged));
            patch.sizing = s ?? { horizontal: 'fixed', vertical: 'fixed' };
          }
          if (o.size && typeof o.size.x === 'number') {
            patch.width = r2(o.size.x);
            patch.height = r2(o.size.y);
          }
          if (Object.keys(patch).length) ov[path] = { ...(ov[path] ?? {}), ...patch };
        }
        if (Object.keys(ov).length) out.overrides = ov;
        const props: Record<string, boolean | string> = {};
        for (const a of (n.componentPropAssignments ?? []) as N[]) {
          const v = a.value ?? {};
          const pid = propId(a.defID);
          if (typeof v.boolValue === 'boolean') props[pid] = v.boolValue;
          else if (v.textValue?.characters !== undefined) props[pid] = String(v.textValue.characters);
          else if (v.guidValue) props[pid] = nid(key(v.guidValue));
        }
        if (Object.keys(props).length) out.props = props;
        delete (out as Partial<SceneNode>).fills; // o preenchimento vem do componente
        if (fills.length && !sameAsSymbol(n, sid)) out.fills = fills;
        // tamanho fixo explícito: sem gravar, a instância herdaria o "abraçar" do componente
        if (!out.sizing && layoutOf(n)) out.sizing = { horizontal: 'fixed', vertical: 'fixed' };
        return out;
      }
      case 'RECTANGLE':
      case 'ROUNDED_RECTANGLE': {
        const out = { ...common, type: 'rect' } as ShapeNode;
        const r = radius(n);
        if (r) out.cornerRadius = r;
        return out;
      }
      case 'ELLIPSE': {
        const arc = n.arcData;
        const partial = arc && (Math.abs((arc.endingAngle ?? 0) - (arc.startingAngle ?? 0) - Math.PI * 2) > 0.001 || (arc.innerRadius ?? 0) > 0);
        if (partial) return pathFrom(n, common);
        return { ...common, type: 'ellipse' } as ShapeNode;
      }
      case 'LINE':
        return { ...common, type: 'line', height: 0 } as ShapeNode;
      case 'STAR':
        return { ...common, type: 'star', points: n.count ?? 5, innerRadius: n.starInnerScale ?? 0.38 } as ShapeNode;
      case 'REGULAR_POLYGON':
        return { ...common, type: 'polygon', points: n.count ?? 3 } as ShapeNode;
      case 'BOOLEAN_OPERATION': {
        const children = childrenOf(n).map((c) => convert(c, n)).filter(Boolean) as SceneNode[];
        const op = n.booleanOperation === 'SUBTRACT' ? 'subtract' : n.booleanOperation === 'INTERSECT' ? 'intersect' : n.booleanOperation === 'XOR' ? 'exclude' : 'union';
        if (!children.length) return pathFrom(n, common);
        return { ...common, type: 'boolean', booleanOp: op, children } as ContainerNode;
      }
      case 'TEXT': {
        const style = textStyle(n);
        fonts.add(style.family);
        const autoResize = n.textAutoResize === 'WIDTH_AND_HEIGHT' ? 'width' : n.textAutoResize === 'HEIGHT' ? 'height' : 'none';
        const t = { ...common, type: 'text', text: String(n.textData?.characters ?? ''), style, autoResize } as TextNode;
        const runs = textRuns(n, style, t.text);
        if (runs.length) t.runs = runs;
        return t;
      }
      case 'VECTOR':
        return pathFrom(n, common);
      default: {
        if (n.fillGeometry || n.strokeGeometry) return pathFrom(n, common);
        if (childrenOf(n).length) {
          const children = childrenOf(n).map((c) => convert(c, n)).filter(Boolean) as SceneNode[];
          return { ...common, type: 'group', children } as ContainerNode;
        }
        note(`Camadas do tipo ${type.toLowerCase().replace(/_/g, ' ')} não têm equivalente e ficaram de fora`);
        return null;
      }
    }
  }

  function parentIsSet(p: N): boolean {
    return p.type === 'FRAME' && (p.isStateGroup || ((p.componentPropDefs ?? []) as N[]).some((d) => d.type === 'VARIANT')) && childrenOf(p).some((c) => c.type === 'SYMBOL');
  }

  function sameAsSymbol(n: N, sid: string): boolean {
    const s = byId.get(sid);
    return !!s && JSON.stringify(s.fillPaints ?? null) === JSON.stringify(n.fillPaints ?? null);
  }

  /** Vetor: preenchimento pela geometria pronta; traço aberto pela rede de vetores. */
  function pathFrom(n: N, common: SceneNode): SceneNode | null {
    const fillVisible = ((common.fills ?? []) as Paint[]).some((p) => p.visible !== false);
    let d = '';
    let evenodd = false;
    const geo = geometryPath(n.fillGeometry);
    if (geo && (fillVisible || !common.strokes)) {
      d = geo.d;
      evenodd = geo.evenodd;
    } else if ((common.strokes || !geo) && n.vectorData?.vectorNetworkBlob !== undefined) {
      // sem geometria pronta (camadas sem pintura no componente, que uma instância pode pintar): usa a rede de vetores
      const blob = blobs[n.vectorData.vectorNetworkBlob];
      const ns = n.vectorData.normalizedSize ?? n.size;
      if (blob && ns?.x && ns?.y) d = vectorNetworkToPath(blob, (n.size?.x ?? ns.x) / ns.x, (n.size?.y ?? ns.y) / ns.y);
      if (!d && common.strokes && n.strokeGeometry) {
        // sem a linha central: usa o contorno do traço como preenchimento
        const sg = geometryPath(n.strokeGeometry);
        if (sg) {
          d = sg.d;
          common.fills = (common.strokes ?? []).map((s) => s.paint);
          delete common.strokes;
        }
      }
    } else if (geo) d = geo.d;
    if (!d) {
      const painted = [...(common.fills ?? []), ...(common.strokes ?? []).map((s) => s.paint)].some((p) => p.visible !== false);
      if (painted) note('Vetores sem desenho salvo ficaram de fora');
      return null;
    }
    const out = { ...common, type: 'path', d } as PathNode;
    if (evenodd) out.fillRule = 'evenodd';
    // espelhado: o espelhamento vai para dentro do desenho
    const t = n.transform;
    if (t && t.m00 * t.m11 - t.m01 * t.m10 < 0) {
      const baked = bakePath(d, [t.m00, t.m10, t.m01, t.m11, t.m02, t.m12]);
      Object.assign(out, baked);
      delete out.rotation;
      delete out.flipX;
    }
    return out;
  }

  function interactions(n: N): Interaction[] | undefined {
    const out: Interaction[] = [];
    for (const it of (n.prototypeInteractions ?? []) as N[]) {
      if (it.isDeleted) continue;
      const ev = (it.event?.interactionType ?? 'ON_CLICK') as string;
      if (ev === 'NONE') continue;
      const trigger = TRIGGERS[ev];
      if (!trigger) {
        note(ev.startsWith('ON_KEY') ? 'Interações de teclado e controle ficaram de fora' : 'Interações com gatilhos sem equivalente ficaram de fora');
        continue;
      }
      const delay = trigger === 'after-delay' ? { delay: Math.round((it.event?.transitionTimeout ?? 0) * 1000) } : {};
      // o Figma permite várias ações por interação: viram interações com o mesmo gatilho, que acontecem em ordem
      for (const step of steps(it.actions)) out.push({ trigger, ...delay, ...step } as Interaction);
    }
    return out.length ? out : undefined;
  }

  /** As ações do Figma que o Zaliel sabe fazer, na ordem (avisa as que ficaram de fora). */
  function steps(list: unknown): InteractionStep[] {
    const out: InteractionStep[] = [];
    for (const a of (list ?? []) as N[]) {
      if (!a || a.connectionType === 'NONE') continue;
      // destino "nenhum" do Figma (id 4294967295): a ação não faz nada
      if (a.connectionType === 'INTERNAL_NODE' && a.transitionNodeID?.sessionID === NO_NODE) continue;
      const act = action(a);
      if (act) out.push(act);
      else if (a.connectionType === 'SET_VARIABLE' || a.connectionType === 'CONDITIONAL') note('Ações com variáveis que não vieram no arquivo (ou com expressões sem equivalente) ficaram de fora');
      else if (a.connectionType === 'INTERNAL_NODE' && a.transitionNodeID && !byId.has(key(a.transitionNodeID))) note('Ações de protótipo com destino que não existe mais ficaram de fora');
      else note('Ações de protótipo sem equivalente (rolar até, vídeo…) ficaram de fora');
    }
    return out;
  }

  /** Valor ou expressão de variável do Figma (null = sem equivalente). */
  function expr(d: N | undefined): Expr | null {
    const v = d?.value ?? {};
    if (v.alias) {
      const id = varRef(v.alias);
      return id && variableIds.has(id) ? { variable: id } : null;
    }
    if (v.expressionValue) {
      const op = EXPR_OPS[v.expressionValue.expressionFunction as string];
      const args = ((v.expressionValue.expressionArguments ?? []) as N[]).map(expr);
      return op && args.length && args.every(Boolean) ? { op, args: args as Expr[] } : null;
    }
    if (typeof v.boolValue === 'boolean') return { value: v.boolValue };
    if (typeof v.floatValue === 'number') return { value: r4(v.floatValue) };
    if (typeof v.textValue === 'string') return { value: v.textValue };
    if (v.colorValue) return { value: rgbaHex(v.colorValue) };
    return null;
  }

  /** Variável por trás de um valor ligado: alias direto, ou "é verdadeiro"/"como texto" de um alias. */
  function boundVariable(d: N | undefined): string | null {
    const e = expr(d);
    if (!e) return null;
    if ('variable' in e) return e.variable;
    if ('op' in e && (e.op === 'truthy' || e.op === 'text') && e.args.length === 1 && 'variable' in e.args[0]) return e.args[0].variable;
    return null;
  }

  /** Propriedades ligadas a variáveis (visibilidade, texto, tamanho e eixos de variante). Vazio = ligação desfeita na instância. */
  function bindingsOf(map: N | undefined): Record<string, string> | undefined {
    const out: Record<string, string> = {};
    for (const e of (map?.entries ?? []) as N[]) {
      const field = e.variableField as string;
      if (field === 'VARIANT_PROPERTIES') {
        const fn = e.variableData?.value?.expressionValue;
        if (fn?.expressionFunction !== 'RESOLVE_VARIANT') continue;
        for (const kv of (fn.expressionArguments?.[0]?.value?.mapValue?.values ?? []) as N[]) {
          const id = boundVariable(kv.value);
          if (id && kv.key) out[`variant:${kv.key}`] = id;
          else note('Variantes escolhidas por expressões de variáveis sem equivalente ficaram fixas');
        }
        continue;
      }
      const k = BIND_FIELDS[field];
      if (!k) continue;
      if (!e.variableData) {
        out[k] = '';
        continue;
      }
      const id = boundVariable(e.variableData);
      if (id) out[k] = id;
      else note('Propriedades ligadas a expressões de variáveis sem equivalente ficaram fixas');
    }
    return Object.keys(out).length ? out : undefined;
  }

  /** Uma ação do Figma no formato do Zaliel (sem o gatilho). */
  function action(a: N): InteractionStep | null {
    if (a.connectionType === 'BACK') return { action: 'back' };
    if (a.connectionType === 'CLOSE') return { action: 'close' };
    if (a.connectionType === 'URL' && a.connectionURL) return { action: 'url', url: String(a.connectionURL) };
    if (a.connectionType === 'SET_VARIABLE') {
      const variable = varRef(a.targetVariable?.id);
      const value = expr(a.targetVariableData);
      return variable && variableIds.has(variable) && value ? { action: 'set-variable', variable, value } : null;
    }
    if (a.connectionType === 'CONDITIONAL') {
      // "se / senão se / senão": cada bloco com condição; o último sem condição é o "senão"
      const blocks = ((a.conditionalActions ?? []) as N[]).map((b) => ({ condition: b.condition ? expr(b.condition) : undefined, actions: steps(b.actions) }));
      if (!blocks.length || blocks.some((b) => b.condition === null)) return null;
      const chain = (i: number): InteractionStep[] => {
        const b = blocks[i];
        if (!b) return [];
        if (!b.condition) return b.actions;
        const rest = chain(i + 1);
        return [{ action: 'conditional', condition: b.condition, then: b.actions, ...(rest.length ? { else: rest } : {}) }];
      };
      return chain(0)[0] ?? null;
    }
    if (a.connectionType !== 'INTERNAL_NODE' || !a.transitionNodeID || !byId.has(key(a.transitionNodeID))) return null;
    const nav = a.navigationType ?? 'NAVIGATE';
    const transition = TRANSITIONS[a.transitionType as string] ?? 'instant';
    const timing = transition !== 'instant' ? { duration: Math.round((a.transitionDuration ?? 0.3) * 1000) } : {};
    const target = nid(key(a.transitionNodeID));
    if (nav === 'NAVIGATE') return { action: 'navigate', target, transition, ...timing };
    if (nav === 'OVERLAY' || nav === 'SWAP') return { action: nav === 'SWAP' ? 'swap-overlay' : 'overlay', target, transition, ...timing, overlay: overlayOf(byId.get(key(a.transitionNodeID)), a) };
    if (nav === 'SWAP_STATE') return { action: 'change-to', target, transition, ...timing };
    return null;
  }

  /** Como o frame aparece quando é aberto por cima (as opções ficam no próprio frame no Figma). */
  function overlayOf(f: N | undefined, a: N): NonNullable<Interaction['overlay']> {
    const manual = f?.overlayPositionType === 'MANUAL';
    const pos = manual ? 'manual' : OVERLAY_POSITION[f?.overlayPositionType as string];
    const rel = a.overlayRelativePosition;
    const bg = f?.overlayBackgroundAppearance;
    const background = bg?.backgroundType === 'SOLID_COLOR' && bg.backgroundColor ? rgbaHex(bg.backgroundColor) : '';
    return { position: pos ?? 'center', ...(manual && rel ? { offset: { x: r2(rel.x ?? 0), y: r2(rel.y ?? 0) } } : {}), background, closeOutside: f?.overlayBackgroundInteraction === 'CLOSE_ON_CLICK_OUTSIDE' };
  }

  // ── Páginas ──
  const doc = all.find((n) => n.type === 'DOCUMENT');
  const canvases = doc ? childrenOf(doc).filter((n) => n.type === 'CANVAS') : all.filter((n) => n.type === 'CANVAS');
  const pages: Page[] = [];
  // andamento: uma etapa por página (a página interna conta como uma)
  let step = 0;
  const pageDone = (detail: string) => progress?.({ stage: 'convert', detail, done: step++, total: canvases.length });
  for (const c of canvases) {
    if (c.internalOnly) continue;
    pageDone(c.name || `Página ${pages.length + 1}`);
    const children = childrenOf(c).map((n) => convert(n, null)).filter(Boolean) as SceneNode[];
    for (const ch of children) screens.add(ch.id);
    const bg = c.backgroundColor ? rgbaHex(c.backgroundColor).slice(0, 7) : background?.slice(0, 7) ?? '#f4f2ee';
    const page: Page = { id: key(c.guid), name: c.name || `Página ${pages.length + 1}`, background: bg, children };
    const start = ((c.prototypeStartNodeID ? [{ nodeID: c.prototypeStartNodeID }] : c.flowStartingPoints) ?? []) as N[];
    if (start[0]?.nodeID) page.flowStart = nid(key(start[0].nodeID));
    pages.push(page);
  }
  // Página interna do Figma: cópias dos componentes de bibliotecas e componentes excluídos que
  // continuam em uso. Os de bibliotecas viram bibliotecas do Zaliel; os excluídos, uma página.
  const internal = canvases.find((c) => c.internalOnly);
  const libraryComponents = new Map<string, ContainerNode[]>(); // chave da biblioteca → componentes
  if (internal) {
    const candidates = childrenOf(internal).filter((n) => n.type === 'SYMBOL' || (n.type === 'FRAME' && parentIsSet(n)));
    // o Figma guarda versões antigas de um componente de biblioteca enquanto há instâncias sem atualizar: fica a mais nova
    const newest = new Map<string, N>();
    const ver = (n: N) => (/^(\d+):(\d+)$/.exec(String(n.sharedSymbolVersion ?? n.version ?? '')) ?? [0, 0, 0]).slice(1).map(Number);
    for (const n of candidates) {
      if (!n.sourceLibraryKey) continue;
      const id = nid(key(n.guid));
      const cur = newest.get(id);
      const [a, b] = ver(n);
      const [c, d] = cur ? ver(cur) : [-1, -1];
      if (!cur || a > c || (a === c && b > d)) newest.set(id, n);
    }
    const roots = candidates.filter((n) => !n.sourceLibraryKey || newest.get(nid(key(n.guid))) === n);
    const older = candidates.length - roots.length;
    if (older) note(`Componentes de bibliotecas com cópias de versões antigas no arquivo ficaram só com a versão mais nova (${older} cópia${older === 1 ? '' : 's'})`);
    const deleted: SceneNode[] = [];
    pageDone('Componentes de bibliotecas');
    for (const n of roots) {
      const lk = n.sourceLibraryKey as string | undefined;
      convertingLib = lk ? libIdOf(lk) : undefined;
      const c = convert(n, null) as ContainerNode | null;
      convertingLib = undefined;
      if (!c) continue;
      c.rotation = undefined;
      if (!lk) {
        deleted.push(c);
        continue;
      }
      let list = libraryComponents.get(lk);
      if (!list) libraryComponents.set(lk, (list = []));
      list.push(c);
    }
    if (deleted.length) {
      gridLayout(deleted);
      pages.push({ id: key(internal.guid), name: 'Componentes excluídos (em uso)', background: pages[0]?.background ?? '#f4f2ee', children: deleted });
    }
  }
  if (!pages.length) pages.push({ id: 'pagina', name: 'Página 1', background: '#f4f2ee', children: [] });

  // destinos de protótipo que não são telas do topo: sobe até a tela que contém o nó
  const parentOf = (id: string) => key(byId.get(id)?.parentIndex?.guid);
  const fixTargets = (list: SceneNode[]) => list.forEach((n) => {
    eachStep(n.interactions, (it) => {
      if (it.action !== 'navigate' || !it.target || screens.has(it.target)) return;
      let cur: string | undefined = it.target;
      for (let i = 0; i < 64 && cur && !screens.has(cur); i++) cur = parentOf(cur);
      it.target = cur && screens.has(cur) ? cur : undefined;
    });
    if ('children' in n) fixTargets(n.children);
  });
  for (const p of pages) fixTargets(p.children);
  for (const list of libraryComponents.values()) fixTargets(list);

  // ── Bibliotecas ──
  const libraries: LinkedLibrary[] = [];
  const figmaLibraries: FigmaLibraryInfo[] = [];
  const keys = new Set([...libraryComponents.keys(), ...collectionLib.values()]);
  for (const lk of keys) {
    const components = libraryComponents.get(lk) ?? [];
    const variables = [...collections.values()].filter((c) => collectionLib.get(c) === lk && c.variables.length);
    if (!components.length && !variables.length) continue;
    // o Figma não guarda o nome da biblioteca; a coleção de variáveis dela costuma ter o mesmo nome
    const named = [...collections.values()].find((c) => collectionLib.get(c) === lk)?.name;
    const id = libIdOf(lk);
    const libName = named ?? `Biblioteca do Figma ${lk.replace(/^lk-/, '').slice(0, 6)}`;
    const libAssets = pickAssets(components, assets);
    const payload = JSON.stringify({ components, variables });
    libraries.push({ id, name: libName, path: '', hash: hashText(payload), components, ...(variables.length ? { variables } : {}), assets: libAssets });
    figmaLibraries.push({ id, key: lk, name: libName, named: !!named });
  }

  const out = newDocument(name, pages);
  out.variables = [...collections.values()].filter((c) => !collectionLib.has(c) && c.variables.length);
  if (styles.length) out.styles = styles;
  out.libraries = libraries;
  // imagens das bibliotecas ficam só nelas
  out.assets = pickAssets([...pages.flatMap((p) => p.children), ...styles.flatMap((s) => (s.type === 'color' ? [{ fills: s.paints } as SceneNode] : []))], assets) as ZalAssets;
  const total = pages.reduce((s, p) => s + countNodes(p.children), 0);
  counts.total = total;
  const libCount = libraries.reduce((s, l) => s + l.components.length, 0);
  if (libCount) counts.library = libCount;
  return { doc: out, report: { warnings: warn.list(), details: warn.details(), fonts: [...fonts], counts }, figmaLibraries };
}

type ZalAssets = ReturnType<typeof newDocument>['assets'];


/** Imagens usadas por uma lista de camadas. */
function pickAssets(nodes: SceneNode[], from: Record<string, ZalAssets[string]>): ZalAssets {
  const out: ZalAssets = {};
  walk(nodes, (n) => {
    for (const p of [...(n.fills ?? []), ...(n.strokes ?? []).map((s) => s.paint)]) if (p.type === 'image' && from[p.asset]) out[p.asset] = from[p.asset];
    if (n.type === 'instance') for (const o of Object.values(n.overrides ?? {})) for (const p of [...(o.fills ?? []), ...(o.strokes ?? []).map((s) => s.paint)]) if (p.type === 'image' && from[p.asset]) out[p.asset] = from[p.asset];
  });
  return out;
}

/** Arruma componentes lado a lado, em linhas, sem sobreposição. */
export function gridLayout(list: SceneNode[], startY = 0, maxWidth = 4000, gap = 80): void {
  let x = 0, y = startY, rowH = 0;
  for (const ch of list) {
    if (x > 0 && x + ch.width > maxWidth) {
      x = 0;
      y += rowH + gap;
      rowH = 0;
    }
    ch.x = x;
    ch.y = y;
    x += ch.width + gap;
    rowH = Math.max(rowH, ch.height);
  }
}

/** Decodifica só a mensagem (útil para ferramentas e testes). */
export function decodeFigMessage(schema: Uint8Array, data: Uint8Array, skip: Iterable<string> = FIG_SKIP): Record<string, KiwiValue> {
  return decodeMessage(decodeSchema(schema), data, 'Message', skip);
}
