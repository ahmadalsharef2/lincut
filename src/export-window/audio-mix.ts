// JS audio mixer (SPEC §9.4 step 2, D8): per-segment ffmpeg f32le decodes mixed in 10 s windows with the
// same gain function as the preview (clipGainAt, evaluated every 10 ms and linearly interpolated).
import type { ExportJob } from '../../shared/ipc'
import type { Ticks } from '../../shared/model/types'
import type { AudioPlanSegment } from '../../shared/render/plan/types'
import { TPS } from '../../shared/time'
import { buildAudioPlan } from '../../shared/render/plan/build-audio'
import { clipGainAt } from '../../shared/render/plan/gain'
import { buildAudioDecoderArgs } from '../../shared/ffmpeg-args/export'
import { fs } from './node'
import { ExactReader, ExportError, killProc, spawnTracked, type Tracked } from './procs'

const SR = 48000
const WINDOW = SR * 10
const GAIN_STEP = 480 // 10 ms

interface Active {
  seg: AudioPlanSegment
  s0: number // first timeline sample (relative to t0)
  s1: number // end sample (exclusive)
  proc: Tracked | null
  reader: ExactReader | null
}

export interface MixOptions {
  job: ExportJob
  t0: Ticks
  t1: Ticks
  outPath: string
  cancelled(): boolean
  onProgress(fraction: number): void
}

const toSample = (t: Ticks, t0: Ticks) => Math.round(((t - t0) / TPS) * SR)

/** Writes interleaved stereo f32le at 48 kHz covering [t0, t1). Returns the file path, or null when nothing is audible. */
export async function mixAudio(o: MixOptions): Promise<string | null> {
  const project = o.job.request.project
  const total = toSample(o.t1, o.t0)
  if (total <= 0) return null
  const segs: Active[] = []
  for (const seg of buildAudioPlan(project, o.t0, o.t1).segments) {
    const asset = project.assets[seg.assetId]
    if (!asset?.audio || seg.timelineEnd <= seg.timelineStart) continue
    const s0 = Math.max(0, toSample(seg.timelineStart, o.t0))
    const s1 = Math.min(total, toSample(seg.timelineEnd, o.t0))
    if (s1 > s0) segs.push({ seg, s0, s1, proc: null, reader: null })
  }
  if (!segs.length) return null

  const fd = fs.openSync(o.outPath, 'w')
  const mix = new Float32Array(WINDOW * 2)
  const tmp = new Float32Array(WINDOW * 2)
  const tmpBytes = new Uint8Array(tmp.buffer)
  const gainAt = (clipId: string, sample: number) => clipGainAt(project, clipId, o.t0 + Math.round((sample / SR) * TPS))

  const open = (a: Active) => {
    const asset = project.assets[a.seg.assetId]!
    const path = o.job.assets[a.seg.assetId]?.path ?? asset.path
    const startSec = a.seg.sourceStart / TPS + ((a.s0 - toSample(a.seg.timelineStart, o.t0)) / SR) * a.seg.rate
    const args = buildAudioDecoderArgs({
      path, seekSec: Math.max(0, startSec), durSec: ((a.s1 - a.s0) / SR) * a.seg.rate + 0.05,
      streamIndex: asset.audio!.streamIndex, rate: a.seg.rate, preservePitch: a.seg.preservePitch,
      channels: asset.audio!.channels,
    })
    a.proc = spawnTracked(o.job.ffmpeg, args)
    a.reader = new ExactReader(a.proc.proc.stdout, 4 * 1024 * 1024)
  }
  const close = (a: Active) => {
    if (a.proc) killProc(a.proc.proc)
    a.proc = null
    a.reader = null
  }

  try {
    for (let w0 = 0; w0 < total; w0 += WINDOW) {
      if (o.cancelled()) throw new ExportError('ECANCELLED', 'cancelled')
      const w1 = Math.min(total, w0 + WINDOW)
      mix.fill(0, 0, (w1 - w0) * 2)
      for (const a of segs) {
        const from = Math.max(a.s0, w0)
        const to = Math.min(a.s1, w1)
        if (to <= from) continue
        if (!a.proc) open(a)
        const n = to - from
        const view = tmpBytes.subarray(0, n * 8)
        const got = a.reader ? await a.reader.read(view) : 0
        if (got < view.length) view.fill(0, got - (got % 8)) // EOF: silence for the rest
        const clipId = a.seg.clipId
        for (let b = from; b < to; ) {
          const blockStart = b - (b % GAIN_STEP)
          const blockEnd = Math.min(to, blockStart + GAIN_STEP)
          const gA = gainAt(clipId, blockStart)
          const gB = gainAt(clipId, blockStart + GAIN_STEP)
          for (let s = b; s < blockEnd; s++) {
            const g = gA + ((gB - gA) * (s - blockStart)) / GAIN_STEP
            const src = (s - from) * 2
            const dst = (s - w0) * 2
            mix[dst] += tmp[src] * g
            mix[dst + 1] += tmp[src + 1] * g
          }
          b = blockEnd
        }
        if (to >= a.s1) close(a)
      }
      const len = (w1 - w0) * 2
      for (let i = 0; i < len; i++) {
        const v = mix[i]
        mix[i] = v > 1 ? 1 : v < -1 ? -1 : v
      }
      fs.writeSync(fd, new Uint8Array(mix.buffer, 0, len * 4))
      o.onProgress(w1 / total)
    }
  } finally {
    for (const a of segs) close(a)
    fs.closeSync(fd)
  }
  return o.outPath
}
