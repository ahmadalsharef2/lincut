// shared/time.ts — FROZEN. Owner W1.
import type { Rational, Ticks } from './model/types.ts';

/** Integer flicks per second. Exact for 23.976/24/25/29.97/30/50/59.94/60 fps and 44.1/48 kHz. */
export const TPS = 705_600_000;

export const FPS_PRESETS: readonly Rational[] = [
  { num: 24000, den: 1001 }, { num: 24, den: 1 }, { num: 25, den: 1 },
  { num: 30000, den: 1001 }, { num: 30, den: 1 }, { num: 50, den: 1 },
  { num: 60000, den: 1001 }, { num: 60, den: 1 },
];

export const ticksPerFrame = (fps: Rational): Ticks => Math.round((TPS * fps.den) / fps.num);
export const secToTicks = (s: number): Ticks => Math.round(s * TPS);
export const ticksToSec = (t: Ticks): number => t / TPS;
export const fpsToNumber = (fps: Rational): number => fps.num / fps.den;
/** Index of the frame containing t (floor). */
export const frameIndex = (t: Ticks, fps: Rational): number => Math.floor(t / ticksPerFrame(fps) + 1e-9);
export const frameFloor = (t: Ticks, fps: Rational): Ticks => frameIndex(t, fps) * ticksPerFrame(fps);
export const frameRound = (t: Ticks, fps: Rational): Ticks => Math.round(t / ticksPerFrame(fps)) * ticksPerFrame(fps);
/** Snap an arbitrary measured fps (e.g. 29.97003) to the nearest preset; VFR → 30. */
export declare function snapFps(measured: number, isVFR: boolean): Rational;
/** "HH:MM:SS:FF" (FF = frame within second, 0-based). */
export declare function formatTimecode(t: Ticks, fps: Rational): string;
/** "MM:SS" for badges/ruler at coarse zoom. */
export declare function formatShort(t: Ticks): string;
export const dbToGain = (db: number): number => (db <= -60 ? 0 : Math.pow(10, db / 20));
