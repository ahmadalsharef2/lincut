import { expect, it } from 'vitest';
import type { Clip, Project, Track } from '../../../shared/model/types.ts';
import { TPS } from '../../../shared/time.ts';
import { buildFramePlan } from '../../../shared/render/plan/build-frame.ts';

const S = (s: number) => Math.round(s * TPS);

it('builds a 20-layer plan quickly', () => {
  const base = {
    trackId: '', name: 'c', start: 0, duration: S(10), enabled: true, groupId: null, linkId: null, keyframes: {},
    transform: { x: 0, y: 0, scale: 1, stretchX: 1, stretchY: 1, rotation: 0, flipH: false, flipV: false }, opacity: 1, blend: 'normal' as const,
    anim: { in: { presetId: 'pop', duration: S(1), speed: 1 }, out: null, loop: { presetId: 'pulse', duration: S(1), speed: 1 }, combo: null },
  };
  const clips: Clip[] = [];
  const tracks: Track[] = [];
  for (let i = 0; i < 20; i++) {
    const id = 'c' + i, tid = 't' + i;
    tracks.push({ id: tid, kind: 'sticker', isMain: i === 0, name: tid, clipIds: [id], locked: false, hidden: false, muted: false, height: 'M' });
    clips.push({ ...base, id, trackId: tid, type: 'sticker', source: { kind: 'emoji', char: '😀' } });
  }
  const p = {
    schemaVersion: 1, id: 'p', name: 'p', createdAt: '', modifiedAt: '',
    canvas: { aspect: '16:9', width: 1920, height: 1080, fps: { num: 30, den: 1 }, adapted: false, background: { kind: 'color', color: '#000000' }, sampleRate: 48000, channels: 2 },
    assets: {}, tracks: Object.fromEntries(tracks.map((t) => [t.id, t])), visualTrackOrder: tracks.map((t) => t.id), audioTrackOrder: [],
    clips: Object.fromEntries(clips.map((c) => [c.id, c])), transitions: {}, markers: [],
    editor: { magnet: true, snapping: true, linkage: true, previewAxis: false, zoom: 0 }, cover: null, mediaPolicy: 'reference',
  } as Project;
  for (let i = 0; i < 200; i++) buildFramePlan(p, S(i / 30), 'preview');
  const t0 = performance.now();
  const N = 1000;
  for (let i = 0; i < N; i++) buildFramePlan(p, S((i % 300) / 30), 'preview');
  const ms = (performance.now() - t0) / N;
  console.log('buildFramePlan ms/frame (20 layers):', ms.toFixed(4));
  expect(buildFramePlan(p, S(2), 'preview').layers).toHaveLength(20);
  expect(ms).toBeLessThan(1);
});
