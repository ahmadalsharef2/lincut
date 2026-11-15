// Node modules for the export window (nodeIntegration: true, contextIsolation: false).
// Reached through window.require so Vite never tries to bundle them (SPEC §2.2).
import type * as ChildProcessNs from 'node:child_process'
import type * as FsNs from 'node:fs'
import type * as PathNs from 'node:path'
import type { IpcRenderer } from 'electron'

type NodeRequire = (id: string) => unknown
const nodeRequire = (globalThis as unknown as { require?: NodeRequire }).require
if (!nodeRequire) throw new Error('export window requires nodeIntegration')

export const childProcess = nodeRequire('child_process') as typeof ChildProcessNs
export const fs = nodeRequire('fs') as typeof FsNs
export const path = nodeRequire('path') as typeof PathNs
export const ipcRenderer = (nodeRequire('electron') as { ipcRenderer: IpcRenderer }).ipcRenderer

export type ChildProcess = ChildProcessNs.ChildProcess
export type ChildProcessByStdio = ChildProcessNs.ChildProcessWithoutNullStreams
