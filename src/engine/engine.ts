import type { Clip, ID, MediaAsset, Project, Rational, Ticks } from '../../shared/model/types.ts'
import type { FramePlan, SourceRef, VisualLayer } from '../../shared/render/plan/types.ts'
import { buildFramePlan } from '../../shared/render/plan/build-frame.ts'
import { buildAudioPlan } from '../../shared/render/plan/build-audio.ts'
import { clipGainAt } from '../../shared/render/plan/gain.ts'
import { Compositor, StaticSources } from '../../shared/render/gl/compositor.ts'
import type { FrameSource, SourceTexture } from '../../shared/render/gl/compositor.ts'
import { dbToGain, frameFloor, frameRound, secToTicks, ticksPerFrame, ticksToSec } from '../../shared/time.ts'
import { useProjectStore } from '../store/project'
import { playheadStore } from '../store/playhead'
import { useMediaStore } from '../store/media'
import { MediaClock } from './clock'
import { DRIFT_SEC, MediaPool, type MediaEntry } from './media-pool'
import type { PreviewEngine, PreviewQuality, PreviewStats, PreviewViewport } from './types'

const DEFAULT_FPS: Rational = { num: 30, den: 1 }
const PREWARM_SEC = 1.0
/** Max time the clock waits for media elements to actually start after play/seek. */
const START_GATE_MS = 400
const QUALITY_DIV: Record<PreviewQuality, number> = { full: 1, half: 2, quarter: 4 }

interface Need {
  clipId: ID
  assetId: ID
  kind: 'video' | 'audio'
  sourceSec: number
  maxSec: number
  rate: number
  preservePitch: boolean
  /** Keys of the plan's video SourceRefs this element provides. */
  refKeys: string[]
  audible: boolean
}

export function projectDuration(p: Project): Ticks {
  let end = 0
  for (const c of Object.values(p.clips)) end = Math.max(end, c.start + c.duration)
  return end
}

const videoKey = (assetId: ID, sourceTime: Ticks) => `${assetId}|${Math.round(sourceTime)}`

function assetMaxSec(asset: MediaAsset | undefined): number {
  if (!asset) return 0
  const dur = ticksToSec(asset.duration)
  const fps = asset.video?.fps && asset.video.fps.num > 0 ? asset.video.fps.num / asset.video.fps.den : 30
  return Math.max(0, dur - (asset.video ? 1 / fps : 0.01))
}

function clipRate(clip: Clip | undefined): number {
  if (clip && (clip.type === 'video' || clip.type === 'audio')) return clip.speed?.rate || 1
  return 1
}

function pitchOf(clip: Clip | undefined): boolean {
  return clip && (clip.type === 'video' || clip.type === 'audio') ? clip.speed?.preservePitch !== false : true
}

function fallbackGain(project: Project, clip: Clip): number {
  if (clip.type !== 'video' && clip.type !== 'audio') return 0
  const track = project.tracks[clip.trackId]
  if (!clip.enabled || clip.muted || track?.muted) return 0
  return dbToGain(clip.volumeDb ?? 0)
}

function collectVideoLayers(plan: FramePlan): VisualLayer[] {
  const out: VisualLayer[] = []
  const push = (l: VisualLayer | null) => {
    if (l && l.source.kind === 'video') out.push(l)
  }
  if (plan.background.kind === 'blur') push(plan.background.source)
  for (const l of plan.layers) {
    if (l.kind === 'visual') push(l)
    else if (l.kind === 'transition') {
      push(l.from)
      push(l.to)
    }
  }
  return out
}

export class PreviewEngineImpl implements PreviewEngine {
  private canvas: HTMLCanvasElement | null = null
  private gl: WebGL2RenderingContext | null = null
  private compositor: Compositor | null = null
  private statics: StaticSources | null = null
  private readonly clock = new MediaClock()
  private readonly pool = new MediaPool(
    () => this.clock.audio(),
    () => this.clock.masterGain(),
  )
  private _playing = false
  private shuttleRate = 1
  private quality: PreviewQuality = 'full'
  private raf = 0
  private frameNo = 0
  private busy = false
  private pendingRender = false
  private renderScheduled = false
  private forceSeek = false
  /** Holds the clock at `t` until the active elements are really playing (keeps playhead, picture and sound together). */
  private startGate: { t: Ticks; since: number } | null = null
  private lastT: Ticks = 0
  private skimT: Ticks | null = null
  private backingW = 0
  private backingH = 0
  private lastPlan: FramePlan | null = null
  private readonly frameMap = new Map<string, SourceTexture>()
  private readonly endedCbs = new Set<() => void>()
  private readonly renderedCbs = new Set<() => void>()
  private unsubs: (() => void)[] = []
  private ro: ResizeObserver | null = null
  private loggedErrors = new Set<string>()
  private stats: PreviewStats = { fps: 0, lateFrames: 0, decodeQueue: 0, avDriftMs: 0, renderMs: 0 }
  private fpsStamps: number[] = []

  private readonly frameSource: FrameSource = {
    get: (ref: SourceRef): SourceTexture | null => {
      if (ref.kind === 'video') {
        const hit = this.frameMap.get(videoKey(ref.assetId, ref.sourceTime))
        if (hit) return hit
        for (const [k, v] of this.frameMap) if (k.startsWith(`${ref.assetId}|`)) return v
        return null
      }
      return this.statics?.get(ref) ?? null
    },
  }

  constructor() {
    this.pool.onReady = () => {
      if (!this._playing) this.requestRender()
    }
  }

  get playing(): boolean {
    return this._playing
  }

  /* ───────────── lifecycle ───────────── */

  attach(canvas: HTMLCanvasElement): void {
    if (this.canvas === canvas && this.gl) return
    this.detach()
    this.canvas = canvas
    canvas.addEventListener('webglcontextlost', this.onContextLost)
    canvas.addEventListener('webglcontextrestored', this.onContextRestored)
    this.initGl()
    this.ro = new ResizeObserver(() => this.requestRender())
    this.ro.observe(canvas)
    this.unsubs.push(
      useProjectStore.subscribe((s, prev) => {
        if (s.project === prev.project) return
        if (!s.project) {
          this.pause()
          this.pool.dispose()
          this.lastPlan = null
        }
        if (!this._playing) this.requestRender()
      }),
      playheadStore.subscribe((s, prev) => {
        if (!this._playing && s.t !== prev.t) this.requestRender()
      }),
      useMediaStore.subscribe((s, prev) => {
        if (s.derived !== prev.derived && !this._playing) this.requestRender()
      }),
    )
    this.lastT = playheadStore.getState().t
    this.requestRender()
  }

  detach(): void {
    if (!this.canvas) return
    this.pause()
    if (this.raf) cancelAnimationFrame(this.raf)
    this.raf = 0
    for (const u of this.unsubs) u()
    this.unsubs = []
    this.ro?.disconnect()
    this.ro = null
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost)
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored)
    this.disposeGl()
    this.pool.dispose()
    this.canvas = null
    this.gl = null
    this.lastPlan = null
  }

  private initGl(): void {
    const canvas = this.canvas
    if (!canvas) return
    const gl = canvas.getContext('webgl2', {
      alpha: false, antialias: false, premultipliedAlpha: true, preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
    })
    if (!gl) {
      this.logOnce('nogl', 'WebGL2 is not available for the preview')
      return
    }
    this.gl = gl
    const { w, h } = this.backingSize()
    canvas.width = w
    canvas.height = h
    this.backingW = w
    this.backingH = h
    try {
      this.compositor = new Compositor(gl, { width: w, height: h, mode: 'preview' })
    } catch (err) {
      this.logOnce('compositor', 'Compositor init failed', err)
    }
    try {
      this.statics = new StaticSources(gl, loadImage)
    } catch (err) {
      this.logOnce('statics', 'StaticSources init failed', err)
    }
  }

  private disposeGl(): void {
    try {
      this.compositor?.dispose()
      this.statics?.dispose()
    } catch {
      // context may be gone
    }
    this.compositor = null
    this.statics = null
    this.pool.dropTextures()
    this.frameMap.clear()
  }

  private readonly onContextLost = (e: Event) => {
    e.preventDefault()
    this.compositor = null
    this.statics = null
    this.pool.dropTextures()
    this.frameMap.clear()
  }

  private readonly onContextRestored = () => {
    this.initGl()
    this.requestRender()
  }

  /* ───────────── transport ───────────── */

  play(): void {
    const project = this.project()
    if (!project) return
    const dur = projectDuration(project)
    if (dur <= 0) return
    const tpf = ticksPerFrame(project.canvas.fps)
    let t = playheadStore.getState().t
    if (this.shuttleRate > 0 && t >= dur - tpf) t = 0
    this.clock.resume()
    this.clock.start(ticksToSec(t), this.shuttleRate)
    this.startGate = this.shuttleRate > 0 ? { t, since: performance.now() } : null
    this._playing = true
    this.forceSeek = true
    this.lastT = t
    playheadStore.setState({ playing: true, t })
    if (!this.raf) this.raf = requestAnimationFrame(this.tick)
  }

  pause(): void {
    if (!this._playing) return
    this.startGate = null
    this._playing = false
    this.shuttleRate = 1
    if (this.raf) cancelAnimationFrame(this.raf)
    this.raf = 0
    this.pool.pauseAll()
    playheadStore.setState({ playing: false, t: this.lastT })
    this.requestRender()
  }

  toggle(): void {
    if (this._playing) this.pause()
    else {
      this.shuttleRate = 1
      this.play()
    }
  }

  seek(t: Ticks): void {
    const project = this.project()
    const fps = project?.canvas.fps ?? DEFAULT_FPS
    const dur = project ? projectDuration(project) : 0
    const ts = Math.min(Math.max(0, frameRound(Number.isFinite(t) ? t : 0, fps)), Math.max(0, dur))
    this.lastT = ts
    if (this._playing) {
      this.clock.start(ticksToSec(ts), this.shuttleRate)
      if (this.shuttleRate > 0) this.startGate = { t: ts, since: performance.now() }
      this.forceSeek = true
    }
    playheadStore.setState({ t: ts })
    if (!this._playing) this.requestRender()
  }

  step(frames: number): void {
    const project = this.project()
    if (!project) return
    if (this._playing) this.pause()
    this.seek(playheadStore.getState().t + frames * ticksPerFrame(project.canvas.fps))
  }

  shuttle(dir: -1 | 0 | 1): void {
    if (dir === 0) {
      this.pause()
      return
    }
    const cur = this._playing ? this.shuttleRate : 0
    const next = dir > 0 ? (cur >= 1 ? Math.min(8, cur * 2) : 1) : cur <= -1 ? Math.max(-8, cur * 2) : -1
    this.shuttleRate = next
    if (!this._playing) this.play()
    else {
      this.startGate = null
      this.clock.start(ticksToSec(this.lastT), next)
      this.forceSeek = true
    }
  }

  skim(t: Ticks | null): void {
    this.skimT = t
    playheadStore.setState({ skimT: t })
    if (!this._playing) this.requestRender()
  }

  setQuality(q: PreviewQuality): void {
    if (q === this.quality) return
    this.quality = q
    this.requestRender()
  }

  onEnded(cb: () => void): () => void {
    this.endedCbs.add(cb)
    return () => {
      this.endedCbs.delete(cb)
    }
  }

  /* ───────────── extra API used by the player panel (src/ui/player) ───────────── */

  /** Last rendered plan (gizmo hit-testing). */
  getLastPlan(): FramePlan | null {
    return this.lastPlan
  }

  /** Raster size of a text/emoji/image source as uploaded by StaticSources, if ready. */
  getSourceSize(ref: SourceRef): { w: number; h: number } | null {
    const tex = ref.kind === 'video' ? this.frameSource.get(ref) : this.statics?.get(ref) ?? null
    if (!tex) return null
    // W4 extension: text rasterized at another scale reports its size in canvas px.
    const cs = (tex as { canvasSize?: { w: number; h: number } }).canvasSize
    return cs && cs.w > 0 ? { w: cs.w, h: cs.h } : { w: tex.width, h: tex.height }
  }

  /** Output px per canvas px of the current preview backing store. */
  getOutputScale(): number {
    const project = this.project()
    return project && this.backingW > 0 ? this.backingW / project.canvas.width : 1
  }

  /** Called after every rendered frame. */
  onRendered(cb: () => void): () => void {
    this.renderedCbs.add(cb)
    return () => {
      this.renderedCbs.delete(cb)
    }
  }

  getViewport(): PreviewViewport {
    const canvas = this.canvas
    const project = this.project()
    if (!canvas || !project) return { scale: 1, offsetX: 0, offsetY: 0, width: 0, height: 0 }
    const r = canvas.getBoundingClientRect()
    return { scale: r.width / project.canvas.width, offsetX: r.left, offsetY: r.top, width: r.width, height: r.height }
  }

  getStats(): PreviewStats {
    return { ...this.stats, decodeQueue: this.pool.pendingSeeks }
  }

  /**
   * Diagnostics/tests: level of what the preview is sending to the speakers, measured on the
   * master bus for `ms` milliseconds (AnalyserNode is an automatic pull node, so it needs no output).
   */
  async measureAudio(ms = 500): Promise<{ state: string; rmsDb: number; peak: number }> {
    const ctx = this.clock.audio()
    const master = this.clock.masterGain()
    if (!ctx || !master) return { state: 'unavailable', rmsDb: -Infinity, peak: 0 }
    const an = ctx.createAnalyser()
    an.fftSize = 2048
    master.connect(an)
    const buf = new Float32Array(an.fftSize)
    let sum = 0
    let n = 0
    let peak = 0
    const t0 = performance.now()
    try {
      while (performance.now() - t0 < ms) {
        await new Promise((r) => setTimeout(r, 40))
        an.getFloatTimeDomainData(buf)
        for (let i = 0; i < buf.length; i++) {
          const v = buf[i]
          sum += v * v
          if (Math.abs(v) > peak) peak = Math.abs(v)
        }
        n += buf.length
      }
    } finally {
      try {
        master.disconnect(an)
      } catch {
        // already disconnected
      }
    }
    const rms = n ? Math.sqrt(sum / n) : 0
    return { state: ctx.state, rmsDb: rms > 0 ? 20 * Math.log10(rms) : -Infinity, peak }
  }

  async renderStill(t: Ticks, size?: { width: number; height: number }): Promise<{ width: number; height: number; rgba: Uint8Array }> {
    const project = this.project()
    if (!project || !this.canvas || !this.gl || !this.compositor) throw new Error('preview is not attached')
    if (this._playing) this.pause()
    while (this.busy) await new Promise((r) => setTimeout(r, 8))
    this.busy = true
    const gl = this.gl
    const compositor = this.compositor
    const width = Math.max(2, Math.round(size?.width ?? project.canvas.width))
    const height = Math.max(2, Math.round(size?.height ?? project.canvas.height))
    try {
      const plan = await this.prepareAt(project, t)
      // Compositor.readRgba() reads its accumulator, so the visible canvas keeps its size (no flash).
      compositor.resize(width, height)
      if (plan) compositor.render(plan, this.frameSource)
      else clearGl(gl)
      let rgba: Uint8Array
      try {
        rgba = compositor.readRgba()
      } catch {
        rgba = readDefaultFramebuffer(gl, width, height)
      }
      return { width, height, rgba }
    } finally {
      this.backingW = -1
      this.busy = false
      this.requestRender()
    }
  }

  async samplePixel(canvasX: number, canvasY: number): Promise<[number, number, number]> {
    const project = this.project()
    if (!project) return [0, 0, 0]
    const still = await this.renderStill(playheadStore.getState().t)
    const x = Math.min(still.width - 1, Math.max(0, Math.round(canvasX)))
    const y = Math.min(still.height - 1, Math.max(0, Math.round(canvasY)))
    const i = (y * still.width + x) * 4
    return [still.rgba[i] ?? 0, still.rgba[i + 1] ?? 0, still.rgba[i + 2] ?? 0]
  }

  /** Re-render the current frame (paused) on the next animation frame. */
  requestRender(): void {
    if (this._playing && this.shuttleRate > 0) return
    if (this.renderScheduled) return
    this.renderScheduled = true
    requestAnimationFrame(() => {
      this.renderScheduled = false
      void this.renderPaused()
    })
  }

  /* ───────────── internals ───────────── */

  private project(): Project | null {
    return useProjectStore.getState().project ?? null
  }

  private urlFor(assetId: ID): string {
    const d = useMediaStore.getState().derived?.[assetId]
    return d?.preview?.url ?? `media://asset/${assetId}/preview`
  }

  /** Recreate an element when its asset's preview file changes state (transcode finished, relinked…). */
  private versionFor(assetId: ID): string {
    const d = useMediaStore.getState().derived?.[assetId]
    return d ? `${d.preview?.source ?? ''}|${d.preview?.status ?? ''}|${d.missing ? 1 : 0}` : ''
  }

  private ensureEntry(clipId: ID, assetId: ID, kind: 'video' | 'audio', frameNo: number): MediaEntry {
    return this.pool.ensure(clipId, assetId, kind, this.urlFor(assetId), frameNo, this.versionFor(assetId))
  }

  private backingSize(): { w: number; h: number } {
    const canvas = this.canvas
    const project = this.project()
    const cw = project?.canvas.width ?? 1920
    const ch = project?.canvas.height ?? 1080
    const cssW = canvas?.clientWidth ?? 0
    const cssH = canvas?.clientHeight ?? 0
    if (cssW <= 0 || cssH <= 0) return { w: 2, h: 2 }
    const dpr = window.devicePixelRatio || 1
    let w = cssW * dpr
    let h = cssH * dpr
    const cap = Math.min(1, cw / w, ch / h)
    w *= cap
    h *= cap
    const div = QUALITY_DIV[this.quality]
    return { w: Math.max(2, Math.round(w / div)), h: Math.max(2, Math.round(h / div)) }
  }

  private resizeIfNeeded(): void {
    const canvas = this.canvas
    if (!canvas) return
    const { w, h } = this.backingSize()
    if (w === this.backingW && h === this.backingH && canvas.width === w && canvas.height === h) return
    canvas.width = w
    canvas.height = h
    this.backingW = w
    this.backingH = h
    try {
      this.compositor?.resize(w, h)
    } catch (err) {
      this.logOnce('resize', 'compositor.resize failed', err)
    }
  }

  private buildPlan(project: Project, t: Ticks): FramePlan | null {
    try {
      return buildFramePlan(project, t, 'preview')
    } catch (err) {
      this.logOnce('plan', 'buildFramePlan failed', err)
      return null
    }
  }

  /** Which media elements are needed at t (picture from the frame plan, sound from the audio plan). */
  private collect(project: Project, plan: FramePlan | null, t: Ticks): Map<ID, Need> {
    const needs = new Map<ID, Need>()
    if (plan) {
      for (const layer of collectVideoLayers(plan)) {
        const ref = layer.source
        if (ref.kind !== 'video') continue
        const key = videoKey(ref.assetId, ref.sourceTime)
        const prev = needs.get(layer.clipId)
        if (prev) {
          prev.refKeys.push(key)
          continue
        }
        const clip = project.clips[layer.clipId]
        needs.set(layer.clipId, {
          clipId: layer.clipId,
          assetId: ref.assetId,
          kind: 'video',
          sourceSec: ticksToSec(ref.sourceTime),
          maxSec: assetMaxSec(project.assets[ref.assetId]),
          rate: clipRate(clip),
          preservePitch: pitchOf(clip),
          refKeys: [key],
          audible: false,
        })
      }
    }
    for (const seg of this.audioSegments(project, t)) {
      const existing = needs.get(seg.clipId)
      if (existing) {
        existing.audible = true
        continue
      }
      const clip = project.clips[seg.clipId]
      needs.set(seg.clipId, {
        clipId: seg.clipId,
        assetId: seg.assetId,
        kind: clip?.type === 'video' ? 'video' : 'audio',
        sourceSec: ticksToSec(seg.sourceStart + (t - seg.timelineStart) * seg.rate),
        maxSec: assetMaxSec(project.assets[seg.assetId]),
        rate: seg.rate || 1,
        preservePitch: pitchOf(clip),
        refKeys: [],
        audible: true,
      })
    }
    return needs
  }

  private audioSegments(project: Project, t: Ticks) {
    const tpf = ticksPerFrame(project.canvas.fps)
    try {
      return buildAudioPlan(project, t, t + tpf).segments.filter((s) => s.timelineStart <= t && t < s.timelineEnd)
    } catch (err) {
      this.logOnce('audioplan', 'buildAudioPlan failed; using direct clip mapping', err)
      const segs: { clipId: ID; assetId: ID; timelineStart: Ticks; timelineEnd: Ticks; sourceStart: Ticks; rate: number }[] = []
      for (const c of Object.values(project.clips)) {
        if ((c.type !== 'video' && c.type !== 'audio') || !c.enabled) continue
        if (c.start <= t && t < c.start + c.duration) {
          segs.push({ clipId: c.id, assetId: c.assetId, timelineStart: c.start, timelineEnd: c.start + c.duration, sourceStart: c.sourceIn, rate: c.speed?.rate || 1 })
        }
      }
      return segs
    }
  }

  private gainFor(project: Project, need: Need, t: Ticks): number {
    if (!need.audible) return 0
    if (this.shuttleRate < 0 || this.shuttleRate > 2) return 0
    const clip = project.clips[need.clipId]
    if (!clip || t < clip.start || t >= clip.start + clip.duration) return 0
    try {
      return clipGainAt(project, need.clipId, t)
    } catch {
      return fallbackGain(project, clip)
    }
  }

  private publish(e: MediaEntry, need: Need): boolean {
    if (!e.tex || e.texW === 0) return false
    const tex: SourceTexture = { kind: 'rgba', tex: e.tex, width: e.texW, height: e.texH, premultiplied: false }
    for (const k of need.refKeys) this.frameMap.set(k, tex)
    return true
  }

  private readonly tick = () => {
    this.raf = 0
    if (!this._playing) return
    this.raf = requestAnimationFrame(this.tick)
    if (this.busy) return
    const project = this.project()
    if (!project) {
      this.pause()
      return
    }
    const fps = project.canvas.fps
    const tpf = ticksPerFrame(fps)
    const dur = projectDuration(project)
    const gate = this.shuttleRate > 0 ? this.startGate : null
    const tNow = gate ? gate.t : secToTicks(this.clock.now())
    if (this.shuttleRate > 0 && tNow >= dur) {
      this.finish(Math.max(0, dur - tpf))
      return
    }
    if (this.shuttleRate < 0 && tNow <= 0) {
      this.lastT = 0
      this.pause()
      return
    }
    const t = Math.max(0, frameFloor(tNow, fps))
    this.lastT = t
    playheadStore.setState({ t })

    if (this.shuttleRate < 0) {
      // Reverse shuttle: step frames with exact seeks, no audio (best effort, SPEC §8.3).
      this.busy = true
      void this.prepareAt(project, t)
        .then((plan) => this.draw(plan))
        .finally(() => {
          this.busy = false
        })
      return
    }

    const plan = this.buildPlan(project, t)
    const needs = this.collect(project, plan, t)
    const frameNo = ++this.frameNo
    const ctx = this.clock.audio()
    this.frameMap.clear()
    let maxDrift = 0
    let late = 0
    let allRunning = true
    const threshold = this.forceSeek ? 0.02 : gate ? Number.POSITIVE_INFINITY : DRIFT_SEC
    for (const need of needs.values()) {
      const e = this.ensureEntry(need.clipId, need.assetId, need.kind, frameNo)
      const drift = this.pool.syncPlaying(e, need.sourceSec, need.rate * this.shuttleRate, need.maxSec, threshold, need.preservePitch)
      // Broken elements never hold the start gate.
      if ((e.el.paused || e.el.seeking || e.el.readyState < 3) && !e.error) allRunning = false
      maxDrift = Math.max(maxDrift, Math.abs(drift))
      this.pool.setGain(e, this.gainFor(project, need, t), ctx)
      if (need.refKeys.length && this.gl) {
        if (!this.pool.upload(this.gl, e) || !this.publish(e, need)) late++
        else if (e.el.readyState < 2) late++
      }
    }
    this.forceSeek = false
    if (gate && (allRunning || performance.now() - gate.since > START_GATE_MS)) {
      this.startGate = null
      this.clock.start(ticksToSec(gate.t), this.shuttleRate)
    }
    this.prewarm(project, t, frameNo)
    this.pool.sweep(frameNo, (id) => !!project.clips[id])
    this.stats.avDriftMs = maxDrift * 1000
    this.stats.lateFrames += late

    const statics = this.statics
    if (plan && statics) {
      this.busy = true
      statics
        .prepare(plan)
        .catch((err) => this.logOnce('prepare', 'StaticSources.prepare failed', err))
        .then(() => {
          if (this._playing) this.draw(plan)
        })
        .finally(() => {
          this.busy = false
        })
    } else this.draw(plan)
  }

  private finish(endT: Ticks): void {
    this.startGate = null
    this._playing = false
    this.shuttleRate = 1
    if (this.raf) cancelAnimationFrame(this.raf)
    this.raf = 0
    this.pool.pauseAll()
    this.lastT = endT
    playheadStore.setState({ playing: false, t: endT })
    this.requestRender()
    for (const cb of [...this.endedCbs]) {
      try {
        cb()
      } catch (err) {
        console.error(err)
      }
    }
  }

  /** Pre-position elements of clips that start within the lookahead window. */
  private prewarm(project: Project, t: Ticks, frameNo: number): void {
    const horizon = t + secToTicks(PREWARM_SEC)
    let lead: Map<ID, Ticks> | null = null
    for (const clip of Object.values(project.clips)) {
      if ((clip.type !== 'video' && clip.type !== 'audio') || !clip.enabled) continue
      if (clip.start <= t || clip.start - secToTicks(5) > horizon) continue
      if (!lead) {
        lead = new Map()
        for (const tr of Object.values(project.transitions)) lead.set(tr.toClipId, Math.round(tr.duration / 2))
      }
      const early = lead.get(clip.id) ?? 0
      const first = clip.start - early
      if (first <= t || first > horizon) continue
      const asset = project.assets[clip.assetId]
      if (!asset) continue
      const rate = clip.speed?.rate || 1
      const e = this.ensureEntry(clip.id, clip.assetId, clip.type === 'video' ? 'video' : 'audio', frameNo)
      this.pool.prewarm(e, ticksToSec(clip.sourceIn - early * rate), assetMaxSec(asset))
    }
  }

  /** Paused path: exact seeks (await 'seeked', ≤ 300 ms), uploads, static sources. */
  private async prepareAt(project: Project, t: Ticks): Promise<FramePlan | null> {
    const plan = this.buildPlan(project, t)
    const needs = this.collect(project, plan, t)
    const frameNo = ++this.frameNo
    const waits: Promise<void>[] = []
    const entries: [MediaEntry, Need][] = []
    for (const need of needs.values()) {
      const e = this.ensureEntry(need.clipId, need.assetId, need.kind, frameNo)
      this.pool.setGain(e, 0, this.clock.audio())
      const w = this.pool.syncPaused(e, need.sourceSec, need.maxSec)
      if (need.refKeys.length) {
        waits.push(w)
        entries.push([e, need])
      }
    }
    this.pool.sweep(frameNo, (id) => !!project.clips[id])
    await Promise.all(waits)
    this.frameMap.clear()
    const gl = this.gl
    if (gl) {
      for (const [e, need] of entries) {
        this.pool.upload(gl, e)
        this.publish(e, need)
      }
    }
    if (plan && this.statics) {
      try {
        await this.statics.prepare(plan)
      } catch (err) {
        this.logOnce('prepare', 'StaticSources.prepare failed', err)
      }
    }
    return plan
  }

  private async renderPaused(): Promise<void> {
    if (this.busy) {
      this.pendingRender = true
      return
    }
    if (this._playing && this.shuttleRate > 0) return
    this.busy = true
    try {
      do {
        this.pendingRender = false
        const project = this.project()
        if (!project || !this.gl) {
          if (this.gl) {
            this.resizeIfNeeded()
            clearGl(this.gl)
          }
          break
        }
        const t = this.skimT ?? playheadStore.getState().t
        const plan = await this.prepareAt(project, t)
        if (this._playing && this.shuttleRate > 0) break
        this.draw(plan)
      } while (this.pendingRender)
    } finally {
      this.busy = false
    }
  }

  private draw(plan: FramePlan | null): void {
    const gl = this.gl
    if (!gl) return
    this.resizeIfNeeded()
    const t0 = performance.now()
    if (!plan || !this.compositor) clearGl(gl)
    else {
      try {
        this.compositor.render(plan, this.frameSource)
      } catch (err) {
        this.logOnce('render', 'compositor.render failed', err)
        clearGl(gl)
      }
    }
    this.stats.renderMs = performance.now() - t0
    this.lastPlan = plan
    const now = performance.now()
    this.fpsStamps.push(now)
    while (this.fpsStamps.length && this.fpsStamps[0]! < now - 1000) this.fpsStamps.shift()
    this.stats.fps = this.fpsStamps.length
    for (const cb of this.renderedCbs) cb()
  }

  private logOnce(key: string, msg: string, err?: unknown): void {
    if (this.loggedErrors.has(key)) return
    this.loggedErrors.add(key)
    console.error(`[preview] ${msg}`, err ?? '')
  }
}

async function loadImage(assetId: string): Promise<ImageBitmap> {
  const res = await fetch(`media://asset/${assetId}/original`)
  if (!res.ok) throw new Error(`image ${assetId}: HTTP ${res.status}`)
  return createImageBitmap(await res.blob())
}

function clearGl(gl: WebGL2RenderingContext): void {
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight)
  gl.clearColor(0, 0, 0, 1)
  gl.clear(gl.COLOR_BUFFER_BIT)
}

/** Top-down RGBA readback of the default framebuffer (fallback when the compositor cannot read back). */
function readDefaultFramebuffer(gl: WebGL2RenderingContext, width: number, height: number): Uint8Array {
  const w = Math.min(width, gl.drawingBufferWidth)
  const h = Math.min(height, gl.drawingBufferHeight)
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  const buf = new Uint8Array(w * h * 4)
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf)
  const out = new Uint8Array(w * h * 4)
  const row = w * 4
  for (let y = 0; y < h; y++) out.set(buf.subarray((h - 1 - y) * row, (h - y) * row), y * row)
  return out
}
