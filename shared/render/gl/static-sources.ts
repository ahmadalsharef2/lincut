// W4: cache of textures for text/emoji/image sources, shared by the preview and export FrameSource implementations.
import type { FramePlan, LayerPlan, SourceRef, VisualLayer } from '../plan/types.ts';
import type { SourceTexture } from './compositor.ts';
import { createTexture, uploadRgba } from './context.ts';
import { loadTextFonts, rasterizeText } from '../text/rasterize.ts';
import { loadEmojiFont, rasterizeEmoji } from '../text/emoji.ts';

interface Entry {
  tex: WebGLTexture;
  width: number;
  height: number;
  /** Size in canvas px for 'natural' (text) layers. */
  canvasSize?: { w: number; h: number };
  bytes: number;
  lastUsed: number;
}

const MAX_BYTES = 384 * 1024 * 1024;
const MAX_IMAGE_SIDE = 4096;

export function staticKey(ref: SourceRef, scale = 1): string | null {
  switch (ref.kind) {
    case 'text': return `text:${ref.key}@${scale}`;
    case 'emoji': return `emoji:${ref.char}:${Math.round(ref.px * scale)}`;
    case 'image': return `image:${ref.assetId}`;
    default: return null;
  }
}

export class StaticSources {
  private readonly gl: WebGL2RenderingContext;
  private readonly loadImage: (assetId: string) => Promise<ImageBitmap>;
  private readonly cache = new Map<string, Entry>();
  private readonly pending = new Map<string, Promise<void>>();
  private readonly failed = new Set<string>();
  private bytes = 0;
  private gen = 0;
  private emojiFontReady: Promise<void> | null = null;
  private scale = 1;

  constructor(gl: WebGL2RenderingContext, loadImage: (assetId: string) => Promise<ImageBitmap>) {
    this.gl = gl;
    this.loadImage = loadImage;
  }

  /** Optional (W4 addition): output px per plan-canvas px, so text/emoji are rasterized crisp at the output size
   *  (e.g. export 2160p of a 1080p project → 2). Default 1. */
  setOutputScale(scale: number): void {
    if (Number.isFinite(scale) && scale > 0) this.scale = Math.min(4, Math.round(scale * 100) / 100);
  }

  /** Rasterizes text/emoji and loads images referenced by the plan; LRU-evicts entries not used recently. */
  async prepare(plan: FramePlan): Promise<void> {
    const gen = ++this.gen;
    const refs: SourceRef[] = [];
    const addLayer = (l: VisualLayer | null | undefined) => {
      if (l) refs.push(l.source);
    };
    const walk = (l: LayerPlan) => {
      if (l.kind === 'visual') addLayer(l);
      else if (l.kind === 'transition') {
        addLayer(l.from);
        addLayer(l.to);
      }
    };
    plan.layers.forEach(walk);
    if (plan.background.kind === 'image') refs.push(plan.background.source);
    else if (plan.background.kind === 'blur') addLayer(plan.background.source);

    const jobs: Promise<void>[] = [];
    for (const ref of refs) {
      const key = staticKey(ref, this.scale);
      if (!key) continue;
      const hit = this.cache.get(key);
      if (hit) {
        hit.lastUsed = gen;
        continue;
      }
      if (this.failed.has(key)) continue;
      let p = this.pending.get(key);
      if (!p) {
        p = this.create(key, ref)
          .catch((e) => {
            this.failed.add(key);
            console.warn('[lincut/gl] static source failed', key, e);
          })
          .finally(() => this.pending.delete(key));
        this.pending.set(key, p);
      }
      jobs.push(p);
    }
    await Promise.all(jobs);
    for (const ref of refs) {
      const key = staticKey(ref, this.scale);
      const e = key ? this.cache.get(key) : undefined;
      if (e) e.lastUsed = gen;
    }
    this.evict(gen);
  }

  get(ref: SourceRef): SourceTexture | null {
    const key = staticKey(ref, this.scale);
    if (!key) return null;
    const e = this.cache.get(key);
    if (!e) return null;
    e.lastUsed = this.gen;
    return { kind: 'rgba', tex: e.tex, width: e.width, height: e.height, premultiplied: true, canvasSize: e.canvasSize };
  }

  /** Drops a cached image (e.g. after relink). */
  invalidate(assetId: string): void {
    const key = `image:${assetId}`;
    const e = this.cache.get(key);
    if (e) this.drop(key, e);
    this.failed.delete(key);
  }

  dispose(): void {
    for (const [k, e] of this.cache) this.drop(k, e);
    this.cache.clear();
    this.failed.clear();
  }

  private async create(key: string, ref: SourceRef): Promise<void> {
    if (ref.kind === 'text') {
      await loadTextFonts(ref.text);
      const r = rasterizeText(ref.text, { scale: this.scale });
      this.put(key, r.canvas, r.width, r.height, r.canvasSize);
    } else if (ref.kind === 'emoji') {
      this.emojiFontReady ??= loadEmojiFont();
      await this.emojiFontReady;
      const r = rasterizeEmoji(ref.char, ref.px * this.scale);
      this.put(key, r.canvas, r.width, r.height);
    } else if (ref.kind === 'image') {
      const bmp = await this.loadImage(ref.assetId);
      // Route through Canvas2D so FLIP_Y / premultiply are honoured regardless of ImageBitmap options.
      const s = Math.min(1, MAX_IMAGE_SIDE / Math.max(1, bmp.width), MAX_IMAGE_SIDE / Math.max(1, bmp.height));
      const w = Math.max(1, Math.round(bmp.width * s));
      const h = Math.max(1, Math.round(bmp.height * s));
      const c = makeCanvas(w, h);
      const ctx = c.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
      if (!ctx) throw new Error('Canvas2D unavailable');
      ctx.drawImage(bmp, 0, 0, w, h);
      this.put(key, c, w, h);
    }
  }

  private put(key: string, src: TexImageSource, w: number, h: number, canvasSize?: { w: number; h: number }): void {
    const gl = this.gl;
    if (gl.isContextLost()) return;
    const old = this.cache.get(key);
    if (old) this.drop(key, old);
    const tex = createTexture(gl);
    uploadRgba(gl, tex, src, true);
    gl.bindTexture(gl.TEXTURE_2D, null);
    const bytes = w * h * 4;
    this.bytes += bytes;
    this.cache.set(key, { tex, width: w, height: h, canvasSize, bytes, lastUsed: this.gen });
  }

  private evict(gen: number): void {
    if (this.bytes <= MAX_BYTES && this.cache.size <= 512) return;
    const entries = [...this.cache.entries()].filter(([, e]) => e.lastUsed < gen).sort((a, b) => a[1].lastUsed - b[1].lastUsed);
    for (const [k, e] of entries) {
      if (this.bytes <= MAX_BYTES * 0.75 && this.cache.size <= 384) break;
      this.drop(k, e);
    }
  }

  private drop(key: string, e: Entry): void {
    this.gl.deleteTexture(e.tex);
    this.bytes -= e.bytes;
    this.cache.delete(key);
  }
}

function makeCanvas(w: number, h: number): OffscreenCanvas | HTMLCanvasElement {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}
