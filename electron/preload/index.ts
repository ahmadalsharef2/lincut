// Preload (sandboxed, CJS, no Buffer): the typed `window.lincut` bridge (SPEC §11, shared/ipc.ts LinCutApi).
import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { IpcRendererEvent } from 'electron';
import type { LinCutApi, Unsub } from '../../shared/ipc.ts';

type Envelope = { __lc: 1; ok: true; value: unknown } | { __lc: 1; ok: false; error: { code: string; message: string } };

function toLcError(e: unknown): { code: string; message: string } {
  if (e && typeof e === 'object' && typeof (e as { code?: unknown }).code === 'string' && typeof (e as { message?: unknown }).message === 'string') {
    return { code: (e as { code: string }).code, message: (e as { message: string }).message };
  }
  // Errors thrown by plain ipcMain.handle handlers arrive as "Error invoking remote method 'x': Error: CODE: msg".
  const raw = String((e as Error)?.message ?? e);
  const msg = raw.replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/, '');
  const m = /^(E[A-Z]+): ?(.*)$/s.exec(msg);
  return m ? { code: m[1], message: m[2] } : { code: 'EINVALID', message: msg };
}

async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  let r: unknown;
  try {
    r = await ipcRenderer.invoke(channel, ...args);
  } catch (e) {
    throw toLcError(e);
  }
  if (r && typeof r === 'object' && (r as Envelope).__lc === 1) {
    const env = r as Envelope;
    if (env.ok) return env.value as T;
    throw env.error;
  }
  return r as T;
}

function listen<A extends unknown[]>(channel: string, cb: (...args: A) => void): Unsub {
  const l = (_e: IpcRendererEvent, ...args: unknown[]) => { try { cb(...(args as A)); } catch (err) { console.error(err); } };
  ipcRenderer.on(channel, l);
  return () => { ipcRenderer.removeListener(channel, l); };
}

let closeListeners = 0;

const api: LinCutApi = {
  app: {
    info: () => invoke('app:info'),
    capabilities: (refresh) => invoke('app:capabilities', !!refresh),
    getSettings: () => invoke('app:get-settings'),
    setSettings: (patch) => invoke('app:set-settings', patch),
    openExternal: (url) => invoke('app:open-external', url),
    showItemInFolder: (p) => invoke('app:show-item', p),
    relaunch: () => invoke('app:relaunch'),
    quit: () => ipcRenderer.send('app:quit'),
    onOpenProject: (cb) => listen('app:open-project', cb),
  },
  win: {
    minimize: () => ipcRenderer.send('win:minimize'),
    toggleMaximize: () => ipcRenderer.send('win:toggle-maximize'),
    close: () => ipcRenderer.send('win:close'),
    isMaximized: () => invoke('win:is-maximized'),
    setFullScreen: (on) => ipcRenderer.send('win:set-fullscreen', !!on),
    setTitle: (title) => ipcRenderer.send('win:set-title', String(title)),
    onMaximizedChange: (cb) => listen('win:maximized', cb),
    onCloseRequested: (cb) => {
      const off = listen('win:close-requested', cb);
      if (closeListeners++ === 0) ipcRenderer.send('win:close-handler', true);
      let done = false;
      return () => {
        if (done) return;
        done = true;
        off();
        if (--closeListeners === 0) ipcRenderer.send('win:close-handler', false);
      };
    },
  },
  dialog: {
    openMedia: (opts) => invoke('dialog:open-media', opts ?? {}),
    chooseDirectory: (defaultPath) => invoke('dialog:choose-directory', defaultPath),
    chooseExportPath: (defaultName, ext) => invoke('dialog:choose-export-path', defaultName, ext),
  },
  projects: {
    list: () => invoke('projects:list'),
    create: (init) => invoke('projects:create', init ?? {}),
    load: (id) => invoke('projects:load', id),
    save: (project, opts) => invoke('projects:save', project, opts ?? {}),
    rename: (id, name) => invoke('projects:rename', id, name),
    duplicate: (id) => invoke('projects:duplicate', id),
    trash: (id) => invoke('projects:trash', id),
    listTrash: () => invoke('projects:list-trash'),
    restore: (id) => invoke('projects:restore', id),
    purge: (id) => invoke('projects:purge', id),
    setCover: (id, jpeg) => invoke('projects:set-cover', id, jpeg),
    snapshots: (id) => invoke('projects:snapshots', id),
    restoreSnapshot: (id, file) => invoke('projects:restore-snapshot', id, file),
  },
  media: {
    pathForFile: (file) => webUtils.getPathForFile(file),
    import: (projectId, paths) => invoke('media:import', projectId, paths),
    register: (projectId, assets) => invoke('media:register', projectId, assets),
    relink: (projectId, assetId, newPath) => invoke('media:relink', projectId, assetId, newPath),
    derived: (assetIds) => invoke('media:derived', assetIds),
    requestTranscode: (assetId, reason) => invoke('media:request-transcode', assetId, reason),
    peaks: async (assetId) => {
      const r = await invoke<{ peaksPerSec: number; data: Uint8Array }>('media:peaks', assetId);
      const u8 = r.data;
      return { peaksPerSec: r.peaksPerSec, data: new Int8Array(u8.buffer, u8.byteOffset, u8.byteLength) };
    },
    stretchedAudio: (assetId, rate) => invoke('media:stretched-audio', assetId, rate),
    extractFrame: (projectId, assetId, at) => invoke('media:extract-frame', projectId, assetId, at),
    listFonts: () => invoke('media:list-fonts'),
    onDerived: (cb) => listen('media:derived', cb),
  },
  jobs: {
    list: () => invoke('jobs:list'),
    cancel: (jobId) => invoke('jobs:cancel', jobId),
    onUpdate: (cb) => listen('jobs:update', cb),
  },
  export: {
    start: (req) => invoke('export:start', req),
    cancel: (jobId) => invoke('export:cancel', jobId),
    onProgress: (cb) => listen('export:progress', cb),
  },
};

contextBridge.exposeInMainWorld('lincut', api);

// Test-only bridge (LINCUT_TEST=1 adds --lincut-test): lets __lincutTest.setNextDialogResult bypass native dialogs.
const isTest = (() => { try { return typeof process !== 'undefined' && process.argv.includes('--lincut-test'); } catch { return false; } })();
if (isTest) {
  contextBridge.exposeInMainWorld('lincutTestBridge', {
    setNextDialogResult: (result: unknown) => invoke('test:set-next-dialog-result', result),
  });
}
