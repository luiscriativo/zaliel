// Pendências do arquivo: o que ficou para resolver depois (fontes que faltam, o que a importação
// não converteu igual). Ficam gravadas no .zal até serem resolvidas ou dispensadas.
import type { DocIssue, InstanceOverride, SceneNode, Style, TextRun, ZalDocument } from './types';
import type { ImportReport } from './import/common';
import type { Op } from './ops';
import { walk } from './document';
import { clone, uid } from './util';

/** Pendências de uma importação: uma por fonte que falta e uma por aviso. */
export function issuesFromImport(report: ImportReport, missingFonts: string[], source: string, exists: (id: string) => boolean = () => true): DocIssue[] {
  const now = Date.now();
  const out: DocIssue[] = missingFonts.map((family) => ({ id: uid(), kind: 'font', title: `Fonte “${family}” não está instalada`, family, source, createdAt: now }));
  const details = report.details ?? report.warnings.map((text) => ({ text, count: 1, nodes: [] as string[] }));
  for (const d of details) {
    const nodes = d.nodes.filter(exists);
    out.push({ id: uid(), kind: 'import', title: d.text, ...(d.count > 1 ? { count: d.count } : {}), ...(nodes.length ? { nodes } : {}), source, createdAt: now });
  }
  return out;
}

const swapRuns = (runs: TextRun[] | undefined, from: string, to: string): TextRun[] | undefined =>
  runs?.some((r) => r.family === from) ? runs.map((r) => (r.family === from ? { ...r, family: to } : r)) : undefined;

/** Camadas de texto (e trechos, overrides e estilos) que usam a fonte. */
export function fontUsage(doc: ZalDocument, family: string): number {
  let n = 0;
  for (const p of doc.pages) walk(p.children, (node) => {
    if (node.type === 'text' && (node.style.family === family || node.runs?.some((r) => r.family === family))) n++;
    if (node.type === 'instance') for (const o of Object.values(node.overrides ?? {})) if (o.style?.family === family || o.runs?.some((r) => r.family === family)) n++;
  });
  return n;
}

/**
 * Troca uma fonte por outra em todo o arquivo: textos, trechos com estilo próprio, overrides de
 * instâncias e estilos de texto. Componentes de bibliotecas ligadas não mudam (são cópias de outro arquivo).
 */
export function replaceFontOps(doc: ZalDocument, from: string, to: string): Op[] {
  const ops: Op[] = [];
  for (const p of doc.pages) walk(p.children, (n: SceneNode) => {
    if (n.type === 'text') {
      if (n.style.family === from) ops.push({ op: 'set', id: n.id, key: 'style', value: { ...n.style, family: to } });
      const runs = swapRuns(n.runs, from, to);
      if (runs) ops.push({ op: 'set', id: n.id, key: 'runs', value: runs });
    }
    if (n.type === 'instance' && n.overrides) {
      let changed = false;
      const next: Record<string, InstanceOverride> = {};
      for (const [k, o] of Object.entries(n.overrides)) {
        const style = o.style?.family === from ? { ...o.style, family: to } : o.style;
        const runs = swapRuns(o.runs, from, to);
        if (style !== o.style || runs) changed = true;
        next[k] = { ...o, ...(style ? { style } : {}), ...(runs ? { runs } : {}) };
      }
      if (changed) ops.push({ op: 'set', id: n.id, key: 'overrides', value: next });
    }
  });
  if (doc.styles?.some((s) => s.type === 'text' && s.text.family === from)) {
    const styles = clone(doc.styles).map((s) => (s.type === 'text' && s.text.family === from ? ({ ...s, text: { ...s.text, family: to } } as Style) : s));
    ops.push({ op: 'doc', key: 'styles', value: styles });
  }
  return ops;
}
