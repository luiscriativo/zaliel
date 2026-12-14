// Funcionalidades: grupos de telas e componentes que são entregues juntos. Cada uma passa por
// em andamento → entregue → arquivada. Só as em andamento marcam as telas no canvas; as entregues
// guardam a impressão digital das telas para avisar quando elas mudam; só as arquivadas podem ser
// apagadas. A aba tem busca e filtro por status para dar conta de milhares delas.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Archive, Check, Component, Focus, Flag, Frame, Layers2, PackageCheck, Plus, RotateCcw, Search, Trash2, TriangleAlert, X } from 'lucide-react';
import {
  FEATURE_COLORS, FEATURE_STATUS_LABEL, featureCounts, featureGroups, featureHealth, matchFeature, statusOf,
  type DocFeature, type FeatureHealth, type FeatureStatus, type SceneNode,
} from '@zaliel/core';
import type { Editor } from '../editor';
import { useDismiss, useEditor, plural } from './hooks';
import { IconBtn, Section } from './controls';
import { ColorArea } from './ColorPicker';
import type { MenuEntry } from './Menu';

/** Bolinha da funcionalidade: 6 px, o mesmo tamanho da que aparece antes do nome da tela no canvas. */
const Dot = ({ color, size = 6 }: { color: string; size?: number }) => <span className="feature-dot" style={{ background: color, width: size, height: size }} />;

const countText = (c: { screens: number; components: number }) =>
  [c.screens ? plural(c.screens, 'tela', 'telas') : '', c.components ? plural(c.components, 'componente', 'componentes') : ''].filter(Boolean).join(' · ') || 'Nada marcado ainda';

const dateText = (t?: number) => (t ? new Date(t).toLocaleDateString('pt-BR') : '');

/** Quantas aparecem de uma vez na aba (o resto vem com "Mostrar mais"). */
const PAGE = 60;

/**
 * Menu do botão direito com as funcionalidades em andamento: um submenu que marca ou desmarca a
 * seleção em cada uma, ou cria uma com ela. Entra logo depois do primeiro grupo (copiar, colar…).
 * Sem nenhuma em andamento, sobra só "Nova funcionalidade…", que aparece direto no menu.
 */
export function withFeatureMenu(items: MenuEntry[], ed: Editor): MenuEntry[] {
  const targets = ed.featureTargets();
  if (!targets.length) return items;
  const mine = new Set(ed.featuresOfAll(targets).map((f) => f.id));
  const active = ed.activeFeatures;
  const block: MenuEntry[] = [
    {
      label: 'Marcar como parte de',
      icon: <Flag size={14} />,
      submenu: [
        ...active.map((f): MenuEntry => ({ label: f.name, icon: <Dot color={f.color} />, checked: mine.has(f.id), run: () => ed.toggleFeature(f.id, targets) })),
        ...(active.length ? (['-'] as MenuEntry[]) : []),
        { label: 'Nova funcionalidade…', icon: <Plus size={14} />, run: () => ed.startFeature(targets) },
      ],
    },
    '-',
  ];
  const at = items.indexOf('-');
  return at < 0 ? [...items, '-', ...block] : [...items.slice(0, at + 1), ...block, ...items.slice(at + 1)];
}

const FILTERS: FeatureStatus[] = ['active', 'delivered', 'archived'];
/** Curtos, para caber os três lado a lado no painel. */
const FILTER_LABEL: Record<FeatureStatus, string> = { active: 'Ativas', delivered: 'Entregues', archived: 'Arquivadas' };

/** Aba do painel da esquerda. */
export function FeaturesPanel() {
  const ed = useEditor('doc', 'ui', 'selection');
  const rev = ed.version('doc');
  const targets = ed.featureTargets();
  const [limit, setLimit] = useState(PAGE);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const filter = ed.featureFilter;
  const query = ed.featureQuery;
  useEffect(() => {
    setLimit(PAGE);
    setPicked(new Set());
  }, [filter, query]);

  const counts = useMemo(() => {
    const c: Record<FeatureStatus, number> = { active: 0, delivered: 0, archived: 0 };
    for (const f of ed.features) c[statusOf(f)]++;
    return c;
  }, [ed, rev]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = useMemo(() => {
    const out = ed.features.filter((f) => statusOf(f) === filter && matchFeature(f, query));
    // as mais recentes primeiro (a da entrega ou do arquivamento; em andamento, a criação)
    const when = (f: DocFeature) => (filter === 'archived' ? f.archivedAt : filter === 'delivered' ? f.deliveredAt : f.createdAt) ?? 0;
    return filter === 'active' ? out : out.sort((a, b) => when(b) - when(a));
  }, [ed, rev, filter, query]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = list.slice(0, limit);
  // avisos (telas apagadas ou alteradas depois da entrega) só para as que estão na tela
  const health = useMemo(() => new Map(shown.map((f) => [f.id, featureHealth(ed.doc, f)])), [ed, rev, shown]); // eslint-disable-line react-hooks/exhaustive-deps

  const setFilter = (f: FeatureStatus) => {
    ed.featureFilter = f;
    ed.emit('ui');
  };
  const togglePick = (id: string) => setPicked((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });

  return (
    <div className="scroll features">
      <div className="issues-head">
        <span className="grow">Funcionalidades</span>
        <IconBtn icon={<Plus size={14} />} tip={targets.length ? 'Nova funcionalidade com a seleção' : 'Nova funcionalidade'} onClick={() => ed.startFeature(targets)} />
      </div>
      {ed.features.length === 0 ? (
        <div className="empty-state">
          <div className="title">Nenhuma funcionalidade</div>
          Junte as telas e os componentes de um card: selecione no canvas, clique com o botão direito e escolha “Nova funcionalidade…”. Depois dá para ver só o que é dela, aqui e no visualizador.
        </div>
      ) : (
        <>
          <label className="feature-search">
            <Search size={13} />
            <input
              value={query}
              placeholder="Procurar por nome ou código"
              spellCheck={false}
              onChange={(e) => {
                ed.featureQuery = e.target.value;
                ed.emit('ui');
              }}
            />
            {query && <button className="icon-btn" aria-label="Limpar a busca" onClick={() => { ed.featureQuery = ''; ed.emit('ui'); }}><X size={12} /></button>}
          </label>
          <div className="feature-filter" role="tablist">
            {FILTERS.map((f) => (
              <button key={f} role="tab" aria-selected={filter === f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>
                {FILTER_LABEL[f]} <span>{counts[f]}</span>
              </button>
            ))}
          </div>
          {filter === 'archived' && list.length > 0 && (
            <div className="feature-bulk">
              <button className="btn small ghost" onClick={() => setPicked(picked.size === shown.length ? new Set() : new Set(shown.map((f) => f.id)))}>
                {picked.size === shown.length ? 'Desmarcar todas' : 'Marcar todas'}
              </button>
              <span className="grow" />
              <button className="btn small danger" disabled={!picked.size} onClick={() => ed.deleteFeatures([...picked]) && setPicked(new Set())} title="Apaga só as marcações; as telas continuam no arquivo. Ctrl+Z desfaz.">
                <Trash2 size={12} /> Apagar{picked.size ? ` (${picked.size})` : ''}
              </button>
            </div>
          )}
          {list.length === 0 ? (
            <div className="feature-none">
              {query ? 'Nenhuma funcionalidade com esse nome ou código.' : filter === 'active' ? 'Nenhuma em andamento. Crie uma pelo botão direito numa tela.' : filter === 'delivered' ? 'Nenhuma entregue ainda.' : 'Nenhuma arquivada.'}
            </div>
          ) : (
            shown.map((f) => <FeatureItem key={f.id} f={f} targets={targets} health={health.get(f.id)!} picked={filter === 'archived' ? picked.has(f.id) : undefined} onPick={() => togglePick(f.id)} />)
          )}
          {list.length > shown.length && (
            <button className="btn small ghost feature-more" onClick={() => setLimit(limit + PAGE)}>
              Mostrar mais ({list.length - shown.length})
            </button>
          )}
        </>
      )}
    </div>
  );
}

function FeatureItem({ f, targets, health, picked, onPick }: { f: DocFeature; targets: string[]; health: FeatureHealth; picked?: boolean; onPick: () => void }) {
  const ed = useEditor('doc', 'ui', 'selection');
  const status = statusOf(f);
  const focused = ed.featureFocus === f.id;
  const renaming = ed.featureRenaming === f.id;
  const [color, setColor] = useState<DOMRect | null>(null);
  const groups = focused ? featureGroups(ed.doc, f) : [];
  const missing = status === 'active' ? targets.filter((t) => !f.nodes.includes(t)) : [];
  const stopRename = () => {
    ed.featureRenaming = null;
    ed.emit('ui');
  };
  const sub = status === 'delivered' ? `entregue em ${dateText(f.deliveredAt)} · ` : status === 'archived' ? `arquivada em ${dateText(f.archivedAt)} · ` : '';
  const changed = new Set(health.changed);
  return (
    <div className={`feature ${focused ? 'on' : ''} ${status}`}>
      <div className="feature-head" onClick={() => !renaming && ed.focusFeature(f.id)} title={focused ? 'Tirar o foco' : 'Mostrar só o que é desta funcionalidade'}>
        {picked !== undefined && (
          <input type="checkbox" className="feature-pick-box" checked={picked} aria-label="Marcar para apagar" onClick={(e) => e.stopPropagation()} onChange={onPick} />
        )}
        <button
          className="feature-color"
          style={{ background: f.color }}
          aria-label="Trocar a cor"
          data-tip="Trocar a cor"
          onClick={(e) => {
            e.stopPropagation();
            setColor(e.currentTarget.getBoundingClientRect());
          }}
        />
        <div className="feature-text">
          {renaming ? (
            <input
              autoFocus
              defaultValue={f.name}
              onFocus={(e) => e.target.select()}
              onClick={(e) => e.stopPropagation()}
              onBlur={(e) => {
                ed.renameFeature(f.id, e.target.value);
                stopRename();
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
                if (e.key === 'Escape') stopRename();
              }}
            />
          ) : (
            <div
              className="feature-name"
              onDoubleClick={(e) => {
                e.stopPropagation();
                ed.featureRenaming = f.id;
                ed.emit('ui');
              }}
            >
              {f.code && <span className="feature-code">{f.code}</span>}
              {f.name}
            </div>
          )}
          <div className="feature-count">{sub}{countText(featureCounts(ed.doc, f))}</div>
          {health.missing.length > 0 && <div className="feature-alert danger"><Trash2 size={11} /> {plural(health.missing.length, 'tela apagada', 'telas apagadas')}</div>}
          {health.changed.length > 0 && <div className="feature-alert warn"><TriangleAlert size={11} /> {health.changed.length === 1 ? '1 tela mudou' : `${health.changed.length} telas mudaram`} depois da entrega</div>}
        </div>
        <IconBtn icon={<Focus size={14} />} on={focused} tip={focused ? 'Tirar o foco' : 'Focar: apagar o resto no canvas'} onClick={(e) => { e.stopPropagation(); ed.focusFeature(f.id); }} />
      </div>
      {missing.length > 0 && (
        <button className="btn small feature-add" onClick={() => ed.addToFeature(f.id, missing)}>
          <Plus size={12} /> Adicionar a seleção ({missing.length})
        </button>
      )}
      {focused && (
        <div className="feature-body">
          <label className="feature-code-field">
            <span>Nome</span>
            <input
              key={f.name}
              defaultValue={f.name}
              spellCheck={false}
              onBlur={(e) => {
                if (e.target.value.trim()) ed.renameFeature(f.id, e.target.value);
                else e.target.value = f.name;
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
                if (e.key === 'Escape') {
                  e.currentTarget.value = f.name;
                  e.currentTarget.blur();
                }
              }}
            />
          </label>
          <label className="feature-code-field">
            <span>Código</span>
            <input
              key={f.code ?? ''}
              defaultValue={f.code ?? ''}
              placeholder="Ex.: 1234"
              spellCheck={false}
              onBlur={(e) => ed.setFeatureCode(f.id, e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            />
          </label>
          {groups.length === 0 && !health.missing.length && <div className="feature-empty">Selecione telas ou componentes no canvas e use “Adicionar a seleção”.</div>}
          {groups.map((g) => (
            <div key={g.page.id}>
              <div className="feature-page">{g.page.name}</div>
              {[...g.screens, ...g.components].map((n) => (
                <FeatureNode key={n.id} n={n} feature={f.id} changed={changed.has(n.id)} />
              ))}
            </div>
          ))}
          {health.missing.length > 0 && (
            <div>
              <div className="feature-page">Apagadas do arquivo</div>
              {health.missing.map((m) => (
                <div key={m.id} className="feature-node gone" title="Esta tela não existe mais no arquivo">
                  <span className="kind"><Trash2 size={12} /></span>
                  <span className="name">{m.name}</span>
                  <button className="btn small ghost" onClick={() => ed.removeFromFeature(f.id, [m.id])}>Tirar</button>
                </div>
              ))}
            </div>
          )}
          <div className="feature-actions">
            {status === 'active' && (
              <button className="btn small" onClick={() => ed.deliverFeature(f.id)} title="Guarda como as telas estão agora e tira as marcas do canvas">
                <PackageCheck size={12} /> Entregar
              </button>
            )}
            {status !== 'archived' && (
              <button className="btn small ghost" onClick={() => ed.archiveFeature(f.id)} title="Sai do canvas e da lista principal do visualizador">
                <Archive size={12} /> Arquivar
              </button>
            )}
            {status !== 'active' && (
              <button className="btn small ghost" onClick={() => ed.reopenFeature(f.id)} title="Volta para em andamento">
                <RotateCcw size={12} /> Reabrir
              </button>
            )}
            <span className="grow" />
            {status === 'archived' && (
              <button className="btn small ghost" onClick={() => ed.deleteFeature(f.id)} title="Apaga só a marcação; as telas continuam no arquivo. Ctrl+Z desfaz.">
                <Trash2 size={12} /> Apagar
              </button>
            )}
          </div>
        </div>
      )}
      {color && <FeatureColor f={f} anchor={color} onClose={() => setColor(null)} />}
    </div>
  );
}

const nodeIcon = (n: SceneNode) => (n.type === 'component-set' ? <Layers2 size={12} /> : n.type === 'component' ? <Component size={12} /> : <Frame size={12} />);

function FeatureNode({ n, feature, changed }: { n: SceneNode; feature: string; changed: boolean }) {
  const ed = useEditor('selection');
  return (
    <div className={`feature-node ${ed.selection.includes(n.id) ? 'sel' : ''} ${n.type === 'frame' ? '' : 'component'}`} onClick={() => ed.locateNode(n.id)} title="Ir até ela">
      <span className="kind">{nodeIcon(n)}</span>
      <span className="name">{n.name}</span>
      {changed && (
        <>
          <span className="feature-changed" title="Mudou depois da entrega"><TriangleAlert size={11} /> mudou</span>
          <button
            className="icon-btn"
            aria-label="Aceitar a mudança"
            data-tip="Aceitar a mudança: passa a valer como entregue assim"
            data-tip-pos="left"
            onClick={(e) => {
              e.stopPropagation();
              ed.acceptFeatureChange(feature, n.id);
            }}
          >
            <Check size={12} />
          </button>
        </>
      )}
      <button
        className="icon-btn hover-only"
        aria-label="Tirar da funcionalidade"
        data-tip="Tirar da funcionalidade"
        data-tip-pos="left"
        onClick={(e) => {
          e.stopPropagation();
          ed.removeFromFeature(feature, [n.id]);
        }}
      >
        <X size={12} />
      </button>
    </div>
  );
}

/** Seletor de cor da funcionalidade: as cores prontas e a cor livre. */
function FeatureColor({ f, anchor, onClose }: { f: DocFeature; anchor: DOMRect; onClose: () => void }) {
  const ed = useEditor('doc');
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(true, onClose, ref);
  const top = Math.min(window.innerHeight - 330, Math.max(8, anchor.top - 8));
  return (
    <div className="popover feature-color-pop" ref={ref} style={{ top, left: anchor.right + 10 }} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
      <div className="p-body">
        <div className="feature-swatches">
          {FEATURE_COLORS.map((c) => (
            <button key={c} className={c === f.color.toLowerCase() ? 'on' : ''} style={{ background: c }} aria-label={c} onClick={() => ed.setFeatureColor(f.id, c)} />
          ))}
        </div>
        <ColorArea value={f.color} onChange={(hex, merge) => ed.setFeatureColor(f.id, hex.slice(0, 7), `feature-${f.id}-${merge}`)} />
      </div>
    </div>
  );
}

/** Seção do painel da direita: de quais funcionalidades a tela selecionada faz parte. */
export function FeatureSection() {
  const ed = useEditor('doc', 'selection', 'ui');
  const [menu, setMenu] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(menu, () => setMenu(false), ref);
  useEffect(() => setMenu(false), [ed.selection.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const targets = ed.featureTargets();
  // só quando a própria tela (ou componente) do topo está selecionada
  if (!targets.length || !ed.selection.every((id) => targets.includes(id))) return null;
  const mine = ed.featuresOfAll(targets);
  // as em andamento primeiro; as entregues e arquivadas mostram o status
  const sorted = [...mine.filter((f) => statusOf(f) === 'active'), ...mine.filter((f) => statusOf(f) !== 'active')];
  const others = ed.activeFeatures.filter((f) => !mine.includes(f));
  const open = (f: DocFeature) => {
    ed.featureFilter = statusOf(f);
    ed.featureQuery = '';
    ed.showFeatures();
    if (ed.featureFocus !== f.id) ed.focusFeature(f.id);
  };
  return (
    <Section title="Funcionalidades" empty={!mine.length} actions={<IconBtn icon={<Plus size={14} />} tip="Marcar como parte de…" onClick={() => setMenu(!menu)} />}>
      {sorted.map((f) => {
        const status = statusOf(f);
        return (
          <div className={`row feature-chip ${status}`} key={f.id}>
            <Dot color={f.color} />
            <button className="feature-chip-name" onClick={() => open(f)} title="Abrir na aba Funcionalidades">{f.name}</button>
            {status !== 'active' && <span className="feature-chip-status">{FEATURE_STATUS_LABEL[status]}</span>}
            {status === 'active' && <IconBtn icon={<X size={12} />} tip="Tirar da funcionalidade" tipPos="left" onClick={() => ed.removeFromFeature(f.id, targets)} />}
          </div>
        );
      })}
      {menu && (
        <div className="feature-pick" ref={ref}>
          {others.map((f) => (
            <button key={f.id} className="item" onClick={() => { ed.addToFeature(f.id, targets); setMenu(false); }}>
              <Dot color={f.color} /> {f.name}
            </button>
          ))}
          <button className="item" onClick={() => { setMenu(false); ed.startFeature(targets); }}>
            <Plus size={13} /> Nova funcionalidade…
          </button>
        </div>
      )}
    </Section>
  );
}
