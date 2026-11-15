// shared/render/text/layout.ts — W3. Deterministic text layout (wrap, align, unit boxes) over a pluggable measurer.
import type { TextStyle } from '../../model/types.ts';
import { fontStack } from '../../catalog/fonts.ts';

/** Measures advance widths in px for the current font (letter spacing included). */
export interface TextMeasurer {
  width(s: string): number;
  /** Font ascent / descent in px (for baseline placement). */
  ascent: number;
  descent: number;
}

export interface LaidUnit { text: string; x: number; w: number; line: number }
export interface LaidLine { text: string; x: number; width: number; top: number; baseline: number; chars: LaidUnit[]; words: LaidUnit[] }
export interface TextLayout {
  lines: LaidLine[];
  blockW: number;
  blockH: number;
  fontPx: number;
  lineHeightPx: number;
  letterSpacingPx: number;
  font: string;
}

let segmenter: Intl.Segmenter | null | undefined;
/** Grapheme clusters (emoji, combining marks stay whole). */
export function splitGraphemes(s: string): string[] {
  if (segmenter === undefined) segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
  if (!segmenter) return Array.from(s);
  const out: string[] = [];
  for (const seg of segmenter.segment(s)) out.push(seg.segment);
  return out;
}

export function applyCase(text: string, c: TextStyle['textCase']): string {
  return c === 'upper' ? text.toUpperCase() : c === 'lower' ? text.toLowerCase() : text;
}

export function fontString(style: TextStyle, fontPx: number): string {
  const w = Math.round(Math.min(900, Math.max(100, style.fontWeight || 400)));
  return `${style.italic ? 'italic ' : ''}${w} ${fontPx.toFixed(2)}px ${fontStack(style.fontFamily)}`;
}

/** Greedy word wrap; words wider than maxW are broken by grapheme. maxW ≤ 0 → no wrapping. */
export function wrapParagraph(par: string, maxW: number, m: TextMeasurer): string[] {
  if (maxW <= 0 || m.width(par) <= maxW) return [par];
  const tokens = par.split(/(\s+)/).filter((x) => x.length > 0);
  const lines: string[] = [];
  let cur = '';
  const pushBroken = (word: string) => {
    let piece = '';
    for (const g of splitGraphemes(word)) {
      if (piece && m.width(piece + g) > maxW) { lines.push(piece); piece = g; } else piece += g;
    }
    cur = piece;
  };
  for (const tok of tokens) {
    const isSpace = /^\s+$/.test(tok);
    const next = cur + tok;
    if (m.width(next.trimEnd()) <= maxW) { cur = next; continue; }
    if (isSpace) { lines.push(cur.trimEnd()); cur = ''; continue; }
    if (cur.trim()) lines.push(cur.trimEnd());
    cur = '';
    if (m.width(tok) > maxW) pushBroken(tok); else cur = tok;
  }
  if (cur.trim() || lines.length === 0) lines.push(cur.trimEnd());
  return lines;
}

/** Lay out text (case already applied by the caller or here via style). Coordinates are relative to the text block's top-left. */
export function layoutText(rawText: string, style: TextStyle, pxScale: number, wrapWidthPx: number, m: TextMeasurer): TextLayout {
  const fontPx = Math.max(1, style.fontSize * pxScale);
  const lineHeightPx = fontPx * (style.lineHeight > 0 ? style.lineHeight : 1.2);
  const text = applyCase(rawText, style.textCase);
  const rows: string[] = [];
  for (const par of text.split('\n')) rows.push(...wrapParagraph(par, wrapWidthPx, m));

  const widths = rows.map((r) => m.width(r));
  const blockW = Math.max(0, ...widths);
  const glyphH = m.ascent + m.descent;
  const lines: LaidLine[] = rows.map((row, li) => {
    const width = widths[li];
    const x = style.align === 'left' ? 0 : style.align === 'right' ? blockW - width : (blockW - width) / 2;
    const top = li * lineHeightPx;
    const baseline = top + (lineHeightPx - glyphH) / 2 + m.ascent;
    const chars: LaidUnit[] = [];
    let prefix = '';
    for (const g of splitGraphemes(row)) {
      const cx = m.width(prefix);
      prefix += g;
      if (/^\s+$/.test(g)) continue;
      chars.push({ text: g, x: x + cx, w: Math.max(0, m.width(prefix) - cx), line: li });
    }
    const words: LaidUnit[] = [];
    const re = /\S+/g;
    let mt: RegExpExecArray | null;
    while ((mt = re.exec(row))) {
      const wx = m.width(row.slice(0, mt.index));
      words.push({ text: mt[0], x: x + wx, w: m.width(mt[0]), line: li });
    }
    return { text: row, x, width, top, baseline, chars, words };
  });
  return {
    lines, blockW, blockH: rows.length * lineHeightPx, fontPx, lineHeightPx,
    letterSpacingPx: (style.letterSpacing || 0) * fontPx, font: fontString(style, fontPx),
  };
}
