// Atualização no macOS sem certificado da Apple: o instalador nativo (Squirrel.Mac) só aceita apps
// assinados com Team ID, então o próprio Zaliel baixa o .dmg da release, confere a soma SHA-512
// publicada, separa o app novo ao lado do atual e, ao sair, troca um pelo outro e reabre.
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { accessSync, constants, existsSync } from 'node:fs';
import { mkdtemp, open, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

export interface UpdateFile {
  url: string;
  sha512?: string;
  size?: number;
}

/** O .dmg desta arquitetura. Só nomes simples: o endereço é sempre o da release. */
export function pickDmg(files: UpdateFile[], arch: string): UpdateFile | undefined {
  return files.find((f) => /^[\w.-]+\.dmg$/.test(f.url) && f.url.endsWith(`-${arch}.dmg`) && !!f.sha512);
}

/** Pasta .app em que o Zaliel está rodando. */
export const currentBundle = () => path.resolve(process.execPath, '..', '..', '..');

const stagedPath = (bundle: string) => path.join(path.dirname(bundle), '.Zaliel-novo.app');

/** Dá para trocar o app no lugar? Não quando roda direto do .dmg ou numa pasta sem permissão. */
export function canReplace(bundle: string): boolean {
  if (!bundle.endsWith('.app') || bundle.startsWith('/Volumes/') || bundle.includes('/AppTranslocation/')) return false;
  try {
    accessSync(path.dirname(bundle), constants.W_OK);
    accessSync(bundle, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

/** Sobra de uma atualização baixada e não instalada. */
export const cleanStaged = (bundle: string) => rm(stagedPath(bundle), { recursive: true, force: true }).catch(() => undefined);

export interface Progress {
  percent: number;
  transferred: number;
  total: number;
  bytesPerSecond: number;
}

/** Baixa para `dest` conferindo tamanho e SHA-512 (base64, como no latest-mac.yml). */
export async function download(res: Response, file: UpdateFile, dest: string, onProgress: (p: Progress) => void): Promise<void> {
  if (!res.ok || !res.body) throw new Error(`o servidor respondeu ${res.status}`);
  const total = file.size ?? Number(res.headers.get('content-length') ?? 0);
  const hash = createHash('sha512');
  const out = await open(dest, 'w');
  const started = Date.now();
  let transferred = 0;
  let last = 0;
  try {
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      hash.update(value);
      await out.writeFile(value);
      transferred += value.length;
      const now = Date.now();
      if (now - last < 150) continue;
      last = now;
      onProgress({ percent: total ? Math.min(100, (transferred / total) * 100) : 0, transferred, total, bytesPerSecond: transferred / Math.max(0.001, (now - started) / 1000) });
    }
  } finally {
    await out.close();
  }
  if ((file.size && transferred !== file.size) || hash.digest('base64') !== file.sha512) throw new Error('sha512 checksum mismatch');
}

/** Tira o app novo do .dmg, confere que é o Zaliel da versão esperada e deixa ao lado do atual. */
export async function stage(dmg: string, bundle: string, version: string): Promise<string> {
  const staged = stagedPath(bundle);
  await cleanStaged(bundle);
  const mount = await mkdtemp(path.join(os.tmpdir(), 'zaliel-dmg-'));
  await run('/usr/bin/hdiutil', ['attach', dmg, '-nobrowse', '-readonly', '-noautoopen', '-quiet', '-mountpoint', mount]);
  try {
    await run('/usr/bin/ditto', [path.join(mount, 'Zaliel.app'), staged]);
  } finally {
    await run('/usr/bin/hdiutil', ['detach', mount, '-force', '-quiet']).catch(() => undefined);
    await rm(mount, { recursive: true, force: true }).catch(() => undefined);
  }
  try {
    const info = async (app: string, key: string) => (await run('/usr/bin/plutil', ['-extract', key, 'raw', '-o', '-', path.join(app, 'Contents', 'Info.plist')])).stdout.trim();
    if ((await info(staged, 'CFBundleIdentifier')) !== (await info(bundle, 'CFBundleIdentifier'))) throw new Error('o arquivo baixado não é o Zaliel');
    if ((await info(staged, 'CFBundleShortVersionString')) !== version) throw new Error('o arquivo baixado é de outra versão');
    await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', staged]);
    // já conferido pela soma publicada: sem isto o macOS pediria para liberar o app de novo
    await run('/usr/bin/xattr', ['-dr', 'com.apple.quarantine', staged]).catch(() => undefined);
  } catch (e) {
    await cleanStaged(bundle);
    throw e;
  }
  return staged;
}

/**
 * Espera o app fechar, troca as pastas e (se pedido) reabre. Se a troca falhar, o app atual volta para o lugar
 * e fica o arquivo de aviso ($4). Tudo por argumento: nenhum caminho entra no texto do script.
 */
export const SWAP_SCRIPT = `
pid=$1; app=$2; novo=$3; aviso=$4; abrir=$5; shift 5
i=0
while kill -0 "$pid" 2>/dev/null; do
  i=$((i+1)); [ "$i" -gt 600 ] && exit 1
  sleep 0.1
done
velho="$(dirname "$app")/.Zaliel-anterior.app"
rm -rf "$velho"
if mv "$app" "$velho"; then
  if mv "$novo" "$app"; then rm -rf "$velho"; else mv "$velho" "$app"; : > "$aviso"; fi
else
  : > "$aviso"
fi
if [ "$#" -gt 0 ]; then "$abrir" "$app" --args "$@"; else "$abrir" "$app"; fi
`;

export function swapOnExit(bundle: string, staged: string, failFlag: string, reopen: boolean, args: string[] = []): boolean {
  if (!existsSync(staged)) return false;
  spawn('/bin/sh', ['-c', SWAP_SCRIPT, 'zaliel', String(process.pid), bundle, staged, failFlag, reopen ? '/usr/bin/open' : '/usr/bin/true', ...args], { detached: true, stdio: 'ignore', cwd: '/' }).unref();
  return true;
}
