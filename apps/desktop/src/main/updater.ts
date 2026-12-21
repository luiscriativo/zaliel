// Atualização pelas releases do GitHub (electron-updater), no modelo do Tecius — com uma
// diferença importante: o Zaliel NUNCA verifica sozinho. Só consulta quando o usuário pede.
//  - Windows (instalador), macOS e Linux (AppImage): baixa dentro do app, instala sem passo a passo
//    e reabre (no macOS, pelo updater-mac.ts);
//  - Windows portátil, Linux .deb/.rpm e macOS rodando do .dmg ou sem permissão na pasta: abre a
//    página da release.
import { app, session, shell } from 'electron';
import { existsSync, rmSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import type { AppUpdater } from 'electron-updater';
import { canReplace, cleanStaged, currentBundle, download, pickDmg, stage, swapOnExit, type UpdateFile } from './updater-mac';

export const RELEASES_URL = 'https://github.com/luiscriativo/zaliel/releases';

export interface UpdateStatus {
  state: 'dev' | 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'installing' | 'downloaded' | 'error';
  current: string;
  version: string | null;
  percent: number;
  manual: boolean;
  error: string | null;
  checkedAt: number | null;
  notesUrl?: string;
  transferred?: number;
  total?: number;
  bytesPerSecond?: number;
}

function manualReason(): string | null {
  if (process.platform === 'darwin') return canReplace(currentBundle()) ? null : 'mac';
  if (process.platform === 'win32' && process.env.PORTABLE_EXECUTABLE_DIR) return 'portable';
  if (process.platform === 'linux' && !process.env.APPIMAGE) return 'linux-package';
  return null;
}

export function friendlyError(err: unknown): string {
  const m = String((err as Error)?.message || err || '');
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|net::ERR|socket hang up|network/i.test(m)) return 'Sem conexão com a internet para verificar atualizações.';
  if (/404|Cannot find latest|No published versions/i.test(m)) return 'Ainda não há versões publicadas para atualizar.';
  if (/rate limit|403/i.test(m)) return 'O GitHub limitou as consultas por agora. Tente mais tarde.';
  if (/sha512 checksum mismatch/i.test(m)) return 'O download veio corrompido. Tente baixar de novo.';
  return `Não foi possível atualizar: ${m.split('\n')[0].slice(0, 160)}`;
}

export class Updater extends EventEmitter {
  status: UpdateStatus = { state: 'idle', current: app.getVersion(), version: null, percent: 0, manual: false, error: null, checkedAt: null };
  private updater: AppUpdater | null = null;
  private manual: string | null = null;
  /** macOS: arquivos da versão nova, de onde baixar e o app já separado para a troca. */
  private files: UpdateFile[] = [];
  private base: string | null = null;
  private staged: string | null = null;
  private reopen = false;

  private get failFlag() {
    return path.join(app.getPath('userData'), 'atualizacao-falhou');
  }

  private set(patch: Partial<UpdateStatus>) {
    this.status = { ...this.status, ...patch };
    this.emit('status', this.status);
  }

  /** Prepara o atualizador. Não faz nenhuma consulta de rede. */
  start(): void {
    if (!app.isPackaged) {
      this.set({ state: 'dev' });
      return;
    }
    this.manual = manualReason();
    if (process.platform !== 'darwin') return;
    if (!this.manual) void cleanStaged(currentBundle());
    // baixada e deixada para depois: entra quando o usuário fechar o app (sem reabrir)
    app.on('will-quit', () => {
      if (this.status.state !== 'downloaded' || !this.staged) return;
      const keep = process.argv.slice(1).filter((a) => a.startsWith('--user-data='));
      swapOnExit(currentBundle(), this.staged, this.failFlag, this.reopen, keep);
      this.staged = null;
    });
    if (existsSync(this.failFlag)) {
      // o macOS não deixou trocar o app: daqui em diante, pela página da versão
      rmSync(this.failFlag, { force: true });
      this.manual = 'mac';
      this.set({ state: 'error', error: 'O macOS não deixou trocar o app sozinho. Verifique de novo para baixar pela página da versão.' });
    }
  }

  private async load(): Promise<AppUpdater | null> {
    if (this.updater) return this.updater;
    try {
      // pacote CommonJS que expõe o autoUpdater num getter: o import() só o enxerga pelo `default`
      const { autoUpdater } = (await import('electron-updater')).default;
      autoUpdater.autoDownload = false; // o usuário decide quando baixar
      autoUpdater.autoInstallOnAppQuit = !this.manual && process.platform !== 'darwin';
      autoUpdater.logger = null;
      // teste com servidor local: --update-feed=http://127.0.0.1:<porta>/
      const feed = process.argv.find((a) => a.startsWith('--update-feed='))?.slice('--update-feed='.length);
      if (feed && /^http:\/\/127\.0\.0\.1(:\d+)?\//.test(feed)) {
        autoUpdater.setFeedURL({ provider: 'generic', url: feed });
        this.base = feed;
      }
      autoUpdater.on('checking-for-update', () => this.set({ state: 'checking', error: null }));
      autoUpdater.on('update-available', (info) => {
        if (['downloading', 'installing', 'downloaded'].includes(this.status.state)) return;
        this.files = info.files ?? [];
        this.set({ state: 'available', version: info.version, manual: !!this.manual, checkedAt: Date.now(), notesUrl: `${RELEASES_URL}/tag/v${info.version}` });
      });
      autoUpdater.on('update-not-available', () => this.set({ state: 'not-available', checkedAt: Date.now() }));
      autoUpdater.on('download-progress', (p) => this.set({ state: 'downloading', percent: Math.round(p.percent || 0), bytesPerSecond: p.bytesPerSecond, transferred: p.transferred, total: p.total }));
      autoUpdater.on('update-downloaded', (info) => this.set({ state: 'downloaded', version: info.version, percent: 100 }));
      autoUpdater.on('error', (err) => this.set({ state: 'error', error: friendlyError(err) }));
      this.updater = autoUpdater;
      return autoUpdater;
    } catch (e) {
      this.set({ state: 'error', error: friendlyError(e) });
      return null;
    }
  }

  async check(): Promise<UpdateStatus> {
    if (this.status.state === 'dev') return this.status;
    if (['checking', 'downloading', 'installing', 'downloaded'].includes(this.status.state)) return this.status;
    const u = await this.load();
    if (!u) return this.status;
    this.set({ state: 'checking', error: null });
    try {
      await u.checkForUpdates();
    } catch {
      /* tratado no evento 'error' */
    }
    return this.status;
  }

  async download(): Promise<UpdateStatus> {
    if (this.status.state !== 'available' && this.status.state !== 'error') return this.status;
    if (this.manual || !this.updater) {
      await shell.openExternal(this.status.version ? `${RELEASES_URL}/tag/v${this.status.version}` : `${RELEASES_URL}/latest`);
      return this.status;
    }
    this.set({ state: 'downloading', percent: 0, error: null });
    if (process.platform === 'darwin') return this.downloadMac();
    try {
      await this.updater.downloadUpdate();
    } catch {
      /* tratado no evento 'error' */
    }
    return this.status;
  }

  private async downloadMac(): Promise<UpdateStatus> {
    const version = this.status.version!;
    let dir: string | null = null;
    try {
      const arch = app.runningUnderARM64Translation ? 'arm64' : process.arch;
      const file = pickDmg(this.files, arch);
      if (!file) throw new Error('esta versão não tem instalador para este Mac');
      dir = await mkdtemp(path.join(os.tmpdir(), 'zaliel-update-'));
      const dmg = path.join(dir, file.url);
      // sessão própria: a da interface não acessa a rede
      const res = await session.fromPartition('atualizacao', { cache: false }).fetch(new URL(file.url, this.base ?? `${RELEASES_URL}/download/v${version}/`).href);
      await download(res, file, dmg, (p) => this.set({ state: 'downloading', ...p, percent: Math.round(p.percent) }));
      this.set({ state: 'installing', percent: 100 });
      this.staged = await stage(dmg, currentBundle(), version);
      this.set({ state: 'downloaded', percent: 100 });
    } catch (e) {
      this.set({ state: 'error', error: friendlyError(e) });
    } finally {
      if (dir) await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
    return this.status;
  }

  install(): boolean {
    if (this.status.state !== 'downloaded' || !this.updater) return false;
    if (process.platform === 'darwin') {
      if (!this.staged || !existsSync(this.staged)) return false;
      this.reopen = true; // a troca acontece no will-quit
      app.quit();
      return true;
    }
    // isSilent=true (sem o passo a passo do instalador), isForceRunAfter=true (reabre o app)
    this.updater.quitAndInstall(true, true);
    return true;
  }
}
