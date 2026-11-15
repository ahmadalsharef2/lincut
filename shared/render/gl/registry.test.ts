import { describe, expect, it } from 'vitest';
import { EFFECT_IDS } from '../../catalog/effects.ts';
import { TRANSITION_IDS } from '../../catalog/transitions.ts';
import { FILTER_IDS } from '../../catalog/filters.ts';
import { EFFECT_PROGRAMS, FILTER_PROGRAMS, TRANSITION_PROGRAMS, effectParams, transitionProgram } from './shaders/registry.ts';
import { hexToRgba } from './context.ts';

const sorted = (a: readonly string[]) => [...a].sort();

describe('shader registry ↔ catalog', () => {
  it('implements exactly the catalog effect ids', () => {
    expect(sorted(Object.keys(EFFECT_PROGRAMS))).toEqual(sorted(EFFECT_IDS));
  });
  it('implements exactly the catalog transition ids', () => {
    expect(sorted(Object.keys(TRANSITION_PROGRAMS))).toEqual(sorted(TRANSITION_IDS));
  });
  it('maps every filter preset to the uber program', () => {
    expect(sorted(Object.keys(FILTER_PROGRAMS))).toEqual(sorted(FILTER_IDS));
  });
  it('falls back to dissolve for unknown transitions', () => {
    expect(transitionProgram('nope').key).toBe('dissolve');
  });
});

describe('ParamReader', () => {
  it('maps UI units to shader units with catalog defaults', () => {
    const p = effectParams('blur', {});
    expect(p.sh('amount')).toBeCloseTo(0.015);
    const q = effectParams('fisheye', { strength: -100 });
    expect(q.sh('strength')).toBeCloseTo(-1);
    const r = effectParams('neon-edge', { color: [1, 0, 0] });
    expect(r.color('color')).toEqual([1, 0, 0]);
    expect(effectParams('neon-edge', {}).color('color')[1]).toBeCloseTo(0xdc / 255);
  });
});

describe('hexToRgba', () => {
  it('parses 6/8 digit colours', () => {
    expect(hexToRgba('#ff0000')).toEqual([1, 0, 0, 1]);
    expect(hexToRgba('#00000080')[3]).toBeCloseTo(128 / 255);
    expect(hexToRgba('bad')).toEqual([0, 0, 0, 1]);
  });
});
