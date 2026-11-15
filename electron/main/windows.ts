// Editor window: frameless, sandboxed, bounds persistence, maximize events, close handshake (SPEC §2.2).
import { BrowserWindow, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { devServerUrl, getPaths, preloadPath, rendererDistDir } from './paths.ts';

interface WindowState { width: number; height: number; maximized: boolean }

const stateFile = () => path.join(getPaths().config, 'window-state.json');

function loadState(): WindowState {
  try {
    const s = JSON.parse(fs.readFileSync(stateFile(), 'utf8')) as Partial<WindowState>;
    return {
      width: Math.max(1100, Math.min(10000, Number(s.width) || 1600)),
      height: Math.max(680, Math.min(10000, Number(s.height) || 960)),
      maximized: !!s.maximized,
    };
  } catch {
    return { width: 1600, height: 960, maximized: false };
  }
}

function saveState(win: BrowserWindow): void {
  try {
    const maximized = win.isMaximized();
    const b = win.getNormalBounds();
    fs.writeFileSync(stateFile(), JSON.stringify({ width: b.width, height: b.height, maximized } satisfies WindowState));
  } catch { /* best effort */ }
}

/** URL of a renderer page: dev server in dev, file:// of dist/ in production. */
export function rendererUrl(page: string, query = ''): string {
  const q = query ? (query.startsWith('?') ? query : `?${query}`) : '';
  if (devServerUrl) return `${devServerUrl}/${page}${q}`;
  return `${pathToFileURL(path.join(rendererDistDir, page)).href}${q}`;
}

/** Origins our own renderer pages are served from (for sender validation and navigation guards). */
export function isAppUrl(url: string): boolean {
  if (!url) return false;
  if (devServerUrl && (url === devServerUrl || url.startsWith(`${devServerUrl}/`))) return true;
  if (url.startsWith('app://ui/')) return true;
  return url.startsWith(pathToFileURL(rendererDistDir).href + '/');
}

export interface EditorWindowHandle {
  win: BrowserWindow;
  /** Renderer told us it has an onCloseRequested listener. */
  setCloseHandlerActive(active: boolean): void;
  /** Close for real (renderer has flushed). */
  allowClose(): void;
}

export function createEditorWindow(opts: { test: boolean }): EditorWindowHandle {
  const st = loadState();
  const win = new BrowserWindow({
    width: st.width, height: st.height, minWidth: 1100, minHeight: 680,
    frame: false, titleBarStyle: 'hidden', backgroundColor: '#0F1013', title: 'LinCut', show: false,
    webPreferences: {
      preload: preloadPath, sandbox: true, contextIsolation: true, nodeIntegration: false,
      webgl: true, backgroundThrottling: true, spellcheck: false,
      additionalArguments: opts.test ? ['--lincut-test'] : [],
    },
  });
  if (st.maximized) win.maximize();
  win.once('ready-to-show', () => win.show());
  win.on('maximize', () => win.webContents.send('win:maximized', true));
  win.on('unmaximize', () => win.webContents.send('win:maximized', false));
  win.on('enter-full-screen', () => win.webContents.send('win:maximized', win.isMaximized()));
  win.on('leave-full-screen', () => win.webContents.send('win:maximized', win.isMaximized()));
  let saveTimer: NodeJS.Timeout | null = null;
  const scheduleSave = () => { if (saveTimer) clearTimeout(saveTimer); saveTimer = setTimeout(() => saveState(win), 500); };
  win.on('resize', scheduleSave);
  win.on('maximize', scheduleSave);
  win.on('unmaximize', scheduleSave);

  let closeHandler = false;
  let closing = false;
  let forceTimer: NodeJS.Timeout | null = null;
  win.on('close', (e) => {
    saveState(win);
    if (closing || !closeHandler || win.webContents.isDestroyed()) return;
    e.preventDefault();
    win.webContents.send('win:close-requested');
    if (!forceTimer) forceTimer = setTimeout(() => { closing = true; win.close(); }, 4000);
  });

  // Only our own pages may load; everything else opens nowhere (https goes to the system browser).
  win.webContents.on('will-navigate', (e, url) => { if (!isAppUrl(url)) e.preventDefault(); });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });

  void win.loadURL(rendererUrl('index.html'));
  if (process.env.LINCUT_DEVTOOLS === '1') win.webContents.openDevTools({ mode: 'detach' });

  return {
    win,
    setCloseHandlerActive: (a) => { closeHandler = a; },
    allowClose: () => {
      closing = true;
      if (forceTimer) clearTimeout(forceTimer);
      if (!win.isDestroyed()) win.close();
    },
  };
}
