// LinCut main process entry (SPEC §2.2): switches, scheme registration, services, IPC, editor window.
import { app, BrowserWindow } from 'electron';
import { applyElectronPaths, getPaths } from './paths.ts';
import { getSettings } from './settings.ts';
import { registerMediaProtocol, registerSchemes } from './protocols.ts';
import { createEditorWindow, rendererUrl, type EditorWindowHandle } from './windows.ts';
import { registerIpc } from './ipc.ts';
import { ProjectRepository } from './projects.ts';
import { getCapabilities } from './capabilities.ts';
import { JobQueue } from './media/jobs.ts';
import { MediaService } from './media/service.ts';
import { resolveTools } from './media/ffmpeg.ts';
import { registerExportHandlers } from './export/host.ts';

const TEST = process.env.LINCUT_TEST === '1';

applyElectronPaths();
getPaths();
if (process.platform === 'linux' && getSettings().displayBackend === 'x11') app.commandLine.appendSwitch('ozone-platform', 'x11');
registerSchemes();

// Tests run several instances in parallel and the dev runner restarts often: no single-instance lock there.
const gotLock = TEST || !!process.env.VITE_DEV_SERVER_URL || app.requestSingleInstanceLock();
if (!gotLock) app.quit();

let editor: EditorWindowHandle | null = null;
const getEditorWindow = (): BrowserWindow | null => (editor && !editor.win.isDestroyed() ? editor.win : null);
const send = (channel: string, payload: unknown) => {
  const w = getEditorWindow();
  if (w && !w.webContents.isDestroyed()) w.webContents.send(channel, payload);
};

const projects = new ProjectRepository();
const jobs = new JobQueue();
jobs.onUpdate((j) => send('jobs:update', j));
const media = new MediaService({
  jobs,
  tools: resolveTools,
  nvencAvailable: async () => (await getCapabilities()).encoders.h264_nvenc.available,
  hwDecode: () => getSettings().hwDecodeForJobs,
  projectDir: (id) => projects.dir(id),
  emitDerived: (d) => send('media:derived', d),
});

/** `lincut --open <projectId>` (CLI / file association) → app:open-project. */
function projectFromArgv(argv: string[]): string | null {
  const i = argv.indexOf('--open');
  const id = i >= 0 ? argv[i + 1] : null;
  return id && /^[A-Za-z0-9_-]{1,64}$/.test(id) ? id : null;
}

function openWindow(): void {
  editor = createEditorWindow({ test: TEST });
  const startProject = projectFromArgv(process.argv);
  if (startProject) editor.win.webContents.once('did-finish-load', () => send('app:open-project', startProject));
  editor.win.on('closed', () => { editor = null; });
}

app.on('second-instance', (_e, argv) => {
  const w = getEditorWindow();
  if (w) { if (w.isMinimized()) w.restore(); w.focus(); }
  const id = projectFromArgv(argv);
  if (id) send('app:open-project', id);
});

if (gotLock) {
  app.whenReady().then(() => {
    registerMediaProtocol({
      originalPath: (id) => media.originalPath(id),
      previewPath: (id) => media.previewPath(id),
      stretchedPath: (id, key) => media.stretchedPath(id, key),
      projectDir: (id) => projects.dir(id),
    });
    registerIpc({ editor: () => editor, projects, media, jobs, capabilities: getCapabilities, test: TEST });
    registerExportHandlers({
      getEditorWindow,
      resolveTools,
      getCapabilities: () => getCapabilities(),
      cacheDir: getPaths().cache,
      tmpDir: getPaths().exportTmp,
      rendererUrl: (page, query) => rendererUrl(page, query),
    });
    openWindow();
    void getCapabilities().catch((e) => console.error('[caps]', e));
    void projects.purgeExpired().catch(() => {});
  }).catch((e) => {
    console.error('[main] startup failed', e);
    app.exit(1);
  });
}

app.on('window-all-closed', () => app.quit());
// Do not leave ffmpeg children running (and writing into the cache) after we exit.
app.on('will-quit', () => jobs.cancelAll());
process.on('SIGTERM', () => { jobs.cancelAll(); app.quit(); });
process.on('SIGINT', () => { jobs.cancelAll(); app.quit(); });
app.on('activate', () => { if (!getEditorWindow() && app.isReady()) openWindow(); });
