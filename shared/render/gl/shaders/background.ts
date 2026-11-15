// Background helpers: fit matrices for cover/contain draws of a w×h image into a canvas (used with VERT_QUAD).
import type { Mat3 } from '../../plan/types.ts';

/** Column-major Mat3 mapping the unit quad (−0.5..0.5) to a centred rect of size (rw, rh) in canvas px. */
export function rectMatrix(cw: number, ch: number, rw: number, rh: number): Mat3 {
  return [rw, 0, 0, 0, rh, 0, cw / 2, ch / 2, 1];
}

export function coverMatrix(cw: number, ch: number, sw: number, sh: number): Mat3 {
  const s = Math.max(cw / Math.max(1, sw), ch / Math.max(1, sh));
  return rectMatrix(cw, ch, sw * s, sh * s);
}

export function containMatrix(cw: number, ch: number, sw: number, sh: number): Mat3 {
  const s = Math.min(cw / Math.max(1, sw), ch / Math.max(1, sh));
  return rectMatrix(cw, ch, sw * s, sh * s);
}
