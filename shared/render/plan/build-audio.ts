// shared/render/plan/build-audio.ts — W3. Audible clip segments intersecting [t0, t1). Audio hard-cuts at transitions (P0).
import type { Project, Ticks } from '../../model/types.ts';
import type { AudioPlan, AudioPlanSegment } from './types.ts';
import { clipIsAudible } from './gain.ts';
import { rawSourceTime } from './speed.ts';

export function buildAudioPlan(project: Project, t0: Ticks, t1: Ticks): AudioPlan {
  const segments: AudioPlanSegment[] = [];
  const trackIds = [...project.visualTrackOrder, ...project.audioTrackOrder];
  for (const trackId of trackIds) {
    const track = project.tracks[trackId];
    if (!track || (track.kind !== 'video' && track.kind !== 'audio')) continue;
    for (const id of track.clipIds) {
      const clip = project.clips[id];
      if (!clip || (clip.type !== 'video' && clip.type !== 'audio')) continue;
      const asset = project.assets[clip.assetId];
      if (!asset || !asset.audio || !clipIsAudible(clip, track)) continue;
      const s = Math.max(clip.start, t0);
      const e = Math.min(clip.start + clip.duration, t1);
      if (e <= s) continue;
      const reversed = clip.type === 'video' ? clip.reversed : false;
      segments.push({
        clipId: clip.id, assetId: clip.assetId, timelineStart: s, timelineEnd: e,
        sourceStart: Math.max(0, rawSourceTime({ sourceIn: clip.sourceIn, speed: clip.speed, reversed }, s - clip.start)),
        rate: clip.speed.rate, preservePitch: clip.speed.preservePitch, reversed,
      });
    }
  }
  segments.sort((a, b) => a.timelineStart - b.timelineStart || (a.clipId < b.clipId ? -1 : 1));
  return { segments };
}
