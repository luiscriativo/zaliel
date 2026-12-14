// Funcionalidades: grupos de telas e componentes que são entregues juntos (um card, uma
// história). Ficam gravadas no .zal; a tela guarda só o id, então renomear ou mover não desfaz.
import type { DocFeature, FeatureItem, FeatureStatus, Page, SceneNode, ZalDocument } from './types';
import { hashText } from './file';

/** Cores oferecidas para uma funcionalidade nova (a primeira que ainda não estiver em uso). */
export const FEATURE_COLORS = ['#7f77dd', '#1d9e75', '#d85a30', '#378add', '#d4537e', '#ba7517', '#639922', '#e24b4a', '#0f9bb0', '#8a6f4d'];

export function nextFeatureColor(features: DocFeature[]): string {
  const used = new Set(features.map((f) => f.color.toLowerCase().slice(0, 7)));
  return FEATURE_COLORS.find((c) => !used.has(c)) ?? FEATURE_COLORS[features.length % FEATURE_COLORS.length];
}

/** O que pode fazer parte de uma funcionalidade: telas, componentes e conjuntos de variantes do topo de uma página. */
export function canBeInFeature(n: SceneNode | undefined, parentIsPage: boolean): boolean {
  return !!n && parentIsPage && (n.type === 'frame' || n.type === 'component' || n.type === 'component-set');
}

/** Funcionalidades de que a camada faz parte. */
export function featuresOf(doc: Pick<ZalDocument, 'features'>, nodeId: string): DocFeature[] {
  return (doc.features ?? []).filter((f) => f.nodes.includes(nodeId));
}

export interface FeatureGroup {
  page: Page;
  screens: SceneNode[];
  components: SceneNode[];
}

/**
 * Telas e componentes de uma funcionalidade, por página (ids que não existem mais ficam de fora).
 * As páginas com telas vêm antes das que só têm componentes; dentro de cada grupo, a ordem do arquivo.
 */
export function featureGroups(doc: Pick<ZalDocument, 'pages'>, feature: Pick<DocFeature, 'nodes'>): FeatureGroup[] {
  const want = new Set(feature.nodes);
  const out: FeatureGroup[] = [];
  for (const page of doc.pages) {
    const mine = page.children.filter((n) => want.has(n.id));
    if (!mine.length) continue;
    out.push({ page, screens: mine.filter((n) => n.type === 'frame'), components: mine.filter((n) => n.type !== 'frame') });
  }
  return [...out.filter((g) => g.screens.length), ...out.filter((g) => !g.screens.length)];
}

/** Quantas telas e quantos componentes a funcionalidade tem. */
export function featureCounts(doc: Pick<ZalDocument, 'pages'>, feature: Pick<DocFeature, 'nodes'>): { screens: number; components: number } {
  let screens = 0, components = 0;
  for (const g of featureGroups(doc, feature)) {
    screens += g.screens.length;
    components += g.components.length;
  }
  return { screens, components };
}

export const statusOf = (f: Pick<DocFeature, 'status'>): FeatureStatus => f.status ?? 'active';

export const FEATURE_STATUS_LABEL: Record<FeatureStatus, string> = { active: 'Em andamento', delivered: 'Entregue', archived: 'Arquivada' };

/**
 * Impressão digital do conteúdo de uma tela ou componente: muda quando algo desenhado muda, mas não
 * quando ela só é movida no canvas, bloqueada ou trocada de página. Componentes usados pela tela
 * entram pelo id (trocar de componente conta; editar o componente, não — ele tem a própria marca).
 */
export function contentHash(node: SceneNode): string {
  const { x: _x, y: _y, locked: _l, ...rest } = node as SceneNode & { locked?: boolean };
  return hashText(canonical(rest));
}

/** JSON com as chaves em ordem: o mesmo conteúdo dá o mesmo texto, venha do editor ou do arquivo publicado. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

/** Telas e componentes da funcionalidade, por id, para achar rápido. */
function topIndex(doc: Pick<ZalDocument, 'pages'>): Map<string, { node: SceneNode; page: Page }> {
  const out = new Map<string, { node: SceneNode; page: Page }>();
  for (const page of doc.pages) for (const node of page.children) out.set(node.id, { node, page });
  return out;
}

/** O nome e o tipo atuais de cada tela, para guardar junto com a marcação. */
export function featureItemsFor(doc: Pick<ZalDocument, 'pages'>, ids: string[], base: Record<string, FeatureItem> = {}): Record<string, FeatureItem> {
  const idx = topIndex(doc);
  const out: Record<string, FeatureItem> = {};
  for (const id of ids) {
    const n = idx.get(id)?.node;
    out[id] = n ? { ...base[id], name: n.name } : base[id] ?? { name: '' };
  }
  return out;
}

/** As impressões digitais de agora (usadas ao entregar). */
export function featureHashes(doc: Pick<ZalDocument, 'pages'>, f: Pick<DocFeature, 'nodes' | 'items'>): Record<string, FeatureItem> {
  const idx = topIndex(doc);
  const out: Record<string, FeatureItem> = {};
  for (const id of f.nodes) {
    const n = idx.get(id)?.node;
    out[id] = n ? { name: n.name, hash: contentHash(n) } : f.items?.[id] ?? { name: '' };
  }
  return out;
}

export interface FeatureHealth {
  /** Telas que não existem mais no arquivo, com o nome que tinham. */
  missing: { id: string; name: string }[];
  /** Telas que mudaram depois da entrega. */
  changed: string[];
}

/** O que mudou nas telas da funcionalidade: as que sumiram e, depois da entrega, as que mudaram. */
export function featureHealth(doc: Pick<ZalDocument, 'pages'>, f: Pick<DocFeature, 'nodes' | 'items' | 'status'>): FeatureHealth {
  const idx = topIndex(doc);
  const missing: FeatureHealth['missing'] = [];
  const changed: string[] = [];
  for (const id of f.nodes) {
    const hit = idx.get(id);
    if (!hit) {
      missing.push({ id, name: f.items?.[id]?.name || 'Tela sem nome' });
      continue;
    }
    const was = f.items?.[id]?.hash;
    if (statusOf(f) !== 'active' && was && was !== contentHash(hit.node)) changed.push(id);
  }
  return { missing, changed };
}

/** Procura por nome ou código (sem diferença de acentos nem de maiúsculas). */
export function matchFeature(f: Pick<DocFeature, 'name' | 'code'>, query: string): boolean {
  const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const q = norm(query.trim());
  if (!q) return true;
  return norm(f.name).includes(q) || norm(f.code ?? '').includes(q);
}
