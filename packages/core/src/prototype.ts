// Protótipo: ligações entre frames ao clicar e o que o modo de apresentação precisa.
import type { Expr, Interaction, InteractionStep, OverlayPoint, OverlayPosition, Page, SceneNode, VariableValue } from './types';
import { apply, boundsOf, clone, multiply, nodeMatrix, rectCorners, IDENTITY, type Mat, type Rect } from './util';
import { findVariant, variantAxes, type FindComponent } from './components';
import { layoutNode, type LayoutContext } from './layout';
import { paintOrder, walk } from './document';
import { stringify, truthy } from './variables';

export const TRANSITIONS: { value: NonNullable<Interaction['transition']>; label: string }[] = [
  { value: 'instant', label: 'Instantânea' },
  { value: 'dissolve', label: 'Dissolver' },
  { value: 'slide-left', label: 'Deslizar para a esquerda' },
  { value: 'slide-right', label: 'Deslizar para a direita' },
  { value: 'slide-up', label: 'Deslizar para cima' },
  { value: 'slide-down', label: 'Deslizar para baixo' },
];

/** Frames que podem ser telas do protótipo: os frames e componentes do topo da página. */
export function screens(page: Page): SceneNode[] {
  return page.children.filter((n) => (n.type === 'frame' || n.type === 'component') && n.visible !== false);
}

/** Tela onde a apresentação começa: a escolhida na página, ou a primeira. */
export function startScreen(page: Page): SceneNode | undefined {
  const list = screens(page);
  return list.find((n) => n.id === page.flowStart) ?? list[0];
}

/** Tela do topo que contém um nó (ou ele mesmo). */
export function screenOf(page: Page, id: string, parentOf: (id: string) => string | undefined): SceneNode | undefined {
  let cur: string | undefined = id;
  let last: string | undefined;
  while (cur && cur !== page.id) {
    last = cur;
    cur = parentOf(cur);
  }
  return screens(page).find((n) => n.id === last);
}

export const OVERLAY_POSITIONS: { value: OverlayPosition; label: string }[] = [
  { value: 'center', label: 'No centro' },
  { value: 'top', label: 'Em cima, no centro' },
  { value: 'bottom', label: 'Embaixo, no centro' },
  { value: 'left', label: 'À esquerda' },
  { value: 'right', label: 'À direita' },
  { value: 'top-left', label: 'Canto superior esquerdo' },
  { value: 'top-right', label: 'Canto superior direito' },
  { value: 'bottom-left', label: 'Canto inferior esquerdo' },
  { value: 'bottom-right', label: 'Canto inferior direito' },
  { value: 'manual', label: 'Manual (perto de quem abriu)' },
];

/** Fundo padrão atrás de uma sobreposição (preto a 40%). */
export const OVERLAY_BACKGROUND = '#00000066';

/** Ponto fixo {x, y} com números válidos. */
export function isOverlayPoint(p: unknown): p is OverlayPoint {
  if (!p || typeof p !== 'object') return false;
  const { x, y } = p as { x?: unknown; y?: unknown };
  return typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y);
}

/**
 * Onde fica uma sobreposição de `w`×`h` dentro de uma tela de `sw`×`sh`.
 * "manual": no ponto `anchor` (canto da camada que abriu + deslocamento escolhido).
 * Ponto {x, y}: naquele lugar da tela, sem passar da borda. Posição desconhecida: no centro.
 */
export function overlayRect(sw: number, sh: number, w: number, h: number, position: OverlayPosition | OverlayPoint = 'center', anchor?: { x: number; y: number }): Rect {
  if (isOverlayPoint(position)) return { x: Math.max(0, Math.min(position.x, sw - w)), y: Math.max(0, Math.min(position.y, sh - h)), width: w, height: h };
  if (position === 'manual') return { x: anchor?.x ?? (sw - w) / 2, y: anchor?.y ?? (sh - h) / 2, width: w, height: h };
  if (typeof position !== 'string' || !OVERLAY_POSITIONS.some((o) => o.value === position)) position = 'center';
  const cx = (sw - w) / 2, cy = (sh - h) / 2;
  const x = position.includes('left') ? 0 : position.includes('right') ? sw - w : cx;
  const y = position.startsWith('top') ? 0 : position.startsWith('bottom') ? sh - h : cy;
  return { x, y, width: w, height: h };
}

export interface Link {
  from: string;
  to: string;
  interaction: Interaction;
}

/** Todas as ligações de navegação da página (para desenhar as setas). */
export function prototypeLinks(page: Page): Link[] {
  const ids = new Set(screens(page).map((n) => n.id));
  const out: Link[] = [];
  const visit = (list: SceneNode[]) => {
    for (const n of list) {
      for (const it of n.interactions ?? []) if ((it.action === 'navigate' || it.action === 'overlay' || it.action === 'swap-overlay') && it.target && ids.has(it.target)) out.push({ from: n.id, to: it.target, interaction: it });
      if ('children' in n) visit(n.children);
    }
  };
  visit(page.children);
  return out;
}

/** Instância (do documento ou de dentro de outra) que contém uma área; `id` no formato "instância/aninhada". */
export interface HotspotInstance {
  id: string;
  /** Componente que ela mostra. */
  componentId: string;
}

export interface Hotspot {
  id: string;
  rect: Rect; // no espaço da tela (frame)
  /** A primeira interação de clique (ou a primeira de todas). */
  interaction: Interaction;
  /** Todas as interações da camada (clique, hover, tempo…). */
  interactions: Interaction[];
  /** Instâncias que contêm a área, de fora para dentro (para "change-to"). */
  instances: HotspotInstance[];
}

/**
 * Áreas com interação de uma tela, em coordenadas do frame. As de cima (desenhadas por último) vêm primeiro.
 * `resolve` troca instâncias pelo conteúdo do componente (que pode ter interações).
 */
export function hotspots(screen: SceneNode, resolve: (n: SceneNode) => SceneNode = (n) => n): Hotspot[] {
  const out: Hotspot[] = [];
  const visit = (list: SceneNode[], m: Mat, chain: HotspotInstance[]) => {
    for (const raw of list) {
      if (raw.visible === false || raw.mask) continue;
      const n = resolve(raw);
      const nm = multiply(m, nodeMatrix(n));
      // instância do documento (componentId) ou já resolvida dentro de outra (instanceOf)
      const comp = raw.type === 'instance' ? raw.componentId : 'instanceOf' in n ? n.instanceOf : undefined;
      const here = comp ? [...chain, { id: raw.id, componentId: comp }] : chain;
      const list2 = (raw.interactions ?? n.interactions ?? []).filter((x) => x.trigger !== undefined);
      if (list2.length) {
        const rect = boundsOf(rectCorners({ x: 0, y: 0, width: n.width, height: n.height }).map((p) => apply(nm, p)));
        out.push({ id: raw.id, rect, interaction: list2.find((x) => x.trigger === 'click') ?? list2[0], interactions: list2, instances: here });
      }
      if ('children' in n) visit(paintOrder(n), nm, here);
    }
  };
  if ('children' in screen) visit(paintOrder(screen), IDENTITY, []);
  return out.reverse();
}

/**
 * Tela com o estado dos componentes interativos aplicado: `states` leva o id de uma instância
 * ("instância" ou "instância/aninhada") ao componente que ela passa a mostrar. Devolve uma cópia.
 */
export function applyStates(screen: SceneNode, states: Record<string, string>): SceneNode {
  const keys = Object.keys(states);
  if (!keys.length) return screen;
  const copy = JSON.parse(JSON.stringify(screen)) as SceneNode;
  const byId = new Map<string, SceneNode>();
  const visit = (n: SceneNode) => {
    byId.set(n.id, n);
    if ('children' in n) n.children.forEach(visit);
  };
  visit(copy);
  for (const k of keys) {
    const [root, ...rest] = k.split('/');
    const inst = byId.get(root);
    if (inst?.type !== 'instance') continue;
    if (!rest.length) {
      inst.componentId = states[k];
      continue;
    }
    // instância de dentro: troca pelo override da instância de fora ("library" vazio procura em todo lugar)
    const path = rest.join('/');
    inst.overrides = { ...inst.overrides, [path]: { ...inst.overrides?.[path], componentId: states[k], library: '' } };
  }
  return copy;
}

export const TRIGGER_OPTIONS: { value: Interaction['trigger']; label: string }[] = [
  { value: 'click', label: 'Ao clicar' },
  { value: 'hover', label: 'Enquanto passa o mouse' },
  { value: 'press', label: 'Enquanto pressiona' },
  { value: 'mouse-enter', label: 'Ao entrar com o mouse' },
  { value: 'mouse-leave', label: 'Ao sair com o mouse' },
  { value: 'after-delay', label: 'Depois de um tempo' },
  { value: 'drag', label: 'Ao arrastar' },
];

export const ACTION_OPTIONS: { value: Interaction['action']; label: string }[] = [
  { value: 'navigate', label: 'Navegar para…' },
  { value: 'overlay', label: 'Abrir sobreposição…' },
  { value: 'swap-overlay', label: 'Trocar sobreposição por…' },
  { value: 'close', label: 'Fechar sobreposição' },
  { value: 'back', label: 'Voltar' },
  { value: 'change-to', label: 'Mudar para a variante…' },
  { value: 'url', label: 'Abrir link…' },
  { value: 'set-variable', label: 'Mudar variável…' },
  { value: 'conditional', label: 'Se… então… senão' },
];

// ── Variáveis na apresentação ────────────────────────────────────────────────

/** Propriedades numéricas que aceitam variável (`bindings`). */
const NUMBER_BINDINGS = ['width', 'height', 'opacity', 'rotation', 'cornerRadius'] as const;

/** Prefixo das ligações que escolhem a variante de uma instância ("variant:Estado"). */
export const VARIANT_BINDING = 'variant:';

/**
 * Aplica num nó (já copiado) as variáveis ligadas a ele. `value` dá o valor atual de uma variável;
 * `find` localiza o conjunto de variantes (ligações `variant:<Eixo>`). Devolve se algo mudou.
 */
export function applyBindings(n: SceneNode, value: (id: string) => VariableValue | undefined, find?: FindComponent): boolean {
  if (!n.bindings) return false;
  let changed = false;
  const put = <K extends keyof SceneNode>(k: K, v: SceneNode[K]) => {
    if (JSON.stringify(n[k]) === JSON.stringify(v)) return;
    n[k] = v;
    changed = true;
  };
  for (const [key, id] of Object.entries(n.bindings)) {
    const v = value(id);
    if (v === undefined || typeof v === 'object') continue;
    if (key === 'visible') put('visible', truthy(v));
    else if (key === 'text') {
      if (n.type === 'text' && n.text !== stringify(v)) {
        n.text = stringify(v);
        // texto novo: os trechos de estilo do original não valem mais
        delete n.runs;
        changed = true;
      }
    } else if ((NUMBER_BINDINGS as readonly string[]).includes(key)) {
      if (typeof v === 'number') put(key as (typeof NUMBER_BINDINGS)[number], key === 'opacity' ? Math.max(0, Math.min(1, v)) : key === 'width' || key === 'height' ? Math.max(0, v) : v);
    } else if (key.startsWith(VARIANT_BINDING) && n.type === 'instance' && find) {
      const set = find.setOf?.(n.componentId, n.library);
      if (!set) continue;
      const name = key.slice(VARIANT_BINDING.length).toLowerCase();
      const axis = variantAxes(set).find((a) => a.name.toLowerCase() === name);
      const want = stringify(v);
      // "true" de uma booleana casa com a variante "True"
      const val = axis?.values.find((x) => x === want) ?? axis?.values.find((x) => x.toLowerCase() === want.toLowerCase());
      if (!axis || val === undefined) continue;
      const cur = find(n.componentId, n.library)?.variant ?? {};
      const to = findVariant(set, { ...cur, [axis.name]: val }, axis.name);
      if (to && to.id !== n.componentId) {
        n.componentId = to.id;
        changed = true;
      }
    }
  }
  return changed;
}

/**
 * Cópia da tela com as variáveis ligadas aplicadas às camadas do documento (as de dentro das instâncias
 * ficam com `find.bind`, ao resolver). As que mudaram de tamanho ou de visibilidade refazem o auto layout em volta.
 */
export function bindTree(root: SceneNode, bind: (n: SceneNode) => boolean, layout?: LayoutContext): SceneNode {
  let any = false;
  walk([root], (n) => {
    if (n.bindings) any = true;
  });
  if (!any) return root;
  const copy = clone(root);
  const parent = new Map<SceneNode, SceneNode>();
  const changed: SceneNode[] = [];
  walk([copy], (n, p) => {
    if (p) parent.set(n, p);
    if (bind(n)) changed.push(n);
  });
  if (layout) {
    // o pai com auto layout mais de fora de cada camada que mudou se arruma de novo
    const tops = new Set<SceneNode>();
    for (const n of changed) {
      let top: SceneNode | undefined;
      for (let p = parent.get(n); p && 'layout' in p && p.layout; p = parent.get(p)) top = p;
      if (top) tops.add(top);
      else if (n.type === 'text' || n.type === 'instance') layoutNode(n, layout);
    }
    for (const t of tops) layoutNode(t, layout, t === copy, t === copy);
  }
  return copy;
}

/** Percorre uma lista de ações, inclusive as de dentro das condições. */
export function eachStep(list: InteractionStep[] | undefined, fn: (s: InteractionStep) => void): void {
  for (const s of list ?? []) {
    fn(s);
    if (s.action === 'conditional') {
      eachStep(s.then, fn);
      eachStep(s.else, fn);
    }
  }
}

/** Variáveis lidas ou mudadas por uma expressão. */
export function exprVariables(e: Expr | undefined, out = new Set<string>()): Set<string> {
  if (!e) return out;
  if ('variable' in e) out.add(e.variable);
  else if ('op' in e) e.args.forEach((a) => exprVariables(a, out));
  return out;
}
