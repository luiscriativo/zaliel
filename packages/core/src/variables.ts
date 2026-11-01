// Variáveis (tokens) com modos — ex.: cores para tema claro e escuro.
import type { Expr, ExprOp, Paint, Variable, VariableCollection, VariableValue, ZalDocument } from './types';

export function allCollections(doc: ZalDocument): VariableCollection[] {
  return [...doc.variables, ...doc.libraries.flatMap((l) => l.variables ?? [])];
}

export function findVariable(doc: ZalDocument, id: string): { variable: Variable; collection: VariableCollection } | undefined {
  for (const collection of allCollections(doc)) {
    const variable = collection.variables.find((v) => v.id === id);
    if (variable) return { variable, collection };
  }
  return undefined;
}

/** Valor da variável no modo escolhido (segue aliases, com proteção contra ciclos). */
export function resolveVariable(doc: ZalDocument, id: string, modes: Record<string, string> = {}, depth = 0): VariableValue | undefined {
  const found = findVariable(doc, id);
  if (!found || depth > 16) return undefined;
  const mode = modes[found.collection.id] ?? found.collection.defaultMode;
  const v = found.variable.values[mode] ?? found.variable.values[found.collection.defaultMode];
  if (v && typeof v === 'object' && 'alias' in v) return resolveVariable(doc, v.alias, modes, depth + 1);
  return v;
}

/** Aplica a variável ligada a uma pintura sólida (se houver). */
export function resolvePaint(doc: ZalDocument, p: Paint, modes?: Record<string, string>): Paint {
  if (p.type === 'solid' && p.variable) {
    const v = resolveVariable(doc, p.variable, modes);
    if (typeof v === 'string') return { ...p, color: v };
  }
  return p;
}

// ── Valores na apresentação do protótipo ─────────────────────────────────────

/** Valor concreto de uma variável (sem alias). */
export type PlainValue = string | number | boolean;

/**
 * Cópia rasa do documento em que as variáveis de `values` passam a valer o mesmo em todos os modos
 * (o estado da apresentação). Quem segue alias para elas também vê o valor novo.
 */
export function withValues(doc: ZalDocument, values: Record<string, PlainValue>): ZalDocument {
  if (!Object.keys(values).length) return doc;
  const patch = (cols: VariableCollection[]) =>
    cols.map((c) => (c.variables.some((v) => v.id in values) ? { ...c, variables: c.variables.map((v) => (v.id in values ? { ...v, values: Object.fromEntries([...c.modes.map((m) => m.id), c.defaultMode].map((m) => [m, values[v.id]])) } : v)) } : c));
  return { ...doc, variables: patch(doc.variables), libraries: doc.libraries.map((l) => (l.variables ? { ...l, variables: patch(l.variables) } : l)) };
}

/** Verdadeiro/falso de um valor (texto vazio, 0 e "false" são falsos). */
export function truthy(v: VariableValue | undefined): boolean {
  if (typeof v === 'string') return v !== '' && v.toLowerCase() !== 'false';
  return typeof v === 'number' ? v !== 0 : v === true;
}

/** Valor como texto (números sem as casas de ponto flutuante sobrando). */
export function stringify(v: VariableValue | undefined): string {
  if (typeof v === 'number') return String(Math.round(v * 10000) / 10000);
  if (v === undefined || typeof v === 'object') return '';
  return String(v);
}

const num = (v: PlainValue | undefined) => (typeof v === 'number' ? v : typeof v === 'boolean' ? Number(v) : Number(v ?? NaN));
/** Igualdade como no Figma: cores sem diferença de maiúsculas, número com texto pelo valor. */
const same = (a: PlainValue | undefined, b: PlainValue | undefined) => {
  if (typeof a === 'string' && typeof b === 'string') return a === b || (a.startsWith('#') && a.toLowerCase() === b.toLowerCase());
  if (typeof a === 'number' || typeof b === 'number') return num(a) === num(b);
  return a === b;
};

/** Calcula uma expressão. `get` dá o valor atual de uma variável. */
export function evaluate(e: Expr | undefined, get: (id: string) => PlainValue | undefined, depth = 0): PlainValue | undefined {
  if (!e || depth > 32) return undefined;
  if ('value' in e) return e.value;
  if ('variable' in e) return get(e.variable);
  const args = e.args.map((a) => evaluate(a, get, depth + 1));
  const [a, b] = args;
  switch (e.op) {
    case 'not':
      return !truthy(a);
    case 'truthy':
      return truthy(a);
    case 'negate':
      return -num(a);
    case 'text':
      return stringify(a);
    case 'add':
      // texto com qualquer coisa junta os textos (como no Figma)
      return args.some((x) => typeof x === 'string') ? args.map(stringify).join('') : args.reduce<number>((s, x) => s + num(x), 0);
    case 'subtract':
      return num(a) - num(b);
    case 'multiply':
      return args.reduce<number>((s, x) => s * num(x), 1);
    case 'divide':
      return num(b) === 0 ? 0 : num(a) / num(b);
    case 'equals':
      return same(a, b);
    case 'not-equals':
      return !same(a, b);
    case 'less':
      return num(a) < num(b);
    case 'less-equal':
      return num(a) <= num(b);
    case 'greater':
      return num(a) > num(b);
    case 'greater-equal':
      return num(a) >= num(b);
    case 'and':
      return args.every(truthy);
    case 'or':
      return args.some(truthy);
  }
  return undefined;
}

const SYMBOLS: Partial<Record<ExprOp, string>> = {
  add: '+', subtract: '−', multiply: '×', divide: '÷', equals: '=', 'not-equals': '≠', less: '<', 'less-equal': '≤', greater: '>', 'greater-equal': '≥', and: 'e', or: 'ou',
};

/** Expressão legível ("contador + 1", "aberto = verdadeiro e etapa > 2"). `nameOf` dá o nome de uma variável. */
export function describeExpr(e: Expr | undefined, nameOf: (id: string) => string, depth = 0): string {
  if (!e) return '—';
  if ('value' in e) return typeof e.value === 'boolean' ? (e.value ? 'verdadeiro' : 'falso') : typeof e.value === 'string' && !e.value.startsWith('#') ? `“${e.value}”` : String(e.value);
  if ('variable' in e) return nameOf(e.variable);
  const parts = e.args.map((a) => describeExpr(a, nameOf, depth + 1));
  let out: string;
  if (e.op === 'not') out = `não ${parts[0]}`;
  else if (e.op === 'negate') out = `−${parts[0]}`;
  else if (e.op === 'truthy' || e.op === 'text') return parts[0];
  else out = parts.join(` ${SYMBOLS[e.op]} `);
  return depth && e.args.length > 1 ? `(${out})` : out;
}
