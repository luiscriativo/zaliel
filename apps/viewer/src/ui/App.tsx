import { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  ChevronRight, ChevronDown, Link2, Search, Sun, Moon, ZoomIn, ZoomOut, Maximize2, Eye, Frame, Type, Square, Circle, Component, Diamond, Spline, Group, Minus,
  Copy, Download, Crosshair, Ruler, X, LayoutTemplate, Archive, ArrowLeft, TriangleAlert,
} from 'lucide-react';
import { featureGroups, featuresOf, matchFeature, statusOf, type DocFeature, type SceneNode, type ContainerNode, type TextNode } from '@zaliel/core';
import type { Viewer } from '../viewer';
import type { Entry } from '../doc';
import { copyText } from '../link';
import { cssFor, cssText, colorsOf, relative, TYPE_LABEL, weightName } from '../inspect';

export const ViewerContext = createContext<Viewer>(null as unknown as Viewer);

function useViewer(): Viewer {
  const v = useContext(ViewerContext);
  useSyncExternalStore(v.subscribe, () => v.rev);
  return v;
}

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
const fmt = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');

async function copy(v: Viewer, text: string, what = 'Copiado'): Promise<void> {
  if (await copyText(text)) v.toast('success', `${what}.`);
  else v.toast('error', 'O navegador não deixou copiar. Selecione e copie com Ctrl+C.', text);
}

function copyLink(v: Viewer, id: string | null): void {
  const e = v.entry(id);
  void copy(v, v.linkFor(id), e ? (e.parent ? 'Link da camada copiado' : `Link da tela “${e.node.name}” copiado`) : 'Link da página copiado');
}

export function TypeIcon({ n, size = 13 }: { n: SceneNode; size?: number }) {
  const inst = n.type === 'instance' || ('instanceOf' in n && !!(n as ContainerNode).instanceOf);
  if (inst) return <Diamond size={size} className="ico-comp" />;
  switch (n.type) {
    case 'frame':
      return (n as ContainerNode).layout ? <LayoutTemplate size={size} /> : <Frame size={size} />;
    case 'text':
      return <Type size={size} />;
    case 'rect':
      return <Square size={size} />;
    case 'ellipse':
      return <Circle size={size} />;
    case 'component':
    case 'component-set':
      return <Component size={size} className="ico-comp" />;
    case 'group':
      return <Group size={size} />;
    case 'line':
      return <Minus size={size} />;
    default:
      return <Spline size={size} />;
  }
}

// ── Aplicativo ───────────────────────────────────────────────────────────────

export function App() {
  const v = useViewer();
  useShortcuts(v);
  if (v.status === 'loading') {
    return (
      <div className="splash">
        <div className="brand big">Zaliel</div>
        <p>Abrindo as telas…</p>
      </div>
    );
  }
  if (v.status === 'error') {
    return (
      <div className="splash">
        <div className="brand big">Zaliel</div>
        <p className="err">{v.error}</p>
        <p className="muted">Publique um arquivo nesta pasta pelo Zaliel (Arquivo → Publicar para o visualizador…) e faça o commit.</p>
      </div>
    );
  }
  return (
    <div className="app">
      <TopBar />
      <div className="main">
        <LeftPanel />
        <CanvasArea />
        <Inspector />
      </div>
      <Toasts />
    </div>
  );
}

function useShortcuts(v: Viewer) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select')) return;
      const mod = isMac ? e.metaKey : e.ctrlKey;
      if (e.key === 'Escape') v.select(null);
      else if (e.key === 'Enter' && e.shiftKey) v.selectParent();
      else if (e.key === 'Enter') v.selectChild();
      else if (e.shiftKey && e.code === 'Digit1') v.fitAll();
      else if (e.shiftKey && e.code === 'Digit2') v.zoomToSelection();
      else if (mod && e.key === '0') {
        e.preventDefault();
        v.setViewport({ zoom: 1, x: v.width / 2 - (v.width / 2 - v.viewport.x) / v.viewport.zoom, y: v.height / 2 - (v.height / 2 - v.viewport.y) / v.viewport.zoom });
      } else if ((mod && (e.key === '=' || e.key === '+')) || (!mod && e.key === '+')) {
        e.preventDefault();
        v.zoomAt(1.25, v.width / 2, v.height / 2);
      } else if ((mod && e.key === '-') || (!mod && e.key === '-')) {
        e.preventDefault();
        v.zoomAt(0.8, v.width / 2, v.height / 2);
      } else return;
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [v]);
}

// ── Barra do topo ────────────────────────────────────────────────────────────

function TopBar() {
  const v = useViewer();
  const m = v.manifest!;
  const doc = v.doc?.doc;
  return (
    <header className="topbar">
      <div className="brand">Zaliel</div>
      <span className="sep" />
      <div className="project" title={`Publicado em ${new Date(v.file?.atualizado ?? m.atualizado).toLocaleString('pt-BR')}`}>
        <strong>{m.titulo}</strong>
        {v.file && <span className="muted">atualizado {timeAgo(v.file.atualizado)}</span>}
      </div>
      {m.arquivos.length > 1 && (
        <label className="pick">
          <span>Arquivo</span>
          <select value={v.file?.id} onChange={(e) => void v.openFile(e.target.value)}>
            {m.arquivos.map((f) => (
              <option key={f.id} value={f.id}>{f.nome}</option>
            ))}
          </select>
        </label>
      )}
      {doc && doc.pages.length > 1 && (
        <label className="pick">
          <span>Página</span>
          <select value={v.pageId} onChange={(e) => v.showPage(e.target.value)}>
            {doc.pages.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </label>
      )}
      {v.features.length > 0 && <FeaturePicker />}
      <div className="grow" />
      <span className="chip" data-tip="Aqui dá para ver, medir e copiar. Para mudar alguma coisa, peça a quem desenha as telas."><Eye size={13} /> Só leitura</span>
      <div className="zoom">
        <button className="icon-btn" onClick={() => v.zoomAt(0.8, v.width / 2, v.height / 2)} aria-label="Diminuir o zoom" data-tip="Diminuir (−)"><ZoomOut size={15} /></button>
        <button className="zoom-val" onClick={() => v.fitAll()} data-tip="Ver todas as telas (Shift+1)">{Math.round(v.viewport.zoom * 100)}%</button>
        <button className="icon-btn" onClick={() => v.zoomAt(1.25, v.width / 2, v.height / 2)} aria-label="Aumentar o zoom" data-tip="Aumentar (+)"><ZoomIn size={15} /></button>
        <button className="icon-btn" onClick={() => v.zoomToSelection()} aria-label="Ajustar à seleção" data-tip="Ajustar à seleção (Shift+2)"><Maximize2 size={14} /></button>
      </div>
      <button className="btn ghost" onClick={() => void v.downloadZal()} disabled={v.downloadingZal} data-tip="Baixar o arquivo para abrir no Zaliel">
        <Download size={14} /> {v.downloadingZal ? 'Preparando…' : 'Baixar .zal'}
      </button>
      <button className="icon-btn" onClick={() => v.setTheme(v.theme === 'dark' ? 'light' : 'dark')} aria-label="Trocar o tema" data-tip={v.theme === 'dark' ? 'Tema claro' : 'Tema escuro'}>
        {v.theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
      </button>
      <button className="btn primary" onClick={() => copyLink(v, v.selection)}>
        <Link2 size={14} /> {v.selection ? (v.entry(v.selection)?.parent ? 'Copiar link da camada' : 'Copiar link da tela') : 'Copiar link da página'}
      </button>
    </header>
  );
}

// ── Escolher a funcionalidade ─────────────────────────────────────────────────

/** Quantas entregues aparecem antes de "Ver todas". */
const RECENT = 8;

/**
 * Seletor de funcionalidade com busca: as em andamento e as entregues mais recentes à vista;
 * as arquivadas ficam num canto, atrás de um link no fim (para consulta, sem misturar com as outras).
 */
function FeaturePicker() {
  const v = useViewer();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [view, setView] = useState<'main' | 'archived'>('main');
  const [allDelivered, setAllDelivered] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key, true);
    };
  }, [open]);
  const cur = v.activeFeature;
  const pick = (id: string | null) => {
    v.setFeature(id);
    setOpen(false);
  };
  const toggle = () => {
    setOpen(!open);
    setQ('');
    setAllDelivered(false);
    setView(cur && statusOf(cur) === 'archived' ? 'archived' : 'main');
  };
  const active = v.featuresBy('active').filter((f) => matchFeature(f, q));
  const delivered = v.featuresBy('delivered').filter((f) => matchFeature(f, q));
  const archived = v.featuresBy('archived').filter((f) => matchFeature(f, q));
  const archivedTotal = v.featuresBy('archived').length;
  const deliveredShown = q || allDelivered ? delivered : delivered.slice(0, RECENT);
  const date = (t?: number) => (t ? new Date(t).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : '');
  const item = (f: DocFeature, extra?: string) => (
    <button key={f.id} className={`fp-item ${cur?.id === f.id ? 'on' : ''}`} onClick={() => pick(f.id)}>
      <i className="feature-dot" style={{ background: f.color }} />
      <span className="fp-name">{f.code && <span className="fp-code">{f.code}</span>}{f.name}</span>
      {extra && <span className="fp-extra">{extra}</span>}
    </button>
  );
  return (
    <div className="pick feature-pick" ref={ref}>
      <span>Funcionalidade</span>
      <button className={`fp-trigger ${open ? 'open' : ''}`} onClick={toggle} aria-haspopup="listbox" aria-expanded={open}>
        {cur ? <i className="feature-dot" style={{ background: cur.color }} /> : null}
        <span className="fp-name">{cur ? cur.name : 'Todas as telas'}</span>
        {cur && statusOf(cur) === 'archived' && <span className="fp-extra">arquivada</span>}
        <ChevronDown size={13} />
      </button>
      {open && (
        <div className="fp-pop" role="listbox">
          <label className="search">
            <Search size={13} />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={view === 'archived' ? 'Procurar nas arquivadas' : 'Procurar funcionalidade'} spellCheck={false} />
          </label>
          <div className="fp-list">
            {view === 'main' ? (
              <>
                {!q && <button className={`fp-item ${!cur ? 'on' : ''}`} onClick={() => pick(null)}><span className="fp-name">Todas as telas</span></button>}
                {active.length > 0 && <div className="fp-head">Em andamento</div>}
                {active.map((f) => item(f))}
                {deliveredShown.length > 0 && <div className="fp-head">{q || allDelivered ? 'Entregues' : 'Entregues recentes'}</div>}
                {deliveredShown.map((f) => item(f, date(f.deliveredAt)))}
                {!q && !allDelivered && delivered.length > RECENT && (
                  <button className="fp-more" onClick={() => setAllDelivered(true)}>Ver todas as {delivered.length} entregues…</button>
                )}
                {q && !active.length && !delivered.length && <p className="fp-none">Nenhuma em andamento ou entregue com esse nome.</p>}
                {archivedTotal > 0 && (
                  <button className="fp-archived" onClick={() => { setView('archived'); setQ(''); }}>
                    <Archive size={12} /> Arquivadas ({archivedTotal})
                  </button>
                )}
              </>
            ) : (
              <>
                <button className="fp-back" onClick={() => { setView('main'); setQ(''); }}><ArrowLeft size={12} /> Voltar</button>
                <div className="fp-head">Arquivadas</div>
                {archived.map((f) => item(f, date(f.archivedAt)))}
                {!archived.length && <p className="fp-none">{q ? 'Nenhuma arquivada com esse nome.' : 'Nenhuma arquivada.'}</p>}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function timeAgo(iso: string): string {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 90) return 'agora há pouco';
  if (s < 3600) return `há ${Math.round(s / 60)} min`;
  if (s < 86400) return `há ${Math.round(s / 3600)} h`;
  const d = Math.round(s / 86400);
  return d === 1 ? 'ontem' : d < 30 ? `há ${d} dias` : new Date(iso).toLocaleDateString('pt-BR');
}

// ── Painel das telas e camadas ───────────────────────────────────────────────

function LeftPanel() {
  const v = useViewer();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const screens = v.doc ? v.doc.screens(v.pageId) : [];
  const map = v.entries();
  // abre os pais da camada selecionada
  useEffect(() => {
    const e = v.entry(v.selection);
    if (!e) return;
    const chain: string[] = [];
    let p = e.parent;
    while (p) {
      chain.push(p);
      p = map.get(p)?.parent ?? null;
    }
    if (chain.some((id) => !open.has(id))) setOpen((o) => new Set([...o, ...chain]));
    document.querySelector(`[data-row="${CSS.escape(e.id)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [v.selection]); // eslint-disable-line react-hooks/exhaustive-deps
  const filtered = q.trim() ? screens.filter((s) => s.node.name.toLowerCase().includes(q.trim().toLowerCase())) : screens;
  const toggle = (id: string) => setOpen((o) => {
    const n = new Set(o);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });
  const feature = v.activeFeature;
  if (feature && v.doc) {
    const groups = featureGroups(v.doc.doc, feature);
    const changed = v.featureChanged.get(feature.id) ?? new Set<string>();
    const total = groups.reduce((n, g) => n + g.screens.length + g.components.length, 0);
    return (
      <aside className="left">
        <div className="panel-head">
          <span className="feature-title"><i className="feature-dot" style={{ background: feature.color }} /> {feature.name}</span>
          <span className="count">{total}</span>
        </div>
        {statusOf(feature) !== 'active' && (
          <div className={`feature-status ${statusOf(feature)}`}>
            {statusOf(feature) === 'archived' ? <Archive size={12} /> : null}
            {statusOf(feature) === 'archived'
              ? `Arquivada em ${new Date(feature.archivedAt ?? 0).toLocaleDateString('pt-BR')}: pode estar desatualizada.`
              : `Entregue em ${new Date(feature.deliveredAt ?? 0).toLocaleDateString('pt-BR')}.`}
            {changed.size > 0 && <span className="warn"><TriangleAlert size={11} /> {changed.size === 1 ? '1 tela mudou' : `${changed.size} telas mudaram`} depois da entrega</span>}
          </div>
        )}
        <div className="tree" onPointerLeave={() => v.setHover(null)}>
          {groups.map((g) => (
            <div key={g.page.id}>
              <button className={`feature-page ${g.page.id === v.pageId ? 'on' : ''}`} onClick={() => g.page.id !== v.pageId && v.showPage(g.page.id)} data-tip={g.page.id === v.pageId ? undefined : 'Abrir esta página'}>
                {g.page.name}
              </button>
              {[...g.screens, ...g.components].map((n) => {
                const e = g.page.id === v.pageId ? map.get(n.id) : undefined;
                if (e) return <Row key={n.id} e={e} map={map} open={open} toggle={toggle} changed={changed.has(n.id)} />;
                return (
                  <div key={n.id} className="row screen" style={{ paddingLeft: 6 }} onClick={() => v.goTo(g.page.id, n.id)}>
                    <span className="twisty none" />
                    <span className="ico"><TypeIcon n={n} size={12} /></span>
                    <span className="name">{n.name || TYPE_LABEL[n.type]}</span>
                    {changed.has(n.id) && <span className="row-changed" data-tip="Mudou depois da entrega"><TriangleAlert size={11} /></span>}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        <div className="hint">
          Só o que faz parte desta funcionalidade. O link copiado já abre nela.{' '}
          <button className="link" onClick={() => v.setFeature(null)}>Ver todas as telas</button>
        </div>
      </aside>
    );
  }
  return (
    <aside className="left">
      <div className="panel-head">
        <span>Telas</span>
        <span className="count">{screens.length}</span>
      </div>
      <label className="search">
        <Search size={13} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Procurar tela" spellCheck={false} />
        {q && <button className="icon-btn tiny" onClick={() => setQ('')} aria-label="Limpar"><X size={12} /></button>}
      </label>
      <div className="tree" onPointerLeave={() => v.setHover(null)}>
        {filtered.map((s) => (
          <Row key={s.id} e={s} map={map} open={open} toggle={toggle} />
        ))}
        {!filtered.length && <p className="empty">{q ? 'Nenhuma tela com esse nome.' : 'Esta página não tem telas.'}</p>}
      </div>
      <div className="hint">Clique numa tela para ir até ela. O <Link2 size={11} /> copia o link para colar no card.</div>
    </aside>
  );
}

function Row({ e, map, open, toggle, changed }: { e: Entry; map: Map<string, Entry>; open: Set<string>; toggle: (id: string) => void; changed?: boolean }) {
  const v = useContext(ViewerContext);
  const isOpen = open.has(e.id);
  const kids = e.children;
  const selected = v.selection === e.id;
  const screen = !e.parent;
  return (
    <>
      <div
        className={`row ${selected ? 'sel' : ''} ${v.hover === e.id ? 'hov' : ''} ${screen ? 'screen' : ''}`}
        style={{ paddingLeft: 6 + e.depth * 14 }}
        data-row={e.id}
        onPointerEnter={() => v.setHover(e.id)}
        onClick={() => v.select(e.id, screen)}
        onDoubleClick={() => v.select(e.id, true)}
      >
        <button className={`twisty ${kids.length ? '' : 'none'}`} onClick={(ev) => { ev.stopPropagation(); toggle(e.id); }} aria-label={isOpen ? 'Fechar' : 'Abrir'}>
          {kids.length ? isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} /> : null}
        </button>
        <span className="ico"><TypeIcon n={e.node} size={12} /></span>
        <span className="name">{e.node.name || TYPE_LABEL[e.node.type]}</span>
        {changed && <span className="row-changed" data-tip="Mudou depois da entrega"><TriangleAlert size={11} /></span>}
        {screen && v.doc && featuresOf(v.doc.doc, e.id).filter((f) => statusOf(f) === 'active').map((f) => <i key={f.id} className="feature-dot" style={{ background: f.color }} title={f.name} />)}
        <button className="row-link" onClick={(ev) => { ev.stopPropagation(); copyLink(v, e.id); }} aria-label="Copiar link" data-tip="Copiar link">
          <Link2 size={12} />
        </button>
      </div>
      {isOpen && [...kids].reverse().map((id) => {
        const c = map.get(id);
        return c ? <Row key={id} e={c} map={map} open={open} toggle={toggle} /> : null;
      })}
    </>
  );
}

// ── Canvas ───────────────────────────────────────────────────────────────────

function CanvasArea() {
  const v = useContext(ViewerContext);
  useSyncExternalStore(v.subscribe, () => v.loadingFile);
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const [grab, setGrab] = useState<'none' | 'ready' | 'grabbing'>('none');
  const drag = useRef<{ x: number; y: number; vx: number; vy: number; pan: boolean; moved: boolean } | null>(null);
  const space = useRef(false);

  useEffect(() => {
    v.mount(canvas.current!, overlay.current!);
    const ro = new ResizeObserver(() => v.resize());
    ro.observe(wrap.current!);
    const el = wrap.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const unit = e.deltaMode === 1 ? 16 : 1;
      if (e.ctrlKey || e.metaKey) v.zoomAt(Math.exp((-e.deltaY * unit) / 300), e.clientX - r.left, e.clientY - r.top);
      else {
        const dx = (e.shiftKey ? e.deltaY : e.deltaX) * unit, dy = (e.shiftKey ? 0 : e.deltaY) * unit;
        v.setViewport({ ...v.viewport, x: v.viewport.x - dx, y: v.viewport.y - dy });
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !(e.target as HTMLElement).closest('input, textarea, select, button')) {
        e.preventDefault();
        space.current = true;
        setGrab((g) => (g === 'none' ? 'ready' : g));
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        space.current = false;
        setGrab((g) => (g === 'ready' ? 'none' : g));
      }
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      ro.disconnect();
      el.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [v]);

  const local = (e: React.PointerEvent | React.MouseEvent) => {
    const r = wrap.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  return (
    <div
      className="canvas"
      ref={wrap}
      style={{ cursor: grab === 'grabbing' ? 'grabbing' : grab === 'ready' ? 'grab' : 'default' }}
      onPointerDown={(e) => {
        if (e.button !== 0 && e.button !== 1) return;
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, y: e.clientY, vx: v.viewport.x, vy: v.viewport.y, pan: e.button === 1 || space.current, moved: false };
        if (drag.current.pan) setGrab('grabbing');
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (d) {
          const dx = e.clientX - d.x, dy = e.clientY - d.y;
          if (!d.pan && Math.hypot(dx, dy) > 4) {
            d.pan = true;
            setGrab('grabbing');
          }
          if (d.pan) {
            d.moved = true;
            v.setViewport({ ...v.viewport, x: d.vx + dx, y: d.vy + dy });
          }
          return;
        }
        const p = local(e);
        v.setHover(v.pick(p.x, p.y));
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        drag.current = null;
        setGrab(space.current ? 'ready' : 'none');
        if (!d || d.moved || d.pan) return;
        const p = local(e);
        v.select(v.pick(p.x, p.y));
      }}
      onPointerLeave={() => !drag.current && v.setHover(null)}
      onDoubleClick={(e) => {
        const p = local(e);
        const id = v.pick(p.x, p.y);
        if (id) v.select(id, true);
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <canvas ref={canvas} />
      <canvas ref={overlay} className="overlay" />
      {v.loadingFile && <div className="loading">Abrindo…</div>}
    </div>
  );
}

// ── Inspeção ─────────────────────────────────────────────────────────────────

function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="section">
      <div className="section-head">
        <h3>{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function Val({ label, value, copyAs }: { label: string; value: string; copyAs?: string }) {
  const v = useContext(ViewerContext);
  return (
    <button className="val" onClick={() => void copy(v, copyAs ?? value, `${label} copiado`)} data-tip="Clique para copiar">
      <span className="k">{label}</span>
      <span className="v">{value}</span>
    </button>
  );
}

function Inspector() {
  const v = useViewer();
  const e = v.entry(v.selection);
  if (!e || !v.doc) return <InspectorEmpty />;
  return <InspectorFor key={e.id} e={e} />;
}

function InspectorEmpty() {
  const v = useViewer();
  const page = v.page;
  const missing = v.file?.fontesFaltando ?? [];
  return (
    <aside className="right">
      <div className="panel-head"><span>Inspecionar</span></div>
      <div className="empty-state">
        <Crosshair size={22} />
        <p><strong>Clique numa camada</strong> para ver as medidas, as cores, o texto e o CSS.</p>
        <p className="muted">Com uma camada escolhida, passe o mouse sobre outra para ver a distância entre elas.</p>
      </div>
      <Section title="Atalhos">
        <ul className="keys">
          <li><kbd>Clique</kbd> escolhe a camada mais de dentro</li>
          <li><kbd>Shift</kbd>+<kbd>Enter</kbd> sobe para a camada de fora</li>
          <li><kbd>Arrastar</kbd> ou <kbd>Espaço</kbd> move a tela</li>
          <li><kbd>{isMac ? '⌘' : 'Ctrl'}</kbd>+<kbd>roda</kbd> aproxima e afasta</li>
          <li><kbd>Shift</kbd>+<kbd>1</kbd> mostra todas as telas</li>
          <li><kbd>Esc</kbd> desmarca</li>
        </ul>
      </Section>
      {page && (
        <Section title="Página">
          <div className="grid2">
            <Val label="Nome" value={page.name} />
            <Val label="Telas" value={String(v.doc?.screens(v.pageId).length ?? 0)} />
          </div>
        </Section>
      )}
      {missing.length > 0 && <p className="note">Fontes que não vieram junto (aparecem com a Inter): {missing.join(', ')}.</p>}
    </aside>
  );
}

function InspectorFor({ e }: { e: Entry }) {
  const v = useViewer();
  const vd = v.doc!;
  const doc = vd.doc;
  const n = e.node;
  const map = v.entries();
  const parent = e.parent ? map.get(e.parent)?.node : undefined;
  const screen = map.get(e.screen);
  const lines = useMemo(() => cssFor(doc, e, parent), [doc, e, parent]);
  const css = useMemo(() => cssText(n.name || TYPE_LABEL[n.type], lines), [n, lines]);
  const colors = useMemo(() => colorsOf(doc, n), [doc, n]);
  const rel = screen && screen.id !== e.id ? relative(e.bounds, screen.bounds) : e.bounds;

  // breadcrumb: do topo até o pai
  const chain: Entry[] = [];
  let p = e.parent;
  while (p) {
    const pe = map.get(p);
    if (!pe) break;
    chain.unshift(pe);
    p = pe.parent;
  }

  // componente
  const instOf = (n as ContainerNode).instanceOf;
  const main = instOf ? vd.finder(instOf) : undefined;
  const set = instOf ? vd.finder.setOf?.(instOf) : undefined;
  const fromInstance = !instOf && e.instance ? map.get(e.instance) : undefined;
  const fromId = fromInstance ? (fromInstance.node as ContainerNode).instanceOf : undefined;
  const fromMain = fromId ? vd.finder.setOf?.(fromId) ?? vd.finder(fromId) : undefined;

  const layout = 'children' in n ? (n as ContainerNode).layout : undefined;
  const t = n.type === 'text' ? (n as TextNode) : null;

  return (
    <aside className="right">
      <div className="insp-head">
        <div className="crumbs">
          {chain.slice(-3).map((c) => (
            <button key={c.id} onClick={() => v.select(c.id)} onPointerEnter={() => v.setHover(c.id)} onPointerLeave={() => v.setHover(null)}>
              {c.node.name || TYPE_LABEL[c.node.type]}
            </button>
          ))}
        </div>
        <div className="title">
          <span className="ico"><TypeIcon n={n} size={15} /></span>
          <h2 title={n.name}>{n.name || TYPE_LABEL[n.type]}</h2>
        </div>
        <div className="sub">{instOf ? 'Instância' : TYPE_LABEL[n.type]}{!e.parent ? ' · tela' : ''}</div>
        <div className="insp-actions">
          <button className="btn" onClick={() => copyLink(v, e.id)}><Link2 size={13} /> Copiar link</button>
          <button className="btn ghost" onClick={() => v.zoomTo(e.bounds)} data-tip="Aproximar desta camada"><Crosshair size={13} /> Ver</button>
        </div>
      </div>

      <div className="insp-body">
        <Section title="Medidas" action={screen && screen.id !== e.id ? <span className="muted small">em relação a “{screen.node.name}”</span> : undefined}>
          <div className="grid2">
            <Val label="Largura" value={`${fmt(n.width)} px`} copyAs={`${fmt(n.width).replace(',', '.')}px`} />
            <Val label="Altura" value={`${fmt(n.height)} px`} copyAs={`${fmt(n.height).replace(',', '.')}px`} />
            <Val label="X" value={`${fmt(rel.x)} px`} copyAs={`${fmt(rel.x).replace(',', '.')}px`} />
            <Val label="Y" value={`${fmt(rel.y)} px`} copyAs={`${fmt(rel.y).replace(',', '.')}px`} />
            {!!n.rotation && <Val label="Rotação" value={`${fmt(n.rotation)}°`} />}
            {n.opacity !== undefined && n.opacity < 1 && <Val label="Opacidade" value={`${Math.round(n.opacity * 100)}%`} />}
          </div>
          {v.measuring && <p className="tip"><Ruler size={12} /> Passe o mouse sobre outra camada para ver a distância.</p>}
        </Section>

        {(main || fromMain) && (
          <Section title="Componente">
            {main && (
              <>
                <p className="comp"><Diamond size={12} className="ico-comp" /> {set ? set.name : main.name}</p>
                {main.variant && (
                  <div className="chips">
                    {Object.entries(main.variant).map(([k, val]) => (
                      <span key={k} className="tag"><span className="muted">{k}</span> {val}</span>
                    ))}
                  </div>
                )}
              </>
            )}
            {fromMain && (
              <p className="muted small">
                Parte da instância “{fromInstance!.node.name}” do componente “{fromMain.name}”.{' '}
                <button className="link" onClick={() => v.select(fromInstance!.id)}>Escolher a instância</button>
              </p>
            )}
          </Section>
        )}

        {layout && (
          <Section title="Auto layout">
            <div className="grid2">
              <Val label="Direção" value={layout.direction === 'horizontal' ? 'Horizontal' : 'Vertical'} copyAs={`flex-direction: ${layout.direction === 'horizontal' ? 'row' : 'column'};`} />
              <Val label="Espaço entre" value={layout.justify === 'space-between' ? 'Automático' : `${fmt(layout.gap)} px`} />
              <Val label="Margens" value={layout.padding.map(fmt).join(' · ')} copyAs={`padding: ${layout.padding.map((x) => `${x}px`).join(' ')};`} />
              <Val label="Alinhamento" value={`${ALIGN_LABEL[layout.justify] ?? layout.justify} / ${ALIGN_LABEL[layout.align] ?? layout.align}`} />
            </div>
          </Section>
        )}

        {t && (
          <Section title="Texto" action={<button className="icon-btn tiny" onClick={() => void copy(v, t.text, 'Texto copiado')} aria-label="Copiar o texto" data-tip="Copiar o texto"><Copy size={12} /></button>}>
            <blockquote className="text-content">{t.text}</blockquote>
            <div className="grid2">
              <Val label="Fonte" value={t.style.family} />
              <Val label="Peso" value={`${t.style.weight} ${weightName(t.style.weight)}`} copyAs={String(t.style.weight)} />
              <Val label="Tamanho" value={`${fmt(t.style.size)} px`} copyAs={`${t.style.size}px`} />
              <Val label="Altura da linha" value={typeof t.style.lineHeight === 'number' ? `${fmt(t.style.lineHeight)} px` : 'Automática'} />
              {!!t.style.letterSpacing && <Val label="Espaçamento" value={`${fmt(t.style.letterSpacing)} px`} />}
              {t.style.align && t.style.align !== 'left' && <Val label="Alinhamento" value={{ center: 'Centro', right: 'Direita', justify: 'Justificado', left: 'Esquerda' }[t.style.align]} />}
            </div>
            {t.runs && t.runs.length > 0 && <p className="muted small">Este texto tem trechos com estilo diferente (negrito, cor…).</p>}
          </Section>
        )}

        {colors.length > 0 && (
          <Section title="Cores">
            <ul className="colors">
              {colors.map((c, i) => (
                <li key={i}>
                  <button onClick={() => void copy(v, c.css, `Cor ${c.hex} copiada`)} data-tip="Clique para copiar">
                    <span className="swatch" style={{ background: c.css }} />
                    <span className="c-main">
                      <span className="hex">{c.hex}{c.opacity < 100 ? <span className="muted"> · {c.opacity}%</span> : null}</span>
                      <span className="role">{c.token ? <span className="token">{c.token}</span> : c.role}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Section>
        )}

        <Section title="CSS" action={<button className="btn small" onClick={() => void copy(v, css, 'CSS copiado')}><Copy size={12} /> Copiar</button>}>
          <pre className="code">
            <code>
              {lines.map((l, i) => (
                <div key={i}>
                  <span className="p">{l.prop}</span>: <span className="v">{l.value}</span>;{l.comment && <span className="c"> /* {l.comment} */</span>}
                </div>
              ))}
            </code>
          </pre>
          <p className="muted small">Ponto de partida: confira com os componentes do projeto antes de copiar tudo.</p>
        </Section>

        <Section title="Baixar">
          <div className="row-btns">
            <button className="btn" onClick={() => v.download(e.id, 'png', 1)}><Download size={13} /> PNG 1×</button>
            <button className="btn" onClick={() => v.download(e.id, 'png', 2)}><Download size={13} /> PNG 2×</button>
            <button className="btn" onClick={() => v.download(e.id, 'svg')}><Download size={13} /> SVG</button>
          </div>
        </Section>
      </div>
    </aside>
  );
}

const ALIGN_LABEL: Record<string, string> = { start: 'início', center: 'centro', end: 'fim', 'space-between': 'distribuído', stretch: 'esticar', baseline: 'linha de base' };

// ── Avisos ───────────────────────────────────────────────────────────────────

function Toasts() {
  const v = useViewer();
  return (
    <div className="toasts" aria-live="polite">
      {v.toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>
          <span>{t.text}</span>
          {t.link && <input readOnly value={t.link} onFocus={(e) => e.currentTarget.select()} autoFocus />}
        </div>
      ))}
    </div>
  );
}
