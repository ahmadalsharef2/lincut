import { describe, expect, it } from 'vitest';
import { unitAnimState, layerAnim } from '../../../shared/render/plan/anim.ts';
import { rawSourceTime, sourceToLocal } from '../../../shared/render/plan/speed.ts';
import { TPS } from '../../../shared/time.ts';

describe('per-unit animation states', () => {
  it('typewriter reveals left → right and hides right → left', () => {
    const vis = (presetId: string, phase: 'in' | 'out', progress: number) =>
      Array.from({ length: 10 }, (_, i) => unitAnimState({ unit: 'char', presetId, phase, progress, spread: 0 }, i, 10, 50, 1080).opacity);
    expect(vis('typewriter', 'in', 0.5)).toEqual([1, 1, 1, 1, 1, 0, 0, 0, 0, 0]);
    expect(vis('typewriter-out', 'out', 0.3)).toEqual([1, 1, 1, 1, 1, 1, 1, 0, 0, 0]);
  });
  it('letter-fall starts with the last letter', () => {
    const s = (i: number, p: number) => unitAnimState({ unit: 'char', presetId: 'letter-fall', phase: 'out', progress: p, spread: 0.8 }, i, 5, 50, 1080);
    expect(s(0, 0).opacity).toBe(1);
    expect(s(4, 0.3).dy).toBeGreaterThan(s(0, 0.3).dy);
    expect(s(0, 1).opacity).toBe(0);
  });
  it('wave loops by seconds per char', () => {
    const a = unitAnimState({ unit: 'char', presetId: 'wave', phase: 'loop', progress: 0.25, spread: 0 }, 0, 4, 100, 1080);
    const b = unitAnimState({ unit: 'char', presetId: 'wave', phase: 'loop', progress: 0.25, spread: 0 }, 1, 4, 100, 1080);
    expect(a.dy).not.toBeCloseTo(b.dy);
  });
  it('sticker reveal falls back to a fade', () => {
    const r = layerAnim({ in: { presetId: 'wipe-right', duration: TPS, speed: 1 }, out: null, loop: null, combo: null }, TPS / 2, 3 * TPS, false);
    expect(r.units).toBeNull();
    expect(r.state!.opacity).toBeGreaterThan(0);
    expect(r.state!.opacity).toBeLessThan(1);
  });
});

describe('reverse speed', () => {
  it('maps backwards from sourceIn', () => {
    const c = { sourceIn: 10 * TPS, speed: { rate: 2 }, reversed: true };
    expect(rawSourceTime(c, TPS)).toBe(8 * TPS);
    expect(sourceToLocal(c, 8 * TPS)).toBe(TPS);
  });
});
