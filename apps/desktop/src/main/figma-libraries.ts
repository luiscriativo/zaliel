// Bibliotecas do Figma em disco: cada biblioteca usada por um .fig importado vira (ou completa)
// um arquivo .zal numa pasta própria. O documento importado fica ligado a esses arquivos.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { buildLibrary, libraryRefs, linkFigmaLibrary, mergeFigmaLibrary, newDocument, parse, serialize, type ImportedLibrary, type ImportResult, type LinkedLibrary, type ProgressFn, type ZalDocument } from '@zaliel/core';

/** Lê o id de cada .zal da pasta (o id fica no começo do arquivo). */
async function libraryFiles(folder: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  let names: string[] = [];
  try {
    names = await fs.readdir(folder);
  } catch {
    return out;
  }
  for (const name of names) {
    if (!/\.zal$/i.test(name)) continue;
    const file = path.join(folder, name);
    try {
      const fh = await fs.open(file, 'r');
      const buf = Buffer.alloc(4096);
      const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
      await fh.close();
      const id = /"id"\s*:\s*"([^"]+)"/.exec(buf.subarray(0, bytesRead).toString('utf8'))?.[1];
      if (id && !out.has(id)) out.set(id, file);
    } catch {
      /* arquivo ilegível: fica de fora */
    }
  }
  return out;
}

const safeName = (s: string) => s.replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Biblioteca';

async function freePath(folder: string, base: string): Promise<string> {
  for (let i = 1; ; i++) {
    const p = path.join(folder, `${base}${i > 1 ? ` (${i})` : ''}.zal`);
    try {
      await fs.access(p);
    } catch {
      return p;
    }
  }
}

async function writeAtomic(file: string, data: string): Promise<void> {
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, data);
  try {
    await fs.rename(tmp, file);
  } catch {
    await fs.writeFile(file, data);
    await fs.rm(tmp, { force: true });
  }
}

/** Passa os componentes pela mesma leitura dos arquivos .zal (ordem dos campos igual à do disco, para os hashes baterem). */
function canonical(lib: LinkedLibrary): LinkedLibrary {
  const stub = newDocument(lib.name, [{ id: 'p', name: 'p', background: '#ffffff', children: lib.components }]);
  return { ...lib, components: parse(serialize(stub)).pages[0].children as LinkedLibrary['components'] };
}

/**
 * Cria ou completa os arquivos das bibliotecas do Figma usadas pelo documento importado e liga o
 * documento a eles. Muda `result` no lugar (bibliotecas do documento e relatório).
 */
export async function saveFigmaLibraries(result: ImportResult, folder: string, progress?: ProgressFn): Promise<void> {
  const infos = result.figmaLibraries ?? [];
  if (!infos.length) return;
  progress?.({ stage: 'libraries', detail: infos.map((i) => i.name).join(', '), done: 0, total: infos.length });
  await fs.mkdir(folder, { recursive: true });
  const files = await libraryFiles(folder);
  const merged = new Map<string, { doc: ZalDocument; incoming: LinkedLibrary; path: string; report: ImportedLibrary }>();
  for (const info of infos) {
    const found = result.doc.libraries.find((l) => l.id === info.id);
    if (!found) continue;
    const incoming = canonical(found);
    let existing: ZalDocument | null = null;
    let file = files.get(info.id);
    if (file) {
      try {
        existing = parse(await fs.readFile(file, 'utf8'));
      } catch {
        file = undefined; // arquivo estragado: não mexe nele, cria outro
      }
    }
    const m = mergeFigmaLibrary(existing, incoming, info, 'newer');
    const target = file ?? (await freePath(folder, safeName(m.doc.name)));
    merged.set(info.id, { doc: m.doc, incoming, path: target, report: { name: m.doc.name, path: target, added: m.added, updated: m.updated, total: m.total, created: !existing } });
  }
  // uma biblioteca que usa componentes de outra fica ligada a ela (o arquivo abre completo sozinho)
  for (const { doc } of merged.values()) {
    const refs = libraryRefs(doc).filter((id) => merged.has(id));
    const keep = doc.libraries.filter((l) => !refs.includes(l.id));
    doc.libraries = [...keep, ...refs.map((id) => buildLibrary(merged.get(id)!.doc, merged.get(id)!.path))];
  }
  for (const m of merged.values()) {
    const text = serialize(m.doc);
    // sem nada novo, o arquivo fica como está (nem a data muda)
    const old = await fs.readFile(m.path, 'utf8').catch(() => null);
    if (old !== text) await writeAtomic(m.path, text);
    m.doc = parse(text); // como vai ser lido depois
  }
  result.doc.libraries = result.doc.libraries.map((lib) => {
    const m = merged.get(lib.id);
    const info = infos.find((i) => i.id === lib.id);
    return m && info ? linkFigmaLibrary(m.doc, m.incoming, info, m.path) : lib;
  });
  result.report.libraries = [...merged.values()].map((m) => m.report);
}
