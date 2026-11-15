/**
 * Media clock. While playing, time is derived from the AudioContext (SPEC §8.3):
 * now = T0 + (ctx.currentTime − ctxT0) × rate. If the context is not running (no audio device,
 * suspended), it falls back to performance.now() so playback never freezes, and re-anchors onto
 * the audio clock as soon as the context starts running.
 */
export class MediaClock {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private t0 = 0
  private ctxT0 = 0
  private perfT0 = 0
  private onCtx = false
  rate = 1

  /** Lazily created shared AudioContext (48 kHz when supported). */
  audio(): AudioContext | null {
    if (this.ctx) return this.ctx
    try {
      this.ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' })
    } catch {
      try {
        this.ctx = new AudioContext()
      } catch {
        this.ctx = null
      }
    }
    if (this.ctx) {
      this.master = this.ctx.createGain()
      this.master.connect(this.ctx.destination)
    }
    return this.ctx
  }

  masterGain(): GainNode | null {
    this.audio()
    return this.master
  }

  resume(): void {
    const ctx = this.audio()
    if (ctx && ctx.state !== 'running') void ctx.resume().catch(() => undefined)
  }

  /** Anchor the clock at timeline second `tSec`. */
  start(tSec: number, rate: number): void {
    this.rate = rate
    this.t0 = tSec
    this.perfT0 = performance.now()
    const ctx = this.ctx
    this.onCtx = !!ctx && ctx.state === 'running'
    this.ctxT0 = ctx ? ctx.currentTime : 0
  }

  /** Current timeline seconds. */
  now(): number {
    const ctx = this.ctx
    if (this.onCtx && ctx) return this.t0 + (ctx.currentTime - this.ctxT0) * this.rate
    const t = this.t0 + ((performance.now() - this.perfT0) / 1000) * this.rate
    if (ctx && ctx.state === 'running') {
      // Hand over to the audio clock without a jump.
      this.t0 = t
      this.ctxT0 = ctx.currentTime
      this.onCtx = true
    }
    return t
  }
}
