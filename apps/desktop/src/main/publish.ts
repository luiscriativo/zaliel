// Publicação para o visualizador: grava numa pasta (ex.: `public/zaliel` de um projeto) o
// visualizador web, o documento sem as imagens dentro, as imagens em arquivos próprios e as
// fontes usadas. É só copiar a pasta para qualquer servidor de arquivos (nginx, o `public` de
// um app React…) e os devs abrem no navegador, sem instalar nada e sem poder editar.
//
// Usa só o Node (sem Electron): o app chama daqui e o script `npm run publicar` também.
// Mantenha sem imports relativos — o script roda este arquivo direto com o Node.
import { promises as fs, existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';

export const MANIFEST = 'zaliel.json';
export const VIEWER_FORMAT = 'zaliel-visualizador';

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
  /** Famílias que não estavam no computador de quem publicou (o visualizador usa a Inter no lugar). */
  fontesFaltando: string[];
}

export interface Manifest {
  formato: typeof VIEWER_FORMAT;
  versao: 1;
  titulo: string;
  /** Endereço onde a pasta fica publicada (para montar links). Opcional. */
  endereco?: string;
  atualizado: string;
  arquivos: ManifestFile[];
}

export interface PublishOptions {
  /** Pasta de destino (criada se não existir). */
  folder: string;
  /** Build do visualizador (pasta com `index.html` e `app/`). */
  viewerDir: string;
  /** Conteúdo do arquivo .zal. */
  docText: string;
  /** Id do arquivo nos links (padrão: o nome, sem acentos nem espaços). */
  id?: string;
  /** Nome mostrado no visualizador (padrão: o nome do documento). */
  name?: string;
  /** Título do projeto (cabeçalho do visualizador). */
  title?: string;
  /** Endereço publicado (ex.: http://10.0.2.125:9001/zaliel/). */
  url?: string;
  /** Páginas publicadas (ids). Vazio ou null = todas. */
  pages?: string[] | null;
  /** Pastas de fontes (padrão: as do sistema). */
  fontDirs?: string[];
}

export interface PublishResult {
  folder: string;
  id: string;
  name: string;
  pages: number;
  screens: number;
  images: number;
  fonts: string[];
  missingFonts: string[];
  /** Tamanho do documento publicado (sem as imagens). */
  bytes: number;
  url: string | null;
}

// ── Utilidades ───────────────────────────────────────────────────────────────

export function slugify(s: string): string {
  const out = s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return out || 'arquivo';
}

const EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'image/avif': 'avif',
  'image/bmp': 'bmp',
};

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);

/** Percorre qualquer valor JSON (objetos e listas). */
function visit(v: unknown, fn: (o: Json) => void): void {
  if (Array.isArray(v)) for (const x of v) visit(x, fn);
  else if (isObj(v)) {
    fn(v);
    for (const k in v) visit(v[k], fn);
  }
}

/** Telas: frames, componentes e conjuntos do topo da página (o mesmo critério do protótipo). */
function screenCount(page: Json): number {
  const kids = Array.isArray(page.children) ? (page.children as Json[]) : [];
  return kids.filter((n) => n.visible !== false && ['frame', 'component', 'component-set', 'instance'].includes(String(n.type))).length;
}

// ── Fontes do sistema ────────────────────────────────────────────────────────

interface FontFileInfo {
  file: string;
  families: string[];
  weight: number;
  italic: boolean;
}

function systemFontDirs(): string[] {
  const home = os.homedir();
  if (process.platform === 'win32') {
    const win = process.env.WINDIR ?? 'C:\\Windows';
    const local = process.env.LOCALAPPDATA ?? path.join(home, 'AppData', 'Local');
    return [path.join(win, 'Fonts'), path.join(local, 'Microsoft', 'Windows', 'Fonts')];
  }
  if (process.platform === 'darwin') return ['/System/Library/Fonts', '/System/Library/Fonts/Supplemental', '/Library/Fonts', path.join(home, 'Library', 'Fonts')];
  return ['/usr/share/fonts', '/usr/local/share/fonts', path.join(home, '.local', 'share', 'fonts'), path.join(home, '.fonts')];
}

async function listFontFiles(dir: string, depth = 0, out: string[] = []): Promise<string[]> {
  let entries: import('node:fs').Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory() && depth < 4) await listFontFiles(p, depth + 1, out);
    else if (/\.(ttf|otf|ttc)$/i.test(e.name)) out.push(p);
  }
  return out;
}

async function readAt(fh: import('node:fs/promises').FileHandle, offset: number, length: number): Promise<Buffer> {
  const buf = Buffer.alloc(length);
  const { bytesRead } = await fh.read(buf, 0, length, offset);
  return buf.subarray(0, bytesRead);
}

function decodeName(buf: Buffer, platform: number): string {
  if (platform === 3 || platform === 0) {
    let s = '';
    for (let i = 0; i + 1 < buf.length; i += 2) s += String.fromCharCode(buf.readUInt16BE(i));
    return s;
  }
  return buf.toString('latin1');
}

/** Lê só o cabeçalho, a tabela `name` e a `OS/2` (rápido mesmo com centenas de fontes). */
export async function readFontInfo(file: string): Promise<FontFileInfo | null> {
  let fh: import('node:fs/promises').FileHandle | null = null;
  try {
    fh = await fs.open(file, 'r');
    let base = 0;
    const head = await readAt(fh, 0, 12);
    if (head.length < 12) return null;
    // coleção (.ttc): usa a primeira fonte, que é a que o desenho carrega
    if (head.toString('latin1', 0, 4) === 'ttcf') base = (await readAt(fh, 12, 4)).readUInt32BE(0);
    const sfnt = base ? await readAt(fh, base, 12) : head;
    const numTables = sfnt.readUInt16BE(4);
    const dir = await readAt(fh, base + 12, numTables * 16);
    const tables = new Map<string, { offset: number; length: number }>();
    for (let i = 0; i < numTables; i++) {
      const r = dir.subarray(i * 16, i * 16 + 16);
      if (r.length < 16) break;
      tables.set(r.toString('latin1', 0, 4), { offset: r.readUInt32BE(8), length: r.readUInt32BE(12) });
    }
    const nameT = tables.get('name');
    if (!nameT) return null;
    const name = await readAt(fh, nameT.offset, Math.min(nameT.length, 256 * 1024));
    const count = name.readUInt16BE(2);
    const strOff = name.readUInt16BE(4);
    const found: Record<number, { score: number; value: string }> = {};
    for (let i = 0; i < count; i++) {
      const r = 6 + i * 12;
      if (r + 12 > name.length) break;
      const platform = name.readUInt16BE(r);
      const lang = name.readUInt16BE(r + 4);
      const id = name.readUInt16BE(r + 6);
      if (id !== 1 && id !== 2 && id !== 16 && id !== 17) continue;
      const len = name.readUInt16BE(r + 8);
      const off = name.readUInt16BE(r + 10);
      const bytes = name.subarray(strOff + off, strOff + off + len);
      // inglês do Windows primeiro (é o nome que o Chromium mostra)
      const score = platform === 3 && lang === 0x409 ? 3 : platform === 3 ? 2 : platform === 0 ? 1 : 0;
      if (!found[id] || found[id].score < score) found[id] = { score, value: decodeName(bytes, platform).trim() };
    }
    const families = [found[16]?.value, found[1]?.value].filter((f): f is string => !!f);
    if (!families.length) return null;
    const style = `${found[17]?.value ?? ''} ${found[2]?.value ?? ''}`;
    let weight = 400;
    let italic = /italic|oblique/i.test(style);
    const os2 = tables.get('OS/2');
    if (os2 && os2.length >= 64) {
      const t = await readAt(fh, os2.offset, 64);
      const w = t.readUInt16BE(4);
      if (w >= 1 && w <= 1000) weight = w;
      const sel = t.readUInt16BE(62);
      italic = italic || !!(sel & 1) || !!(sel & 0x200);
    }
    return { file, families: [...new Set(families)], weight, italic };
  } catch {
    return null;
  } finally {
    await fh?.close();
  }
}

const scans = new Map<string, Promise<FontFileInfo[]>>();

/** Fontes instaladas (lidas uma vez por processo). */
export function scanFonts(dirs = systemFontDirs()): Promise<FontFileInfo[]> {
  const key = dirs.join('|');
  let p = scans.get(key);
  if (!p) {
    p = (async () => {
      const files: string[] = [];
      for (const d of dirs) await listFontFiles(d, 0, files);
      const out: FontFileInfo[] = [];
      // em lotes, para não abrir arquivos demais de uma vez
      for (let i = 0; i < files.length; i += 32) {
        const infos = await Promise.all(files.slice(i, i + 32).map(readFontInfo));
        for (const f of infos) if (f) out.push(f);
      }
      return out;
    })();
    scans.set(key, p);
  }
  return p;
}

interface FontNeed {
  family: string;
  weight: number;
  italic: boolean;
}

const EMOJI = /\p{Extended_Pictographic}/u;
const EMOJI_FAMILIES = ['Segoe UI Emoji', 'Apple Color Emoji', 'Noto Color Emoji'];
/** Fontes que já vão dentro do visualizador. */
const BUNDLED = new Set(['inter']);

/** Famílias, pesos e itálicos usados nos textos (inclusive trechos, estilos e componentes). */
export function fontNeeds(doc: unknown): { needs: FontNeed[]; emoji: boolean } {
  const out = new Map<string, FontNeed>();
  let emoji = false;
  const add = (family: unknown, weight: unknown, italic: unknown) => {
    if (typeof family !== 'string' || !family) return;
    const w = typeof weight === 'number' ? weight : 400;
    const it = italic === true;
    out.set(`${family}|${w}|${it}`, { family, weight: w, italic: it });
  };
  visit(doc, (o) => {
    if (o.type === 'text' && isObj(o.style)) {
      const s = o.style;
      add(s.family, s.weight, s.italic);
      if (typeof o.text === 'string' && EMOJI.test(o.text)) emoji = true;
      for (const r of Array.isArray(o.runs) ? (o.runs as Json[]) : []) add(r.family ?? s.family, r.weight ?? s.weight, r.italic ?? s.italic);
      return;
    }
    // estilos de texto, trechos de overrides e qualquer outro estilo de texto solto
    if (typeof o.family === 'string') add(o.family, o.weight, o.italic);
    if (typeof o.text === 'string' && EMOJI.test(o.text)) emoji = true;
  });
  return { needs: [...out.values()], emoji };
}

function pickFont(list: FontFileInfo[], need: FontNeed): FontFileInfo | undefined {
  const fam = need.family.toLowerCase();
  let best: FontFileInfo | undefined;
  let bestScore = Infinity;
  for (const f of list) {
    const i = f.families.findIndex((x) => x.toLowerCase() === fam);
    if (i < 0) continue;
    // nome tipográfico (Segoe UI) vale mais que o nome legado (Segoe UI Semibold)
    const score = Math.abs(f.weight - need.weight) + (f.italic === need.italic ? 0 : 1000) + i * 5;
    if (score < bestScore) {
      bestScore = score;
      best = f;
    }
  }
  return best;
}

/** A fonte já publicada mais parecida com a que o texto pede (mesma família; peso e itálico mais perto). */
function pickPublished(list: ManifestFont[], need: FontNeed): ManifestFont | undefined {
  const fam = need.family.toLowerCase();
  let best: ManifestFont | undefined;
  let bestScore = Infinity;
  for (const f of list) {
    if (f.familia.toLowerCase() !== fam) continue;
    const score = Math.abs(f.peso - need.weight) + (f.italico === need.italic ? 0 : 1000);
    if (score < bestScore) {
      bestScore = score;
      best = f;
    }
  }
  return best;
}

// ── Publicação ───────────────────────────────────────────────────────────────

async function readManifest(folder: string): Promise<Manifest | null> {
  try {
    const m = JSON.parse(await fs.readFile(path.join(folder, MANIFEST), 'utf8')) as Manifest;
    return m && m.formato === VIEWER_FORMAT && Array.isArray(m.arquivos) ? m : null;
  } catch {
    return null;
  }
}

/** O que já está publicado numa pasta (para o diálogo mostrar). */
export async function readTarget(folder: string): Promise<{ exists: boolean; usable: boolean; manifest: Manifest | null }> {
  if (!existsSync(folder)) return { exists: false, usable: true, manifest: null };
  const manifest = await readManifest(folder);
  if (manifest) return { exists: true, usable: true, manifest };
  const entries = await fs.readdir(folder).catch(() => [] as string[]);
  return { exists: true, usable: entries.filter((e) => !e.startsWith('.')).length === 0, manifest: null };
}

async function writeIfChanged(file: string, data: string | Buffer): Promise<void> {
  try {
    const old = await fs.readFile(file);
    if (old.equals(typeof data === 'string' ? Buffer.from(data) : data)) return;
  } catch {
    /* ainda não existe */
  }
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, data);
}

const README = `# Telas do Zaliel

Esta pasta é gerada pelo Zaliel (Arquivo → Publicar para o visualizador…).
Não edite os arquivos à mão: publique de novo pelo Zaliel e faça o commit.

- \`index.html\` e \`app/\` — o visualizador (só leitura: navegar, inspecionar e copiar links).
- \`zaliel.json\` — a lista dos arquivos publicados.
- \`arquivos/\` — os documentos, sem as imagens.
- \`imagens/\` — as imagens dos documentos (o nome é o conteúdo, então não repetem).
- \`fontes/\` — as fontes usadas nos textos.

Para tirar um arquivo do visualizador, apague a entrada dele em \`zaliel.json\` e publique
qualquer arquivo de novo (o Zaliel apaga as imagens e fontes que ninguém usa mais).
`;

export async function publish(o: PublishOptions): Promise<PublishResult> {
  const folder = path.resolve(o.folder);
  const target = await readTarget(folder);
  if (!target.usable) throw new Error('A pasta escolhida já tem outros arquivos. Escolha uma pasta vazia (ex.: public/zaliel) ou uma pasta onde o visualizador já foi publicado.');
  if (!existsSync(path.join(o.viewerDir, 'index.html'))) throw new Error(`O visualizador não foi encontrado em ${o.viewerDir}.`);

  const doc = JSON.parse(o.docText) as Json;
  if (doc.format !== 'zaliel' || !Array.isArray(doc.pages)) throw new Error('O arquivo não é um documento do Zaliel.');
  const name = (o.name ?? String(doc.name ?? '')).trim() || 'Sem título';
  const id = slugify(o.id || name);

  // só o que os devs precisam ver: sem histórico de versões nem comentários
  let pages = doc.pages as Json[];
  if (o.pages?.length) {
    const keep = new Set(o.pages);
    pages = pages.filter((p) => keep.has(String(p.id)));
    if (!pages.length) throw new Error('Nenhuma página escolhida para publicar.');
  }
  doc.pages = pages;
  delete doc.versions;
  delete doc.comments;
  // funcionalidades: só com as telas das páginas publicadas (as que ficarem vazias não vão)
  if (Array.isArray(doc.features)) {
    const tops = new Set(pages.flatMap((p) => (Array.isArray(p.children) ? (p.children as Json[]).map((n) => String(n.id)) : [])));
    const kept = (doc.features as Json[])
      .map((f) => ({ ...f, nodes: Array.isArray(f.nodes) ? (f.nodes as unknown[]).map(String).filter((id) => tops.has(id)) : [] }))
      .filter((f) => f.nodes.length);
    if (kept.length) doc.features = kept;
    else delete doc.features;
  }
  if (isObj(doc.settings)) {
    delete doc.settings.currentPage;
    delete (doc.settings as Json).guides;
  }

  // imagens: cada uma num arquivo com o nome do próprio conteúdo (as iguais não repetem)
  const used = new Set<string>();
  visit({ pages: doc.pages, libraries: doc.libraries, styles: doc.styles }, (x) => {
    if (x.type === 'image' && typeof x.asset === 'string') used.add(x.asset);
  });
  let images = 0;
  const moveAssets = async (assets: unknown): Promise<Json> => {
    const out: Json = {};
    if (!isObj(assets)) return out;
    for (const [key, a] of Object.entries(assets)) {
      if (!used.has(key) || !isObj(a) || typeof a.data !== 'string') continue;
      const bytes = Buffer.from(a.data, 'base64');
      const ext = EXT[String(a.mime).toLowerCase()] ?? 'bin';
      const rel = `imagens/${createHash('sha1').update(bytes).digest('hex').slice(0, 20)}.${ext}`;
      const file = path.join(folder, rel);
      if (!existsSync(file)) {
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.writeFile(file, bytes);
      }
      const { data: _d, ...rest } = a;
      out[key] = { ...rest, data: '', src: rel };
      images++;
    }
    return out;
  };
  doc.assets = await moveAssets(doc.assets);
  for (const lib of Array.isArray(doc.libraries) ? (doc.libraries as Json[]) : []) if (lib.assets) lib.assets = await moveAssets(lib.assets);

  // fontes usadas
  const { needs, emoji } = fontNeeds(doc);
  const installed = needs.some((n) => !BUNDLED.has(n.family.toLowerCase())) || emoji ? await scanFonts(o.fontDirs) : [];
  const fonts: ManifestFont[] = [];
  const missing = new Set<string>();
  const copied = new Map<string, string>();
  const wanted = [...needs];
  if (emoji) {
    const e = EMOJI_FAMILIES.find((f) => installed.some((x) => x.families.includes(f)));
    if (e) wanted.push({ family: e, weight: 400, italic: false });
  }
  // fontes que já estão na pasta (de publicações anteriores, de qualquer computador)
  const published = (target.manifest?.arquivos ?? []).flatMap((a) => a.fontes).filter((x) => existsSync(path.join(folder, x.arquivo)));
  const add = (font: ManifestFont) => {
    if (!fonts.some((x) => x.arquivo === font.arquivo && x.familia === font.familia)) fonts.push(font);
  };
  for (const need of wanted) {
    if (BUNDLED.has(need.family.toLowerCase())) continue;
    const f = pickFont(installed, need);
    const fam = need.family.toLowerCase();
    if (!f) {
      // a fonte não está neste computador, mas já foi publicada (de outro computador): fica a que
      // já está na pasta, em vez de sumir do visualizador
      const old = pickPublished(published, need);
      if (old) add({ ...old, familia: need.family });
      else missing.add(need.family);
      continue;
    }
    // o mesmo peso já publicado: fica o arquivo que está lá. Assim o visualizador desenha igual
    // não importa em que computador foi publicado (a Arial do Mac não é a do Windows).
    const same = published.find((x) => x.familia.toLowerCase() === fam && x.peso === f.weight && x.italico === f.italic);
    if (same) {
      add({ ...same, familia: need.family });
      continue;
    }
    let rel = copied.get(f.file);
    if (!rel) {
      const ext = path.extname(f.file).toLowerCase();
      rel = `fontes/${slugify(need.family)}-${f.weight}${f.italic ? '-italico' : ''}${ext}`;
      // dois arquivos diferentes com o mesmo peso: o segundo ganha o nome do arquivo
      if ([...copied.values()].includes(rel)) rel = `fontes/${slugify(path.basename(f.file, ext))}${ext}`;
      await writeIfChanged(path.join(folder, rel), await fs.readFile(f.file));
      copied.set(f.file, rel);
    }
    add({ familia: need.family, peso: f.weight, italico: f.italic, arquivo: rel });
  }

  // documento
  const json = JSON.stringify(doc);
  const rel = `arquivos/${id}.json`;
  await writeIfChanged(path.join(folder, rel), json);

  // visualizador (sempre o da versão de quem publica)
  await fs.mkdir(folder, { recursive: true });
  await fs.rm(path.join(folder, 'app'), { recursive: true, force: true });
  await fs.cp(path.join(o.viewerDir, 'app'), path.join(folder, 'app'), { recursive: true });
  await fs.copyFile(path.join(o.viewerDir, 'index.html'), path.join(folder, 'index.html'));
  await writeIfChanged(path.join(folder, 'LEIA-ME.md'), README);

  // lista de arquivos
  const now = new Date().toISOString();
  const manifest: Manifest = target.manifest ?? { formato: VIEWER_FORMAT, versao: 1, titulo: '', atualizado: now, arquivos: [] };
  const entry: ManifestFile = {
    id,
    nome: name,
    arquivo: rel,
    atualizado: now,
    paginas: pages.map((p) => ({ id: String(p.id), nome: String(p.name ?? ''), telas: screenCount(p) })),
    fontes: fonts,
    fontesFaltando: [...missing],
  };
  const at = manifest.arquivos.findIndex((f) => f.id === id);
  if (at >= 0) manifest.arquivos[at] = entry;
  else manifest.arquivos.push(entry);
  if (o.title?.trim()) manifest.titulo = o.title.trim();
  if (!manifest.titulo) manifest.titulo = name;
  if (o.url !== undefined) {
    const u = o.url.trim();
    if (u) manifest.endereco = u.endsWith('/') ? u : `${u}/`;
    else delete manifest.endereco;
  }
  manifest.atualizado = now;
  await fs.writeFile(path.join(folder, MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);

  await cleanup(folder, manifest);

  return {
    folder,
    id,
    name,
    pages: entry.paginas.length,
    screens: entry.paginas.reduce((s, p) => s + p.telas, 0),
    images,
    fonts: [...new Set(fonts.map((f) => f.familia))],
    missingFonts: entry.fontesFaltando,
    bytes: Buffer.byteLength(json),
    url: manifest.endereco ?? null,
  };
}

/** Apaga imagens e fontes que nenhum arquivo publicado usa mais. */
async function cleanup(folder: string, manifest: Manifest): Promise<void> {
  const images = new Set<string>();
  for (const f of manifest.arquivos) {
    const text = await fs.readFile(path.join(folder, f.arquivo), 'utf8').catch(() => '');
    for (const m of text.matchAll(/"src":"(imagens\/[^"]+)"/g)) images.add(m[1]);
  }
  const fonts = new Set(manifest.arquivos.flatMap((f) => f.fontes.map((x) => x.arquivo)));
  const sweep = async (dir: string, keep: Set<string>) => {
    const list = await fs.readdir(path.join(folder, dir)).catch(() => [] as string[]);
    for (const name of list) if (!keep.has(`${dir}/${name}`)) await fs.rm(path.join(folder, dir, name), { force: true });
  };
  await sweep('imagens', images);
  await sweep('fontes', fonts);
}

/** Link de uma tela (ou de uma camada dentro dela) no visualizador. */
export function viewerLink(base: string, file: string, page: string, screen?: string, layer?: string): string {
  const q = new URLSearchParams({ arquivo: file, pagina: page });
  if (screen) q.set('tela', screen);
  if (layer && layer !== screen) q.set('camada', layer);
  return `${base.endsWith('/') ? base : `${base}/`}#${q.toString()}`;
}
