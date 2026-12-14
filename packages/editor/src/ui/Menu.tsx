import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronRight } from 'lucide-react';
import { useDismiss, useEditor } from './hooks';
import { cmd, keyLabel } from './commands';
import type { Editor } from '../editor';

export type MenuEntry =
  | string // id de comando
  | '-'
  | { heading: string }
  | { label: string; icon?: ReactNode; run: () => void; disabled?: boolean; kbd?: string; checked?: boolean }
  /** Submenu: abre ao lado. No menu de contexto, um submenu com um item só vira esse item, e um vazio some. */
  | { label: string; icon?: ReactNode; submenu: MenuEntry[] };

type Sub = Extract<MenuEntry, { submenu: MenuEntry[] }>;
const isSub = (it: MenuEntry): it is Sub => typeof it === 'object' && 'submenu' in it;

function contextualItems(list: MenuEntry[], ed: Editor): MenuEntry[] {
  const kept: MenuEntry[] = [];
  for (const it of list) {
    if (isSub(it)) {
      const inner = contextualItems(it.submenu, ed);
      const real = inner.filter((x) => x !== '-' && !(typeof x === 'object' && 'heading' in x));
      // um item só: não vale um submenu, ele sobe para o menu
      if (real.length === 1) kept.push(real[0]);
      else if (real.length > 1) kept.push({ ...it, submenu: inner });
    } else if (typeof it === 'string' && it !== '-') {
      const c = cmd(it);
      if (c && (!c.enabled || c.enabled(ed))) kept.push(it);
    } else if (typeof it === 'object' && 'label' in it) {
      if (!it.disabled) kept.push(it);
    } else kept.push(it);
  }
  const out: MenuEntry[] = [];
  for (const it of kept) {
    if (it === '-' && (!out.length || out[out.length - 1] === '-')) continue;
    out.push(it);
  }
  while (out[out.length - 1] === '-') out.pop();
  return out;
}

export function Menu(props: { x: number; y: number; items: MenuEntry[]; onClose: () => void; minWidth?: number; contextual?: boolean }) {
  const ed = useEditor('selection', 'doc', 'ui');
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: props.x, y: props.y });
  useDismiss(true, props.onClose, ref);
  useLayoutEffect(() => {
    // mantém o menu dentro da janela
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    setPos({ x: Math.max(4, Math.min(props.x, window.innerWidth - r.width - 6)), y: Math.max(4, Math.min(props.y, window.innerHeight - r.height - 6)) });
  }, [props.x, props.y]);

  // menu de contexto: só o que vale para a seleção (sem itens desativados nem separadores sobrando)
  const items = props.contextual ? contextualItems(props.items, ed) : props.items;

  return (
    // data-no-canvas: o clique num item não pode chegar ao canvas (ele desmarcaria a seleção antes do comando)
    <div className="menu" data-no-canvas ref={ref} style={{ left: pos.x, top: pos.y, minWidth: props.minWidth }} role="menu" onContextMenu={(e) => e.preventDefault()}>
      <Items items={items} ed={ed} onClose={props.onClose} />
    </div>
  );
}

/** Os itens de um menu (ou de um submenu). Só um submenu fica aberto por vez. */
function Items({ items, ed, onClose }: { items: MenuEntry[]; ed: Editor; onClose: () => void }) {
  const [open, setOpen] = useState<{ index: number; anchor: DOMRect } | null>(null);
  const openSub = (index: number, el: HTMLElement) => setOpen((o) => (o?.index === index ? o : { index, anchor: el.getBoundingClientRect() }));
  const closeSub = () => setOpen(null);
  return (
    <>
      {items.map((it, i) => {
        if (it === '-') return <div key={i} className="sep" />;
        if (typeof it === 'object' && 'heading' in it) return <div key={i} className="heading">{it.heading}</div>;
        if (isSub(it)) {
          return (
            <div key={i} className="sub-wrap" onPointerEnter={(e) => openSub(i, e.currentTarget)}>
              <button className={`item ${open?.index === i ? 'active' : ''}`} role="menuitem" aria-haspopup="menu" aria-expanded={open?.index === i} onClick={(e) => openSub(i, e.currentTarget.parentElement!)}>
                <span className="ico">{it.icon}</span>
                {it.label}
                <span className="chev"><ChevronRight size={13} /></span>
              </button>
              {open?.index === i && <SubMenu anchor={open.anchor} items={it.submenu} ed={ed} onClose={onClose} />}
            </div>
          );
        }
        if (typeof it === 'string') {
          const c = cmd(it);
          if (!c) return null;
          const enabled = c.enabled ? c.enabled(ed) : true;
          const checked = c.checked?.(ed);
          return (
            <button
              key={i}
              className="item"
              role="menuitem"
              disabled={!enabled}
              onPointerEnter={closeSub}
              onClick={() => {
                onClose();
                c.run(ed);
              }}
            >
              <span className="ico">{checked !== undefined ? checked ? <Check size={14} /> : null : c.icon}</span>
              {c.labelFor ? c.labelFor(ed) : c.label}
              {c.keys && <span className="kbd">{keyLabel(c.keys[0])}</span>}
            </button>
          );
        }
        return (
          <button
            key={i}
            className="item"
            role="menuitem"
            disabled={it.disabled}
            onPointerEnter={closeSub}
            onClick={() => {
              onClose();
              it.run();
            }}
          >
            <span className="ico">{it.checked ? <Check size={14} /> : it.icon}</span>
            {it.label}
            {it.kbd && <span className="kbd">{it.kbd}</span>}
          </button>
        );
      })}
    </>
  );
}

/** Submenu: abre à direita do item (ou à esquerda, sem espaço), sempre dentro da janela. */
function SubMenu({ anchor, items, ed, onClose }: { anchor: DOMRect; items: MenuEntry[]; ed: Editor; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: anchor.right - 3, y: anchor.top - 6 });
  useLayoutEffect(() => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const right = anchor.right - 3;
    const x = right + r.width > window.innerWidth - 6 ? Math.max(4, anchor.left - r.width + 3) : right;
    setPos({ x, y: Math.max(4, Math.min(anchor.top - 6, window.innerHeight - r.height - 6)) });
  }, [anchor]);
  return (
    <div className="menu sub" ref={ref} style={{ left: pos.x, top: pos.y }} role="menu">
      <Items items={items} ed={ed} onClose={onClose} />
    </div>
  );
}
