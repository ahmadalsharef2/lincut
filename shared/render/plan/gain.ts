// shared/render/plan/gain.ts — W3. Clip gain at timeline time; shared by the preview AudioEngine and the export mixer.
import type { Clip, ID, Project, Ticks, Track } from '../../model/types.ts';
import { dbToGain } from '../../time.ts';
import { evalProp } from './keyframes.ts';

/** Linear fade envelope 0..1 at clip-local time. */
export function fadeEnvelope(fadeIn: Ticks, fadeOut: Ticks, duration: Ticks, local: Ticks): number {
  let g = 1;
  if (fadeIn > 0 && local < fadeIn) g *= Math.max(0, local / fadeIn);
  if (fadeOut > 0 && local > duration - fadeOut) g *= Math.max(0, (duration - local) / fadeOut);
  return g;
}

/** True if the clip contributes audio at all (ignores time). */
export function clipIsAudible(clip: Clip, track: Track | undefined, hasAudio = true): boolean {
  if (clip.type !== 'video' && clip.type !== 'audio') return false;
  if (!clip.enabled || clip.muted || !hasAudio) return false;
  if (clip.type === 'video' && clip.audioDetached) return false;
  if (track && track.muted) return false;
  return true;
}

/** Gain of a clip at timeline time t, given its track (no project lookups; for tight mixer loops). */
export function clipGainForClip(clip: Clip, track: Track | undefined, t: Ticks): number {
  if (!clipIsAudible(clip, track)) return 0;
  const local = t - clip.start;
  if (local < 0 || local >= clip.duration) return 0;
  const a = clip as Extract<Clip, { type: 'video' | 'audio' }>;
  const db = evalProp(clip, 'volume', local, a.volumeDb);
  return dbToGain(db) * fadeEnvelope(a.fadeIn, a.fadeOut, clip.duration, local);
}

/** Linear gain of a clip at timeline time t: volume (keyframes/static dB) × fades × mute/track-mute/enabled. */
export function clipGainAt(project: Project, clipId: ID, t: Ticks): number {
  const clip = project.clips[clipId];
  if (!clip) return 0;
  const asset = 'assetId' in clip ? project.assets[clip.assetId] : undefined;
  if (asset && !asset.audio) return 0;
  return clipGainForClip(clip, project.tracks[clip.trackId], t);
}

/** Gain samples at n evenly spaced times over [t0, t1] (inclusive ends) — for WebAudio setValueCurveAtTime / mixers. */
export function clipGainCurve(project: Project, clipId: ID, t0: Ticks, t1: Ticks, n: number): Float32Array {
  const out = new Float32Array(Math.max(2, n));
  const step = (t1 - t0) / (out.length - 1);
  for (let i = 0; i < out.length; i++) out[i] = clipGainAt(project, clipId, Math.round(t0 + i * step));
  return out;
}
