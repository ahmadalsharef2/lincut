// shared/render/text/rasterize.ts — W3. TextRasterRequest → Canvas2D bitmap (stroke, background box, shadow, glow,
// spacing, alignment, case, per-unit animation). Deterministic for a given font set. The bitmap is padded
// symmetrically, so its centre is the text box centre (anchor) and the layer can be drawn centred on its transform.
import type { HexColor, TextStyle } from '../../model/types.ts';
import type { TextRasterRequest } from '../plan/types.ts';
import { unitAnimState } from '../plan/anim.ts';
import { layoutText, type LaidUnit, type TextLayout, type TextMeasurer } from './layout.ts';
import { context2d, createCanvas, type AnyCanvas, type AnyContext2D } from './emoji.ts';
import { registerAllBundledFonts } from './bundled-fonts.ts';
import { getFontEpoch } from './fonts.ts';

export interface RasterizeOptions {
  /** Extra output scale on top of req.pxScale (e.g. export res / canvas res). Default 1. */
  scale?: number;
  /** Canvas width in canvas px (for style.maxWidth). Defaults to the request's planned `canvasWidth`, else 16:9. */
  canvasWidth?: number;
  /** Canvas height in canvas px (per-unit loop motions). */
  canvasHeight?: number;
  /** Reuse this canvas (resized as needed). */
  target?: AnyCanvas;
  /** Max bitmap side in px (default 4096). */
  maxSide?: number;
}

export interface TextRaster {
  canvas: AnyCanvas;
  /** Bitmap size in px. */
  width: number;
  height: number;
  /** Text box centre within the bitmap, px (always the bitmap centre). */
  anchor: { x: number; y: number };
  /** Size in canvas px — pass this to baseRect(…, rasterSize). */
  canvasSize: { w: number; h: number };
  /** Bitmap px per canvas px. */
  pxPerCanvasPx: number;
  layout: TextLayout;
}

let measureCtx: AnyContext2D | null = null;
let curFont = '';
let curSpacing = NaN;
let curEpoch = -1;
function measurer(font: string, letterSpacingPx: number): TextMeasurer {
  measureCtx ??= context2d(createCanvas(4, 4));
  const ctx = measureCtx;
  const use = () => {
    const e = getFontEpoch();
    if (curFont !== font || curEpoch !== e) { ctx.font = font; curFont = font; curEpoch = e; }
    if (curSpacing !== letterSpacingPx) { setLetterSpacing(ctx, letterSpacingPx); curSpacing = letterSpacingPx; }
  };
  use();
  const probe = ctx.measureText('Hg');
  const fontPx = parseFloat(/([\d.]+)px/.exec(font)?.[1] ?? '16');
  const ascent = probe.fontBoundingBoxAscent || fontPx * 0.8;
  const descent = probe.fontBoundingBoxDescent || fontPx * 0.2;
  return {
    width: (str: string) => { if (!str) return 0; use(); return ctx.measureText(str).width; },
    ascent,
    descent,
  };
}

/** Layouts are independent of per-unit animation state: cache them so animated text only re-draws. */
const layoutCache = new Map<string, TextLayout>();
function cachedLayout(key: string, make: () => TextLayout): TextLayout {
  let l = layoutCache.get(key);
  if (!l) {
    l = make();
    if (layoutCache.size >= 64) layoutCache.delete(layoutCache.keys().next().value as string);
    layoutCache.set(key, l);
  }
  return l;
}

function setLetterSpacing(ctx: AnyContext2D, px: number): void {
  const c = ctx as AnyContext2D & { letterSpacing?: string };
  if ('letterSpacing' in c) c.letterSpacing = `${px.toFixed(2)}px`;
}

function rgba(hex: HexColor, alphaMul = 1): string {
  let h = (hex || '#000000').replace('#', '');
  if (h.length === 3 || h.length === 4) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16) || 0;
  const a = (h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1) * alphaMul;
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a)).toFixed(4)})`;
}

function roundRect(ctx: AnyContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

interface Metrics { k: number; strokeW: number; pad: number; contentW: number; contentH: number; boxW: number; boxH: number }

function metrics(style: TextStyle, layout: TextLayout, k: number, animated: boolean): Metrics {
  const strokeW = style.stroke?.enabled ? Math.max(0, style.stroke.width) * k : 0;
  const bg = style.background;
  const boxW = bg?.enabled ? layout.blockW + 2 * bg.padX * k : 0;
  const boxH = bg?.enabled ? layout.blockH + 2 * bg.padY * k : 0;
  const shadowExt = style.shadow?.enabled ? (style.shadow.blur * 1.5 + Math.abs(style.shadow.distance)) * k : 0;
  const glowExt = style.glow?.enabled ? style.glow.radius * 1.5 * k : 0;
  const animExt = animated ? layout.lineHeightPx * 0.8 : 0;
  const pad = Math.ceil(Math.max(shadowExt, glowExt) + animExt + 2);
  const contentW = Math.max(boxW, layout.blockW + 2 * strokeW, 1);
  const contentH = Math.max(boxH, layout.blockH + 2 * strokeW, 1);
  return { k, strokeW, pad, contentW, contentH, boxW, boxH };
}

/** Layout + bitmap size without drawing (gizmo boxes, inline editor). */
export function measureTextRaster(req: TextRasterRequest, opts: RasterizeOptions = {}): { canvasSize: { w: number; h: number }; layout: TextLayout } {
  const { layout, m, s } = prepare(req, opts);
  return { canvasSize: { w: (m.contentW + 2 * m.pad) / s, h: (m.contentH + 2 * m.pad) / s }, layout };
}

function prepare(req: TextRasterRequest, opts: RasterizeOptions) {
  const s = opts.scale && opts.scale > 0 ? opts.scale : 1;
  const k = req.pxScale * s;
  const style = req.style;
  const planned = (req as TextRasterRequest & { canvasWidth?: number }).canvasWidth;
  const canvasW = opts.canvasWidth ?? planned ?? (1080 * req.pxScale * 16) / 9;
  const fontPx = Math.max(1, style.fontSize * k);
  const probe = layoutText('', style, k, 0, { width: () => 0, ascent: fontPx * 0.8, descent: fontPx * 0.2 });
  const wrapW = style.maxWidth > 0 ? style.maxWidth * canvasW * s : 0;
  const lkey = `${getFontEpoch()}|${probe.font}|${probe.letterSpacingPx}|${wrapW}|${style.align}|${style.lineHeight}|${style.textCase}|${req.text}`;
  const layout = cachedLayout(lkey, () => layoutText(req.text, style, k, wrapW, measurer(probe.font, probe.letterSpacingPx)));
  const m = metrics(style, layout, k, !!req.units);
  return { s, k, layout, m, canvasW };
}

/** Rasterize a text layer. Font faces must already be loaded (see loadTextFonts) or a fallback is used. */
export function rasterizeText(req: TextRasterRequest, opts: RasterizeOptions = {}): TextRaster {
  void registerAllBundledFonts();
  const { s, k, layout, m } = prepare(req, opts);
  const style = req.style;
  const logicalW = m.contentW + 2 * m.pad, logicalH = m.contentH + 2 * m.pad;
  const maxSide = opts.maxSide ?? 4096;
  const ds = Math.min(1, maxSide / logicalW, maxSide / logicalH);
  const bw = Math.max(1, Math.ceil(logicalW * ds)), bh = Math.max(1, Math.ceil(logicalH * ds));
  const canvas = opts.target ?? createCanvas(bw, bh);
  if (canvas.width !== bw || canvas.height !== bh) { canvas.width = bw; canvas.height = bh; }
  const ctx = context2d(canvas);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, bw, bh);
  ctx.scale(ds, ds);
  ctx.translate(m.pad, m.pad);

  // Background box
  const bg = style.background;
  if (bg?.enabled && m.boxW > 0) {
    ctx.fillStyle = rgba(bg.color, bg.opacity);
    roundRect(ctx, (m.contentW - m.boxW) / 2, (m.contentH - m.boxH) / 2, m.boxW, m.boxH, (bg.radius * Math.min(m.boxW, m.boxH)) / 2);
    ctx.fill();
  }

  const blockX = (m.contentW - layout.blockW) / 2;
  const blockY = (m.contentH - layout.blockH) / 2;
  ctx.font = layout.font;
  setLetterSpacing(ctx, layout.letterSpacingPx);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  const drawRun = (text: string, x: number, y: number, w: number) => {
    if (!text) return;
    let shadowPending = !!style.shadow?.enabled;
    const applyShadow = () => {
      if (!shadowPending) return;
      const sh = style.shadow;
      const a = (sh.angle * Math.PI) / 180;
      ctx.shadowColor = rgba(sh.color, sh.opacity);
      ctx.shadowBlur = sh.blur * k * ds;
      ctx.shadowOffsetX = Math.cos(a) * sh.distance * k * ds;
      ctx.shadowOffsetY = Math.sin(a) * sh.distance * k * ds;
    };
    const clearShadow = () => {
      if (!shadowPending) return;
      shadowPending = false;
      ctx.shadowColor = 'rgba(0,0,0,0)'; ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
    };
    if (style.glow?.enabled && style.glow.radius > 0) {
      ctx.save();
      ctx.shadowColor = rgba(style.glow.color, Math.min(1, Math.max(0, style.glow.intensity)));
      ctx.shadowBlur = style.glow.radius * k * ds;
      ctx.fillStyle = rgba(style.color);
      ctx.fillText(text, x, y);
      ctx.restore();
    }
    if (m.strokeW > 0) {
      applyShadow();
      ctx.strokeStyle = rgba(style.stroke.color);
      ctx.lineWidth = m.strokeW * 2;
      ctx.strokeText(text, x, y);
      clearShadow();
    }
    applyShadow();
    ctx.fillStyle = rgba(style.color);
    ctx.fillText(text, x, y);
    if (style.underline) {
      const th = Math.max(1, layout.fontPx / 14);
      ctx.fillRect(x, y + layout.fontPx * 0.12, w, th);
    }
    clearShadow();
  };

  const units = req.units;
  if (!units) {
    for (const line of layout.lines) drawRun(line.text, blockX + line.x, blockY + line.baseline, line.width);
  } else {
    const list: LaidUnit[] = units.unit === 'char' ? layout.lines.flatMap((l) => l.chars)
      : units.unit === 'word' ? layout.lines.flatMap((l) => l.words)
      : layout.lines.map((l, i) => ({ text: l.text, x: l.x, w: l.width, line: i }));
    const n = list.length;
    const canvasH = (opts.canvasHeight ?? 1080 * req.pxScale) * s;
    for (let i = 0; i < n; i++) {
      const u = list[i];
      const st = unitAnimState(units, i, n, layout.lineHeightPx, canvasH);
      if (st.opacity <= 0.001 || st.reveal <= 0) continue;
      const line = layout.lines[u.line];
      const cx = blockX + u.x + u.w / 2;
      const cy = blockY + line.top + layout.lineHeightPx / 2;
      ctx.save();
      ctx.globalAlpha = Math.min(1, st.opacity);
      ctx.translate(cx + st.dx, cy + st.dy);
      if (st.rot) ctx.rotate((st.rot * Math.PI) / 180);
      if (st.scale !== 1) ctx.scale(st.scale, st.scale);
      if (st.blur > 0) ctx.filter = `blur(${(st.blur * k * ds).toFixed(2)}px)`;
      if (st.reveal < 1) {
        const ext = m.strokeW + layout.lineHeightPx;
        ctx.beginPath();
        ctx.rect(-u.w / 2 - ext, -layout.lineHeightPx, ext + u.w * st.reveal + (st.reveal > 0.999 ? ext : 0), layout.lineHeightPx * 2);
        ctx.clip();
      }
      drawRun(u.text, -u.w / 2, line.baseline - line.top - layout.lineHeightPx / 2, u.w);
      ctx.restore();
    }
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);

  return {
    canvas, width: bw, height: bh,
    anchor: { x: bw / 2, y: bh / 2 },
    canvasSize: { w: bw / (s * ds), h: bh / (s * ds) },
    pxPerCanvasPx: s * ds,
    layout,
  };
}

/** Wait for the font faces a request needs (FontFaceSet in window or worker). */
export async function loadTextFonts(req: TextRasterRequest): Promise<void> {
  const g = globalThis as { document?: { fonts?: FontFaceSet }; fonts?: FontFaceSet };
  const fonts = g.document?.fonts ?? g.fonts;
  if (!fonts) return;
  await registerAllBundledFonts();
  const { layout } = prepare(req, {});
  try { await fonts.load(layout.font, req.text || 'A'); } catch { /* fallback font */ }
}
