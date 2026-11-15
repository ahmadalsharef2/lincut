// M0 preload: exposes the window-control and app-info slice of `window.lincut` (shared/ipc.ts LinCutApi).
// W2 replaces this with the full typed bridge from SPEC §11.
import { contextBridge, ipcRenderer } from 'electron'

const api = {
  app: {
    info: () => ipcRenderer.invoke('app:info'),
  },
  win: {
    minimize: () => ipcRenderer.send('win:minimize'),
    toggleMaximize: () => ipcRenderer.send('win:toggle-maximize'),
    close: () => ipcRenderer.send('win:close'),
    isMaximized: () => ipcRenderer.invoke('win:is-maximized'),
    setFullScreen: (on: boolean) => ipcRenderer.send('win:set-fullscreen', on),
    setTitle: (title: string) => ipcRenderer.send('win:set-title', title),
    onMaximizedChange: (cb: (maximized: boolean) => void) => {
      const listener = (_e: unknown, maximized: boolean) => cb(maximized)
      ipcRenderer.on('win:maximized', listener)
      return () => ipcRenderer.removeListener('win:maximized', listener)
    },
  },
}

contextBridge.exposeInMainWorld('lincut', api)
