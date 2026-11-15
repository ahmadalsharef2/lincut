// shared/render/plan/speed.ts — W3. Timeline ↔ source time (SPEC §6.1). Constant speed, optional reverse.
import type { AudioClip, MediaAsset, Rational, Ticks, VideoClip } from '../../model/types.ts';
import { TPS } from '../../time.ts';

type Timed = { start: Ticks; duration: Ticks };
type Sourced = { sourceIn: Ticks; speed: { rate: number }; reversed?: boolean };

export const clipEnd = (c: Timed): Ticks => c.start + c.duration;
export const clipLocal = (c: Timed, t: Ticks): Ticks => t - c.start;
export const isActiveAt = (c: Timed, t: Ticks): boolean => t >= c.start && t < c.start + c.duration;

/** Source time at clip-local time, unclamped (may be < 0 or past the media end on transition handles). */
export function rawSourceTime(c: Sourced, local: Ticks): Ticks {
  const d = Math.round(local * c.speed.rate);
  return c.reversed ? c.sourceIn - d : c.sourceIn + d;
}

/** Duration of one frame of the asset's own fps (0 for audio-only / unknown). */
export function assetFrameTicks(asset: MediaAsset): Ticks {
  const fps: Rational | undefined = asset.video?.fps;
  return fps && fps.num > 0 && fps.den > 0 ? Math.round((TPS * fps.den) / fps.num) : 0;
}

/** Clamp to [0, asset.duration − 1 frame]: handles past the media edge hold the edge frame. */
export function clampSourceTime(asset: MediaAsset | undefined, src: Ticks): Ticks {
  if (!asset) return Math.max(0, src);
  const max = Math.max(0, asset.duration - assetFrameTicks(asset));
  return src < 0 ? 0 : src > max ? max : src;
}

/** Clamped, startOffset-normalised source time for timeline time t. */
export function sourceTimeAt(clip: VideoClip | AudioClip, asset: MediaAsset | undefined, t: Ticks): Ticks {
  return clampSourceTime(asset, rawSourceTime(clip as Sourced, t - clip.start));
}

/** Source time of the clip's end (exclusive). Reversed: lower bound. */
export function sourceOut(c: Sourced & Timed): Ticks {
  return rawSourceTime(c, c.duration);
}

/** Clip-local timeline time at which source time `src` plays. */
export function sourceToLocal(c: Sourced, src: Ticks): Ticks {
  const d = c.reversed ? c.sourceIn - src : src - c.sourceIn;
  return Math.round(d / c.speed.rate);
}

/** New timeline duration when changing speed (keeps sourceIn/sourceOut), frame-rounded, ≥ 1 frame. */
export function durationForRate(c: Sourced & Timed, newRate: number, fps: Rational): Ticks {
  const span = Math.abs(sourceOut(c) - c.sourceIn);
  const tpf = Math.round((TPS * fps.den) / fps.num);
  return Math.max(tpf, Math.round(span / newRate / tpf) * tpf);
}

/** Factor to multiply keyframe times by when the rate changes (oldRate/newRate). */
export const keyTimeScaleForRate = (oldRate: number, newRate: number): number => oldRate / newRate;

/** Longest timeline duration the clip may have at `sourceIn` within media bounds (Invariant 5). */
export function maxDurationFor(c: Sourced, asset: MediaAsset): Ticks {
  const avail = c.reversed ? c.sourceIn : asset.duration - c.sourceIn;
  return Math.max(0, Math.floor(avail / c.speed.rate));
}
