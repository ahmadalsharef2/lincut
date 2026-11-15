// shared/render/plan/keyframes.ts — W3. Keyframe evaluation (R§12.10): the ease lives on the outgoing key.
import type { AnimProp, Clip, Keyframe, KeyframeTrack, Ticks } from '../../model/types.ts';
import { easeFn } from './easing.ts';

/** Index of the last key with k.t ≤ local, or −1. Keys are sorted by t. */
function segmentIndex(track: KeyframeTrack, local: Ticks): number {
  let lo = 0, hi = track.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (track[mid].t <= local) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

/** Value of a keyframe track at clip-local time; staticValue when the track is empty. Holds outside the key range. */
export function evalTrack(track: KeyframeTrack | undefined, local: Ticks, staticValue: number): number {
  if (!track || track.length === 0) return staticValue;
  const i = segmentIndex(track, local);
  if (i < 0) return track[0].v;
  if (i >= track.length - 1) return track[track.length - 1].v;
  const k0 = track[i], k1 = track[i + 1];
  const span = k1.t - k0.t;
  if (span <= 0) return k1.v;
  const u = (local - k0.t) / span;
  return k0.v + (k1.v - k0.v) * easeFn(k0.ease)(u);
}

/** Keyframed value of `prop` on `clip` at clip-local time `local` (SPEC §7.1 contract). */
export function evalProp(clip: Clip, prop: AnimProp, local: Ticks, staticValue: number): number {
  return evalTrack(clip.keyframes?.[prop], local, Number.isFinite(staticValue) ? staticValue : 0);
}

export const hasKeys = (clip: Clip, prop: AnimProp): boolean => (clip.keyframes?.[prop]?.length ?? 0) > 0;

/** Key within ±tolerance ticks of `local` (for the ◇ toggle / auto-key UI). */
export function keyNear(track: KeyframeTrack | undefined, local: Ticks, tolerance: Ticks): Keyframe | undefined {
  if (!track) return undefined;
  let best: Keyframe | undefined;
  let bestD = Infinity;
  for (const k of track) {
    const d = Math.abs(k.t - local);
    if (d <= tolerance && d < bestD) { best = k; bestD = d; }
  }
  return best;
}

/** Previous / next key times relative to `local` (for the ◀ ◆ ▶ navigation). */
export function adjacentKeys(track: KeyframeTrack | undefined, local: Ticks): { prev: Keyframe | null; next: Keyframe | null } {
  let prev: Keyframe | null = null, next: Keyframe | null = null;
  for (const k of track ?? []) {
    if (k.t < local) prev = k;
    else if (k.t > local && !next) next = k;
  }
  return { prev, next };
}
