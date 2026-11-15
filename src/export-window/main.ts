// Export window entry (hidden, Node-enabled BrowserWindow loading export.html?job=<id>).
import type { ExportJob, ExportProgress } from '../../shared/ipc'
import { ipcRenderer } from './node'
import { ExportError, killAll } from './procs'
import { runExport } from './runner'

async function main(): Promise<void> {
  const jobId = new URLSearchParams(location.search).get('job') ?? ''
  let cancelled = false
  ipcRenderer.on('exportwin:cancel', () => {
    cancelled = true
    killAll()
  })
  window.addEventListener('beforeunload', () => killAll())

  const job = (await ipcRenderer.invoke('exportwin:ready', { jobId })) as ExportJob
  try {
    const outputPath = await runExport(job, {
      report: (p: ExportProgress) => ipcRenderer.send('exportwin:progress', p),
      cancelled: () => cancelled,
    })
    ipcRenderer.send('exportwin:done', { jobId: job.jobId, outputPath })
  } catch (e) {
    killAll()
    const err = e instanceof ExportError ? e : new ExportError('EEXPORT', String((e as Error)?.message ?? e), String((e as Error)?.stack ?? ''))
    const code = cancelled ? 'ECANCELLED' : err.code
    if (code !== 'ECANCELLED') console.error(`export failed: ${err.message}\n${err.log}`)
    ipcRenderer.send('exportwin:error', { jobId: job.jobId, code, message: err.message, log: err.log })
  }
}

void main().catch((e) => console.error('export window failed to start', e))
