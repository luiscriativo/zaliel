// Bibliotecas do Figma no Zaliel. Cada biblioteca externa usada por um .fig vira um arquivo .zal
// comum (que dá para abrir e editar) e vai ganhando os componentes que aparecem em cada arquivo
// importado: o Figma só guarda no arquivo os componentes da biblioteca que ele usa.
import type { ContainerNode, LinkedLibrary, SceneNode, VariableCollection, ZalDocument } from '../types';
import { buildLibrary, publishedComponents } from '../file';
import { clone } from '../util';
import { newDocument, type FigmaLibraryInfo } from './common';
import { gridLayout } from './fig';

/**
 * Como juntar uma cópia que chegou com a que já existe:
 * - `newer`: fica a versão mais nova publicada (o arquivo da biblioteca nunca volta para trás);
 * - `incoming`: fica a que chegou (a cópia dentro do documento importado mostra o que o .fig tinha).
 */
export type LibraryMergePolicy = 'newer' | 'incoming';

export interface LibraryMerge {
  doc: ZalDocument;
  added: number;
  updated: number;
  total: number;
}

const PROVISIONAL = /^Biblioteca do Figma [0-9a-f]{6}$/;

/** "108:255" → [108, 255]. */
function versionOf(n: SceneNode): [number, number] | null {
  const m = /^(\d+):(\d+)$/.exec(String(n.meta?.figmaVersion ?? ''));
  return m ? [Number(m[1]), Number(m[2])] : null;
}

function isNewer(a: SceneNode, b: SceneNode): boolean {
  const va = versionOf(a), vb = versionOf(b);
  if (!va) return false;
  if (!vb) return true;
  return va[0] > vb[0] || (va[0] === vb[0] && va[1] > vb[1]);
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Caixa do conjunto de variantes envolve todas as variantes. */
function fitSet(set: ContainerNode): void {
  for (const c of set.children) {
    set.width = Math.max(set.width, c.x + c.width);
    set.height = Math.max(set.height, c.y + c.height);
  }
}

/** Junta a cópia de uma biblioteca (vinda de um .fig) com o documento da biblioteca (ou cria um). */
export function mergeFigmaLibrary(existing: ZalDocument | null, incoming: LinkedLibrary, info: FigmaLibraryInfo, policy: LibraryMergePolicy = 'newer'): LibraryMerge {
  const doc = existing ? clone(existing) : newDocument(info.name, [{ id: `${info.id}-componentes`, name: 'Componentes', background: '#f4f2ee', children: [] }]);
  if (!existing) doc.id = info.id;
  doc.meta = { ...doc.meta, figmaLibrary: { key: info.key } };
  // nome provisório troca pelo de verdade quando ele aparece (um nome dado à mão fica)
  if (info.named && PROVISIONAL.test(doc.name)) doc.name = info.name;
  const replace = (inc: SceneNode, cur: SceneNode) => (policy === 'incoming' ? !same(inc, cur) : isNewer(inc, cur));

  // onde está cada componente (no topo das páginas)
  const where = new Map<string, { list: SceneNode[]; index: number }>();
  for (const p of doc.pages) p.children.forEach((n, index) => where.set(n.id, { list: p.children, index }));

  let added = 0, updated = 0;
  const fresh: SceneNode[] = [];
  for (const c of incoming.components) {
    const at = where.get(c.id);
    const cur = at?.list[at.index] as ContainerNode | undefined;
    if (!at || !cur) {
      fresh.push(clone(c));
      added += c.type === 'component-set' ? c.children.length : 1;
      continue;
    }
    if (c.type === 'component-set' && cur.type === 'component-set') {
      // variantes: as que faltam entram; as que mudaram seguem a regra
      const set = replace(c, cur) ? { ...clone(c), x: cur.x, y: cur.y } : cur;
      const byId = new Map(c.children.map((v) => [v.id, v]));
      const merged: SceneNode[] = [];
      for (const v of set === cur ? cur.children : c.children) {
        const old = cur.children.find((o) => o.id === v.id);
        const inc = byId.get(v.id);
        if (!old) {
          merged.push(clone(v));
          added++;
        } else if (inc && replace(inc, old)) {
          merged.push(clone(inc));
          if (!same(inc, old)) updated++;
        } else merged.push(old);
      }
      for (const v of set === cur ? c.children : cur.children) {
        if (merged.some((m) => m.id === v.id)) continue;
        merged.push(clone(v));
        if (set === cur) added++;
      }
      set.children = merged;
      fitSet(set);
      at.list[at.index] = set;
      continue;
    }
    if (replace(c, cur)) {
      at.list[at.index] = { ...clone(c), x: cur.x, y: cur.y };
      updated++;
    }
  }
  if (fresh.length) {
    // abaixo do que já existe, em ordem alfabética
    const page = doc.pages[0];
    const bottom = page.children.reduce((m, n) => Math.max(m, n.y + n.height), 0);
    fresh.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    gridLayout(fresh, page.children.length ? bottom + 160 : 0);
    page.children.push(...fresh);
  }

  doc.variables = mergeVariables(doc.variables, incoming.variables ?? [], policy);
  for (const [k, a] of Object.entries(incoming.assets ?? {})) if (!doc.assets[k]) doc.assets[k] = a;
  const total = publishedComponents(doc).reduce((s, c) => s + (c.type === 'component-set' ? c.children.length : 1), 0);
  return { doc, added, updated, total };
}

function mergeVariables(current: VariableCollection[], incoming: VariableCollection[], policy: LibraryMergePolicy): VariableCollection[] {
  const out = clone(current);
  for (const col of incoming) {
    const cur = out.find((c) => c.id === col.id);
    if (!cur) {
      out.push(clone(col));
      continue;
    }
    for (const m of col.modes) if (!cur.modes.some((x) => x.id === m.id)) cur.modes.push({ ...m });
    for (const v of col.variables) {
      const i = cur.variables.findIndex((x) => x.id === v.id);
      if (i < 0) cur.variables.push(clone(v));
      else if (policy === 'incoming') cur.variables[i] = clone(v);
    }
  }
  return out;
}

/**
 * Cópia da biblioteca para guardar no documento importado: tudo o que o arquivo da biblioteca tem,
 * mas com as versões que o .fig usava. Se o arquivo da biblioteca for mais novo, o Zaliel avisa
 * que há atualização (como no Figma).
 */
export function linkFigmaLibrary(libraryDoc: ZalDocument, incoming: LinkedLibrary, info: FigmaLibraryInfo, path: string): LinkedLibrary {
  return buildLibrary(mergeFigmaLibrary(libraryDoc, incoming, info, 'incoming').doc, path);
}

/** Ids das outras bibliotecas que os componentes de um documento usam. */
export function libraryRefs(doc: ZalDocument): string[] {
  const out = new Set<string>();
  const text = JSON.stringify(doc.pages);
  for (const m of text.matchAll(/"library":"([^"]+)"/g)) if (m[1] !== doc.id) out.add(m[1]);
  return [...out];
}
