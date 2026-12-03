// Documento aberto no visualizador: o mesmo modelo do editor (layout, componentes, variáveis),
// só que sem histórico nem operações — nada aqui altera o arquivo.
import type { CanvasKit } from 'canvaskit-wasm';
import {
  Model,
  componentFinder,
  resolveInstance,
  naturalInstanceSize,
  placeSlots,
  paintOrder,
  nodeMatrix,
  multiply,
  invert,
  apply,
  transformRect,
  IDENTITY,
  type ZalDocument,
  type SceneNode,
  type ContainerNode,
  type InstanceNode,
  type PathNode,
  type Page,
  type Mat,
  type Rect,
  type Point,
  type FindComponent,
  type TextNode,
} from '@zaliel/core';
import { booleanPathData } from '@zaliel/renderer';

/** Uma camada como aparece na tela (instâncias já resolvidas), com a posição na página. */
export interface Entry {
  id: string;
  node: SceneNode;
  parent: string | null;
  /** Tela (camada do topo da página) onde a camada está. */
  screen: string;
  depth: number;
  world: Mat;
  bounds: Rect;
  children: string[];
  /** Está dentro de uma instância (vem do componente). */
  inInstance: boolean;
  /** Instância de onde a camada veio (a mais próxima). */
  instance: string | null;
}

export class ViewerDoc {
  model: Model;
  private cache = new WeakMap<SceneNode, SceneNode>();
  private pages = new Map<string, Map<string, Entry>>();

  constructor(public doc: ZalDocument, private ck: CanvasKit, private measure: (n: TextNode, w: number) => { width: number; height: number }) {
    this.model = new Model(doc);
    this.model.measureText = measure;
    this.model.measureInstance = (n) => naturalInstanceSize(n, this.finder, measure);
    this.model.placeSlots = (n) => placeSlots(n, this.finder, measure);
  }

  get finder(): FindComponent {
    const idx = this.model.index;
    return componentFinder(this.doc, () => idx.components(), (id) => {
      const p = idx.parentId(id);
      const n = p ? idx.get(p) : undefined;
      return n?.type === 'component-set' ? n : undefined;
    });
  }

  /** Árvore exibida: instâncias viram o conteúdo do componente, booleanas viram o caminho. */
  resolve = (n: SceneNode): SceneNode => {
    if (n.type !== 'instance' && n.type !== 'boolean') return n;
    let r = this.cache.get(n);
    if (!r) {
      if (n.type === 'boolean') {
        const data = booleanPathData(this.ck, n, this.resolve);
        const { children: _c, booleanOp: _b, layout: _l, clip: _k, grids: _g, ...rest } = n;
        r = { ...rest, type: 'path', d: data.d, fillRule: data.fillRule } as PathNode;
      } else r = resolveInstance(n as InstanceNode, this.finder, this.measure) ?? missingComponent(n as InstanceNode);
      this.cache.set(n, r);
    }
    if (r.x !== n.x || r.y !== n.y || r.rotation !== n.rotation) return { ...r, x: n.x, y: n.y, rotation: n.rotation } as SceneNode;
    return r;
  };

  page(id: string): Page | undefined {
    return this.doc.pages.find((p) => p.id === id);
  }

  /** Refaz o layout (ex.: uma fonte acabou de carregar e mudou a medida dos textos). */
  relayout(pageId: string): void {
    this.cache = new WeakMap();
    this.model.refreshLayout([pageId]);
    this.pages.delete(pageId);
  }

  forget(): void {
    this.cache = new WeakMap();
    this.pages.clear();
  }

  /** Todas as camadas visíveis da página, já resolvidas. */
  entries(pageId: string): Map<string, Entry> {
    let map = this.pages.get(pageId);
    if (map) return map;
    map = new Map();
    const page = this.page(pageId);
    const walk = (list: SceneNode[], parent: string | null, screen: string | null, depth: number, m: Mat, instance: string | null) => {
      const ids: string[] = [];
      for (const raw of list) {
        if (raw.visible === false) continue;
        const n = this.resolve(raw);
        const world = multiply(m, nodeMatrix(n));
        const e: Entry = {
          id: n.id,
          node: n,
          parent,
          screen: screen ?? n.id,
          depth,
          world,
          bounds: transformRect(world, { x: 0, y: 0, width: n.width, height: n.height }),
          children: [],
          inInstance: !!instance,
          instance,
        };
        map!.set(n.id, e);
        ids.push(n.id);
        if ('children' in n && n.type !== 'boolean') e.children = walk(n.children, n.id, e.screen, depth + 1, world, raw.type === 'instance' ? n.id : instance);
      }
      return ids;
    };
    if (page) walk(page.children, null, null, 0, IDENTITY, null);
    this.pages.set(pageId, map);
    return map;
  }

  /** Camadas do topo (as telas) na ordem da página. */
  screens(pageId: string): Entry[] {
    const page = this.page(pageId);
    const map = this.entries(pageId);
    return (page?.children ?? []).map((n) => map.get(n.id)).filter((e): e is Entry => !!e);
  }

  /** Caminho de ids (do topo até a camada mais funda) sob o ponto, na ordem do desenho. */
  hitPath(pageId: string, p: Point, tolerance: number): string[] {
    const page = this.page(pageId);
    if (!page) return [];
    const visit = (list: SceneNode[], parentM: Mat): string[] | null => {
      for (let i = list.length - 1; i >= 0; i--) {
        const raw = list[i];
        if (raw.visible === false) continue;
        const n = this.resolve(raw);
        const m = multiply(parentM, nodeMatrix(n));
        const local = apply(invert(m), p);
        const inside = local.x >= -tolerance && local.y >= -tolerance && local.x <= n.width + tolerance && local.y <= n.height + tolerance;
        const kids = n.type === 'boolean' || n.type === 'path' ? [] : paintOrder(n);
        if (kids.length) {
          const clips = 'children' in n && n.type !== 'group' && (n as ContainerNode).clip;
          if (!clips || inside) {
            const sub = visit(kids, m);
            if (sub) return [n.id, ...sub];
          }
        }
        if (n.type === 'group' || !inside) continue;
        if (n.type === 'ellipse') {
          const rx = n.width / 2, ry = n.height / 2;
          const dx = (local.x - rx) / (rx + tolerance), dy = (local.y - ry) / (ry + tolerance);
          if (dx * dx + dy * dy > 1) continue;
        }
        return [n.id];
      }
      return null;
    };
    return visit(page.children, IDENTITY) ?? [];
  }

  /** Chaves das imagens usadas por uma página (inclusive dentro dos componentes das instâncias). */
  imagesOf(pageId: string): string[] {
    const out = new Set<string>();
    for (const e of this.entries(pageId).values()) for (const f of e.node.fills ?? []) if (f.type === 'image') out.add(f.asset);
    return [...out];
  }
}

function missingComponent(n: InstanceNode): ContainerNode {
  return {
    ...n,
    type: 'frame',
    fills: [{ type: 'solid', color: '#f3dede' }],
    strokes: [{ paint: { type: 'solid', color: '#c0392b' }, width: 1, align: 'inside', dash: [4, 3] }],
    children: [],
  } as ContainerNode;
}
