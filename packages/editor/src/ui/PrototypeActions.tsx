// Campos de uma ação do protótipo (também os passos de dentro de "se… então… senão"):
// destino, variante, link, mudar variável e condição.
import { useState } from 'react';
import { Link2, Layers, Component, Globe, Plus, Trash2, Variable as VariableIcon, GitBranch } from 'lucide-react';
import {
  allCollections,
  describeExpr,
  findVariable,
  TRANSITIONS,
  OVERLAY_POSITIONS,
  isOverlayPoint,
  type OverlayPosition,
  OVERLAY_BACKGROUND,
  ACTION_OPTIONS,
  type ContainerNode,
  type Expr,
  type ExprOp,
  type Interaction,
  type InteractionStep,
  type PlainValue,
  type SceneNode,
  type VariableType,
} from '@zaliel/core';
import { IconBtn, NumberField, Select, Check, TextField } from './controls';
import { PaintPicker } from './ColorPicker';
import type { Editor } from '../editor';

const row = { marginTop: 8 };
/** Rótulo à esquerda dos campos (mais estreito dentro dos ramos, que já têm recuo). */
const labFor = (depth: number) => ({ width: depth ? 56 : 80, flex: 'none' as const });

/** O que os campos precisam saber da seleção. */
export interface StepContext {
  ed: Editor;
  /** Telas que podem ser destino. */
  frames: { value: string; label: string }[];
  /** Todas as telas da página (para manter um destino que ainda vale). */
  screens: SceneNode[];
  /** Variantes que a camada pode virar. */
  variants: ContainerNode[];
  /** Camada selecionada (para não sugerir a variante em que ela já está). */
  ownId?: string;
}

/** Condições dentro de condições: até onde o painel deixa aninhar. */
const MAX_DEPTH = 2;

/** Opção do seletor para a sobreposição num ponto fixo {x, y} da tela. */
const POINT = 'point' as const;
const POSITION_OPTIONS: { value: OverlayPosition | typeof POINT; label: string }[] = [...OVERLAY_POSITIONS, { value: POINT, label: 'Ponto fixo na tela' }];

const TYPE_NAMES: Record<VariableType, string> = { boolean: 'sim/não', number: 'número', string: 'texto', color: 'cor' };

function variableOptions(ed: Editor) {
  return allCollections(ed.doc).flatMap((c) => c.variables.map((v) => ({ value: v.id, label: `${c.name} / ${v.name} (${TYPE_NAMES[v.type]})` })));
}

const typeOf = (ed: Editor, id: string | undefined): VariableType | undefined => (id ? findVariable(ed.doc, id)?.variable.type : undefined);

/** Valor inicial de um tipo (o atual da variável, quando dá). */
function defaultValue(ed: Editor, id: string): PlainValue {
  const v = ed.presentView().value(id);
  if (v !== undefined) return v;
  const t = typeOf(ed, id);
  return t === 'boolean' ? true : t === 'number' ? 0 : t === 'color' ? '#000000' : '';
}

/** Ação nova (ou trocada) com os campos que ela usa, aproveitando o que já dá. */
function withAction(step: InteractionStep, action: Interaction['action'], c: StepContext): InteractionStep {
  const base: InteractionStep = { action };
  if (action === 'navigate' || action === 'overlay' || action === 'swap-overlay') {
    base.target = step.target && c.screens.some((s) => s.id === step.target) ? step.target : c.frames[0]?.value;
    base.transition = step.transition ?? (action === 'navigate' ? 'instant' : 'dissolve');
    base.duration = step.duration ?? 200;
    if (action !== 'navigate') base.overlay = step.overlay ?? { position: 'center', closeOutside: true };
  }
  if (action === 'change-to') base.target = c.variants.find((v) => v.id !== c.ownId)?.id ?? c.variants[0]?.id;
  if (action === 'url') base.url = step.url ?? 'https://';
  if (action === 'set-variable') {
    const first = step.variable ?? variableOptions(c.ed)[0]?.value;
    if (first) {
      base.variable = first;
      base.value = step.value ?? { value: typeOf(c.ed, first) === 'boolean' ? !defaultValue(c.ed, first) : defaultValue(c.ed, first) };
    }
  }
  if (action === 'conditional') {
    const first = variableOptions(c.ed)[0]?.value;
    base.condition = step.condition ?? (first ? clauseExpr({ variable: first, op: typeOf(c.ed, first) === 'boolean' ? 'truthy' : 'equals', value: defaultValue(c.ed, first) }) : { value: true });
    base.then = step.then ?? [];
    base.else = step.else ?? [];
  }
  return base;
}

/** Passo novo dentro de uma condição: muda a primeira variável (ou navega, sem variáveis). */
function newStep(c: StepContext): InteractionStep {
  return withAction({ action: 'navigate' }, variableOptions(c.ed).length ? 'set-variable' : 'navigate', c);
}

/** Campos de uma ação. `onChange` recebe a ação inteira; `merge` junta mudanças seguidas no desfazer. */
export function StepFields({ step, onChange, c, depth = 0 }: { step: InteractionStep; onChange: (s: InteractionStep, merge?: string) => void; c: StepContext; depth?: number }) {
  const { ed } = c;
  const patch = (p: Partial<InteractionStep>, merge?: string) => onChange({ ...step, ...p }, merge);
  const ov = step.overlay ?? {};
  const bg = ov.background === undefined ? OVERLAY_BACKGROUND : ov.background;
  const framed = step.action === 'navigate' || step.action === 'overlay' || step.action === 'swap-overlay';
  const lab = labFor(depth);
  const actions = depth >= MAX_DEPTH ? ACTION_OPTIONS.filter((o) => o.value !== 'conditional') : ACTION_OPTIONS;
  return (
    <>
      <div style={row}>
        <Select className="block" value={step.action} options={actions} onChange={(v) => onChange(withAction(step, v, c))} />
      </div>
      {framed && (
        <div className="row" style={row}>
          <span className="label" style={lab}>{step.action === 'navigate' ? <><Link2 size={11} style={{ verticalAlign: -1 }} /> Destino</> : <><Layers size={11} style={{ verticalAlign: -1 }} /> Frame</>}</span>
          <Select className="grow" value={step.target ?? ''} options={c.frames} onChange={(v) => patch({ target: v })} />
        </div>
      )}
      {step.action === 'change-to' && (
        <div className="row" style={row}>
          <span className="label" style={lab}><Component size={11} style={{ verticalAlign: -1 }} /> Variante</span>
          {c.variants.length
            ? <Select className="grow" value={step.target ?? ''} options={c.variants.map((v) => ({ value: v.id, label: v.name }))} onChange={(v) => patch({ target: v })} />
            : <span className="muted grow">Só em componentes com variantes (ou dentro deles).</span>}
        </div>
      )}
      {step.action === 'url' && (
        <div className="row" style={row}>
          <span className="label" style={lab}><Globe size={11} style={{ verticalAlign: -1 }} /> Link</span>
          <TextField className="grow" value={step.url ?? ''} placeholder="https://" onChange={(v) => patch({ url: v.trim() })} />
        </div>
      )}
      {step.action === 'set-variable' && <SetVariableFields step={step} patch={patch} c={c} depth={depth} />}
      {step.action === 'conditional' && <ConditionalFields step={step} patch={patch} c={c} depth={depth} />}
      {step.target && framed && !ed.model.index.get(step.target) && <div className="label" style={{ color: 'var(--danger)', marginTop: 4 }}>O frame de destino não existe mais.</div>}
      {(step.action === 'overlay' || step.action === 'swap-overlay') && (
        <>
          <div className="row" style={row}>
            <span className="label" style={lab}>Posição</span>
            <Select
              className="grow"
              value={isOverlayPoint(ov.position) ? POINT : (ov.position ?? 'center')}
              options={POSITION_OPTIONS}
              onChange={(v) => patch({ overlay: { ...ov, position: v === POINT ? (isOverlayPoint(ov.position) ? ov.position : { x: 0, y: 0 }) : v, ...(v === 'manual' ? { offset: ov.offset ?? { x: 0, y: 0 } } : {}) } })}
            />
          </div>
          {isOverlayPoint(ov.position) && (
            <div className="grid2" style={row}>
              <NumberField lead="X" title="Distância da borda esquerda da tela" value={ov.position.x} onChange={(v, o) => patch({ overlay: { ...ov, position: { x: v, y: isOverlayPoint(ov.position) ? ov.position.y : 0 } } }, o.merge)} />
              <NumberField lead="Y" title="Distância do topo da tela" value={ov.position.y} onChange={(v, o) => patch({ overlay: { ...ov, position: { x: isOverlayPoint(ov.position) ? ov.position.x : 0, y: v } } }, o.merge)} />
            </div>
          )}
          {ov.position === 'manual' && (
            <div className="grid2" style={row}>
              <NumberField lead="X" title="Distância horizontal do canto de quem abriu" value={ov.offset?.x ?? 0} onChange={(v, o) => patch({ overlay: { ...ov, offset: { x: v, y: ov.offset?.y ?? 0 } } }, o.merge)} />
              <NumberField lead="Y" title="Distância vertical do canto de quem abriu" value={ov.offset?.y ?? 0} onChange={(v, o) => patch({ overlay: { ...ov, offset: { x: ov.offset?.x ?? 0, y: v } } }, o.merge)} />
            </div>
          )}
          <div className="row" style={row}>
            <span className="label" style={lab}>Fundo</span>
            <NumberField
              className="grow"
              unit="%"
              min={0}
              max={100}
              value={bg ? Math.round((parseInt(bg.slice(7, 9) || 'ff', 16) / 255) * 100) : 0}
              onChange={(v, o) => {
                const a = Math.round((Math.max(0, Math.min(100, v)) / 100) * 255);
                patch({ overlay: { ...ov, background: a ? `#000000${a.toString(16).padStart(2, '0')}` : '' } }, o.merge);
              }}
            />
          </div>
          <div style={row}>
            <Check checked={ov.closeOutside !== false} onChange={(v) => patch({ overlay: { ...ov, closeOutside: v } })} label="Fechar ao clicar fora" />
          </div>
        </>
      )}
      {framed && (
        <>
          <div className="row" style={row}>
            <span className="label" style={lab}>Transição</span>
            <Select className="grow" value={step.transition ?? 'instant'} options={TRANSITIONS} onChange={(v) => patch({ transition: v })} />
          </div>
          {step.transition && step.transition !== 'instant' && (
            <div className="row" style={row}>
              <span className="label" style={lab}>Duração</span>
              <NumberField className="grow" unit="ms" min={50} max={3000} step={10} value={step.duration ?? 300} onChange={(v, o) => patch({ duration: Math.round(v) }, o.merge)} />
            </div>
          )}
        </>
      )}
    </>
  );
}

function NoVariables({ ed }: { ed: Editor }) {
  return (
    <div className="muted" style={{ ...row, lineHeight: 1.5 }}>
      Este arquivo ainda não tem variáveis. Crie em <a style={{ color: 'var(--accent)', cursor: 'pointer' }} onClick={() => ed.openDialog('variables')}>Variáveis</a> (sim/não, número, texto ou cor).
    </div>
  );
}

// ── Valores ──────────────────────────────────────────────────────────────────

/** Campo de um valor fixo no tipo da variável. */
function ValueField({ type, value, onChange }: { type: VariableType | undefined; value: PlainValue | undefined; onChange: (v: PlainValue, merge?: string) => void }) {
  const [picker, setPicker] = useState<DOMRect | null>(null);
  if (type === 'boolean')
    return <Select className="grow" value={value === true || value === 'true' ? 'true' : 'false'} options={[{ value: 'true', label: 'Verdadeiro' }, { value: 'false', label: 'Falso' }]} onChange={(v) => onChange(v === 'true')} />;
  if (type === 'number') return <NumberField className="grow" value={typeof value === 'number' ? value : Number(value) || 0} onChange={(v, o) => onChange(v, o.merge)} />;
  if (type === 'color') {
    const hex = typeof value === 'string' && value.startsWith('#') ? value : '#000000';
    return (
      <div className="field grow">
        <span className="lead">
          <button className="swatch" aria-label="Escolher cor" onClick={(e) => setPicker(e.currentTarget.getBoundingClientRect())}>
            <i style={{ background: hex }} />
          </button>
        </span>
        <span className="grow">{hex.toUpperCase()}</span>
        {picker && <PaintPicker anchor={picker} allowImage={false} paint={{ type: 'solid', color: hex }} onClose={() => setPicker(null)} onChange={(p, merge) => p.type === 'solid' && onChange(p.color, merge)} />}
      </div>
    );
  }
  return <TextField className="grow" value={value === undefined ? '' : String(value)} onChange={(v) => onChange(v)} />;
}

type SetMode = 'set' | 'toggle' | 'add' | 'subtract' | 'copy' | 'expr';

/** Como o valor de "mudar variável" foi montado (para mostrar o campo certo). */
function setModeOf(variable: string, e: Expr | undefined): SetMode {
  if (!e) return 'set';
  if ('value' in e) return 'set';
  if ('variable' in e) return 'copy';
  const [a, b] = e.args;
  const self = a && 'variable' in a && a.variable === variable;
  if (e.op === 'not' && e.args.length === 1 && self) return 'toggle';
  if ((e.op === 'add' || e.op === 'subtract') && e.args.length === 2 && self && b && 'value' in b && typeof b.value === 'number') return e.op;
  return 'expr';
}

function SetVariableFields({ step, patch, c, depth }: { step: InteractionStep; patch: (p: Partial<InteractionStep>, merge?: string) => void; c: StepContext; depth: number }) {
  const { ed } = c;
  const lab = labFor(depth);
  const options = variableOptions(ed);
  if (!options.length) return <NoVariables ed={ed} />;
  const id = step.variable ?? '';
  const type = typeOf(ed, id);
  const mode = setModeOf(id, step.value);
  const nameOf = (v: string) => findVariable(ed.doc, v)?.variable.name ?? 'variável ausente';
  const literal = step.value && 'value' in step.value ? step.value.value : undefined;
  const amount = step.value && 'op' in step.value && step.value.args[1] && 'value' in step.value.args[1] ? Number(step.value.args[1].value) : 1;
  const modes: { value: SetMode; label: string }[] = [
    { value: 'set', label: 'Passa a valer' },
    ...(type === 'boolean' ? [{ value: 'toggle' as const, label: 'Inverter (sim ↔ não)' }] : []),
    ...(type === 'number' ? [{ value: 'add' as const, label: 'Somar' }, { value: 'subtract' as const, label: 'Subtrair' }] : []),
    { value: 'copy', label: 'Copiar de outra variável' },
    ...(mode === 'expr' ? [{ value: 'expr' as const, label: 'Expressão' }] : []),
  ];
  const setMode = (m: SetMode) => {
    if (m === 'set') patch({ value: { value: defaultValue(ed, id) } });
    if (m === 'toggle') patch({ value: { op: 'not', args: [{ variable: id }] } });
    if (m === 'add' || m === 'subtract') patch({ value: { op: m, args: [{ variable: id }, { value: 1 }] } });
    if (m === 'copy') patch({ value: { variable: options.find((o) => o.value !== id && typeOf(ed, o.value) === type)?.value ?? id } });
  };
  return (
    <>
      <div className="row" style={row}>
        <span className="label" style={lab}><VariableIcon size={11} style={{ verticalAlign: -1 }} /> Variável</span>
        <Select
          className="grow"
          value={id}
          options={options}
          onChange={(v) => {
            // outro tipo: o valor antigo não serve mais
            const keep = typeOf(ed, v) === type && mode !== 'toggle' && mode !== 'add' && mode !== 'subtract';
            patch({ variable: v, value: keep && step.value ? step.value : { value: defaultValue(ed, v) } });
          }}
        />
      </div>
      {id && !type && <div className="label" style={{ color: 'var(--danger)', marginTop: 4 }}>A variável não existe mais.</div>}
      <div className="row" style={row}>
        <span className="label" style={lab}>Valor</span>
        <Select className="grow" value={mode} options={modes} onChange={setMode} />
      </div>
      {mode === 'set' && (
        <div className="row" style={row}>
          <span className="label" style={lab} />
          <ValueField type={type} value={literal} onChange={(v, merge) => patch({ value: { value: v } }, merge)} />
        </div>
      )}
      {(mode === 'add' || mode === 'subtract') && (
        <div className="row" style={row}>
          <span className="label" style={lab} />
          <NumberField className="grow" value={amount} onChange={(v, o) => patch({ value: { op: mode, args: [{ variable: id }, { value: v }] } }, o.merge)} />
        </div>
      )}
      {mode === 'copy' && step.value && 'variable' in step.value && (
        <div className="row" style={row}>
          <span className="label" style={lab}>De</span>
          <Select className="grow" value={step.value.variable} options={options} onChange={(v) => patch({ value: { variable: v } })} />
        </div>
      )}
      {mode === 'expr' && <div className="proto-expr">{nameOf(id)} = {describeExpr(step.value, nameOf)}</div>}
    </>
  );
}

// ── Condições ────────────────────────────────────────────────────────────────

type ClauseOp = 'truthy' | 'not' | 'equals' | 'not-equals' | 'less' | 'less-equal' | 'greater' | 'greater-equal';
interface Clause {
  variable: string;
  op: ClauseOp;
  value?: PlainValue;
}

const COMPARE: ClauseOp[] = ['equals', 'not-equals', 'less', 'less-equal', 'greater', 'greater-equal'];
const CLAUSE_LABELS: Record<ClauseOp, string> = {
  truthy: 'é verdadeira', not: 'é falsa', equals: 'é igual a', 'not-equals': 'é diferente de', less: 'é menor que', 'less-equal': 'é menor ou igual a', greater: 'é maior que', 'greater-equal': 'é maior ou igual a',
};

function clauseOps(type: VariableType | undefined): ClauseOp[] {
  if (type === 'boolean') return ['truthy', 'not', 'equals', 'not-equals'];
  if (type === 'number') return COMPARE;
  return ['equals', 'not-equals'];
}

function clauseExpr(k: Clause): Expr {
  if (k.op === 'truthy') return { variable: k.variable };
  if (k.op === 'not') return { op: 'not', args: [{ variable: k.variable }] };
  return { op: k.op, args: [{ variable: k.variable }, { value: k.value ?? '' }] };
}

function parseClause(e: Expr): Clause | null {
  if ('variable' in e) return { variable: e.variable, op: 'truthy' };
  if (!('op' in e)) return null;
  const [a, b] = e.args;
  if (!a || !('variable' in a)) return null;
  if ((e.op === 'truthy' || e.op === 'not') && e.args.length === 1) return { variable: a.variable, op: e.op };
  if ((COMPARE as ExprOp[]).includes(e.op) && e.args.length === 2 && b && 'value' in b) return { variable: a.variable, op: e.op as ClauseOp, value: b.value };
  return null;
}

/** Condição como lista de comparações unidas por "e" ou "ou" (null = montada de outro jeito, como em arquivos importados). */
function parseCondition(e: Expr | undefined): { join: 'and' | 'or'; clauses: Clause[] } | null {
  if (!e) return null;
  if ('op' in e && (e.op === 'and' || e.op === 'or')) {
    const clauses = e.args.map(parseClause);
    return clauses.every(Boolean) ? { join: e.op, clauses: clauses as Clause[] } : null;
  }
  const one = parseClause(e);
  return one ? { join: 'and', clauses: [one] } : null;
}

function buildCondition(join: 'and' | 'or', clauses: Clause[]): Expr {
  return clauses.length === 1 ? clauseExpr(clauses[0]) : { op: join, args: clauses.map(clauseExpr) };
}

function ConditionalFields({ step, patch, c, depth }: { step: InteractionStep; patch: (p: Partial<InteractionStep>, merge?: string) => void; c: StepContext; depth: number }) {
  const { ed } = c;
  const options = variableOptions(ed);
  const parsed = parseCondition(step.condition);
  const nameOf = (v: string) => findVariable(ed.doc, v)?.variable.name ?? 'variável ausente';
  const setClauses = (join: 'and' | 'or', clauses: Clause[], merge?: string) => patch({ condition: buildCondition(join, clauses) }, merge);
  const fresh = (): Clause => {
    const v = options[0]?.value ?? '';
    return { variable: v, op: typeOf(ed, v) === 'boolean' ? 'truthy' : 'equals', value: defaultValue(ed, v) };
  };
  if (!options.length) return <NoVariables ed={ed} />;
  return (
    <>
      <div className="proto-branch-title" style={row}><GitBranch size={11} style={{ verticalAlign: -1 }} /> Se</div>
      {parsed ? (
        <>
          {parsed.clauses.map((k, i) => {
            const type = typeOf(ed, k.variable);
            const upd = (p: Partial<Clause>, merge?: string) => setClauses(parsed.join, parsed.clauses.map((x, j) => (j === i ? { ...x, ...p } : x)), merge);
            return (
              <div key={i} className="proto-clause">
                {i > 0 && <div className="label proto-join">{parsed.join === 'and' ? 'e' : 'ou'}</div>}
                <div className="row">
                  <Select
                    className="grow"
                    value={k.variable}
                    options={options}
                    onChange={(v) => {
                      const t = typeOf(ed, v);
                      upd({ variable: v, op: clauseOps(t).includes(k.op) && t === type ? k.op : clauseOps(t)[0], value: t === type ? k.value : defaultValue(ed, v) });
                    }}
                  />
                  {parsed.clauses.length > 1 && <IconBtn icon={<Trash2 size={13} />} tip="Remover comparação" onClick={() => setClauses(parsed.join, parsed.clauses.filter((_, j) => j !== i))} />}
                </div>
                <div className="row" style={{ marginTop: 6 }}>
                  <Select className="grow" value={k.op} options={clauseOps(type).map((o) => ({ value: o, label: CLAUSE_LABELS[o] }))} onChange={(o) => upd({ op: o, value: k.value ?? defaultValue(ed, k.variable) })} />
                </div>
                {k.op !== 'truthy' && k.op !== 'not' && (
                  <div className="row" style={{ marginTop: 6 }}>
                    <ValueField type={type} value={k.value} onChange={(v, merge) => upd({ value: v }, merge)} />
                  </div>
                )}
              </div>
            );
          })}
          <div className="row" style={{ marginTop: 6 }}>
            <button className="btn small ghost" onClick={() => setClauses(parsed.join, [...parsed.clauses, fresh()])}><Plus size={12} /> Comparação</button>
            {parsed.clauses.length > 1 && (
              <Select className="grow" value={parsed.join} options={[{ value: 'and', label: 'Todas valem (e)' }, { value: 'or', label: 'Alguma vale (ou)' }]} onChange={(j) => setClauses(j, parsed.clauses)} />
            )}
          </div>
        </>
      ) : (
        <>
          <div className="proto-expr">{describeExpr(step.condition, nameOf)}</div>
          <button className="btn small ghost" style={{ marginTop: 6 }} onClick={() => setClauses('and', [fresh()])}>Refazer a condição</button>
        </>
      )}
      <StepList title="Então" list={step.then ?? []} onChange={(l, merge) => patch({ then: l }, merge)} c={c} depth={depth + 1} />
      <StepList title="Senão" list={step.else ?? []} onChange={(l, merge) => patch({ else: l }, merge)} c={c} depth={depth + 1} />
    </>
  );
}

/** Ações de um ramo da condição (acontecem em ordem). */
function StepList({ title, list, onChange, c, depth }: { title: string; list: InteractionStep[]; onChange: (l: InteractionStep[], merge?: string) => void; c: StepContext; depth: number }) {
  return (
    <div className="proto-branch">
      <div className="row">
        <span className="proto-branch-title grow">{title}</span>
        <IconBtn icon={<Plus size={13} />} tip={`Adicionar ação em “${title}”`} onClick={() => onChange([...list, newStep(c)])} />
      </div>
      {!list.length && <div className="label">Nada acontece.</div>}
      {list.map((s, i) => (
        <div key={i} className="proto-step">
          <div className="row">
            <span className="label grow">{i + 1}.</span>
            <IconBtn icon={<Trash2 size={13} />} tip="Remover ação" onClick={() => onChange(list.filter((_, k) => k !== i))} />
          </div>
          <StepFields step={s} c={c} depth={depth} onChange={(n, merge) => onChange(list.map((x, k) => (k === i ? n : x)), merge)} />
        </div>
      ))}
    </div>
  );
}
