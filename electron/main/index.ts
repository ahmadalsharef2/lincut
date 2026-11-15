// M0 main process: frameless editor window + window-control IPC.
// W2 replaces this with the full main process from SPEC §2.2 / §11 (protocols, projects, media, settings).
import { app, BrowserWindow, ipcMain } from 'electron'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

let editor: BrowserWindow | null = null

function createEditorWindow() {
  const win = new BrowserWindow({
    width: 1600,
    height: 960,
    minWidth: 1100,
    minHeight: 680,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#0c0d10',
    title: 'LinCut',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  win.once('ready-to-show', () => win.show())
  win.on('maximize', () => win.webContents.send('win:maximized', true))
  win.on('unmaximize', () => win.webContents.send('win:maximized', false))
  if (process.env.VITE_DEV_SERVER_URL) win.loadURL(process.env.VITE_DEV_SERVER_URL)
  else win.loadFile(path.join(__dirname, '../dist/index.html'))
  return win
}

const fromEditor = (e: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) => BrowserWindow.fromWebContents(e.sender)

ipcMain.on('win:minimize', (e) => fromEditor(e)?.minimize())
ipcMain.on('win:toggle-maximize', (e) => {
  const w = fromEditor(e)
  if (!w) return
  if (w.isMaximized()) w.unmaximize()
  else w.maximize()
})
ipcMain.on('win:close', (e) => fromEditor(e)?.close())
ipcMain.on('win:set-fullscreen', (e, on: boolean) => fromEditor(e)?.setFullScreen(!!on))
ipcMain.on('win:set-title', (e, title: string) => fromEditor(e)?.setTitle(String(title)))
ipcMain.handle('win:is-maximized', (e) => fromEditor(e)?.isMaximized() ?? false)
ipcMain.handle('app:info', () => ({
  version: app.getVersion(),
  electron: process.versions.electron,
  chrome: process.versions.chrome,
  node: process.versions.node,
  platform: process.platform,
  ozone: app.commandLine.getSwitchValue('ozone-platform') || 'auto',
  isPackaged: app.isPackaged,
  test: process.env.LINCUT_TEST === '1',
  paths: { data: app.getPath('userData'), cache: app.getPath('sessionData'), config: app.getPath('userData'), projects: '' },
}))

app.whenReady().then(() => {
  editor = createEditorWindow()
})
app.on('window-all-closed', () => app.quit())
