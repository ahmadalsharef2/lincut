// shared/render/text/emoji.ts — W3. Emoji sticker rasterization (Noto Color Emoji via Canvas2D).
import { EMOJI_FONT_FAMILY } from '../../catalog/emoji.ts';

export type AnyCanvas = OffscreenCanvas | HTMLCanvasElement;
export type AnyContext2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

export function createCanvas(w: number, h: number): AnyCanvas {
  const W = Math.max(1, Math.ceil(w)), H = Math.max(1, Math.ceil(h));
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(W, H);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  return c;
}
export function context2d(c: AnyCanvas): AnyContext2D {
  const ctx = c.getContext('2d') as AnyContext2D | null;
  if (!ctx) throw new Error('Canvas2D unavailable');
  return ctx;
}

export const emojiFont = (px: number): string => `${px.toFixed(2)}px "${EMOJI_FONT_FAMILY}", "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;

/** Square px×px bitmap with the emoji centred on its ink box (clamped to 4096). */
export function rasterizeEmoji(char: string, px: number, target?: AnyCanvas): { canvas: AnyCanvas; width: number; height: number } {
  const size = Math.max(2, Math.min(4096, Math.round(px)));
  const canvas = target ?? createCanvas(size, size);
  if (canvas.width !== size || canvas.height !== size) { canvas.width = size; canvas.height = size; }
  const ctx = context2d(canvas);
  ctx.clearRect(0, 0, size, size);
  const fontPx = size * 0.8;
  ctx.font = emojiFont(fontPx);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  const m = ctx.measureText(char);
  const l = m.actualBoundingBoxLeft || 0, r = m.actualBoundingBoxRight || m.width || fontPx;
  const a = m.actualBoundingBoxAscent || fontPx * 0.8, d = m.actualBoundingBoxDescent || fontPx * 0.2;
  const inkW = l + r, inkH = a + d;
  const fit = Math.min(1, (size * 0.96) / Math.max(1, inkW), (size * 0.96) / Math.max(1, inkH));
  ctx.save();
  ctx.translate(size / 2, size / 2);
  ctx.scale(fit, fit);
  ctx.fillText(char, -inkW / 2 + l, -inkH / 2 + a);
  ctx.restore();
  return { canvas, width: size, height: size };
}

/** Wait until the emoji font is usable (no-op where FontFaceSet is unavailable). */
export async function loadEmojiFont(): Promise<void> {
  const fonts = (globalThis as { document?: { fonts?: FontFaceSet }; fonts?: FontFaceSet }).document?.fonts ?? (globalThis as { fonts?: FontFaceSet }).fonts;
  try { await fonts?.load(emojiFont(64), '😀'); } catch { /* fall back to whatever is installed */ }
}
