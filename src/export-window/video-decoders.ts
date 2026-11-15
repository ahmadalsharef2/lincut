// One ffmpeg decoder per active video clip (SPEC §9.4 step 3.2, simplified to RGBA output).
// Output frame k of a decoder opened at source frame index i0 is source frame i0 + k (fps-conformed).
import type { MediaAsset, Rational, Ticks } from '../../shared/model/types'
import { TPS } from '../../shared/time'
import { buildVideoDecoderArgs } from '../../shared/ffmpeg-args/export'
import { ExactReader, killProc, spawnTracked, type Tracked } from './procs'

export interface DecoderSpec {
  ffmpeg: string
  path: string
  asset: MediaAsset
  /** Max output size of the export; sources larger than 2× are scaled down in ffmpeg. */
  outWidth: number
  outHeight: number
  /** Feed frames in coded orientation (the compositor applies the plan's layer rotation). */
  noAutorotate: boolean
  hwaccel: boolean
}

const even = (v: number) => Math.max(2, Math.round(v / 2) * 2)

function assetFps(asset: MediaAsset): Rational {
  const f = asset.video?.fps
  return f && f.num > 0 && f.den > 0 && f.num / f.den > 0.5 && f.num / f.den < 1000 ? f : { num: 30, den: 1 }
}

export class VideoDecoderProc {
  readonly width: number
  readonly height: number
  readonly frameBytes: number
  readonly frame: Uint8Array
  /** Bumped whenever `frame` holds new pixels (the uploader re-uploads only on change). */
  version = 0
  private spec: DecoderSpec
  private fps: Rational
  private fpsN: number
  private matrix: 'bt709' | 'bt601' | 'bt2020'
  private range: 'tv' | 'pc'
  private proc: Tracked | null = null
  private reader: ExactReader | null = null
  private startIndex = 0
  private curIndex = -1
  private hasFrame = false
  private deliveredSinceSpawn = 0
  private retriedEarlier = false

  constructor(spec: DecoderSpec) {
    this.spec = spec
    const v = spec.asset.video
    this.fps = assetFps(spec.asset)
    this.fpsN = this.fps.num / this.fps.den
    const rot = v?.rotation ?? 0
    const swap = spec.noAutorotate && (rot === 90 || rot === 270)
    let w = v?.width || 1920
    let h = v?.height || 1080
    if (swap) [w, h] = [h, w]
    const cap = 2 * Math.max(spec.outWidth, spec.outHeight)
    const s = Math.min(1, cap / Math.max(w, h))
    this.width = even(w * s)
    this.height = even(h * s)
    this.frameBytes = this.width * this.height * 4
    this.frame = new Uint8Array(this.frameBytes)
    const m = v?.color.matrix ?? 'unknown'
    this.matrix = m === 'unknown' ? ((v?.codedHeight || h) >= 720 ? 'bt709' : 'bt601') : m
    const r = v?.color.range ?? 'unknown'
    this.range = r === 'pc' || (r === 'unknown' && (v?.pixFmt ?? '').startsWith('yuvj')) ? 'pc' : 'tv'
  }

  private spawnAt(index: number): void {
    this.close()
    const seekSec = index > 0 ? (index - 0.5) / this.fpsN : 0
    const args = buildVideoDecoderArgs({
      path: this.spec.path, seekSec, fps: this.fps, width: this.width, height: this.height,
      matrix: this.matrix, range: this.range, noAutorotate: this.spec.noAutorotate, hwaccel: this.spec.hwaccel, vflip: true,
    })
    this.proc = spawnTracked(this.spec.ffmpeg, args)
    this.reader = new ExactReader(this.proc.proc.stdout, this.frameBytes * 2)
    this.startIndex = index
    this.curIndex = index - 1
    this.deliveredSinceSpawn = 0
  }

  /** Frame with the largest PTS ≤ sourceTime (floor), holding the last frame at EOF. null if none decoded. */
  async frameAt(sourceTime: Ticks): Promise<Uint8Array | null> {
    const target = Math.max(0, Math.floor((sourceTime / TPS) * this.fpsN + 1e-6))
    if (this.hasFrame && target === this.curIndex) return this.frame
    const ahead = target - Math.max(this.curIndex, this.startIndex)
    if (!this.proc || target < this.curIndex || target < this.startIndex || ahead > this.fpsN * 3) {
      this.spawnAt(target)
      this.retriedEarlier = false
    }
    while (this.curIndex < target && this.reader) {
      const got = await this.reader.read(this.frame)
      if (got < this.frameBytes) {
        // EOF (or killed). A fresh decoder that produced nothing: retry from 1 s earlier and hold the last frame.
        if (this.deliveredSinceSpawn === 0 && !this.retriedEarlier && target > 0) {
          this.retriedEarlier = true
          this.spawnAt(Math.max(0, target - Math.ceil(this.fpsN)))
          continue
        }
        if (got > 0 && this.hasFrame) this.version++ // partially overwritten: still the best we have
        this.reader = null
        break
      }
      this.curIndex++
      this.deliveredSinceSpawn++
      this.hasFrame = true
      this.version++
    }
    return this.hasFrame ? this.frame : null
  }

  stderr(): string {
    return this.proc?.stderr() ?? ''
  }

  close(): void {
    if (this.proc) killProc(this.proc.proc)
    this.proc = null
    this.reader = null
  }
}
