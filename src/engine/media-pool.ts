import type { ID } from '../../shared/model/types.ts'

/**
 * One HTMLMediaElement per (assetId, clipId) — DEADLINE simplification of SPEC §8 (no WebCodecs yet).
 * Video elements feed both the picture (texImage2D → RGBA texture) and the clip's audio
 * (MediaElementAudioSourceNode → GainNode → master). Audio-only clips use HTMLAudioElement.
 */
export interface MediaEntry {
  clipId: ID
  assetId: ID
  kind: 'video' | 'audio'
  url: string
  /** Derived-preview state the element was created for; a change (e.g. transcode finished) recreates it. */
  version: string
  el: HTMLVideoElement | HTMLAudioElement
  node: MediaElementAudioSourceNode | null
  gain: GainNode | null
  tex: WebGLTexture | null
  texW: number
  texH: number
  texGl: WebGL2RenderingContext | null
  lastUsed: number
  /** Source second the element was pre-positioned at (lookahead), to avoid repeated seeks. */
  prewarmAt: number
  error: string | null
}

const MAX_ENTRIES = 14
export const DRIFT_SEC = 0.15
const SEEK_TIMEOUT_MS = 300
/** Seek slightly past the requested time so float rounding never lands on the previous frame. */
const SEEK_EPS = 0.001

export class MediaPool {
  private entries = new Map<string, MediaEntry>()
  private seeks = 0
  /** Called when an element finished loading/seeking while nothing was waiting for it. */
  onReady: (() => void) | null = null

  constructor(
    private readonly audio: () => AudioContext | null,
    private readonly master: () => GainNode | null,
  ) {}

  get pendingSeeks(): number {
    return this.seeks
  }

  all(): IterableIterator<MediaEntry> {
    return this.entries.values()
  }

  get(clipId: ID): MediaEntry | undefined {
    return this.entries.get(clipId)
  }

  ensure(clipId: ID, assetId: ID, kind: 'video' | 'audio', url: string, frameNo: number, version = ''): MediaEntry {
    const existing = this.entries.get(clipId)
    if (existing && existing.assetId === assetId && existing.url === url && existing.kind === kind && existing.version === version) {
      existing.lastUsed = frameNo
      return existing
    }
    if (existing) this.release(existing)
    const el = kind === 'video' ? document.createElement('video') : document.createElement('audio')
    el.crossOrigin = 'anonymous'
    el.preload = 'auto'
    el.muted = false
    if (el instanceof HTMLVideoElement) el.playsInline = true
    const entry: MediaEntry = {
      clipId, assetId, kind, url, version, el, node: null, gain: null,
      tex: null, texW: 0, texH: 0, texGl: null, lastUsed: frameNo, prewarmAt: -1, error: null,
    }
    const ready = () => this.onReady?.()
    el.addEventListener('loadeddata', ready)
    el.addEventListener('seeked', ready)
    el.addEventListener('error', () => {
      entry.error = el.error?.message || `media error ${el.error?.code ?? ''}`
      console.warn('[preview] media element error', url, entry.error)
    })
    const ctx = this.audio()
    const master = this.master()
    if (ctx && master) {
      try {
        entry.node = ctx.createMediaElementSource(el)
        entry.gain = ctx.createGain()
        entry.gain.gain.value = 0
        entry.node.connect(entry.gain)
        entry.gain.connect(master)
      } catch (err) {
        console.warn('[preview] audio routing failed', err)
      }
    }
    el.src = url
    this.entries.set(clipId, entry)
    this.evict(frameNo)
    return entry
  }

  /** Playing: keep the element running at `rate` near `targetSec`; hard-seek when drift > 0.15 s. */
  /** `threshold`: re-seek when |element − target| exceeds it (0.02 right after a seek, Infinity while the start gate is held). */
  syncPlaying(e: MediaEntry, targetSec: number, rate: number, maxSec: number, threshold: number, preservePitch = true): number {
    const el = e.el
    e.prewarmAt = -1
    // The element time-stretches natively (SPEC's stretched-audio derived file is not needed for preview).
    if (el.preservesPitch !== preservePitch) el.preservesPitch = preservePitch
    maxSec = limitOf(el, maxSec)
    const target = clamp(targetSec, 0, maxSec)
    const r = clamp(rate, 0.0625, 16)
    if (Math.abs(el.playbackRate - r) > 1e-6) el.playbackRate = r
    const holding = targetSec >= maxSec
    if (holding) {
      // Past the media end (transition handles): hold the last frame.
      if (!el.paused) el.pause()
      if (Math.abs(el.currentTime - target) > 0.05 && !el.seeking) el.currentTime = target
      return 0
    }
    const drift = el.currentTime - target
    if (!el.seeking && Math.abs(drift) > threshold) el.currentTime = target + SEEK_EPS
    if (el.paused) void el.play().catch(() => undefined)
    return el.seeking ? 0 : drift
  }

  /** Paused: position the element exactly and resolve once the frame is available (or after 300 ms). */
  syncPaused(e: MediaEntry, targetSec: number, maxSec: number): Promise<void> {
    const el = e.el
    e.prewarmAt = -1
    if (!el.paused) el.pause()
    const want = clamp(targetSec, 0, limitOf(el, maxSec)) + SEEK_EPS
    if (!el.seeking && el.readyState >= 2 && Math.abs(el.currentTime - want) < 0.0005) return Promise.resolve()
    el.currentTime = want
    this.seeks++
    return new Promise<void>((resolve) => {
      let done = false
      const finish = () => {
        if (done) return
        done = true
        this.seeks--
        el.removeEventListener('seeked', finish)
        clearTimeout(timer)
        resolve()
      }
      const timer = setTimeout(finish, SEEK_TIMEOUT_MS)
      el.addEventListener('seeked', finish)
    })
  }

  /** Pre-position an inactive element so it is ready when its clip starts. */
  prewarm(e: MediaEntry, sourceSec: number, maxSec: number): void {
    const want = clamp(sourceSec, 0, limitOf(e.el, maxSec))
    if (Math.abs(e.prewarmAt - want) < 0.01) return
    e.prewarmAt = want
    if (!e.el.paused) e.el.pause()
    e.el.currentTime = want + SEEK_EPS
  }

  setGain(e: MediaEntry, g: number, ctx: AudioContext | null): void {
    if (!e.gain || !ctx) return
    const v = Number.isFinite(g) ? Math.max(0, g) : 0
    const p = e.gain.gain
    if (Math.abs(p.value - v) < 1e-4) return
    p.setTargetAtTime(v, ctx.currentTime, 0.012)
  }

  /** Upload the element's current frame into its RGBA texture. Returns false when no frame is available. */
  upload(gl: WebGL2RenderingContext, e: MediaEntry): boolean {
    const el = e.el
    if (!(el instanceof HTMLVideoElement)) return false
    if (el.readyState < 2 || el.videoWidth === 0 || el.videoHeight === 0) return e.tex !== null && e.texGl === gl
    if (!e.tex || e.texGl !== gl) {
      e.tex = gl.createTexture()
      e.texGl = gl
      e.texW = 0
      e.texH = 0
    }
    if (!e.tex) return false
    const prevTex = gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture | null
    const prevFlip = gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL) as boolean
    const prevPremul = gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL) as boolean
    gl.bindTexture(gl.TEXTURE_2D, e.tex)
    if (e.texW === 0) {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    }
    // RESEARCH §12.1: video uploads use UNPACK_FLIP_Y so uv (0,0) is bottom-left.
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    let ok = true
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, el)
      e.texW = el.videoWidth
      e.texH = el.videoHeight
    } catch (err) {
      ok = false
      if (!e.error) {
        e.error = String(err)
        console.warn('[preview] texture upload failed (CORS on media:// ?)', err)
      }
    }
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, prevFlip)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, prevPremul)
    gl.bindTexture(gl.TEXTURE_2D, prevTex)
    return ok && e.texW > 0
  }

  /** Pause every element not used in frame `frameNo`; drop entries for clips that no longer exist. */
  sweep(frameNo: number, alive: (clipId: ID) => boolean): void {
    for (const e of this.entries.values()) {
      if (!alive(e.clipId)) {
        this.release(e)
        continue
      }
      if (e.lastUsed !== frameNo && !e.el.paused) e.el.pause()
    }
  }

  pauseAll(): void {
    for (const e of this.entries.values()) if (!e.el.paused) e.el.pause()
  }

  /** Forget GL textures (context lost / detached). */
  dropTextures(): void {
    for (const e of this.entries.values()) {
      if (e.tex && e.texGl && !e.texGl.isContextLost()) e.texGl.deleteTexture(e.tex)
      e.tex = null
      e.texGl = null
      e.texW = 0
      e.texH = 0
    }
  }

  dispose(): void {
    for (const e of [...this.entries.values()]) this.release(e)
  }

  private evict(frameNo: number): void {
    if (this.entries.size <= MAX_ENTRIES) return
    const idle = [...this.entries.values()].filter((e) => e.lastUsed !== frameNo).sort((a, b) => a.lastUsed - b.lastUsed)
    while (this.entries.size > MAX_ENTRIES && idle.length) this.release(idle.shift()!)
  }

  private release(e: MediaEntry): void {
    this.entries.delete(e.clipId)
    try {
      e.el.pause()
      e.el.removeAttribute('src')
      e.el.load()
    } catch {
      // ignore
    }
    try {
      e.node?.disconnect()
      e.gain?.disconnect()
    } catch {
      // ignore
    }
    if (e.tex && e.texGl && !e.texGl.isContextLost()) e.texGl.deleteTexture(e.tex)
    e.tex = null
  }
}

/** Last seekable second: the model's value, else the element's own duration (unknown asset duration never pins to 0). */
function limitOf(el: HTMLMediaElement, maxSec: number): number {
  if (maxSec > 0) return maxSec
  return Number.isFinite(el.duration) && el.duration > 0 ? Math.max(0, el.duration - 0.02) : Number.MAX_SAFE_INTEGER
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}
