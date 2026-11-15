import { describe, expect, it } from 'vitest';
import { FILTER_IDS, EFFECT_IDS, TRANSITION_IDS, ANIM_IDS, EMOJI, EMOJI_CATEGORIES, FILTERS, EFFECTS } from '../../../shared/catalog/index.ts';

const unique = (a: readonly string[]) => new Set(a).size === a.length;

describe('catalog', () => {
  it('has the P0 counts with unique ids', () => {
    expect(FILTER_IDS).toHaveLength(27);
    expect(EFFECT_IDS).toHaveLength(25);
    expect(TRANSITION_IDS).toHaveLength(36);
    expect(ANIM_IDS).toHaveLength(30);
    for (const ids of [FILTER_IDS, EFFECT_IDS, TRANSITION_IDS, ANIM_IDS]) expect(unique(ids)).toBe(true);
    expect(unique(EMOJI.map((e) => e.char))).toBe(true);
    expect(EMOJI.length).toBeGreaterThan(250);
    expect(new Set(EMOJI.map((e) => e.category)).size).toBe(EMOJI_CATEGORIES.length);
  });
  it('effect defaults lie within their ranges', () => {
    for (const e of EFFECTS) for (const p of e.params) if (p.kind === 'number') {
      expect(p.default).toBeGreaterThanOrEqual(p.min);
      expect(p.default).toBeLessThanOrEqual(p.max);
    }
    expect(FILTERS.filter((f) => f.bloom).map((f) => f.id).sort()).toEqual(['dreamy', 'y2k']);
  });
});
