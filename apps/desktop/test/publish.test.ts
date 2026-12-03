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

  it('links e nomes', () => {
    expect(slugify('Loja Exemplo — Telas')).toBe('loja-exemplo-telas');
    expect(viewerLink('http://h/zaliel', 'loja', 'p1', 'f1', 'i/x')).toBe('http://h/zaliel/#arquivo=loja&pagina=p1&tela=f1&camada=i%2Fx');
  });
});
