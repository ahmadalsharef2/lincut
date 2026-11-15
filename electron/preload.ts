import { contextBridge } from 'electron'
contextBridge.exposeInMainWorld('lincut', { version: '0.1.0' })
