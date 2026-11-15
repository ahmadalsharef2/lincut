// shared/render/plan/layout.ts — W3. Base size (SPEC §6.2) and layer matrices shared by compositor and gizmos.
import type { Mat3, ResolvedTransform, VisualLayer } from './types.ts';

type Size = { width: number; height: number };
type WH = { w: number; h: number };

export const IDENTITY_TRANSFORM: Readonly<ResolvedTransform> = { x: 0, y: 0, scale: 1, stretchX: 1, stretchY: 1, rotation: 0, flipH: false, flipV: false };

/** Side of an emoji sticker's base square: 0.25 × canvas short side. */
export const emojiBasePx = (canvas: Size): number => 0.25 * Math.min(canvas.width, canvas.height);
/** Text/emoji raster scale relative to the 1080-px reference short side. */
export const canvasPxScale = (canvas: Size): number => Math.min(canvas.width, canvas.height) / 1080;

/** Base rect of a layer in canvas px, before its transform.
 *  contain/cover: the upright, cropped source fitted in/over the canvas.
 *  natural (text): the raster size in canvas px (pass size/k if rasterized at k× the request's pxScale).
 *  emoji: 0.25 × canvas short side square. */
export function baseRect(canvas: Size, layer: VisualLayer, rasterSize?: WH): WH {
  const c = layer.crop;
  const fx = Math.max(0.01, 1 - c.l - c.r), fy = Math.max(0.01, 1 - c.t - c.b);
  switch (layer.fit) {
    case 'emoji': {
      const s = emojiBasePx(canvas);
      return { w: s, h: s };
    }
    case 'natural': {
      const src = rasterSize ?? layer.sourceSize;
      return { w: src.w * fx, h: src.h * fy };
    }
    case 'contain':
    case 'cover': {
      const sw = (layer.sourceSize.w || rasterSize?.w || canvas.width) * fx;
      const sh = (layer.sourceSize.h || rasterSize?.h || canvas.height) * fy;
      const k = layer.fit === 'contain' ? Math.min(canvas.width / sw, canvas.height / sh) : Math.max(canvas.width / sw, canvas.height / sh);
      return { w: sw * k, h: sh * k };
    }
  }
}

/** Maps the unit quad (−0.5..0.5, +y down) to canvas px (+y down). Column-major.
 *  Order: flip → stretch → scale → rotate (clockwise, about the centre) → translate (x·W, y·H from the canvas centre). */
export function layerMatrix(canvas: Size, base: WH, tr: ResolvedTransform): Mat3 {
  const sx = base.w * tr.scale * tr.stretchX * (tr.flipH ? -1 : 1);
  const sy = base.h * tr.scale * tr.stretchY * (tr.flipV ? -1 : 1);
  const r = (tr.rotation * Math.PI) / 180;
  const cos = Math.cos(r), sin = Math.sin(r);
  const tx = canvas.width / 2 + tr.x * canvas.width;
  const ty = canvas.height / 2 + tr.y * canvas.height;
  return [cos * sx, sin * sx, 0, -sin * sy, cos * sy, 0, tx, ty, 1];
}

export function applyMat3(m: Mat3, x: number, y: number): [number, number] {
  return [m[0] * x + m[3] * y + m[6], m[1] * x + m[4] * y + m[7]];
}

export function invertMat3(m: Mat3): Mat3 | null {
  const [a, b, , c, d, , tx, ty] = m;
  const det = a * d - b * c;
  if (Math.abs(det) < 1e-12) return null;
  const ia = d / det, ib = -b / det, ic = -c / det, id = a / det;
  return [ia, ib, 0, ic, id, 0, -(ia * tx + ic * ty), -(ib * tx + id * ty), 1];
}

/** Canvas-px corners of the layer quad: TL, TR, BR, BL (pre-flip orientation). */
export function layerCorners(m: Mat3): [number, number][] {
  return [applyMat3(m, -0.5, -0.5), applyMat3(m, 0.5, -0.5), applyMat3(m, 0.5, 0.5), applyMat3(m, -0.5, 0.5)];
}

/** Hit test: is canvas point (px, py) inside the layer quad? */
export function hitLayer(m: Mat3, px: number, py: number): boolean {
  const inv = invertMat3(m);
  if (!inv) return false;
  const [u, v] = applyMat3(inv, px, py);
  return u >= -0.5 && u <= 0.5 && v >= -0.5 && v <= 0.5;
}

/** Column-major 3×3 multiply a·b (e.g. canvas→clip-space · layerMatrix). */
export function mulMat3(a: Mat3, b: Mat3): Mat3 {
  const o = new Array(9).fill(0) as Mat3;
  for (let col = 0; col < 3; col++)
    for (let row = 0; row < 3; row++)
      o[col * 3 + row] = a[row] * b[col * 3] + a[3 + row] * b[col * 3 + 1] + a[6 + row] * b[col * 3 + 2];
  return o;
}
