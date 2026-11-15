// electron/main/export/host.ts — W6. ExportHost: hidden export window lifecycle, job hand-off,
// progress relay, cancel and crash handling (SPEC §2.2, §9, §11 export + exportwin:* channels).
import { app, BrowserWindow, ipcMain } from 'electron';
import type { IpcMainEvent, IpcMainInvokeEvent, WebContents } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Capabilities, EncoderId, ExportJob, ExportProgress, ExportRequest } from '../../../shared/ipc.ts';
import { encoderChain, exportSize, partPath, withExtension } from '../../../shared/ffmpeg-args/export.ts';

export interface ExportHostDeps {
  getEditorWindow(): BrowserWindow | null;
  resolveTools(): { ffmpeg: string; ffprobe: string };
  getCapabilities(): Promise<Capabilities>;
  cacheDir: string;
  tmpDir: string;
  rendererUrl(page: string, query: string): string;
}

interface ActiveJob {
  job: ExportJob;
  win: BrowserWindow;
  last: ExportProgress;
  finished: boolean;
  ready: boolean;
  cancelTimer: NodeJS.Timeout | null;
  readyTimer: NodeJS.Timeout | null;
}

const CANCEL_GRACE_MS = 5000;
const READY_TIMEOUT_MS = 30000;

function ipcError(code: string, message: string): Error {
  // Electron only serialises `message` across invoke; keep the code visible in it.
  return Object.assign(new Error(`${code}: ${message}`), { code });
}

function validateRequest(req: ExportRequest): void {
  if (!req || typeof req !== 'object' || !req.project || typeof req.project !== 'object') throw ipcError('EINVALID', 'missing project');
  if (typeof req.outputPath !== 'string' || !path.isAbsolute(req.outputPath)) throw ipcError('EINVALID', 'outputPath must be absolute');
  if (req.container !== 'mp4' && req.container !== 'mov') throw ipcError('EINVALID', `bad container ${String(req.container)}`);
  if (req.codec !== 'h264' && req.codec !== 'hevc') throw ipcError('EINVALID', `bad codec ${String(req.codec)}`);
  if (!req.fps || !(req.fps.num > 0) || !(req.fps.den > 0)) throw ipcError('EINVALID', 'bad fps');
  if (![480, 720, 1080, 1440, 2160].includes(req.resolution)) throw ipcError('EINVALID', `bad resolution ${String(req.resolution)}`);
}

function rmQuiet(p: string): void {
  try { fs.rmSync(p, { recursive: true, force: true }); } catch { /* ignore */ }
}

export function registerExportHandlers(deps: ExportHostDeps): void {
  let active: ActiveJob | null = null;

  const sendToEditor = (p: ExportProgress): void => {
    const w = deps.getEditorWindow();
    if (w && !w.isDestroyed()) w.webContents.send('export:progress', p);
  };

  const isEditorSender = (e: IpcMainInvokeEvent): boolean => {
    const editor = deps.getEditorWindow();
    if (editor && !editor.isDestroyed() && e.sender === editor.webContents) return true;
    const url = e.senderFrame?.url ?? '';
    return url.startsWith('app://ui/') || url.startsWith('http://localhost:5199/') || url.startsWith('file://');
  };

  const fromJobWindow = (sender: WebContents): ActiveJob | null =>
    active && !active.win.isDestroyed() && active.win.webContents === sender ? active : null;

  const finish = (a: ActiveJob, final: ExportProgress): void => {
    if (a.finished) return;
    a.finished = true;
    if (a.cancelTimer) clearTimeout(a.cancelTimer);
    if (a.readyTimer) clearTimeout(a.readyTimer);
    a.last = final;
    sendToEditor(final);
    if (final.phase !== 'done') rmQuiet(partPath(a.job.request.outputPath, a.job.request.container));
    rmQuiet(a.job.tmpDir);
    if (!a.win.isDestroyed()) a.win.destroy();
    if (active === a) active = null;
  };

  const failWith = (a: ActiveJob, code: string, message: string, log = ''): void => {
    const phase: ExportProgress['phase'] = code === 'ECANCELLED' ? 'cancelled' : 'error';
    finish(a, { ...a.last, phase, etaSec: null, error: phase === 'error' ? { code, message, log } : null });
  };

  app.on('before-quit', () => {
    const a = active;
    if (!a || a.finished) return;
    if (!a.win.isDestroyed()) a.win.webContents.send('exportwin:cancel', { jobId: a.job.jobId });
    failWith(a, 'ECANCELLED', 'app is quitting');
  });

  ipcMain.handle('export:start', async (e, rawReq: ExportRequest) => {
    if (!isEditorSender(e)) throw ipcError('EINVALID', 'sender not allowed');
    if (active) throw ipcError('EBUSY', 'an export is already running');
    validateRequest(rawReq);
    const request: ExportRequest = { ...rawReq, outputPath: withExtension(rawReq.outputPath, rawReq.container) };

    let caps: Capabilities | null = null;
    try { caps = await deps.getCapabilities(); } catch { caps = null; }
    if (active) throw ipcError('EBUSY', 'an export is already running');
    const chain: EncoderId[] = encoderChain(request.codec, request.encoder, caps?.encoders);

    const jobId = randomUUID().replace(/-/g, '').slice(0, 12);
    const tmpDir = path.join(deps.tmpDir, `export-${jobId}`);
    try {
      fs.mkdirSync(tmpDir, { recursive: true });
      fs.mkdirSync(path.dirname(request.outputPath), { recursive: true });
    } catch (err) {
      throw ipcError('EINVALID', `cannot create output folder: ${(err as Error).message}`);
    }

    const tools = deps.resolveTools();
    const assets: ExportJob['assets'] = {};
    for (const [id, a] of Object.entries(request.project.assets ?? {})) assets[id] = { path: a.path, derivedReversed: null };
    const job: ExportJob = {
      jobId, request, ffmpeg: tools.ffmpeg, ffprobe: tools.ffprobe, tmpDir,
      encoderChain: chain, assets, cudaDecode: caps?.cudaDecode ?? false,
    };
    const size = exportSize(request.project.canvas, request.resolution);
    const first: ExportProgress = {
      jobId, phase: 'preparing', framesDone: 0, framesTotal: 0, fps: 0, etaSec: null, progress: 0,
      encoder: chain[0] ?? null, fellBackFrom: null, outputPath: request.outputPath,
      width: size.width, height: size.height, error: null,
    };

    const win = new BrowserWindow({
      show: false, width: 64, height: 64, skipTaskbar: true, title: 'LinCut export',
      webPreferences: { nodeIntegration: true, contextIsolation: false, sandbox: false, backgroundThrottling: false, webgl: true },
    });
    const a: ActiveJob = { job, win, last: first, finished: false, ready: false, cancelTimer: null, readyTimer: null };
    active = a;
    a.readyTimer = setTimeout(() => {
      if (!a.ready) failWith(a, 'ELOAD', 'export window did not start (no exportwin:ready within 30 s)');
    }, READY_TIMEOUT_MS);

    win.webContents.on('will-navigate', (ev) => ev.preventDefault());
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('render-process-gone', (_ev, details) => failWith(a, 'ECRASH', `export renderer exited (${details.reason})`));
    win.webContents.on('did-fail-load', (_ev, code, desc, url, isMainFrame) => {
      if (isMainFrame && code !== -3) failWith(a, 'ELOAD', `cannot load export page ${url}: ${desc} (${code})`);
    });
    win.webContents.on('console-message', (ev) => {
      if (ev.level === 'error' || ev.level === 'warning' || process.env.LINCUT_EXPORT_DEBUG) console.log(`[export ${jobId}] ${ev.message}`);
    });
    win.on('closed', () => { if (!a.finished) failWith(a, 'ECRASH', 'export window closed'); });

    sendToEditor(first);
    win.loadURL(deps.rendererUrl('export.html', `job=${encodeURIComponent(jobId)}`)).catch((err: Error) => {
      failWith(a, 'ELOAD', `cannot load export page: ${err.message}`);
    });
    return { jobId };
  });

  ipcMain.handle('export:cancel', (e, jobId: string) => {
    if (!isEditorSender(e)) throw ipcError('EINVALID', 'sender not allowed');
    const a = active;
    if (!a || a.job.jobId !== jobId || a.finished) return;
    if (!a.win.isDestroyed()) a.win.webContents.send('exportwin:cancel', { jobId });
    // The runner kills its children and reports; force the window down if it does not.
    a.cancelTimer = setTimeout(() => failWith(a, 'ECANCELLED', 'cancelled'), CANCEL_GRACE_MS);
  });

  ipcMain.handle('exportwin:ready', (e) => {
    const a = fromJobWindow(e.sender);
    if (!a) throw ipcError('EINVALID', 'unknown export window');
    a.ready = true;
    return a.job;
  });

  ipcMain.on('exportwin:progress', (e: IpcMainEvent, p: ExportProgress) => {
    const a = fromJobWindow(e.sender);
    if (!a || a.finished || !p || p.jobId !== a.job.jobId) return;
    if (p.phase === 'done' || p.phase === 'error' || p.phase === 'cancelled') { a.last = p; return; } // terminal via done/error
    a.last = { ...p, outputPath: a.job.request.outputPath };
    sendToEditor(a.last);
  });

  ipcMain.on('exportwin:done', (e: IpcMainEvent, msg: { jobId: string; outputPath: string }) => {
    const a = fromJobWindow(e.sender);
    if (!a || a.finished || msg?.jobId !== a.job.jobId) return;
    finish(a, {
      ...a.last, phase: 'done', progress: 1, etaSec: 0, framesDone: a.last.framesTotal || a.last.framesDone,
      outputPath: msg.outputPath || a.job.request.outputPath, error: null,
    });
  });

  ipcMain.on('exportwin:error', (e: IpcMainEvent, msg: { jobId: string; code: string; message: string; log: string }) => {
    const a = fromJobWindow(e.sender);
    if (!a || a.finished || msg?.jobId !== a.job.jobId) return;
    failWith(a, msg.code || 'EFFMPEG', msg.message || 'export failed', msg.log || '');
  });
}
