// Estado do visualizador: lista publicada, arquivo e página abertos, seleção, zoom e o desenho.
// Só leitura: nada aqui grava no documento.
import CanvasKitInit, { type CanvasKit } from 'canvaskit-wasm';
import { FontRegistry, Renderer } from '@zaliel/renderer';
import { exportSvg, featureGroups, featureHealth, statusOf, type DocFeature, type ZalDocument, type Rect, type Point } from '@zaliel/core';
import { ViewerDoc, type Entry } from './doc';
import { readLink, writeLink, linkFor, type LinkState } from './link';
import { drawOverlay } from './overlay';
import { rebuildZal, toBase64 } from './zal';

export interface ManifestFont {
  familia: string;
  peso: number;
  italico: boolean;
  arquivo: string;
}
export interface ManifestFile {
  id: string;
  nome: string;
  arquivo: string;
  atualizado: string;
  paginas: { id: string; nome: string; telas: number }[];
  fontes: ManifestFont[];
  fontesFaltando: string[];
}
export interface Manifest {
  formato: string;
  versao: number;
  titulo: string;
  endereco?: string;
  atualizado: string;
  arquivos: ManifestFile[];
}

export interface Assets {
  wasmUrl: string;
  interFiles: Record<string, string>;
}

export interface Viewport {
  zoom: number;
  x: number;
  y: number;
}

export interface Toast {
  id: number;
  text: string;
  kind: 'success' | 'error' | 'info';
  link?: string;
}

type Listener = () => void;

export class Viewer {
  status: 'loading' | 'ready' | 'error' = 'loading';
  error: string | null = null;
  manifest: Manifest | null = null;
  file: ManifestFile | null = null;
  doc: ViewerDoc | null = null;
  pageId = '';
  /** Funcionalidade escolhida: a lista e o canvas mostram só o que é dela. */
  feature: string | null = null;
  /** Aba do painel da esquerda: as telas da página ou as funcionalidades (como no app). */
  leftTab: 'screens' | 'features' = 'screens';
  /** Telas que mudaram depois da entrega, por funcionalidade (calculado com o arquivo como veio, antes do layout). */
  featureChanged = new Map<string, Set<string>>();
  selection: string | null = null;
  hover: string | null = null;
  viewport: Viewport = { zoom: 1, x: 0, y: 0 };
  toasts: Toast[] = [];
  loadingFile = false;
  theme: 'light' | 'dark' = (document.documentElement.dataset.theme as 'light' | 'dark') ?? 'dark';
  /** Mostrar o tamanho das distâncias entre a seleção e o que está sob o mouse. */
  measuring = true;

  ck!: CanvasKit;
  fonts!: FontRegistry;
  renderer!: Renderer;
  canvas: HTMLCanvasElement | null = null;
  overlay: HTMLCanvasElement | null = null;
  width = 0;
  height = 0;
  dpr = 1;
  /** Onde ficou o nome de cada tela no último desenho (px de tela), para clicar nele. */
  labels: { id: string; x: number; y: number; width: number; height: number }[] = [];

  private listeners = new Set<Listener>();
  private raf = 0;
  private toastSeq = 0;
  private relayoutTimer = 0;
  private imagesTimer = 0;
  private registered = new Set<string>();
  /** Revisão: muda a cada alteração do estado (a interface observa). */
  rev = 0;

  constructor(private base: string, private assets: Assets) {}

  // ── Observação ─────────────────────────────────────────────────────────────

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  emit(): void {
    this.rev++;
    for (const l of this.listeners) l();
  }

  toast(kind: Toast['kind'], text: string, link?: string): void {
    const t: Toast = { id: ++this.toastSeq, kind, text, link };
    this.toasts = [...this.toasts.slice(-2), t];
    this.emit();
    setTimeout(() => {
      this.toasts = this.toasts.filter((x) => x.id !== t.id);
      this.emit();
    }, link ? 9000 : 3200);
  }

  // ── Carregamento ───────────────────────────────────────────────────────────

  async start(): Promise<void> {
    try {
      const [ck, manifest] = await Promise.all([
        CanvasKitInit({ locateFile: () => this.assets.wasmUrl }),
        fetch(`${this.base}zaliel.json`, { cache: 'no-cache' }).then((r) => {
          if (!r.ok) throw new Error('Ainda não há telas publicadas nesta pasta (zaliel.json não encontrado).');
          return r.json() as Promise<Manifest>;
        }),
      ]);
      if (!manifest.arquivos?.length) throw new Error('Nenhum arquivo foi publicado ainda.');
      this.ck = ck;
      this.fonts = new FontRegistry(ck);
      await this.fonts.registerBundled('Inter', this.assets.interFiles);
      this.renderer = new Renderer(ck, this.fonts);
      this.fonts.onLoad(() => {
        // uma fonte nova muda a medida dos textos: refaz o layout uma vez
        clearTimeout(this.relayoutTimer);
        this.relayoutTimer = window.setTimeout(() => {
          this.renderer.text.clear();
          this.renderer.invalidate();
          if (this.doc && this.pageId) this.doc.relayout(this.pageId);
          this.invalidate();
          this.emit();
        }, 40);
      });
      this.manifest = manifest;
      document.title = `${manifest.titulo} · Telas`;
      this.status = 'ready';
      this.emit();
      const link = readLink();
      await this.openFile(link.arquivo ?? manifest.arquivos[0].id, link);
      window.addEventListener('hashchange', () => {
        const l = readLink();
        if (!l.arquivo) return;
        if (l.arquivo !== this.file?.id) void this.openFile(l.arquivo, l);
        else this.applyLink(l);
      });
    } catch (e) {
      this.status = 'error';
      this.error = (e as Error).message || String(e);
      this.emit();
    }
  }

  private registerFonts(file: ManifestFile): void {
    const byFamily = new Map<string, Record<string, string>>();
    for (const f of file.fontes) {
      if (this.registered.has(f.arquivo + f.familia)) continue;
      this.registered.add(f.arquivo + f.familia);
      const files = byFamily.get(f.familia) ?? {};
      files[`${f.peso}${f.italico ? '-italic' : ''}`] = `${this.base}${f.arquivo}`;
      byFamily.set(f.familia, files);
    }
    for (const [family, files] of byFamily) {
      const old = this.fonts.families.get(family);
      // junta com os pesos já registrados por outro arquivo
      if (old) for (const face of old.faces) files[`${face.weight}${face.italic ? '-italic' : ''}`] ??= '';
      const clean = Object.fromEntries(Object.entries(files).filter(([, u]) => u));
      void this.fonts.registerBundled(family, clean);
    }
  }

  async openFile(id: string, link?: LinkState): Promise<void> {
    const file = this.manifest?.arquivos.find((f) => f.id === id) ?? this.manifest?.arquivos[0];
    if (!file) return;
    this.loadingFile = true;
    this.emit();
    try {
      const res = await fetch(`${this.base}${file.arquivo}`, { cache: 'no-cache' });
      if (!res.ok) throw new Error(`Não foi possível abrir “${file.nome}”.`);
      const doc = (await res.json()) as ZalDocument;
      this.registerFonts(file);
      this.renderer.resetImages();
      this.renderer.invalidate();
      this.renderer.text.clear();
      this.file = file;
      // antes do layout do visualizador (que pode mexer em medidas): o conteúdo como foi publicado
      this.featureChanged = new Map((doc.features ?? []).map((f) => [f.id, new Set(featureHealth(doc, f).changed)]));
      this.doc = new ViewerDoc(doc, this.ck, this.renderer.text.measure);
      this.selection = null;
      this.hover = null;
      this.feature = null;
      const pageId = link?.pagina && doc.pages.some((p) => p.id === link.pagina) ? link.pagina : doc.pages[0].id;
      this.showPage(pageId, false);
      void this.loadImages();
      if (link) this.applyLink(link);
      else this.syncLink();
    } catch (e) {
      this.toast('error', (e as Error).message);
    } finally {
      this.loadingFile = false;
      this.emit();
    }
  }

  /** Busca as imagens (primeiro as da página aberta) e redesenha conforme chegam. */
  private async loadImages(): Promise<void> {
    const vd = this.doc;
    if (!vd) return;
    const doc = vd.doc;
    const all: { key: string; asset: { data: string; src?: string } }[] = [];
    const push = (assets: ZalDocument['assets'] | undefined) => {
      for (const [key, a] of Object.entries(assets ?? {})) {
        const asset = a as { data: string; src?: string };
        if (asset.src && !asset.data) all.push({ key, asset });
      }
    };
    push(doc.assets);
    for (const lib of doc.libraries) push(lib.assets);
    const first = new Set(vd.imagesOf(this.pageId));
    all.sort((a, b) => Number(first.has(b.key)) - Number(first.has(a.key)));
    let i = 0;
    const worker = async () => {
      while (i < all.length && this.doc === vd) {
        const it = all[i++];
        try {
          const buf = new Uint8Array(await (await fetch(`${this.base}${it.asset.src}`)).arrayBuffer());
          let s = '';
          for (let k = 0; k < buf.length; k += 0x8000) s += String.fromCharCode(...buf.subarray(k, k + 0x8000));
          it.asset.data = btoa(s);
          this.imagesArrived();
        } catch {
          /* imagem que não chegou fica vazia */
        }
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
  }

  private imagesArrived(): void {
    clearTimeout(this.imagesTimer);
    this.imagesTimer = window.setTimeout(() => {
      this.renderer.resetImages();
      this.renderer.invalidate();
      this.invalidate();
    }, 120);
  }

  // ── Navegação ──────────────────────────────────────────────────────────────

  get page() {
    return this.doc?.page(this.pageId);
  }

  entries(): Map<string, Entry> {
    return this.doc && this.pageId ? this.doc.entries(this.pageId) : new Map();
  }

  entry(id: string | null): Entry | undefined {
    return id ? this.entries().get(id) : undefined;
  }

  showPage(id: string, sync = true): void {
    if (!this.doc?.page(id)) return;
    this.pageId = id;
    this.doc.relayout(id);
    this.selection = null;
    this.hover = null;
    this.renderer.invalidate();
    this.fitAll();
    if (sync) this.syncLink();
    this.emit();
  }

  // ── Funcionalidades ────────────────────────────────────────────────────────

  /** Funcionalidades do arquivo que têm alguma tela ou componente publicado. */
  get features(): DocFeature[] {
    const doc = this.doc?.doc;
    return doc ? (doc.features ?? []).filter((f) => featureGroups(doc, f).length > 0) : [];
  }

  /** Por status, as mais recentes primeiro (entrega ou arquivamento); em andamento, na ordem do arquivo. */
  featuresBy(status: 'active' | 'delivered' | 'archived'): DocFeature[] {
    const list = this.features.filter((f) => statusOf(f) === status);
    const when = (f: DocFeature) => (status === 'archived' ? f.archivedAt : f.deliveredAt) ?? 0;
    return status === 'active' ? list : list.sort((a, b) => when(b) - when(a));
  }

  get activeFeature(): DocFeature | undefined {
    return this.feature ? this.features.find((f) => f.id === this.feature) : undefined;
  }

  /** Escolhe a funcionalidade (ou nenhuma) e mostra as telas dela. */
  setLeftTab(tab: 'screens' | 'features'): void {
    this.leftTab = tab;
    this.emit();
  }

  setFeature(id: string | null): void {
    this.feature = id && this.features.some((f) => f.id === id) ? id : null;
    if (this.feature) this.leftTab = 'features';
    this.selection = null;
    const f = this.activeFeature;
    if (f && this.doc) {
      const groups = featureGroups(this.doc.doc, f);
      // se nada dela está nesta página, vai para a primeira página que tem
      if (!groups.some((g) => g.page.id === this.pageId)) return this.showPage(groups[0].page.id);
    }
    this.fitAll();
    this.syncLink();
    this.invalidate();
    this.emit();
  }

  /** Vai até uma tela de qualquer página (as da funcionalidade podem estar em várias). */
  goTo(pageId: string, id: string): void {
    if (pageId !== this.pageId) this.showPage(pageId, false);
    this.select(id, true);
  }

  private applyLink(l: LinkState): void {
    if (!this.doc) return;
    this.feature = l.funcionalidade && this.features.some((f) => f.id === l.funcionalidade) ? l.funcionalidade : null;
    if (this.feature) this.leftTab = 'features';
    if (l.funcionalidade && !this.feature) this.toast('info', 'A funcionalidade do link não existe mais nesta versão publicada.');
    // link só com a funcionalidade: abre na primeira página que tem algo dela
    if (this.activeFeature && !l.pagina) {
      const first = featureGroups(this.doc.doc, this.activeFeature)[0];
      if (first && first.page.id !== this.pageId) this.showPage(first.page.id, false);
    }
    if (l.pagina && l.pagina !== this.pageId && this.doc.page(l.pagina)) this.showPage(l.pagina, false);
    const map = this.entries();
    const target = (l.camada && map.get(l.camada)) || (l.tela && map.get(l.tela));
    if (target) {
      this.selection = target.id;
      const screen = map.get(target.screen) ?? target;
      this.zoomTo(screen.bounds);
    } else if (l.tela || l.camada) this.toast('info', 'A tela do link não existe mais nesta versão publicada.');
    else if (this.activeFeature) this.fitAll();
    this.syncLink();
    this.emit();
  }

  /** O endereço da barra sempre aponta para o que está aberto (dá para copiar de lá também). */
  syncLink(): void {
    if (!this.file) return;
    writeLink(this.state());
  }

  state(id = this.selection): LinkState {
    const e = this.entry(id);
    return { arquivo: this.file?.id, pagina: this.pageId, tela: e?.screen, camada: e && e.id !== e.screen ? e.id : undefined, funcionalidade: this.activeFeature?.id };
  }

  linkFor(id = this.selection): string {
    return linkFor(this.state(id));
  }

  select(id: string | null, focus = false): void {
    this.selection = id;
    const e = this.entry(id);
    if (focus && e) this.zoomTo(e.bounds);
    this.syncLink();
    this.invalidate();
    this.emit();
  }

  setHover(id: string | null): void {
    if (id === this.hover) return;
    this.hover = id;
    this.invalidate();
    this.emit();
  }

  selectParent(): void {
    const e = this.entry(this.selection);
    if (e?.parent) this.select(e.parent);
  }

  selectChild(): void {
    const e = this.entry(this.selection);
    if (e?.children.length) this.select(e.children[e.children.length - 1]);
  }

  // ── Zoom ───────────────────────────────────────────────────────────────────

  setViewport(v: Viewport): void {
    this.viewport = { zoom: Math.min(64, Math.max(0.02, v.zoom)), x: v.x, y: v.y };
    this.invalidate();
    this.emit();
  }

  zoomAt(factor: number, sx: number, sy: number): void {
    const v = this.viewport;
    const zoom = Math.min(64, Math.max(0.02, v.zoom * factor));
    const k = zoom / v.zoom;
    this.setViewport({ zoom, x: sx - (sx - v.x) * k, y: sy - (sy - v.y) * k });
  }

  zoomTo(r: Rect, pad = 48, maxZoom = 2): void {
    if (!this.width || !this.height) {
      this.pendingFit = r;
      return;
    }
    const w = Math.max(1, r.width), h = Math.max(1, r.height);
    const zoom = Math.min(maxZoom, (this.width - pad * 2) / w, (this.height - pad * 2) / h);
    this.setViewport({ zoom, x: this.width / 2 - (r.x + w / 2) * zoom, y: this.height / 2 - (r.y + h / 2) * zoom });
  }

  pendingFit: Rect | null = null;

  fitAll(): void {
    let list = [...this.entries().values()].filter((e) => !e.parent);
    // com uma funcionalidade escolhida, enquadra só as telas dela (se houver alguma nesta página)
    const f = this.activeFeature;
    const mine = f ? list.filter((e) => f.nodes.includes(e.id)) : [];
    if (mine.length) list = mine;
    if (!list.length) return this.setViewport({ zoom: 1, x: 40, y: 40 });
    const x0 = Math.min(...list.map((e) => e.bounds.x)), y0 = Math.min(...list.map((e) => e.bounds.y));
    const x1 = Math.max(...list.map((e) => e.bounds.x + e.bounds.width)), y1 = Math.max(...list.map((e) => e.bounds.y + e.bounds.height));
    this.zoomTo({ x: x0, y: y0, width: x1 - x0, height: y1 - y0 }, 60, 1);
  }

  zoomToSelection(): void {
    const e = this.entry(this.selection);
    if (e) this.zoomTo(e.bounds);
    else this.fitAll();
  }

  toPage(sx: number, sy: number): Point {
    const v = this.viewport;
    return { x: (sx - v.x) / v.zoom, y: (sy - v.y) / v.zoom };
  }

  /** O que um clique em (sx, sy) seleciona: o nome de uma tela ou a camada mais funda sob o mouse. */
  pick(sx: number, sy: number): string | null {
    const label = this.labels.find((l) => sx >= l.x && sx <= l.x + l.width && sy >= l.y && sy <= l.y + l.height);
    if (label) return label.id;
    if (!this.doc) return null;
    const path = this.doc.hitPath(this.pageId, this.toPage(sx, sy), 1 / this.viewport.zoom);
    return path[path.length - 1] ?? null;
  }

  // ── Desenho ────────────────────────────────────────────────────────────────

  mount(canvas: HTMLCanvasElement, overlay: HTMLCanvasElement): void {
    this.canvas = canvas;
    this.overlay = overlay;
    this.resize();
  }

  resize(): void {
    const c = this.canvas;
    if (!c || !this.renderer) return;
    const r = c.parentElement!.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.floor(r.width)), h = Math.max(1, Math.floor(r.height));
    if (w === this.width && h === this.height && dpr === this.dpr && this.renderer.surface) return;
    const first = !this.width;
    this.width = w;
    this.height = h;
    this.dpr = dpr;
    for (const el of [c, this.overlay!]) {
      el.width = Math.floor(w * dpr);
      el.height = Math.floor(h * dpr);
      el.style.width = `${w}px`;
      el.style.height = `${h}px`;
    }
    this.renderer.attach(c);
    if (first || this.pendingFit) {
      const p = this.pendingFit;
      this.pendingFit = null;
      if (p) this.zoomTo(p);
      else if (first) this.fitAll();
    }
    this.draw();
  }

  invalidate = (): void => {
    if (this.raf || !this.canvas) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.draw();
    });
  };

  draw(): void {
    const page = this.page;
    if (!this.canvas || !this.doc || !page || !this.renderer.surface) return;
    this.renderer.frame({ doc: this.doc.doc, page, viewport: this.viewport, dpr: this.dpr, resolve: this.doc.resolve });
    const ctx = this.overlay?.getContext('2d');
    if (ctx) drawOverlay(this, ctx);
  }

  setTheme(t: 'light' | 'dark'): void {
    this.theme = t;
    document.documentElement.dataset.theme = t;
    try {
      localStorage.setItem('zaliel-visualizador-tema', t);
    } catch {
      /* sem armazenamento */
    }
    this.invalidate();
    this.emit();
  }

  // ── Baixar o arquivo .zal (para abrir no Zaliel) ───────────────────────────

  downloadingZal = false;

  async downloadZal(): Promise<void> {
    const file = this.file;
    if (!file || this.downloadingZal) return;
    this.downloadingZal = true;
    this.emit();
    try {
      // o texto publicado, sem as mudanças que o layout fez na memória
      const res = await fetch(`${this.base}${file.arquivo}`, { cache: 'no-cache' });
      if (!res.ok) throw new Error('não foi possível ler o arquivo publicado');
      // imagens que já chegaram não são baixadas de novo
      const loaded = new Map<string, string>();
      const doc = this.doc?.doc;
      for (const assets of [doc?.assets, ...(doc?.libraries ?? []).map((l) => l.assets)]) {
        for (const a of Object.values(assets ?? {}) as { data?: string; src?: string }[]) if (a.src && a.data) loaded.set(a.src, a.data);
      }
      const { text, missing } = await rebuildZal(await res.text(), async (src) => {
        const hit = loaded.get(src);
        if (hit) return hit;
        const r = await fetch(`${this.base}${src}`);
        return r.ok ? toBase64(new Uint8Array(await r.arrayBuffer())) : null;
      });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'application/x-zaliel' }));
      a.download = `${file.nome.replace(/[\\/:*?"<>|]+/g, '-')}.zal`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      this.toast(missing ? 'info' : 'success', missing ? `Arquivo baixado, mas ${missing} imagem(ns) não chegaram.` : `“${file.nome}.zal” baixado. Abra no Zaliel.`);
    } catch (e) {
      this.toast('error', `Não foi possível baixar o arquivo: ${(e as Error).message}`);
    } finally {
      this.downloadingZal = false;
      this.emit();
    }
  }

  // ── Exportação (baixar a camada) ───────────────────────────────────────────

  download(id: string, format: 'png' | 'svg', scale = 2): void {
    const e = this.entry(id);
    if (!e || !this.doc) return;
    const name = (e.node.name || 'camada').replace(/[\\/:*?"<>|]+/g, '-');
    let blob: Blob | null = null;
    if (format === 'svg') blob = new Blob([exportSvg(this.doc.doc, e.node, this.doc.resolve)], { type: 'image/svg+xml' });
    else {
      const bytes = this.renderer.exportImage(this.doc.doc, e.node, this.doc.resolve, scale, 'png');
      if (bytes) blob = new Blob([bytes as BlobPart], { type: 'image/png' });
    }
    if (!blob) return this.toast('error', 'Não foi possível gerar a imagem.');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${name}${format === 'png' ? `@${scale}x` : ''}.${format}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
}
