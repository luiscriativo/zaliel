// Aba Protótipo: interações (clique, hover, arrastar, tempo…), transições, variáveis e condições,
// tela inicial e o botão de apresentar.
import { Play, Flag, Plus, Trash2 } from 'lucide-react';
import { prototypeLinks, screens, startScreen, screenOf, TRIGGER_OPTIONS, type ContainerNode, type Interaction, type InteractionStep, type SceneNode } from '@zaliel/core';
import { useEditor } from './hooks';
import { IconBtn, NumberField, Section, Select } from './controls';
import { keyLabel } from './commands';
import { StepFields, type StepContext } from './PrototypeActions';
import type { Editor } from '../editor';

const row = { marginTop: 8 };
const lab = { width: 80, flex: 'none' as const };

/** Variantes que a camada pode virar: as do conjunto do componente em que ela está (ou que ela mostra). */
function variantsFor(ed: Editor, n: SceneNode): ContainerNode[] {
  const chain = [n, ...ed.model.index.ancestors(n.id)];
  for (const c of chain) {
    if (c.type === 'instance') {
      const set = ed.finder.setOf?.(c.componentId, c.library);
      if (set) return set.children as ContainerNode[];
    }
    if (c.type === 'component') {
      const set = ed.setFor(c.id);
      if (set) return set.children as ContainerNode[];
    }
  }
  return [];
}

export function PrototypePanel() {
  const ed = useEditor('selection', 'doc');
  const nodes = ed.selectedNodes();
  const page = ed.page;
  const list = screens(page);
  const start = startScreen(page);
  const links = prototypeLinks(page);
  const ids = nodes.map((n) => n.id);
  const own = nodes.length === 1 ? screenOf(page, nodes[0].id, (id) => ed.model.index.parentId(id)) : undefined;
  // várias camadas: só dá para editar juntas se tiverem as mesmas interações
  const lists = nodes.map((n) => JSON.stringify(n.interactions ?? []));
  const same = lists.every((l) => l === lists[0]);
  const items: Interaction[] = same ? nodes[0]?.interactions ?? [] : [];
  const save = (next: Interaction[], merge?: string) => ed.setInteractions(ids, next, merge);
  const patch = (i: number, p: Partial<Interaction>, merge?: string) => save(items.map((it, k) => (k === i ? { ...it, ...p } : it)), merge);
  const frames = list.filter((s) => s.id !== own?.id).map((s) => ({ value: s.id, label: s.name }));
  const variants = nodes.length === 1 ? variantsFor(ed, nodes[0]) : [];

  const add = () => {
    const used = new Set(items.map((i) => i.trigger));
    const trigger = (['click', 'hover', 'after-delay', 'press', 'mouse-enter', 'mouse-leave'] as const).find((t) => !used.has(t)) ?? 'click';
    save([...items, { trigger, action: 'navigate', target: frames[0]?.value, transition: 'instant', duration: 300, ...(trigger === 'after-delay' ? { delay: 800 } : {}) }]);
  };

  const c: StepContext = { ed, frames, screens: list, variants, ownId: nodes[0]?.id };
  /** Troca a ação de uma interação mantendo o gatilho (e a espera). */
  const setStep = (i: number, step: InteractionStep, merge?: string) => {
    const it = items[i];
    const { trigger: _t, delay: _d, ...rest } = step as Interaction;
    save(items.map((x, k) => (k === i ? ({ trigger: it.trigger, ...(it.delay !== undefined ? { delay: it.delay } : {}), ...rest } as Interaction) : x)), merge);
  };
  // mesmo gatilho em mais de uma interação: acontecem em ordem
  const repeated = new Set(items.map((x) => x.trigger)).size < items.length;

  return (
    <>
      <Section title="Apresentação">
        <button className="btn primary block" onClick={() => ed.present()} disabled={!list.length}>
          <Play size={13} /> Apresentar{own ? ` a partir de “${own.name}”` : ''}
        </button>
        <div className="row" style={row}>
          <span className="label" style={lab}><Flag size={11} style={{ verticalAlign: -1 }} /> Início</span>
          <Select className="grow" value={start?.id ?? ''} options={list.map((s) => ({ value: s.id, label: s.name }))} onChange={(v) => ed.setFlowStart(v)} />
        </div>
        <div className="label" style={{ marginTop: 6 }}>{links.length ? `${links.length} ${links.length === 1 ? 'ligação' : 'ligações'} nesta página.` : 'Nenhuma ligação ainda.'} Atalho: {keyLabel('Mod+Alt+Enter')}.</div>
      </Section>

      {nodes.length === 0 ? (
        <div className="empty-state" style={{ paddingTop: 24 }}>
          <div className="title">Ligue as telas</div>
          Selecione um botão (ou qualquer camada) e escolha o que acontece ao clicar, passar o mouse ou depois de um tempo.
        </div>
      ) : !same ? (
        <Section title="Interações">
          <div className="muted" style={{ lineHeight: 1.5 }}>As camadas selecionadas têm interações diferentes.</div>
          <button className="btn small" style={row} onClick={() => save([])}>Limpar todas</button>
        </Section>
      ) : (
        <Section title="Interações" actions={<IconBtn icon={<Plus size={14} />} tip="Adicionar interação" onClick={add} />}>
          {!items.length && <div className="muted" style={{ lineHeight: 1.5 }}>Nenhuma interação. Use + para adicionar (clique, hover, tempo…).</div>}
          {repeated && <div className="label" style={{ marginBottom: 8 }}>Interações com o mesmo gatilho acontecem em ordem, de cima para baixo.</div>}
          {items.map((it, i) => (
            <div key={i} className="proto-item">
              <div className="row">
                <Select className="grow" value={it.trigger} options={TRIGGER_OPTIONS} onChange={(v) => patch(i, { trigger: v, ...(v === 'after-delay' ? { delay: it.delay ?? 800 } : { delay: undefined }) })} />
                <IconBtn icon={<Trash2 size={13} />} tip="Remover interação" onClick={() => save(items.filter((_, k) => k !== i))} />
              </div>
              {it.trigger === 'after-delay' && (
                <div className="row" style={row}>
                  <span className="label" style={lab}>Espera</span>
                  <NumberField className="grow" unit="ms" min={0} max={60000} step={100} value={it.delay ?? 0} onChange={(v, o) => patch(i, { delay: Math.round(v) }, o.merge)} />
                </div>
              )}
              <StepFields step={it} c={c} onChange={(st, merge) => setStep(i, st, merge)} />
            </div>
          ))}
          {own && nodes[0].id === own.id && (
            <button className="btn small ghost" style={{ marginTop: 10 }} onClick={() => ed.setFlowStart(own.id)} disabled={start?.id === own.id}>
              <Flag size={12} /> {start?.id === own.id ? 'Esta tela é o início' : 'Usar como tela inicial'}
            </button>
          )}
        </Section>
      )}
    </>
  );
}
