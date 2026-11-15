// shared/catalog/fonts.ts — W3. Bundled OFL fonts (SPEC §10.6). Files live in assets/fonts/ when shipped;
// a missing file falls back to the system font of the same family (Inter is installed on most systems).
import type { FontDef } from './types.ts';

export const BUNDLED_FONTS: readonly FontDef[] = [
  { family: 'Inter', file: 'Inter.woff2', weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], category: 'sans' },
  { family: 'Montserrat', file: 'Montserrat.woff2', weights: [400, 600, 700, 800, 900], category: 'sans' },
  { family: 'Poppins', file: 'Poppins.woff2', weights: [700], category: 'sans' },
  { family: 'Bebas Neue', file: 'BebasNeue.woff2', weights: [400], category: 'display' },
  { family: 'Oswald', file: 'Oswald.woff2', weights: [200, 300, 400, 500, 600, 700], category: 'display' },
  { family: 'Playfair Display', file: 'PlayfairDisplay.woff2', weights: [400, 700, 900], category: 'serif' },
  { family: 'Lobster', file: 'Lobster.woff2', weights: [400], category: 'script' },
  { family: 'Pacifico', file: 'Pacifico.woff2', weights: [400], category: 'script' },
  { family: 'Permanent Marker', file: 'PermanentMarker.woff2', weights: [400], category: 'script' },
  { family: 'Bangers', file: 'Bangers.woff2', weights: [400], category: 'display' },
  { family: 'Roboto Slab', file: 'RobotoSlab.woff2', weights: [400, 700, 900], category: 'serif' },
  { family: 'Noto Sans Arabic', file: 'NotoSansArabic.woff2', weights: [400, 700, 900], category: 'arabic' },
];

export const DEFAULT_FONT_FAMILY = 'Inter';
export const BUNDLED_FONT_FAMILIES: readonly string[] = BUNDLED_FONTS.map((f) => f.family);
export const getFont = (family: string): FontDef | undefined => BUNDLED_FONTS.find((f) => f.family === family);
/** CSS font-family list with generic fallbacks, used by the text rasterizer and font pickers. */
export function fontStack(family: string): string {
  const q = /^[\w-]+$/.test(family) ? family : `"${family.replace(/"/g, '')}"`;
  return `${q}, "Noto Sans", "Noto Sans Arabic", "Noto Color Emoji", sans-serif`;
}
