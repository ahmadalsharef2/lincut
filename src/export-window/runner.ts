// ExportRunner (SPEC §9.4): prepare → audio mix → per-frame plan/decode/render/readback/encode → finalize.
// Simplified per deadline mode: RGBA readback piped as `-pix_fmt rgba` (swscale converts with BT.709 tv range).
import type { EncoderId, ExportJob, ExportProgress } from '../../shared/ipc'
import type { Project, Ticks } from '../../shared/model/types'
import { ticksPerFrame } from '../../shared/time'
import { buildEncoderArgs, exportSize, partPath } from '../../shared/ffmpeg-args/export'
import { buildFramePlan } from '../../shared/render/plan/build-frame'
import { Compositor } from '../../shared/render/gl/compositor'
import { StaticSources } from '../../shared/render/gl/static-sources'
import { rendererInfo } from '../../shared/render/gl/context'
import { registerAllBundledFonts } from '../../shared/render/text/bundled-fonts'
import { fs, path } from './node'
import { ExportError, killAll } from './procs'
import { Encoder, EncoderFailure } from './encoder'
import { ExportSources } from './export-sources'
import { mixAudio } from './audio-mix'

export interface RunnerHooks {
  report(p: ExportProgress): void
  cancelled(): boolean
}

/** Frames written before an encoder failure stops counting as an "early" failure (fallback allowed). */
const FALLBACK_FRAMES = 30
/** LINCUT_EXPORT_YUV=1 switches to the compositor's packed yuv420p PBO readback (SPEC §9.5) instead of RGBA. */
const USE_YUV = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.LINCUT_EXPORT_YUV === '1'

export function projectEnd(project: Project): Ticks {
  let end = 0
  for (const c of Object.values(project.clips)) end = Math.max(end, c.start + c.duration)
  return end
}

async function loadFonts(project: Project): Promise<void> {
  const specs = new Set<string>()
  for (const c of Object.values(project.clips)) {
    if (c.type !== 'text') continue
    const s = c.style
    specs.add(`${s.italic ? 'italic ' : ''}${s.fontWeight || 400} 80px "${s.fontFamily}"`)
  }
  specs.add('400 80px "Noto Color Emoji"')
  const timeout = new Promise<void>((r) => setTimeout(r, 6000))
  await Promise.race([
    registerAllBundledFonts()
      .catch(() => [])
      .then(() => Promise.all([...specs].map((f) => document.fonts.load(f).catch(() => []))))
      .then(() => document.fonts.ready),
    timeout,
  ])
}

async function loadImage(job: ExportJob, assetId: string): Promise<ImageBitmap> {
  const p = job.assets[assetId]?.path ?? job.request.project.assets[assetId]?.path
  if (!p) throw new ExportError('ENOENT', `image asset ${assetId} not found`)
  const data = await fs.promises.readFile(p)
  return createImageBitmap(new Blob([new Uint8Array(data)]), { premultiplyAlpha: 'premultiply', colorSpaceConversion: 'default' })
}

function rmQuiet(p: string): void {
  try { fs.rmSync(p, { recursive: true, force: true }) } catch { /* ignore */ }
}

export async function runExport(job: ExportJob, hooks: RunnerHooks): Promise<string> {
  const req = job.request
  const project = req.project
  const { width, height } = exportSize(project.canvas, req.resolution)
  const fps = req.fps
  const tpf = ticksPerFrame(fps)
  const t0 = req.range?.start ?? 0
  const t1 = req.range?.end ?? projectEnd(project)
  if (t1 <= t0) throw new ExportError('EINVALID', 'Nothing to export: the timeline is empty')
  const total = Math.max(1, Math.ceil((t1 - t0) / tpf - 1e-9))
  const part = partPath(req.outputPath, req.container)

  let encoderId: EncoderId | null = job.encoderChain[0] ?? null
  let fellBackFrom: EncoderId | null = null
  const base = (): ExportProgress => ({
    jobId: job.jobId, phase: 'preparing', framesDone: 0, framesTotal: total, fps: 0, etaSec: null, progress: 0,
    encoder: encoderId, fellBackFrom, outputPath: req.outputPath, width, height, error: null,
  })
  const report = (p: Partial<ExportProgress>) => hooks.report({ ...base(), ...p })
  const checkCancel = () => {
    if (hooks.cancelled()) throw new ExportError('ECANCELLED', 'cancelled')
  }

  let compositor: Compositor | null = null
  let statics: StaticSources | null = null
  let sources: ExportSources | null = null
  try {
    /* ── 1. prepare ── */
    report({ phase: 'preparing', progress: 0 })
    fs.mkdirSync(job.tmpDir, { recursive: true })
    await loadFonts(project)
    checkCancel()
    const canvas = new OffscreenCanvas(width, height)
    const gl = canvas.getContext('webgl2', {
      alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: true,
      preserveDrawingBuffer: false, powerPreference: 'high-performance',
    }) as WebGL2RenderingContext | null
    if (!gl) throw new ExportError('EGL', 'WebGL2 is not available in the export window')
    const info = rendererInfo(gl)
    if (info.software) console.warn(`export: software WebGL renderer (${info.renderer}); export will be slow`)
    compositor = new Compositor(gl, { width, height, mode: 'export' })
    statics = new StaticSources(gl, (assetId: string) => loadImage(job, assetId))
    sources = new ExportSources(gl, job, statics, width, height)
    report({ phase: 'preparing', progress: 0.02 })

    /* ── 2. audio ── */
    let audioPath: string | null = null
    if (req.audio.enabled) {
      report({ phase: 'audio', progress: 0.02 })
      audioPath = await mixAudio({
        // Cover the full last frame so `-shortest` never trims video when duration is not frame-aligned.
        job, t0, t1: t0 + total * tpf, outPath: path.join(job.tmpDir, 'audio.f32'), cancelled: () => hooks.cancelled(),
        onProgress: (f) => report({ phase: 'audio', progress: 0.02 + 0.08 * f }),
      })
    }
    checkCancel()

    /* ── 3. video, with encoder fallback ── */
    const chain = job.encoderChain.length ? job.encoderChain : (['libx264'] as EncoderId[])
    for (let ci = 0; ; ci++) {
      encoderId = chain[ci]
      const encoder = new Encoder(job.ffmpeg, buildEncoderArgs({
        encoder: encoderId, width, height, fps, inputPixFmt: USE_YUV ? 'yuv420p' : 'rgba', audioPath, audioKbps: req.audio.kbps,
        bitrate: req.bitrate, container: req.container, outPath: part, vaapiDevice: null,
      }))
      const started = performance.now()
      let n = 0
      // One frame in flight: frame n is flushed to the pipe while frame n+1 is decoded and rendered.
      let pending: Promise<void> | null = null
      try {
        for (n = 0; n < total; n++) {
          checkCancel()
          const plan = buildFramePlan(project, t0 + n * tpf, 'export')
          await statics.prepare(plan)
          await sources.prepare(plan)
          compositor.render(plan, sources)
          const buf = USE_YUV ? await compositor.readYuv420() : compositor.readRgba()
          if (pending) await pending
          pending = encoder.write(buf)
          pending.catch(() => {}) // observed by the next await; avoids an "unhandled rejection" in between
          if (n % 10 === 9 || n === total - 1) {
            const el = (performance.now() - started) / 1000
            const rate = el > 0 ? (n + 1) / el : 0
            report({
              phase: 'video', framesDone: n + 1, fps: Math.round(rate * 10) / 10,
              etaSec: rate > 0 ? Math.round((total - n - 1) / rate) : null, progress: 0.1 + 0.89 * ((n + 1) / total),
            })
          }
        }
        if (pending) await pending
        report({ phase: 'finalizing', framesDone: total, progress: 0.99 })
        await encoder.finish()
        break
      } catch (e) {
        encoder.kill()
        if (hooks.cancelled()) throw new ExportError('ECANCELLED', 'cancelled')
        if (e instanceof EncoderFailure) {
          if (e.framesWritten < FALLBACK_FRAMES && n < FALLBACK_FRAMES + 2 && ci + 1 < chain.length) {
            console.warn(`export: ${encoderId} failed (${e.message}); falling back to ${chain[ci + 1]}\n${e.log}`)
            fellBackFrom = fellBackFrom ?? encoderId
            sources.reset()
            rmQuiet(part)
            continue
          }
          throw new ExportError('EFFMPEG', `${encoderId}: ${e.message}`, e.log)
        }
        throw e
      }
    }

    /* ── 4. finalize ── */
    fs.renameSync(part, req.outputPath)
    rmQuiet(job.tmpDir)
    report({ phase: 'done', framesDone: total, progress: 1, etaSec: 0 })
    return req.outputPath
  } catch (e) {
    killAll()
    rmQuiet(part)
    rmQuiet(job.tmpDir)
    if (e instanceof ExportError) throw e
    const err = e as Error
    throw new ExportError(hooks.cancelled() ? 'ECANCELLED' : 'EEXPORT', err?.message ?? String(e), err?.stack ?? '')
  } finally {
    try { sources?.dispose() } catch { /* ignore */ }
    try { statics?.dispose() } catch { /* ignore */ }
    try { compositor?.dispose() } catch { /* ignore */ }
  }
}
