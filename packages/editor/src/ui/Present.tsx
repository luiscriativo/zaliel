// Modo de apresentação do protótipo: mostra uma tela por vez, em tela cheia, e segue as interações
// (clique, hover, pressionar, arrastar, entrar/sair com o mouse, tempo). As variáveis têm um estado próprio,
// que começa com os valores do modo atual e some ao sair. Tudo desenhado pelo mesmo motor do canvas.
import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, RotateCcw, X } from 'lucide-react';
import { applyStates, hotspots, screens, startScreen, overlayRect, OVERLAY_BACKGROUND, type SceneNode, type Hotspot, type Interaction } from '@zaliel/core';
import { useEditor, isMac } from './hooks';
import type { Editor, PresentView } from '../editor';

const images = new Map<string, string>();

/** Imagem (URL de blob) de uma tela, guardada por revisão do documento (e estado dos componentes e das variáveis). */
function screenImage(ed: Editor, n: SceneNode, scale: number, state = '', view?: PresentView): string | null {
  const key = `${n.id}:${ed.model.revision}:${scale}:${state}`;
  const hit = images.get(key);
  if (hit) return hit;
  const bytes = ed.host?.exportImage(n, scale, 'png', view);
  if (!bytes) return null;
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'image/png' }));
  images.set(key, url);
  if (images.size > 40) {
    const [k, old] = images.entries().next().value as [string, string];
    images.delete(k);
    URL.revokeObjectURL(old);
  }
  return url;
}

const CLICKY = new Set<Interaction['trigger']>(['click']);
/** Distância (px da tela) que conta como arrastar. */
const DRAG_START = 8;
/** Ações que mudam o estado: com "depois de um tempo", esperam um mínimo (laços não travam a apresentação). */
const STATEFUL = new Set<Interaction['action']>(['change-to', 'set-variable', 'conditional']);
const has = (h: Hotspot, t: Interaction['trigger']) => h.interactions.some((i) => i.trigger === t);
const keyOf = (h: Hotspot) => h.id;

/** Espera mínima de "depois de um tempo" ao trocar variantes (animações em laço não travam a apresentação). */
const MIN_STATE_DELAY = 300;

interface LayerProps {
  ed: Editor;
  spots: Hotspot[];
  s: number;
  /** Onde a área fica dentro da tela (sobreposições): para a posição manual. */
  origin: { x: number; y: number };
  flash: number;
  onMiss: () => void;
  /** Sobreposição aberta por hover: o mouse sobre ela mantém o hover. */
  hold: React.MutableRefObject<number>;
  pending: React.MutableRefObject<(() => void)[]>;
}

/**
 * Camada que recebe o mouse sobre uma tela (ou sobreposição) e dispara as interações das áreas
 * que estão sob ele — inclusive as de camadas aninhadas (hover no card e clique no botão de dentro).
 */
function SpotLayer({ ed, spots, s, origin, flash, onMiss, hold, pending, reset }: LayerProps & { reset: string }) {
  const ref = useRef<HTMLDivElement>(null);
  // áreas sob o mouse: a caixa de quando o mouse entrou (a variante de hover pode nem ter interação) e como desfazer
  const inside = useRef(new Map<string, { rect: Hotspot['rect']; undo: (() => void)[]; spot: Hotspot }>());
  const pressed = useRef<(() => void)[]>([]);
  // arrastar: onde começou, qual área e se já disparou (aí o clique de quando solta não vale)
  const drag = useRef<{ x: number; y: number; spot?: Hotspot; fired: boolean } | null>(null);
  const [cursor, setCursor] = useState<'default' | 'pointer' | 'grab'>('default');
  const point = useRef<{ x: number; y: number } | null>(null);

  const ctx = (h: Hotspot) => ({ rect: { ...h.rect, x: h.rect.x + origin.x, y: h.rect.y + origin.y }, instances: h.instances });
  const fire = (h: Hotspot, t: Interaction['trigger']) => h.interactions.filter((i) => i.trigger === t).map((i) => ed.presentAct(i, ctx(h))).filter(Boolean) as (() => void)[];
  const within = (r: Hotspot['rect'], p: { x: number; y: number }) => p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height;
  const where = (e: React.PointerEvent | React.MouseEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / s, y: (e.clientY - r.top) / s };
  };
  const at = (e: React.PointerEvent | React.MouseEvent) => {
    const p = where(e);
    return spots.filter((h) => within(h.rect, p));
  };
  // sair do hover: com uma folga, para dar tempo de o mouse chegar na sobreposição aberta por ele
  const leave = (undo: (() => void)[]) => {
    if (!undo.length) return;
    setTimeout(() => {
      if (hold.current) pending.current.push(...undo);
      else undo.forEach((u) => u());
    }, 120);
  };
  const update = (p: { x: number; y: number } | null) => {
    point.current = p;
    const now = p ? spots.filter((h) => within(h.rect, p)) : [];
    // sai quem o mouse deixou (pela caixa guardada: trocar a variante não conta como sair)
    for (const [id, e] of [...inside.current]) {
      if (p && within(e.rect, p)) continue;
      inside.current.delete(id);
      leave(e.undo);
      fire(e.spot, 'mouse-leave');
    }
    for (const h of now) {
      if (inside.current.has(keyOf(h))) continue;
      inside.current.set(keyOf(h), { rect: h.rect, spot: h, undo: [] });
      inside.current.get(keyOf(h))!.undo = fire(h, 'hover');
      fire(h, 'mouse-enter');
    }
    setCursor(now.some((h) => has(h, 'click') || has(h, 'press')) ? 'pointer' : now.some((h) => has(h, 'drag')) ? 'grab' : 'default');
  };
  // outra tela (ou outra sobreposição): o hover anterior não vale mais
  useEffect(() => () => inside.current.clear(), [reset]);

  return (
    <div
      ref={ref}
      className="present-hit"
      style={{ cursor }}
      onPointerMove={(e) => {
        const p = where(e);
        update(p);
        const d = drag.current;
        if (d?.spot && !d.fired && Math.hypot(p.x - d.x, p.y - d.y) * s >= DRAG_START) {
          d.fired = true;
          fire(d.spot, 'drag');
        }
      }}
      onPointerLeave={() => update(null)}
      onPointerDown={(e) => {
        const list = at(e);
        const p = where(e);
        drag.current = { ...p, spot: list.find((x) => has(x, 'drag')), fired: false };
        const h = list.find((x) => has(x, 'press'));
        if (h) pressed.current = fire(h, 'press');
      }}
      onPointerUp={() => {
        pressed.current.forEach((u) => u());
        pressed.current = [];
      }}
      onClick={(e) => {
        e.stopPropagation();
        const d = drag.current;
        drag.current = null;
        if (d?.fired) return;
        // o clique vai para a área mais de cima que responde a clique (como um botão dentro de um card)
        const h = at(e).find((x) => x.interactions.some((i) => CLICKY.has(i.trigger)));
        if (h) fire(h, 'click');
        else onMiss();
      }}
    >
      {flash > 0 && spots.filter((h) => has(h, 'click') || has(h, 'press')).map((h) => (
        <span key={`${keyOf(h)}-${flash}`} className="hotspot flash" style={{ left: h.rect.x * s, top: h.rect.y * s, width: h.rect.width * s, height: h.rect.height * s }} />
      ))}
    </div>
  );
}

/**
 * Temporizadores de "depois de um tempo" das áreas visíveis. Reiniciam quando a tela ou o estado dos
 * componentes muda; com as variáveis, só começam os das camadas que acabaram de aparecer (como no Figma).
 */
function useDelays(ed: Editor, spots: Hotspot[], origin: { x: number; y: number }, key: string) {
  const run = useRef({ key: '', timers: new Map<string, number[]>() });
  const stop = (t: number[]) => t.forEach((x) => window.clearTimeout(x));
  useEffect(() => {
    const r = run.current;
    if (r.key !== key) {
      r.timers.forEach(stop);
      r.timers.clear();
      r.key = key;
    }
    const live = new Set(spots.map(keyOf));
    for (const [id, t] of r.timers) {
      if (live.has(id)) continue;
      stop(t);
      r.timers.delete(id);
    }
    for (const h of spots) {
      if (r.timers.has(keyOf(h))) continue;
      const timers: number[] = [];
      for (const it of h.interactions) {
        if (it.trigger !== 'after-delay') continue;
        const wait = Math.max(STATEFUL.has(it.action) ? MIN_STATE_DELAY : 0, it.delay ?? 0);
        timers.push(window.setTimeout(() => ed.presentAct(it, { rect: { ...h.rect, x: h.rect.x + origin.x, y: h.rect.y + origin.y }, instances: h.instances }), wait));
      }
      r.timers.set(keyOf(h), timers);
    }
  }, [key, spots]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => {
    run.current.timers.forEach(stop);
    run.current.timers.clear();
    run.current.key = '';
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}

/**
 * Se a apresentação quebrar (um dado do arquivo que ela não esperava), sai dela com um aviso
 * em vez de deixar a janela inteira preta.
 */
class PresentGuard extends Component<{ ed: Editor; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(err: unknown) {
    console.error('Erro na apresentação:', err);
    const { ed } = this.props;
    ed.stopPresenting();
    ed.toast('error', 'A apresentação encontrou um erro e foi fechada.', { detail: err instanceof Error ? err.message : String(err) });
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function Presentation() {
  const ed = useEditor('ui');
  return (
    <PresentGuard ed={ed}>
      <PresentationView />
    </PresentGuard>
  );
}

function PresentationView() {
  const ed = useEditor('ui', 'doc');
  const p = ed.presenting;
  const [view, setView] = useState({ w: window.innerWidth, h: window.innerHeight });
  const [flash, setFlash] = useState(0);
  const [leaving, setLeaving] = useState<string | null>(null);
  const hold = useRef(0);
  const pending = useRef<(() => void)[]>([]);

  useEffect(() => {
    const r = () => setView({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', r);
    return () => window.removeEventListener('resize', r);
  }, []);

  // a tela anterior fica visível durante a transição
  useEffect(() => {
    if (!p?.from || !p.transition || p.transition === 'instant') return setLeaving(null);
    setLeaving(p.from);
    const t = setTimeout(() => setLeaving(null), p.duration ?? 300);
    return () => clearTimeout(t);
  }, [p?.seq]); // eslint-disable-line react-hooks/exhaustive-deps

  const page = p ? ed.model.index.page(p.pageId) : undefined;
  const raw = p ? ed.model.index.get(p.screen) : undefined;
  const statesKey = JSON.stringify(p?.states ?? {});
  const varsKey = JSON.stringify(p?.vars ?? {});
  const pv = ed.presentView();
  // variáveis ligadas e componentes interativos: a tela é desenhada com os valores e a variante de cada instância
  const screen = useMemo(() => (raw ? applyStates(pv.bind(raw), p?.states ?? {}) : undefined), [raw, statesKey, pv]); // eslint-disable-line react-hooks/exhaustive-deps
  const drawKey = `${statesKey}:${varsKey}`;

  useEffect(() => {
    if (!p) return;
    const key = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        ed.stopPresenting();
      } else if (e.key === 'Backspace') ed.presentBack();
      else if (e.key.toLowerCase() === 'r' && page) {
        const st = startScreen(page);
        if (st) ed.presenting = { ...p, screen: st.id, history: [], from: undefined, seq: p.seq + 1, overlays: [], states: {}, vars: {} };
        ed.emit('ui');
      } else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && page) {
        // setas: telas da página em ordem de leitura
        const list = screens(page).sort((a, b) => a.y - b.y || a.x - b.x);
        const i = list.findIndex((x) => x.id === p.screen);
        const next = list[i + (e.key === 'ArrowRight' ? 1 : -1)];
        if (next) ed.presentGo(next.id, { transition: e.key === 'ArrowRight' ? 'slide-left' : 'slide-right', duration: 250 });
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [ed, p, page]);

  const fitScale = (n: SceneNode) => Math.min(1, (view.w - 48) / Math.max(1, n.width), (view.h - 96) / Math.max(1, n.height));
  const spots = useMemo(() => (screen ? hotspots(screen, pv.resolve) : []), [screen, pv]);

  const overlayKey = JSON.stringify(p?.overlays?.map((o) => o.id) ?? []);
  const overlays = useMemo(() => (p?.overlays ?? []).flatMap((o) => {
    const node = ed.model.index.get(o.id);
    return node ? [{ ...o, node: applyStates(pv.bind(node), p?.states ?? {}) }] : [];
  }), [overlayKey, p?.overlays, statesKey, pv]); // eslint-disable-line react-hooks/exhaustive-deps
  const top = overlays[overlays.length - 1];
  const topRect = top && screen ? overlayRect(screen.width, screen.height, top.node.width, top.node.height, top.interaction.overlay?.position, top.anchor) : null;
  const topSpots = useMemo(() => (top ? hotspots(top.node, pv.resolve) : []), [top?.node, pv]); // eslint-disable-line react-hooks/exhaustive-deps

  useDelays(ed, spots, { x: 0, y: 0 }, `${p?.seq}:${statesKey}:${ed.model.revision}`);
  useDelays(ed, topSpots, topRect ?? { x: 0, y: 0 }, `${p?.seq}:${top?.id}:${statesKey}:${ed.model.revision}`);

  if (!p || !screen || !page) return null;
  const s = fitScale(screen);
  const dpr = Math.min(3, (window.devicePixelRatio || 1) * s);
  const src = screenImage(ed, screen, Math.max(0.25, dpr), drawKey, pv);
  const old = leaving ? ed.model.index.get(leaving) : undefined;
  const oldSrc = old ? screenImage(ed, old, Math.max(0.25, Math.min(3, (window.devicePixelRatio || 1) * fitScale(old)))) : null;
  const anim = { animationDuration: `${p.duration ?? 300}ms` };
  const miss = () => setFlash((f) => f + 1);
  const hasSpots = spots.length > 0;

  return (
    <div className="present" role="dialog" aria-label="Apresentação do protótipo">
      <header className={`present-bar ${isMac ? 'mac' : ''}`}>
        <span className="present-title">{screen.name}</span>
        <span className="muted">{page.name}</span>
        <span className="grow" />
        <button className="btn small ghost" onClick={() => ed.presentBack()} disabled={!p.history.length} title="Voltar (Backspace)"><ArrowLeft size={13} /> Voltar</button>
        <button className="btn small ghost" onClick={() => {
          const st = startScreen(page);
          if (st) ed.presenting = { ...p, screen: st.id, history: [], from: undefined, seq: p.seq + 1, overlays: [], states: {}, vars: {} };
          ed.emit('ui');
        }} title="Recomeçar (R)"><RotateCcw size={13} /> Recomeçar</button>
        <button className="btn small" onClick={() => ed.stopPresenting()} title="Sair (Esc)"><X size={13} /> Sair</button>
      </header>
      <div
        className="present-stage"
        onClick={(e) => {
          if (e.target === e.currentTarget) miss();
        }}
      >
        {old && oldSrc && (
          <div className="present-screen leaving" style={{ width: old.width * fitScale(old), height: old.height * fitScale(old), ...anim }}>
            <img src={oldSrc} alt="" draggable={false} />
          </div>
        )}
        <div key={p.seq} className={`present-screen ${p.from && p.transition && p.transition !== 'instant' ? `enter-${p.transition}` : ''}`} style={{ width: screen.width * s, height: screen.height * s, ...anim }}>
          {src && <img src={src} alt={screen.name} draggable={false} />}
          <SpotLayer ed={ed} spots={spots} s={s} origin={{ x: 0, y: 0 }} flash={flash} onMiss={miss} hold={hold} pending={pending} reset={`${p.seq}`} />
          {overlays.map((o, i) => {
            const opts = o.interaction.overlay ?? {};
            const r = overlayRect(screen.width, screen.height, o.node.width, o.node.height, opts.position, o.anchor);
            const img = screenImage(ed, o.node, Math.max(0.25, dpr), drawKey, pv);
            const tr = o.interaction.transition && o.interaction.transition !== 'instant' ? o.interaction.transition : null;
            // aberta por hover: sem fundo e sem bloquear a tela (o mouse continua no que a abriu)
            const bg = o.hover ? '' : opts.background === undefined ? OVERLAY_BACKGROUND : opts.background;
            return (
              <div key={o.id} className={`present-layer ${o.hover ? 'passive' : ''}`} style={{ zIndex: i + 1 }}>
                {!o.hover && (
                  <div
                    className="present-scrim"
                    style={{ background: bg || 'transparent', ...anim }}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (opts.closeOutside !== false) ed.presentClose();
                      else miss();
                    }}
                  />
                )}
                <div
                  className={`present-overlay ${tr ? `enter-${tr}` : ''}`}
                  style={{ left: r.x * s, top: r.y * s, width: r.width * s, height: r.height * s, ...anim }}
                  onPointerEnter={() => {
                    if (o.hover) hold.current++;
                  }}
                  onPointerLeave={() => {
                    if (!o.hover) return;
                    hold.current = Math.max(0, hold.current - 1);
                    const undo = pending.current.splice(0);
                    setTimeout(() => {
                      if (!hold.current) undo.forEach((u) => u());
                      else pending.current.push(...undo);
                    }, 120);
                  }}
                >
                  {img && <img src={img} alt={o.node.name} draggable={false} />}
                  {i === overlays.length - 1 && <SpotLayer ed={ed} spots={topSpots} s={s} origin={{ x: r.x, y: r.y }} flash={flash} onMiss={miss} hold={hold} pending={pending} reset={`${p.seq}:${o.id}`} />}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <footer className="present-foot muted">
        {hasSpots ? 'Clique e passe o mouse nas áreas com interação. Clique fora delas para vê-las.' : 'Esta tela não tem interações. Use as setas para passar as telas.'} · Esc para sair
      </footer>
    </div>
  );
}
