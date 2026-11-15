// IPC router: every LinCutApi channel of shared/ipc.ts except export:* (W6), sender-validated (SPEC §11).
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import type { IpcMainEvent, IpcMainInvokeEvent, OpenDialogOptions } from 'electron';
import path from 'node:path';
import type { AppInfo, Capabilities, CreateProjectInit, Settings } from '../../shared/ipc.ts';
import type { ID, MediaAsset, Project, Ticks } from '../../shared/model/types.ts';
import { getPaths } from './paths.ts';
import { getSettings, setSettings } from './settings.ts';
import { isAppUrl, type EditorWindowHandle } from './windows.ts';
import type { ProjectRepository } from './projects.ts';
import type { MediaService } from './media/service.ts';
import type { JobQueue } from './media/jobs.ts';
import { MEDIA_EXTENSIONS } from './media/service.ts';
import { listFonts } from './media/fonts.ts';

/** Wire format of every invoke reply; the preload unwraps it and rejects with {code, message}. */
export type Envelope<T> = { __lc: 1; ok: true; value: T } | { __lc: 1; ok: false; error: { code: string; message: string } };

export interface IpcDeps {
  editor(): EditorWindowHandle | null;
  projects: ProjectRepository;
  media: MediaService;
  jobs: JobQueue;
  capabilities(refresh?: boolean): Promise<Capabilities>;
  test: boolean;
}

const CODES = new Set(['ENOENT', 'EPROBE', 'EFFMPEG', 'ECANCELLED', 'EINVALID', 'EBUSY']);

function toError(e: unknown): { code: string; message: string } {
  const raw = (e as { code?: unknown })?.code;
  let code = typeof raw === 'string' && CODES.has(raw) ? raw : '';
  if (!code && (raw === 'EACCES' || raw === 'EPERM')) code = 'EINVALID';
  if (!code && typeof raw === 'string' && raw === 'ENOTDIR') code = 'ENOENT';
  const message = String((e as Error)?.message ?? e);
  return { code: code || 'EINVALID', message };
}

/** Test-mode dialog bypass: queued results returned instead of opening native dialogs. */
const nextDialogResults: unknown[] = [];
export function pushNextDialogResult(r: unknown): void { nextDialogResults.push(r); }
(globalThis as { __lincutSetNextDialogResult?: (r: unknown) => void }).__lincutSetNextDialogResult = pushNextDialogResult;

function safeGetPath(name: 'videos' | 'home'): string {
  try { return app.getPath(name); } catch { return app.getPath('home'); }
}

const DIALOG_FILTERS: Record<string, { name: string; extensions: string[] }[]> = {
  any: [{ name: 'Media', extensions: [...MEDIA_EXTENSIONS.video, ...MEDIA_EXTENSIONS.audio, ...MEDIA_EXTENSIONS.image] }],
  video: [{ name: 'Video', extensions: MEDIA_EXTENSIONS.video }],
  audio: [{ name: 'Audio', extensions: MEDIA_EXTENSIONS.audio }],
  image: [{ name: 'Images', extensions: MEDIA_EXTENSIONS.image }],
  font: [{ name: 'Fonts', extensions: ['ttf', 'otf', 'woff', 'woff2'] }],
  lut: [{ name: 'LUT', extensions: ['cube'] }],
};

export function registerIpc(d: IpcDeps): void {
  const trusted = (e: IpcMainEvent | IpcMainInvokeEvent): boolean => {
    const ed = d.editor();
    if (ed && !ed.win.isDestroyed() && e.sender === ed.win.webContents) return true;
    return isAppUrl(e.senderFrame?.url ?? '');
  };
  const winOf = (e: IpcMainEvent | IpcMainInvokeEvent) => BrowserWindow.fromWebContents(e.sender);

  function handle<A extends unknown[], R>(channel: string, fn: (e: IpcMainInvokeEvent, ...args: A) => R | Promise<R>): void {
    ipcMain.handle(channel, async (e, ...args): Promise<Envelope<R>> => {
      if (!trusted(e)) return { __lc: 1, ok: false, error: { code: 'EINVALID', message: 'untrusted sender' } };
      try {
        return { __lc: 1, ok: true, value: await fn(e, ...(args as A)) };
      } catch (err) {
        return { __lc: 1, ok: false, error: toError(err) };
      }
    });
  }
  function on<A extends unknown[]>(channel: string, fn: (e: IpcMainEvent, ...args: A) => void): void {
    ipcMain.on(channel, (e, ...args) => {
      if (!trusted(e)) return;
      try { fn(e, ...(args as A)); } catch (err) { console.error(`[ipc] ${channel}`, err); }
    });
  }

  /* ───────── app ───────── */
  handle('app:info', (): AppInfo => {
    const p = getPaths();
    return {
      version: app.getVersion(), electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node,
      platform: process.platform,
      ozone: app.commandLine.getSwitchValue('ozone-platform') || (process.env.WAYLAND_DISPLAY ? 'wayland' : 'x11'),
      isPackaged: app.isPackaged, test: d.test,
      paths: { data: p.data, cache: p.cache, config: p.config, projects: getSettings().projectsDir },
    };
  });
  handle('app:capabilities', (_e, refresh?: boolean) => d.capabilities(!!refresh));
  handle('app:get-settings', () => getSettings());
  handle('app:set-settings', (_e, patch: Partial<Settings>) => setSettings(patch));
  handle('app:open-external', async (_e, url: string) => {
    if (typeof url !== 'string' || !/^https:\/\//i.test(url)) throw Object.assign(new Error('only https URLs'), { code: 'EINVALID' });
    await shell.openExternal(url);
  });
  handle('app:show-item', (_e, p: string) => {
    if (typeof p !== 'string' || !path.isAbsolute(p)) throw Object.assign(new Error('path must be absolute'), { code: 'EINVALID' });
    shell.showItemInFolder(p);
  });
  handle('app:relaunch', () => { app.relaunch(); d.editor()?.allowClose(); app.exit(0); });
  on('app:quit', () => { d.editor()?.allowClose(); app.quit(); });

  /* ───────── window ───────── */
  on('win:minimize', (e) => winOf(e)?.minimize());
  on('win:toggle-maximize', (e) => {
    const w = winOf(e);
    if (!w) return;
    if (w.isMaximized()) w.unmaximize(); else w.maximize();
  });
  on('win:close', (e) => {
    const ed = d.editor();
    if (ed && e.sender === ed.win.webContents) ed.allowClose();
    else winOf(e)?.close();
  });
  handle('win:is-maximized', (e) => winOf(e)?.isMaximized() ?? false);
  on('win:set-fullscreen', (e, v: boolean) => winOf(e)?.setFullScreen(!!v));
  on('win:set-title', (e, t: string) => winOf(e)?.setTitle(String(t ?? 'LinCut').slice(0, 300)));
  on('win:close-handler', (_e, active: boolean) => d.editor()?.setCloseHandlerActive(!!active));

  /* ───────── dialogs ───────── */
  const takeTestResult = (): { hit: boolean; value: unknown } =>
    d.test && nextDialogResults.length ? { hit: true, value: nextDialogResults.shift() } : { hit: false, value: undefined };

  handle('dialog:open-media', async (e, o?: { multi?: boolean; directory?: boolean; kind?: string }) => {
    const t = takeTestResult();
    if (t.hit) return Array.isArray(t.value) ? t.value.filter((x): x is string => typeof x === 'string') : typeof t.value === 'string' ? [t.value] : [];
    const props: OpenDialogOptions['properties'] = [o?.directory ? 'openDirectory' : 'openFile'];
    if (o?.multi !== false) props.push('multiSelections');
    const w = winOf(e);
    const opts: OpenDialogOptions = {
      title: 'Import media', properties: props,
      defaultPath: d.media.lastImportDir ?? safeGetPath('videos'),
      filters: o?.directory ? undefined : DIALOG_FILTERS[o?.kind ?? 'any'] ?? DIALOG_FILTERS.any,
    };
    const r = w ? await dialog.showOpenDialog(w, opts) : await dialog.showOpenDialog(opts);
    return r.canceled ? [] : r.filePaths;
  });
  handle('dialog:choose-directory', async (e, defaultPath?: string) => {
    const t = takeTestResult();
    if (t.hit) return typeof t.value === 'string' ? t.value : null;
    const w = winOf(e);
    const opts: OpenDialogOptions = { properties: ['openDirectory', 'createDirectory'], defaultPath: typeof defaultPath === 'string' ? defaultPath : undefined };
    const r = w ? await dialog.showOpenDialog(w, opts) : await dialog.showOpenDialog(opts);
    return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
  });
  handle('dialog:choose-export-path', async (e, defaultName: string, ext: string) => {
    const t = takeTestResult();
    if (t.hit) return typeof t.value === 'string' ? t.value : null;
    const safeExt = /^(mp4|mov|gif|mp3|wav|srt)$/.test(ext) ? ext : 'mp4';
    const base = String(defaultName || 'export').replace(/[/\\]/g, '_');
    const dir = getSettings().lastExportDir ?? safeGetPath('videos');
    const w = winOf(e);
    const opts = {
      defaultPath: path.join(dir, base.endsWith(`.${safeExt}`) ? base : `${base}.${safeExt}`),
      filters: [{ name: safeExt.toUpperCase(), extensions: [safeExt] }],
    };
    const r = w ? await dialog.showSaveDialog(w, opts) : await dialog.showSaveDialog(opts);
    if (r.canceled || !r.filePath) return null;
    const out = path.extname(r.filePath) ? r.filePath : `${r.filePath}.${safeExt}`;
    void setSettings({ lastExportDir: path.dirname(out) }).catch(() => {});
    return out;
  });
  if (d.test) {
    ipcMain.handle('test:set-next-dialog-result', (e, r: unknown) => { if (trusted(e)) pushNextDialogResult(r); });
  }

  /* ───────── projects ───────── */
  const P = d.projects;
  handle('projects:list', () => P.list());
  handle('projects:create', (_e, init: CreateProjectInit) => P.create(init));
  handle('projects:load', async (_e, id: ID) => {
    const p = await P.load(id);
    void d.media.register(p.id, Object.values(p.assets ?? {})).catch(() => {});
    return p;
  });
  handle('projects:save', (_e, project: Project, opts?: { snapshot?: boolean }) => P.save(project, opts));
  handle('projects:rename', (_e, id: ID, name: string) => P.rename(id, name));
  handle('projects:duplicate', (_e, id: ID) => P.duplicate(id));
  handle('projects:trash', (_e, id: ID) => P.trash(id));
  handle('projects:list-trash', () => P.listTrash());
  handle('projects:restore', (_e, id: ID) => P.restore(id));
  handle('projects:purge', (_e, id: ID) => P.purge(id));
  handle('projects:set-cover', (_e, id: ID, jpeg: Uint8Array) => P.setCover(id, jpeg instanceof Uint8Array ? jpeg : new Uint8Array(jpeg as ArrayBufferLike)));
  handle('projects:snapshots', (_e, id: ID) => P.snapshots(id));
  handle('projects:restore-snapshot', (_e, id: ID, file: string) => P.restoreSnapshot(id, file));

  /* ───────── media ───────── */
  const M = d.media;
  handle('media:import', (_e, projectId: ID, paths: string[]) => M.import(projectId, Array.isArray(paths) ? paths : []));
  handle('media:register', (_e, projectId: ID, assets: MediaAsset[]) => M.register(projectId, assets));
  handle('media:relink', (_e, projectId: ID, assetId: ID, newPath: string) => M.relink(projectId, assetId, newPath));
  handle('media:derived', (_e, ids: ID[]) => M.derived(ids));
  handle('media:request-transcode', (_e, assetId: ID, reason: string) => M.requestTranscode(assetId, reason));
  handle('media:peaks', (_e, assetId: ID) => M.peaks(assetId));
  handle('media:stretched-audio', (_e, assetId: ID, rate: number) => M.stretchedAudio(assetId, Number(rate)));
  handle('media:extract-frame', (_e, projectId: ID, assetId: ID, at: Ticks) => M.extractFrame(projectId, assetId, Number(at)));
  handle('media:list-fonts', () => listFonts());

  /* ───────── jobs ───────── */
  handle('jobs:list', () => d.jobs.list());
  handle('jobs:cancel', (_e, id: ID) => d.jobs.cancel(id));
}
