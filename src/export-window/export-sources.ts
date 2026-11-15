// FrameSource for the export compositor: video layers come from per-clip ffmpeg decoders (RGBA, bottom-up rows),
// text/emoji/image layers are delegated to W4's StaticSources.
import type { ExportJob } from '../../shared/ipc'
import type { FramePlan, SourceRef, VisualLayer } from '../../shared/render/plan/types'
import type { FrameSource, SourceTexture } from '../../shared/render/gl/compositor'
import type { StaticSources } from '../../shared/render/gl/static-sources'
import { createTexture, uploadPlane } from '../../shared/render/gl/context'
import { VideoDecoderProc } from './video-decoders'

type VideoRef = Extract<SourceRef, { kind: 'video' }>

interface Slot {
  decoder: VideoDecoderProc
  tex: WebGLTexture
  uploadedVersion: number
  allocated: boolean
}

const refKey = (r: VideoRef) => `${r.assetId}|${r.variant}|${r.sourceTime}`

function videoLayers(plan: FramePlan): VisualLayer[] {
  const out: VisualLayer[] = []
  const visit = (l: VisualLayer | null | undefined) => {
    if (l && l.source.kind === 'video') out.push(l)
  }
  if (plan.background.kind === 'blur') visit(plan.background.source)
  for (const layer of plan.layers) {
    if (layer.kind === 'visual') visit(layer)
    else if (layer.kind === 'transition') {
      visit(layer.from)
      visit(layer.to)
    }
  }
  return out
}

export class ExportSources implements FrameSource {
  private gl: WebGL2RenderingContext
  private job: ExportJob
  private statics: StaticSources
  private outW: number
  private outH: number
  private slots = new Map<string, Slot>()
  private current = new Map<string, SourceTexture>()

  constructor(gl: WebGL2RenderingContext, job: ExportJob, statics: StaticSources, outW: number, outH: number) {
    this.gl = gl
    this.job = job
    this.statics = statics
    this.outW = outW
    this.outH = outH
  }

  /** Decodes (in parallel) and uploads every video frame the plan needs; idle decoders are closed. */
  async prepare(plan: FramePlan): Promise<void> {
    this.current.clear()
    const wanted = new Map<string, { layer: VisualLayer; ref: VideoRef }>()
    for (const layer of videoLayers(plan)) {
      const ref = layer.source as VideoRef
      const key = `${layer.clipId}|${ref.variant}`
      if (!wanted.has(key)) wanted.set(key, { layer, ref })
    }
    for (const [key, slot] of this.slots) {
      if (!wanted.has(key)) {
        slot.decoder.close()
        this.gl.deleteTexture(slot.tex)
        this.slots.delete(key)
      }
    }
    const results = await Promise.all(
      [...wanted].map(async ([key, { layer, ref }]) => {
        let slot = this.slots.get(key)
        if (!slot) {
          const asset = this.job.request.project.assets[ref.assetId]
          if (!asset) return null
          const paths = this.job.assets[ref.assetId]
          const path = ref.variant === 'reversed' && paths?.derivedReversed ? paths.derivedReversed : paths?.path ?? asset.path
          const decoder = new VideoDecoderProc({
            ffmpeg: this.job.ffmpeg, path, asset, outWidth: this.outW, outHeight: this.outH,
            noAutorotate: layer.rotation !== 0, hwaccel: false,
          })
          slot = { decoder, tex: createTexture(this.gl), uploadedVersion: -1, allocated: false }
          this.slots.set(key, slot)
        }
        const frame = await slot.decoder.frameAt(ref.sourceTime)
        return frame ? { slot, ref } : null
      }),
    )
    for (const r of results) {
      if (!r) continue
      const { slot, ref } = r
      const d = slot.decoder
      if (slot.uploadedVersion !== d.version) {
        uploadPlane(this.gl, slot.tex, d.frame, d.width, d.height, 4)
        slot.uploadedVersion = d.version
        slot.allocated = true
      }
      if (slot.allocated) {
        this.current.set(refKey(ref), { kind: 'rgba', tex: slot.tex, width: d.width, height: d.height, premultiplied: true })
      }
    }
  }

  get(ref: SourceRef): SourceTexture | null {
    if (ref.kind === 'video') return this.current.get(refKey(ref)) ?? null
    return this.statics.get(ref)
  }

  /** Closes every decoder (encoder fallback restarts the video pass from frame 0). */
  reset(): void {
    for (const slot of this.slots.values()) {
      slot.decoder.close()
      this.gl.deleteTexture(slot.tex)
    }
    this.slots.clear()
    this.current.clear()
  }

  dispose(): void {
    this.reset()
  }
}
