// Export job client: one global export:progress subscription, start/cancel/wait helpers and the
// startExport / waitExport test hooks (SPEC §4.2).
import type { ExportProgress, ExportRequest } from '../../../shared/ipc'
import type { Project } from '../../../shared/model/types'
import { registerTestHook } from '../../testing/hooks'
import { useProjectStore } from '../../store/project'

type Listener = (p: ExportProgress) => void

const latest = new Map<string, ExportProgress>()
const listeners = new Set<Listener>()
const waiters = new Map<string, ((p: ExportProgress) => void)[]>()
let unsub: (() => void) | null = null

export const isTerminal = (p: ExportProgress) => p.phase === 'done' || p.phase === 'error' || p.phase === 'cancelled'

function ensureSubscribed(): void {
  if (unsub || !window.lincut?.export) return
  unsub = window.lincut.export.onProgress((p) => {
    latest.set(p.jobId, p)
    for (const l of [...listeners]) l(p)
    if (isTerminal(p)) {
      const w = waiters.get(p.jobId)
      waiters.delete(p.jobId)
      w?.forEach((r) => r(p))
    }
  })
}

export function subscribeExport(l: Listener): () => void {
  ensureSubscribed()
  listeners.add(l)
  return () => listeners.delete(l)
}

export function latestProgress(jobId: string): ExportProgress | null {
  return latest.get(jobId) ?? null
}

export async function startExport(req: ExportRequest): Promise<{ jobId: string }> {
  ensureSubscribed()
  return window.lincut.export.start(req)
}

export function cancelExport(jobId: string): Promise<void> {
  return window.lincut.export.cancel(jobId)
}

/** Resolves with the terminal progress (done / error / cancelled) of a job. */
export function waitExport(jobId: string, timeoutMs = 10 * 60_000): Promise<ExportProgress> {
  ensureSubscribed()
  const done = latest.get(jobId)
  if (done && isTerminal(done)) return Promise.resolve(done)
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`export ${jobId} timed out`)), timeoutMs)
    const list = waiters.get(jobId) ?? []
    list.push((p) => {
      clearTimeout(timer)
      resolve(p)
    })
    waiters.set(jobId, list)
  })
}

/** Fills an export request from defaults: current project, 1080p H.264 MP4 at the canvas fps, Recommended. */
export function completeRequest(partial: Partial<ExportRequest> & { outputPath: string }, project?: Project | null): ExportRequest {
  const p = partial.project ?? project ?? useProjectStore.getState().project
  if (!p) throw new Error('no project is open')
  return {
    project: p,
    outputPath: partial.outputPath,
    container: partial.container ?? 'mp4',
    codec: partial.codec ?? 'h264',
    encoder: partial.encoder ?? 'auto',
    resolution: partial.resolution ?? 1080,
    fps: partial.fps ?? p.canvas.fps,
    bitrate: partial.bitrate ?? { mode: 'recommended' },
    audio: partial.audio ?? { enabled: true, kbps: 192 },
    range: partial.range ?? null,
  }
}

registerTestHook('startExport', (raw: unknown) => startExport(completeRequest(raw as Partial<ExportRequest> & { outputPath: string })))
registerTestHook('waitExport', (jobId: unknown, timeoutMs: unknown) =>
  waitExport(String(jobId), typeof timeoutMs === 'number' ? timeoutMs : undefined))
