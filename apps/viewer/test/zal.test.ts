import { describe, it, expect } from 'vitest';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parse } from '@zaliel/core';
import { publish } from '../../desktop/src/main/publish';
import { rebuildZal } from '../src/zal';

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

describe('baixar o .zal publicado', () => {
  it('as imagens voltam para dentro e o arquivo abre no Zaliel', async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'zaliel-zal-'));
    try {
      const viewer = path.join(tmp, 'v');
      await mkdir(path.join(viewer, 'app'), { recursive: true });
      await writeFile(path.join(viewer, 'index.html'), '');
      const original = {
        format: 'zaliel', version: 1, id: 'd', name: 'Doc', variables: [], libraries: [],
        pages: [{ id: 'p', name: 'P', background: '#ffffff', children: [{ id: 'f', type: 'frame', name: 'F', x: 0, y: 0, width: 10, height: 10, fills: [{ type: 'image', asset: 'img', scaleMode: 'fill' }], children: [] }] }],
        assets: { img: { mime: 'image/png', data: PNG, width: 1, height: 1 } },
      };
      const out = path.join(tmp, 'z');
      await publish({ folder: out, viewerDir: viewer, docText: JSON.stringify(original), id: 'doc', fontDirs: [] });
      const json = await readFile(path.join(out, 'arquivos', 'doc.json'), 'utf8');
      expect(json).not.toContain(PNG);
      const { text, missing } = await rebuildZal(json, async (src) => (await readFile(path.join(out, src))).toString('base64'));
      expect(missing).toBe(0);
      const doc = parse(text);
      expect(doc.assets.img).toEqual({ mime: 'image/png', data: PNG, width: 1, height: 1 });
      expect(doc.pages[0].children[0].id).toBe('f');
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it('imagem que não chega fica de fora, sem quebrar o arquivo', async () => {
    const json = JSON.stringify({ format: 'zaliel', version: 1, id: 'd', name: 'D', variables: [], libraries: [], pages: [{ id: 'p', name: 'P', background: '#ffffff', children: [] }], assets: { a: { mime: 'image/png', data: '', src: 'imagens/x.png' } } });
    const { text, missing } = await rebuildZal(json, async () => null);
    expect(missing).toBe(1);
    expect(parse(text).assets).toEqual({});
  });
});
