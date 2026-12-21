import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { canReplace, download, pickDmg, SWAP_SCRIPT } from '../src/main/updater-mac';

let dir: string;
beforeEach(async () => { dir = await mkdtemp(path.join(os.tmpdir(), 'zaliel-teste-')); });
afterEach(() => rm(dir, { recursive: true, force: true }));

describe('atualização no macOS', () => {
  it('escolhe o .dmg da arquitetura e recusa endereços estranhos', () => {
    const files = [{ url: 'Zaliel-1.0.0-mac-x64.dmg', sha512: 'a' }, { url: 'Zaliel-1.0.0-mac-arm64.dmg', sha512: 'b' }];
    expect(pickDmg(files, 'arm64')?.sha512).toBe('b');
    expect(pickDmg(files, 'x64')?.sha512).toBe('a');
    expect(pickDmg([{ url: 'https://outro.site/Zaliel-mac-arm64.dmg', sha512: 'b' }], 'arm64')).toBeUndefined();
    expect(pickDmg([{ url: '../Zaliel-mac-arm64.dmg', sha512: 'b' }], 'arm64')).toBeUndefined();
    expect(pickDmg([{ url: 'Zaliel-mac-arm64.dmg' }], 'arm64')).toBeUndefined();
  });

  it('não troca o app rodando do .dmg', () => {
    expect(canReplace('/Volumes/Zaliel/Zaliel.app')).toBe(false);
    expect(canReplace('/private/var/folders/x/AppTranslocation/y/d/Zaliel.app')).toBe(false);
  });

  it('confere a soma do download', async () => {
    const sha512 = createHash('sha512').update('conteudo').digest('base64');
    const dest = path.join(dir, 'a.dmg');
    await download(new Response('conteudo'), { url: 'a.dmg', sha512, size: 8 }, dest, () => {});
    expect(await readFile(dest, 'utf8')).toBe('conteudo');
    await expect(download(new Response('trocado!'), { url: 'a.dmg', sha512, size: 8 }, dest, () => {})).rejects.toThrow('checksum');
    await expect(download(new Response('x', { status: 404 }), { url: 'a.dmg', sha512 }, dest, () => {})).rejects.toThrow('404');
  });

  it.skipIf(process.platform === 'win32')('troca as pastas e, se falhar, devolve a atual', async () => {
    const app = path.join(dir, "Meu 'Zaliel' $x.app"), novo = path.join(dir, '.novo.app'), aviso = path.join(dir, 'aviso');
    const put = async (p: string, v: string) => { await mkdir(p); await writeFile(path.join(p, 'v'), v); };
    const swap = () => spawnSync('/bin/sh', ['-c', SWAP_SCRIPT, 'z', '99999999', app, novo, aviso, 'true']);
    await put(app, 'velha');
    await put(novo, 'nova');
    swap();
    expect(await readFile(path.join(app, 'v'), 'utf8')).toBe('nova');
    expect(existsSync(aviso)).toBe(false);
    expect(existsSync(path.join(dir, '.Zaliel-anterior.app'))).toBe(false);
    swap(); // sem app novo para pôr no lugar
    expect(await readFile(path.join(app, 'v'), 'utf8')).toBe('nova');
    expect(existsSync(aviso)).toBe(true);
  });
});
