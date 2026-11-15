import type { Ticks } from '../../shared/model/types.ts'

export type PreviewQuality = 'full' | 'half' | 'quarter'

/** Canvas-px → client-px mapping: clientX = offsetX + canvasX × scale. width/height are the frame size in client px. */
export interface PreviewViewport {
  scale: number
  offsetX: number
  offsetY: number
  width: number
  height: number
}

export interface PreviewStats {
  fps: number
  lateFrames: number
  decodeQueue: number
  avDriftMs: number
  renderMs: number
}

/** SPEC §8.6 — implemented by src/engine/engine.ts. */
export interface PreviewEngine {
  attach(canvas: HTMLCanvasElement): void
  detach(): void
  play(): void
  pause(): void
  toggle(): void
  readonly playing: boolean
  seek(t: Ticks): void
  step(frames: number): void
  shuttle(dir: -1 | 0 | 1): void
  skim(t: Ticks | null): void
  setQuality(q: PreviewQuality): void
  getViewport(): PreviewViewport
  renderStill(t: Ticks, size?: { width: number; height: number }): Promise<{ width: number; height: number; rgba: Uint8Array }>
  samplePixel(canvasX: number, canvasY: number): Promise<[number, number, number]>
  getStats(): PreviewStats
  onEnded(cb: () => void): () => void
}
