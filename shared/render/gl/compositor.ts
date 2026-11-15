// shared/render/gl/compositor.ts — W4. WebGL2 compositor (SPEC §7.3) shared by preview (W5) and export (W6).
import type {
  AdjustLayer, BackgroundPlan, ColorPass, EffectPass, FramePlan, Mat3, SourceRef, TransitionLayer, VisualLayer,
} from '../plan/types.ts';
import type { BlendMode } from '../../model/types.ts';
import { baseRect, layerMatrix } from '../plan/layout.ts';
import { ProgramCache, type UniformMap } from './programs.ts';
import { FboPool, type Fbo } from './fbo-pool.ts';
import { PboReadback } from './readback.ts';
import { hexToRgba } from './context.ts';
import { FRAG_COPY, frag } from './shaders/common.ts';
import { sourceFrag, YUV_MATRICES, yuvRange, type SourceVariant } from './shaders/yuv.ts';
import { FRAG_TRANSFORM } from './shaders/transform.ts';
import { FRAG_UBER, fullUber, uberUniforms } from './shaders/adjust.ts';
import { FRAG_GAUSS } from './shaders/blur.ts';
import { BLEND_MODE_ID, FRAG_BLEND } from './shaders/blend.ts';
import { FRAG_MASK, maskUniforms } from './shaders/mask.ts';
import { FRAG_CHROMA, chromaUniforms } from './shaders/chroma.ts';
import { FRAG_YUV_OUT } from './shaders/yuv-out.ts';
import { coverMatrix } from './shaders/background.ts';
import { transitionFrag } from './shaders/transitions/types.ts';
import { effectParams, effectProgram, transitionParams, transitionProgram } from './shaders/registry.ts';
import type { EffectRunner } from './shaders/effects/types.ts';

export { StaticSources } from './static-sources.ts';

export type SourceTexture =
  | { kind: 'rgba'; tex: WebGLTexture; width: number; height: number; premultiplied: boolean;
      /** Additive (W4): rows stored top-down (uploaded without UNPACK_FLIP_Y_WEBGL). Default false = bottom-up (R§12.1). */
      flipY?: boolean;
      /** Additive (W4): size in canvas px for 'natural' (text) layers when the bitmap is rasterized at another scale. */
      canvasSize?: { w: number; h: number } }
  | { kind: 'yuv'; format: 'I420' | 'NV12'; y: WebGLTexture; u: WebGLTexture; v: WebGLTexture | null; // NV12: u = RG8 interleaved, v = null
      width: number; height: number; matrix: 'bt709' | 'bt601' | 'bt2020'; range: 'tv' | 'pc'; /** rows stored top-down */ flipY?: boolean };

/** Provided by the caller (W5 PreviewSources / W6 ExportSources). Text/emoji/image are delegated to StaticSources (W4). */
export interface FrameSource {
  /** Must return synchronously; preparation (decode) happens before render() is called. null ⇒ layer skipped this frame. */
  get(ref: SourceRef): SourceTexture | null;
}

export interface CompositorOptions {
  width: number; height: number;            // output px (preview: canvas px × quality; export: export res)
  mode: 'preview' | 'export';
}

interface FrameCtx {
  canvas: { width: number; height: number };
  outScale: number;
}

const FRAG_COPY_RAW = frag(`void main(){ o=texture(uTex,vUv); }`);
const FAST_BLEND: Partial<Record<BlendMode, [number, number]>> = {};

export class Compositor {
  readonly stats = { drawCalls: 0, passes: 0, fboBytes: 0, lastRenderMs: 0 };
  private readonly gl: WebGL2RenderingContext;
  private readonly mode: 'preview' | 'export';
  private readonly progs: ProgramCache;
  private readonly pool: FboPool;
  private readonly own: FboPool;
  private readonly vao: WebGLVertexArrayObject | null;
  private readonly maxTex: number;
  private readonly runner: EffectRunner;
  private readback: PboReadback | null = null;
  private outW: number;
  private outH: number;
  private acc: [Fbo, Fbo] | null = null;
  private cur = 0;
  private yuvFbo: Fbo | null = null;
  private rendered = false;

  constructor(gl: WebGL2RenderingContext, opts: CompositorOptions) {
    this.gl = gl;
    this.mode = opts.mode;
    this.outW = Math.max(1, Math.round(opts.width));
    this.outH = Math.max(1, Math.round(opts.height));
    this.progs = new ProgramCache(gl);
    this.pool = new FboPool(gl);
    this.own = new FboPool(gl);
    this.vao = gl.createVertexArray();
    this.maxTex = Math.min(8192, Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 4096);
    FAST_BLEND.normal = [gl.ONE, gl.ONE_MINUS_SRC_ALPHA];
    FAST_BLEND.add = [gl.ONE, gl.ONE];
    FAST_BLEND.multiply = [gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA];
    FAST_BLEND.screen = [gl.ONE, gl.ONE_MINUS_SRC_COLOR];
    this.runner = {
      pass: (key, fragSrc, uniforms, inputs, target) => this.pass(key, fragSrc, uniforms, inputs, target),
      blur: (input, sigma, float) => this.blur(input, sigma, float),
      acquire: (w, h, float) => this.pool.acquire(w, h, float),
      release: (f) => this.pool.release(f),
    };
  }

  resize(width: number, height: number): void {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    if (w === this.outW && h === this.outH) return;
    this.outW = w;
    this.outH = h;
    this.own.dispose();
    this.acc = null;
    this.yuvFbo = null;
    this.rendered = false;
  }

  /** Renders the plan scaled from plan.canvas to the output size. Preview: to the default framebuffer. Export: to an internal FBO. */
  render(plan: FramePlan, sources: FrameSource): void {
    const gl = this.gl;
    if (gl.isContextLost()) return;
    const t0 = performance.now();
    this.stats.drawCalls = 0;
    this.stats.passes = 0;
    gl.bindVertexArray(this.vao);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.colorMask(true, true, true, true);
    const acc = this.ensureAcc();
    this.cur = 0;
    const ctx: FrameCtx = {
      canvas: { width: plan.canvas.width || this.outW, height: plan.canvas.height || this.outH },
      outScale: this.outH / (plan.canvas.height || this.outH),
    };

    try {
      this.drawBackground(plan.background, ctx, sources);
      for (const layer of plan.layers) {
        if (layer.kind === 'visual') this.drawVisual(layer, ctx, sources);
        else if (layer.kind === 'transition') this.drawTransition(layer, ctx, sources);
        else this.drawAdjust(layer, ctx);
      }
    } catch (e) {
      console.error('[lincut/gl] render failed', e);
    }

    if (this.mode === 'preview') {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.disable(gl.BLEND);
      this.drawRaw('copy', FRAG_COPY, { uOpacity: 1 }, { uTex: acc[this.cur].tex }, 'fullscreen');
    }
    this.rendered = true;
    this.pool.endFrame();
    this.stats.fboBytes = this.pool.bytes + this.own.bytes;
    this.stats.lastRenderMs = performance.now() - t0;
  }

  /** Export only: packs the last render into yuv420p BT.709 limited range (W/4 × 1.5H RGBA8 target, top-down rows)
   *  and starts an async PBO readback. Resolves with a view into a pooled buffer valid until the next call+2. */
  readYuv420(): Promise<Uint8Array> {
    const gl = this.gl;
    const acc = this.ensureAcc();
    const w4 = Math.max(1, Math.floor(this.outW / 4));
    const h15 = Math.max(1, Math.floor((this.outH * 3) / 2));
    if (!this.yuvFbo || this.yuvFbo.w !== w4 || this.yuvFbo.h !== h15) {
      if (this.yuvFbo) this.own.release(this.yuvFbo);
      this.yuvFbo = this.own.acquire(w4, h15);
    }
    gl.bindVertexArray(this.vao);
    gl.disable(gl.BLEND);
    this.drawRaw('yuv-out', FRAG_YUV_OUT, { uSize: [this.outW, this.outH] }, { uTex: acc[this.cur].tex }, 'fullscreen', this.yuvFbo);
    if (!this.readback) this.readback = new PboReadback(gl);
    return this.readback.read(this.yuvFbo.fb, w4, h15);
  }

  /** Tests: synchronous RGBA readback (top-down). */
  readRgba(): Uint8Array {
    const gl = this.gl;
    const acc = this.ensureAcc();
    const w = this.outW, h = this.outH;
    const out = new Uint8Array(w * h * 4);
    if (!this.rendered) return out;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, acc[this.cur].fb);
    gl.pixelStorei(gl.PACK_ALIGNMENT, 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, out);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    // bottom-up → top-down
    const row = w * 4;
    const tmp = new Uint8Array(row);
    for (let y = 0; y < h >> 1; y++) {
      const a = y * row, b = (h - 1 - y) * row;
      tmp.set(out.subarray(a, a + row));
      out.copyWithin(a, b, b + row);
      out.set(tmp, b);
    }
    return out;
  }

  dispose(): void {
    this.readback?.dispose();
    this.readback = null;
    this.pool.dispose();
    this.own.dispose();
    this.progs.dispose();
    if (this.vao) this.gl.deleteVertexArray(this.vao);
    this.acc = null;
    this.yuvFbo = null;
  }

  /* ───────────────────────── frame structure ───────────────────────── */

  private ensureAcc(): [Fbo, Fbo] {
    if (!this.acc) this.acc = [this.own.acquire(this.outW, this.outH), this.own.acquire(this.outW, this.outH)];
    return this.acc;
  }

  private get accCur(): Fbo {
    return this.ensureAcc()[this.cur];
  }

  private get accOther(): Fbo {
    return this.ensureAcc()[1 - this.cur];
  }

  private swapAcc(): void {
    this.cur = 1 - this.cur;
  }

  private drawBackground(bg: BackgroundPlan, ctx: FrameCtx, sources: FrameSource): void {
    const gl = this.gl;
    const target = this.accCur;
    this.clear(target, [0, 0, 0, 1]);
    if (bg.kind === 'color') {
      const [r, g, b, a] = hexToRgba(bg.color);
      // Background is always opaque (the export encoder has no alpha).
      this.clear(target, [r * a, g * a, b * a, 1]);
      return;
    }
    if (bg.kind === 'image') {
      const src = sources.get(bg.source);
      if (!src) return;
      const lt = this.sourcePass(src, { l: 0, t: 0, r: 0, b: 0 }, 0);
      if (!lt) return;
      const m = coverMatrix(ctx.canvas.width, ctx.canvas.height, lt.fbo.w, lt.fbo.h);
      this.drawQuad(lt.fbo, m, 1, ctx, target, true);
      this.pool.release(lt.fbo);
      return;
    }
    // blur
    if (!bg.source) return;
    const src = sources.get(bg.source.source);
    if (!src) return;
    const lt = this.sourcePass(src, bg.source.crop, bg.source.rotation);
    if (!lt) return;
    const q = 4;
    const small = this.pool.acquire(Math.ceil(this.outW / q), Math.ceil(this.outH / q));
    this.clear(small, [0, 0, 0, 1]);
    const m = coverMatrix(ctx.canvas.width, ctx.canvas.height, lt.fbo.w, lt.fbo.h);
    this.drawQuad(lt.fbo, m, 1, ctx, small, false);
    this.pool.release(lt.fbo);
    const blurred = this.blur(small, (bg.sigmaFrac * this.outH) / q);
    this.pool.release(small);
    gl.disable(gl.BLEND);
    this.drawRaw('copy', FRAG_COPY, { uOpacity: 1 }, { uTex: blurred.tex }, 'fullscreen', target);
    this.pool.release(blurred);
  }

  private drawVisual(layer: VisualLayer, ctx: FrameCtx, sources: FrameSource): void {
    const lt = this.layerTexture(layer, sources);
    if (!lt) return;
    const base = baseRect(ctx.canvas, layer, lt.raster);
    const m = layerMatrix(ctx.canvas, base, layer.transform);
    const opacity = clamp01(layer.opacity);
    const fast = FAST_BLEND[layer.blend];
    if (fast && !(layer.blurPx > 0)) {
      this.drawQuadBlended(lt.fbo, m, opacity, ctx, this.accCur, fast, base);
      this.pool.release(lt.fbo);
      return;
    }
    // slow path: transformed layer into a canvas-sized target, optional blur, then blend
    const tgt = this.pool.acquire(this.outW, this.outH);
    this.clear(tgt, [0, 0, 0, 0]);
    this.drawQuadBlended(lt.fbo, m, 1, ctx, tgt, FAST_BLEND.normal!, base);
    this.pool.release(lt.fbo);
    let layerTex = tgt;
    if (layer.blurPx > 0) {
      layerTex = this.blur(tgt, layer.blurPx * ctx.outScale);
      this.pool.release(tgt);
    }
    this.blendInto(layerTex, opacity, layer.blend);
    this.pool.release(layerTex);
  }

  /** Draws a visual layer with normal blending into `target` (used by transitions). */
  private drawVisualInto(layer: VisualLayer, ctx: FrameCtx, sources: FrameSource, target: Fbo): void {
    const lt = this.layerTexture(layer, sources);
    if (!lt) return;
    const base = baseRect(ctx.canvas, layer, lt.raster);
    const m = layerMatrix(ctx.canvas, base, layer.transform);
    if (layer.blurPx > 0) {
      const tmp = this.pool.acquire(this.outW, this.outH);
      this.clear(tmp, [0, 0, 0, 0]);
      this.drawQuadBlended(lt.fbo, m, 1, ctx, tmp, FAST_BLEND.normal!, base);
      const b = this.blur(tmp, layer.blurPx * ctx.outScale);
      this.pool.release(tmp);
      this.gl.enable(this.gl.BLEND);
      this.blendFunc(FAST_BLEND.normal!);
      this.drawRaw('copy', FRAG_COPY, { uOpacity: clamp01(layer.opacity) }, { uTex: b.tex }, 'fullscreen', target);
      this.gl.disable(this.gl.BLEND);
      this.pool.release(b);
    } else {
      this.drawQuadBlended(lt.fbo, m, clamp01(layer.opacity), ctx, target, FAST_BLEND.normal!, base);
    }
    this.pool.release(lt.fbo);
  }

  private drawTransition(layer: TransitionLayer, ctx: FrameCtx, sources: FrameSource): void {
    const a = this.pool.acquire(this.outW, this.outH);
    const b = this.pool.acquire(this.outW, this.outH);
    this.clear(a, [0, 0, 0, 0]);
    this.clear(b, [0, 0, 0, 0]);
    this.drawVisualInto(layer.from, ctx, sources, a);
    this.drawVisualInto(layer.to, ctx, sources, b);
    const out = this.pool.acquire(this.outW, this.outH);
    const prog = transitionProgram(layer.type);
    const progress = clamp01(layer.progress);
    const tctx = {
      progress,
      ratio: ctx.canvas.width / ctx.canvas.height,
      w: this.outW,
      h: this.outH,
      params: transitionParams(layer.type, layer.params),
    };
    const u: UniformMap = { progress, ratio: tctx.ratio, uRes: [this.outW, this.outH], ...(prog.uniforms?.(tctx) ?? {}) };
    this.gl.disable(this.gl.BLEND);
    this.drawRaw(`tr:${prog.key}`, transitionSource(prog.key, prog.body), u, { uFrom: a.tex, uTo: b.tex }, 'fullscreen', out);
    this.pool.release(a);
    this.pool.release(b);
    const target = this.accCur;
    this.gl.enable(this.gl.BLEND);
    this.blendFunc(FAST_BLEND.normal!);
    this.drawRaw('copy', FRAG_COPY, { uOpacity: 1 }, { uTex: out.tex }, 'fullscreen', target);
    this.gl.disable(this.gl.BLEND);
    this.pool.release(out);
  }

  private drawAdjust(layer: AdjustLayer, ctx: FrameCtx): void {
    const opacity = clamp01(layer.opacity ?? 1);
    if (opacity <= 0) return;
    const input = this.accCur;
    const res = this.pool.acquire(this.outW, this.outH);
    if (layer.op.kind === 'color') {
      const out = this.applyColorPass(layer.op.pass, input, false);
      this.copyInto(out, res);
      if (out !== input) this.pool.release(out);
    } else {
      this.runEffect(layer.op.pass, input, res);
    }
    if (opacity >= 1) {
      this.gl.disable(this.gl.BLEND);
      this.drawRaw('copy', FRAG_COPY, { uOpacity: 1 }, { uTex: res.tex }, 'fullscreen', this.accOther);
      this.swapAcc();
    } else {
      this.gl.enable(this.gl.BLEND);
      this.blendFunc(FAST_BLEND.normal!);
      this.drawRaw('copy', FRAG_COPY, { uOpacity: opacity }, { uTex: res.tex }, 'fullscreen', input);
      this.gl.disable(this.gl.BLEND);
    }
    this.pool.release(res);
  }

  /* ───────────────────────── per-layer pipeline ───────────────────────── */

  /** Source → crop/rotation → chroma → colour passes → effects → mask, in layer space. */
  private layerTexture(layer: VisualLayer, sources: FrameSource): { fbo: Fbo; raster: { w: number; h: number } } | null {
    const src = sources.get(layer.source);
    if (!src) return null;
    const lt = this.sourcePass(src, layer.crop, layer.rotation);
    if (!lt) return null;
    const raster = (src.kind === 'rgba' && src.canvasSize) || { w: lt.uprightW, h: lt.uprightH };
    let cur = lt.fbo;
    const step = (fn: (input: Fbo, output: Fbo) => void) => {
      const next = this.pool.acquire(cur.w, cur.h);
      fn(cur, next);
      this.pool.release(cur);
      cur = next;
    };
    if (layer.chroma) {
      const u = chromaUniforms(layer.chroma);
      step((i, o) => this.pass('chroma', FRAG_CHROMA, u, { uTex: i.tex }, o));
    }
    for (const cp of layer.colorPasses ?? []) {
      const out = this.applyColorPass(cp, cur, true);
      if (out !== cur) {
        this.pool.release(cur);
        cur = out;
      }
    }
    for (const e of layer.effects ?? []) step((i, o) => this.runEffect(e, i, o));
    if (layer.mask) {
      const u = maskUniforms(layer.mask, cur.w, cur.h);
      step((i, o) => this.pass('mask', FRAG_MASK, u, { uTex: i.tex }, o));
    }
    return { fbo: cur, raster };
  }

  /** Uploaded source → premultiplied layer FBO at the cropped upright size (capped at 2× output). */
  private sourcePass(
    src: SourceTexture,
    crop: { l: number; t: number; r: number; b: number } | null | undefined,
    rotation: number,
  ): { fbo: Fbo; uprightW: number; uprightH: number } | null {
    const c = crop ?? { l: 0, t: 0, r: 0, b: 0 };
    const rot = ((Math.round((rotation || 0) / 90) % 4) + 4) % 4;
    const swapped = rot === 1 || rot === 3;
    const uprightW = swapped ? src.height : src.width;
    const uprightH = swapped ? src.width : src.height;
    if (!(uprightW > 0 && uprightH > 0)) return null;
    let lw = uprightW * Math.max(0.01, 1 - c.l - c.r);
    let lh = uprightH * Math.max(0.01, 1 - c.t - c.b);
    const cap = Math.min(1, (2 * this.outW) / lw, (2 * this.outH) / lh, this.maxTex / lw, this.maxTex / lh);
    lw = Math.max(1, Math.round(lw * cap));
    lh = Math.max(1, Math.round(lh * cap));
    const fbo = this.pool.acquire(lw, lh);
    let variant: SourceVariant;
    const u: UniformMap = { uCrop: [c.l, c.t, c.r, c.b], uRot: rot, uFlipY: src.flipY ? 1 : 0 };
    let tex: Record<string, WebGLTexture>;
    if (src.kind === 'rgba') {
      variant = src.premultiplied ? 'rgba' : 'rgba-straight';
      tex = { uY: src.tex };
    } else {
      variant = src.format === 'I420' ? 'i420' : 'nv12';
      const r = yuvRange(src.range);
      u.uYuvM = YUV_MATRICES[src.matrix] ?? YUV_MATRICES.bt709;
      u.uYuvOff = r.off;
      u.uYuvScale = r.scale;
      tex = src.format === 'I420' && src.v ? { uY: src.y, uU: src.u, uV: src.v } : { uY: src.y, uU: src.u };
    }
    this.gl.disable(this.gl.BLEND);
    this.drawRaw(`src:${variant}`, sourceFrag(variant), u, tex, 'fullscreen', fbo);
    return { fbo, uprightW, uprightH };
  }

  /** Uber pass (+ extra effects). Returns a new pooled FBO, or `input` unchanged when nothing ran. */
  private applyColorPass(cp: ColorPass, input: Fbo, releaseIntermediate: boolean): Fbo {
    let cur = input;
    const out = this.pool.acquire(input.w, input.h);
    const p = fullUber(cp.params);
    this.pass('uber', FRAG_UBER, uberUniforms(p), { uTex: cur.tex }, out);
    cur = out;
    for (const e of cp.extraEffects ?? []) {
      const next = this.pool.acquire(cur.w, cur.h);
      this.runEffect(e, cur, next);
      this.pool.release(cur);
      cur = next;
    }
    void releaseIntermediate;
    return cur;
  }

  private runEffect(e: EffectPass, input: Fbo, output: Fbo): void {
    const prog = effectProgram(e.type);
    if (!prog) {
      this.copyInto(input, output);
      return;
    }
    const ctx = {
      w: input.w,
      h: input.h,
      timeSec: e.timeSec || 0,
      frameIndex: e.frameIndex || 0,
      params: effectParams(e.type, e.params),
    };
    if (prog.kind === 'simple') {
      this.pass(`fx:${prog.key}`, prog.frag, { uAmt: 1, ...prog.uniforms(ctx) }, { uTex: input.tex }, output, ctx);
    } else {
      prog.run(this.runner, ctx, input, output);
    }
  }

  /* ───────────────────────── compositing ───────────────────────── */

  private drawQuad(layer: Fbo, m: Mat3, opacity: number, ctx: FrameCtx, target: Fbo, blend: boolean): void {
    const gl = this.gl;
    if (blend) {
      gl.enable(gl.BLEND);
      this.blendFunc(FAST_BLEND.normal!);
    } else gl.disable(gl.BLEND);
    this.drawRaw('transform', FRAG_TRANSFORM, { uMat: m, uCanvas: [ctx.canvas.width, ctx.canvas.height], uOpacity: opacity }, { uTex: layer.tex }, 'quad', target);
    gl.disable(gl.BLEND);
  }

  private drawQuadBlended(
    layer: Fbo, m: Mat3, opacity: number, ctx: FrameCtx, target: Fbo, fn: [number, number], base: { w: number; h: number },
  ): void {
    const gl = this.gl;
    // Mipmaps when minifying more than 2×.
    void base;
    const onW = Math.hypot(m[0], m[1]) * ctx.outScale;
    const onH = Math.hypot(m[3], m[4]) * ctx.outScale;
    const mip = onW > 0 && onH > 0 && layer.w > 2 * onW && layer.h > 2 * onH;
    if (mip) {
      gl.bindTexture(gl.TEXTURE_2D, layer.tex);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    }
    gl.enable(gl.BLEND);
    this.blendFunc(fn);
    this.drawRaw('transform', FRAG_TRANSFORM, { uMat: m, uCanvas: [ctx.canvas.width, ctx.canvas.height], uOpacity: opacity }, { uTex: layer.tex }, 'quad', target);
    gl.disable(gl.BLEND);
    if (mip) {
      gl.bindTexture(gl.TEXTURE_2D, layer.tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
  }

  /** Blends a canvas-sized premultiplied layer into the accumulator with the given mode. */
  private blendInto(layer: Fbo, opacity: number, mode: BlendMode): void {
    const fast = FAST_BLEND[mode];
    const gl = this.gl;
    if (fast) {
      gl.enable(gl.BLEND);
      this.blendFunc(fast);
      this.drawRaw('copy', FRAG_COPY, { uOpacity: opacity }, { uTex: layer.tex }, 'fullscreen', this.accCur);
      gl.disable(gl.BLEND);
      return;
    }
    gl.disable(gl.BLEND);
    this.drawRaw(
      'blend', FRAG_BLEND, { uMode: BLEND_MODE_ID[mode] ?? 0, uOpacity: opacity },
      { uDst: this.accCur.tex, uSrc: layer.tex }, 'fullscreen', this.accOther,
    );
    this.swapAcc();
  }

  private blendFunc(fn: [number, number]): void {
    const gl = this.gl;
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFuncSeparate(fn[0], fn[1], gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  /** Gaussian blur with sigma in px of `input`. Downsamples by 2 per octave above σ=8. Returns a new pooled FBO. */
  private blur(input: Fbo, sigma: number, float = false): Fbo {
    let src = input;
    let s = Math.max(0, sigma);
    while (s > 8 && src.w > 16 && src.h > 16) {
      const d = this.pool.acquire(Math.ceil(src.w / 2), Math.ceil(src.h / 2), float);
      this.pass('copy-raw', FRAG_COPY_RAW, {}, { uTex: src.tex }, d);
      if (src !== input) this.pool.release(src);
      src = d;
      s /= 2;
    }
    const h1 = this.pool.acquire(src.w, src.h, float);
    this.pass('gauss', FRAG_GAUSS, { uDir: [1, 0], uSigma: s }, { uTex: src.tex }, h1);
    const h2 = this.pool.acquire(src.w, src.h, float);
    this.pass('gauss', FRAG_GAUSS, { uDir: [0, 1], uSigma: s }, { uTex: h1.tex }, h2);
    this.pool.release(h1);
    if (src !== input) this.pool.release(src);
    if (h2.w === input.w && h2.h === input.h) return h2;
    const up = this.pool.acquire(input.w, input.h, input.float);
    this.pass('copy-raw', FRAG_COPY_RAW, {}, { uTex: h2.tex }, up);
    this.pool.release(h2);
    return up;
  }

  private copyInto(input: Fbo, output: Fbo): void {
    this.gl.disable(this.gl.BLEND);
    this.pass('copy-raw', FRAG_COPY_RAW, {}, { uTex: input.tex }, output);
  }

  /* ───────────────────────── low level ───────────────────────── */

  /** Single-input program pass with the standard effect uniforms (uRes/uTime/uFrame/uHScale). Blending off. */
  private pass(
    key: string, fragSrc: string, uniforms: UniformMap, inputs: Record<string, WebGLTexture>, target: Fbo,
    ctx?: { timeSec: number; frameIndex: number },
  ): void {
    this.gl.disable(this.gl.BLEND);
    const u: UniformMap = {
      uRes: [target.w, target.h],
      uTime: ctx?.timeSec ?? 0,
      uFrame: ctx?.frameIndex ?? 0,
      uHScale: target.h / 1080,
      ...uniforms,
    };
    this.drawRaw(key, fragSrc, u, inputs, 'fullscreen', target);
  }

  private clear(target: Fbo, rgba: [number, number, number, number]): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fb);
    gl.viewport(0, 0, target.w, target.h);
    gl.clearColor(rgba[0], rgba[1], rgba[2], rgba[3]);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  private drawRaw(
    key: string, fragSrc: string, uniforms: UniformMap, inputs: Record<string, WebGLTexture>,
    vert: 'fullscreen' | 'quad', target?: Fbo,
  ): void {
    const gl = this.gl;
    const p = this.progs.get(key, fragSrc, vert);
    if (!p) return;
    if (target) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fb);
      gl.viewport(0, 0, target.w, target.h);
    }
    gl.useProgram(p.prog);
    let unit = 0;
    const units: number[] = [];
    for (const name in inputs) {
      const loc = p.loc(name);
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, inputs[name]!);
      if (loc) gl.uniform1i(loc, unit);
      units.push(unit);
      unit++;
    }
    ProgramCache.setUniforms(gl, p, uniforms);
    if (vert === 'quad') gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    else gl.drawArrays(gl.TRIANGLES, 0, 3);
    for (const un of units) {
      gl.activeTexture(gl.TEXTURE0 + un);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    gl.activeTexture(gl.TEXTURE0);
    this.stats.drawCalls++;
    if (target) this.stats.passes++;
  }
}

const transitionSources = new Map<string, string>();
function transitionSource(key: string, body: string): string {
  let src = transitionSources.get(key);
  if (!src) {
    src = transitionFrag(body);
    transitionSources.set(key, src);
  }
  return src;
}

function clamp01(v: number): number {
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1;
}
