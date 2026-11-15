import { describe, expect, it } from 'vitest';
import { layoutText, wrapParagraph, splitGraphemes } from '../../../shared/render/text/layout.ts';
import type { TextStyle } from '../../../shared/model/types.ts';

const mono = { width: (s: string) => s.length * 10, ascent: 8, descent: 2 };
const style = {
  fontFamily: 'Inter', fontWeight: 700, italic: false, underline: false, textCase: 'upper', fontSize: 10, color: '#FFFFFF', letterSpacing: 0,
  lineHeight: 2, align: 'center', maxWidth: 0, stroke: { enabled: false, color: '#000', width: 0 },
  background: { enabled: false, color: '#000', opacity: 1, radius: 0, padX: 0, padY: 0 },
  shadow: { enabled: false, color: '#000', opacity: 1, blur: 0, distance: 0, angle: 0 },
  glow: { enabled: false, color: '#fff', radius: 0, intensity: 0 }, curve: 0,
} as TextStyle;

describe('text layout', () => {
  it('wraps greedily and breaks long words', () => {
    expect(wrapParagraph('hello big world', 90, mono)).toEqual(['hello big', 'world']);
    expect(wrapParagraph('abcdefghijkl', 50, mono)).toEqual(['abcde', 'fghij', 'kl']);
    expect(wrapParagraph('short', 0, mono)).toEqual(['short']);
  });
  it('aligns lines and records units', () => {
    const l = layoutText('ab\ncdef', style, 1, 0, mono);
    expect(l.lines.map((x) => x.text)).toEqual(['AB', 'CDEF']);
    expect(l.blockW).toBe(40);
    expect(l.blockH).toBe(40);
    expect(l.lines[0].x).toBe(10);
    expect(l.lines[1].chars).toHaveLength(4);
    expect(l.lines[0].baseline).toBe(5 + 8);
    expect(splitGraphemes('a👍🏽b')).toEqual(['a', '👍🏽', 'b']);
  });
});
