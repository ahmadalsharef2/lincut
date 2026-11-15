// GL smoke test entry (bundled by tests/golden/gl-smoke.mjs): renders every effect, transition, blend mode,
// mask, chroma key, background and the YUV packer through the real Compositor and reports GL/shader errors.
import { Compositor, type SourceTexture } from '../../shared/render/gl/compositor.ts';
import { EFFECT_PROGRAMS, TRANSITION_PROGRAMS } from '../../shared/render/gl/shaders/registry.ts';
import { BLEND_MODE_ID } from '../../shared/render/gl/shaders/blend.ts';
import { createTexture } from '../../shared/render/gl/context.ts';

function mkTex(gl: WebGL2RenderingContext, w: number, h: number, seed: number): WebGLTexture {
  const d = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    d[i] = (x * 255) / w; d[i + 1] = (y * 255) / h; d[i + 2] = seed; d[i + 3] = 255;
  }
  const t = createTexture(gl);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, d);
  return t;
}

const T0 = { x: 0, y: 0, scale: 1, stretchX: 1, stretchY: 1, rotation: 0, flipH: false, flipV: false };
function vis(id: string, extra: any = {}): any {
  return { kind: 'visual', clipId: id, source: { kind: 'video', assetId: id, variant: 'preview', sourceTime: 0 }, sourceSize: { w: 320, h: 180 }, rotation: 0,
    crop: { l: 0, t: 0, r: 0, b: 0 }, fit: 'contain', transform: { ...T0 }, opacity: 1, blend: 'normal', blurPx: 0, chroma: null, colorPasses: [], effects: [], mask: null, ...extra };
}
function plan(layers: any[], bg: any = { kind: 'color', color: '#202020' }): any {
  return { t: 0, canvas: { width: 640, height: 360, fps: { num: 30, den: 1 } }, background: bg, layers };
}
function mean(px: Uint8Array): number { let s = 0; for (let i = 0; i < px.length; i += 4) s += px[i] + px[i + 1] + px[i + 2]; return s / (px.length / 4) / 3; }

(window as any).runGlTest = async () => {
  const errors: string[] = [];
  const origErr = console.error;
  console.error = (...a: any[]) => { errors.push(a.map(String).join(' ').slice(0, 600)); origErr(...a); };
  const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 360;
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, premultipliedAlpha: true })!;
  const out: Record<string, any> = { renderer: gl.getParameter(gl.RENDERER) };
  const a = mkTex(gl, 320, 180, 40), b = mkTex(gl, 320, 180, 220);
  const src: Record<string, SourceTexture> = {
    A: { kind: 'rgba', tex: a, width: 320, height: 180, premultiplied: true },
    B: { kind: 'rgba', tex: b, width: 320, height: 180, premultiplied: true },
  };
  const sources = { get: (r: any) => src[r.assetId] ?? null };
  const comp = new Compositor(gl, { width: 640, height: 360, mode: 'export' });
  const res: Record<string, number> = {};
  const run = (name: string, p: any) => {
    const before = errors.length;
    comp.render(p, sources);
    const e = gl.getError();
    const m = mean(comp.readRgba());
    res[name] = Math.round(m * 10) / 10;
    if (e !== gl.NO_ERROR) errors.push(`${name}: glError ${e}`);
    if (errors.length > before) errors.push(`^^ in ${name}`);
  };
  run('plain', plan([vis('A')]));
  for (const id of Object.keys(EFFECT_PROGRAMS)) run(`fx:${id}`, plan([vis('A', { effects: [{ type: id, params: {}, timeSec: 0.53, frameIndex: 16 }] })]));
  for (const id of Object.keys(TRANSITION_PROGRAMS)) run(`tr:${id}`, plan([{ kind: 'transition', transitionId: 't', type: id, progress: 0.4, params: {}, from: vis('A'), to: vis('B') }]));
  for (const m of Object.keys(BLEND_MODE_ID)) run(`blend:${m}`, plan([vis('A'), vis('B', { blend: m, opacity: 0.7, transform: { ...T0, scale: 0.5 } })]));
  run('uber', plan([vis('A', { colorPasses: [{ kind: 'uber', params: { exposure: 0.2, brightness: 0.1, contrast: 0.2, saturation: 0, vibrance: 0, temp: 0.3, tint: 0, hueDeg: 30, highlights: 0, shadows: 0, lift: [0,0,0], gamma: [1,1,1], gain: [1,1,1], mono: 0, sepia: 0, splitSh: [0,0,0], splitHi: [0,0,0], splitAmt: 0, splitBal: 0, fade: 0.1, vignette: 0.3, vigSoft: 0.6, sharpen: 0.2, grain: 0.1 }, extraEffects: [{ type: 'bloom', params: {}, timeSec: 0, frameIndex: 0 }] }] })]));
  for (const shape of ['linear', 'mirror', 'circle', 'rectangle', 'heart', 'star']) run(`mask:${shape}`, plan([vis('A', { mask: { shape, cx: 0, cy: 0, w: 0.5, h: 0.5, rotation: 10, feather: 0.1, roundness: 0.2, invert: false } })]));
  run('chroma', plan([vis('A', { chroma: { keyCbCr: [-0.385, -0.454], similarity: 0.2, smoothness: 0.1, spill: 0.1 } })]));
  run('blurPx', plan([vis('A', { blurPx: 12, transform: { ...T0, rotation: 30, scale: 0.6, x: 0.1 } })]));
  run('bgblur', plan([vis('A', { transform: { ...T0, scale: 0.5 } })], { kind: 'blur', sigmaFrac: 0.035, source: vis('A', { fit: 'cover' }) }));
  run('adjust-fx', plan([vis('A'), { kind: 'adjust', clipId: 'x', op: { kind: 'effect', pass: { type: 'invert', params: {}, timeSec: 0, frameIndex: 0 } }, opacity: 1 }]));
  run('adjust-color', plan([vis('A'), { kind: 'adjust', clipId: 'x', op: { kind: 'color', pass: { kind: 'uber', params: { mono: 1 } } }, opacity: 1 }]));
  // flip test: top-left pixel of plain render vs flipH
  comp.render(plan([vis('A', { sourceSize: { w: 640, h: 360 } })]), sources);
  const px = comp.readRgba();
  out.topLeft = [px[0], px[1], px[2]]; const br = (359 * 640 + 639) * 4; out.bottomRight = [px[br], px[br + 1], px[br + 2]];
  const yuv = await comp.readYuv420();
  out.yuvLen = yuv.length; out.yuvExpected = 640 * 360 * 1.5; out.y0 = yuv[0]; out.u0 = yuv[640 * 360]; out.v0 = yuv[640 * 360 * 1.25];
  // preview mode
  const comp2 = new Compositor(gl, { width: 640, height: 360, mode: 'preview' });
  comp2.render(plan([vis('A')]), sources);
  out.previewErr = gl.getError();
  out.stats = comp.stats;
  out.res = res; out.errors = errors;
  return out;
};
