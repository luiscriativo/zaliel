import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { publish, fontNeeds, slugify, viewerLink, readTarget } from '../src/main/publish';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

function doc(extra: Record<string, unknown> = {}) {
  return {
    format: 'zaliel',
    version: 1,
    id: 'd1',
    name: 'Loja Virtual',
    pages: [
      {
        id: 'p1',
        name: 'Telas',
        background: '#ffffff',
        children: [
          { id: 'f1', type: 'frame', name: 'Lista', x: 0, y: 0, width: 100, height: 100, fills: [{ type: 'image', asset: 'img1', scaleMode: 'fill' }], children: [
            { id: 't1', type: 'text', name: 'T', x: 0, y: 0, width: 10, height: 10, text: 'Oi', style: { family: 'Inter', weight: 400, size: 12 }, autoResize: 'width' },
          ] },
        ],
      },
      { id: 'p2', name: 'Rascunhos', background: '#ffffff', children: [{ id: 'f2', type: 'frame', name: 'Velha', x: 0, y: 0, width: 10, height: 10, fills: [{ type: 'image', asset: 'img2', scaleMode: 'fill' }], children: [] }] },
    ],
    variables: [],
    libraries: [],
    versions: [{ id: 'v', name: 'v1', createdAt: 1, data: 'x' }],
    assets: { img1: { mime: 'image/png', data: PNG.toString('base64') }, img2: { mime: 'image/png', data: Buffer.concat([PNG, Buffer.from([0])]).toString('base64') }, sobra: { mime: 'image/png', data: 'AAAA' } },
    ...extra,
  };
}

let tmp: string;
let viewer: string;
beforeEach(async () => {
  tmp = await mkdtemp(path.join(os.tmpdir(), 'zaliel-pub-'));
  viewer = path.join(tmp, 'viewer');
  await mkdir(path.join(viewer, 'app'), { recursive: true });
  await writeFile(path.join(viewer, 'index.html'), '<html></html>');
  await writeFile(path.join(viewer, 'app', 'a.js'), '1');
});
afterEach(() => rm(tmp, { recursive: true, force: true }));

describe('publicação no visualizador', () => {
  it('grava o visualizador, o documento sem imagens e as imagens à parte', async () => {
    const out = path.join(tmp, 'public', 'zaliel');
    const r = await publish({ folder: out, viewerDir: viewer, docText: JSON.stringify(doc()), title: 'Projeto', url: 'http://x/zaliel', fontDirs: [] });
    expect(r.id).toBe('loja-virtual');
    expect(r.screens).toBe(2);
    expect(existsSync(path.join(out, 'index.html'))).toBe(true);
    expect(existsSync(path.join(out, 'app', 'a.js'))).toBe(true);
    const saved = JSON.parse(await readFile(path.join(out, 'arquivos', 'loja-virtual.json'), 'utf8'));
    expect(saved.versions).toBeUndefined();
    expect(saved.assets.sobra).toBeUndefined();
    expect(saved.assets.img1.data).toBe('');
    expect(await readFile(path.join(out, saved.assets.img1.src))).toEqual(PNG);
    const m = JSON.parse(await readFile(path.join(out, 'zaliel.json'), 'utf8'));
    expect(m.titulo).toBe('Projeto');
    expect(m.endereco).toBe('http://x/zaliel/');
  });

  it('só as páginas escolhidas, e apaga as imagens que ninguém usa mais', async () => {
    const out = path.join(tmp, 'z');
    await publish({ folder: out, viewerDir: viewer, docText: JSON.stringify(doc()), id: 'a', fontDirs: [] });
    expect((await readdir(path.join(out, 'imagens'))).length).toBe(2);
    const r = await publish({ folder: out, viewerDir: viewer, docText: JSON.stringify(doc()), id: 'a', pages: ['p1'], fontDirs: [] });
    expect(r.pages).toBe(1);
    expect((await readdir(path.join(out, 'imagens'))).length).toBe(1);
  });

  it('funcionalidades vão só com as telas das páginas publicadas', async () => {
    const out = path.join(tmp, 'z');
    const features = [
      { id: 'fa', name: 'Lista de produtos', color: '#7f77dd', nodes: ['f1', 'f2', 'sumiu'] },
      { id: 'fb', name: 'Só rascunho', color: '#1d9e75', nodes: ['f2'] },
      { id: 'fc', name: 'Antiga', color: '#d85a30', nodes: ['f1'], status: 'archived', archivedAt: 3 },
    ];
    await publish({ folder: out, viewerDir: viewer, docText: JSON.stringify(doc({ features })), id: 'a', pages: ['p1'], fontDirs: [] });
    const saved = JSON.parse(await readFile(path.join(out, 'arquivos', 'a.json'), 'utf8'));
    // as arquivadas também vão (o visualizador as deixa num canto)
    expect(saved.features).toEqual([
      { id: 'fa', name: 'Lista de produtos', color: '#7f77dd', nodes: ['f1'] },
      { id: 'fc', name: 'Antiga', color: '#d85a30', nodes: ['f1'], status: 'archived', archivedAt: 3 },
    ]);
  });

  it('vários arquivos na mesma pasta; publicar de novo troca a entrada', async () => {
    const out = path.join(tmp, 'z');
    await publish({ folder: out, viewerDir: viewer, docText: JSON.stringify(doc()), id: 'um', fontDirs: [] });
    await publish({ folder: out, viewerDir: viewer, docText: JSON.stringify(doc()), id: 'dois', fontDirs: [] });
    await publish({ folder: out, viewerDir: viewer, docText: JSON.stringify(doc()), id: 'um', fontDirs: [] });
    const t = await readTarget(out);
    expect(t.manifest?.arquivos.map((f) => f.id)).toEqual(['um', 'dois']);
  });

  it('não publica numa pasta com outros arquivos', async () => {
    const out = path.join(tmp, 'src');
    await mkdir(out);
    await writeFile(path.join(out, 'App.tsx'), 'x');
    await expect(publish({ folder: out, viewerDir: viewer, docText: JSON.stringify(doc()), fontDirs: [] })).rejects.toThrow(/outros arquivos/);
  });

  it('fontes usadas (a Inter vai no visualizador) e as que faltam', async () => {
    const d = doc();
    (d.pages[0].children[0].children as unknown[]).push({ id: 't2', type: 'text', name: 'T', x: 0, y: 0, width: 1, height: 1, text: 'a', style: { family: 'Fonte Inexistente', weight: 600, size: 12 }, runs: [{ start: 0, end: 1, weight: 700 }], autoResize: 'width' });
    expect(fontNeeds(d).needs.map((n) => `${n.family} ${n.weight}`)).toEqual(['Inter 400', 'Fonte Inexistente 600', 'Fonte Inexistente 700']);
    const r = await publish({ folder: path.join(tmp, 'z'), viewerDir: viewer, docText: JSON.stringify(d), fontDirs: [] });
    expect(r.missingFonts).toEqual(['Fonte Inexistente']);
  });

  it('fonte que não está neste computador, mas já foi publicada, continua na pasta', async () => {
    const out = path.join(tmp, 'z');
    const d = doc();
    (d.pages[0].children[0].children as unknown[]).push({ id: 't2', type: 'text', name: 'T', x: 0, y: 0, width: 1, height: 1, text: 'a', style: { family: 'Consolas', weight: 700, size: 12 }, autoResize: 'width' });
    // primeira publicação, como se viesse de um computador que tem a Consolas
    await publish({ folder: out, viewerDir: viewer, docText: JSON.stringify(d), id: 'a', fontDirs: [] });
    await mkdir(path.join(out, 'fontes'), { recursive: true });
    await writeFile(path.join(out, 'fontes', 'consolas-700.ttf'), 'fonte');
    const m = JSON.parse(await readFile(path.join(out, 'zaliel.json'), 'utf8'));
    m.arquivos[0].fontes = [{ familia: 'Consolas', peso: 700, italico: false, arquivo: 'fontes/consolas-700.ttf' }];
    m.arquivos[0].fontesFaltando = [];
    await writeFile(path.join(out, 'zaliel.json'), JSON.stringify(m));

    // publicar de novo num computador sem a Consolas
    const r = await publish({ folder: out, viewerDir: viewer, docText: JSON.stringify(d), id: 'a', fontDirs: [] });
    expect(r.missingFonts).toEqual([]);
    expect(r.fonts).toEqual(['Consolas']);
    expect(await readFile(path.join(out, 'fontes', 'consolas-700.ttf'), 'utf8')).toBe('fonte');
    const again = JSON.parse(await readFile(path.join(out, 'zaliel.json'), 'utf8'));
    expect(again.arquivos[0].fontes).toEqual([{ familia: 'Consolas', peso: 700, italico: false, arquivo: 'fontes/consolas-700.ttf' }]);

    // o arquivo publicado sumiu da pasta: aí sim a fonte fica faltando
    await rm(path.join(out, 'fontes', 'consolas-700.ttf'));
    const r2 = await publish({ folder: out, viewerDir: viewer, docText: JSON.stringify(d), id: 'a', fontDirs: [] });
    expect(r2.missingFonts).toEqual(['Consolas']);
  });

  it('links e nomes', () => {
    expect(slugify('Loja Exemplo — Telas')).toBe('loja-exemplo-telas');
    expect(viewerLink('http://h/zaliel', 'loja', 'p1', 'f1', 'i/x')).toBe('http://h/zaliel/#arquivo=loja&pagina=p1&tela=f1&camada=i%2Fx');
  });
});
