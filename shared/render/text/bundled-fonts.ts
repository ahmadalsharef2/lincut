// shared/render/text/bundled-fonts.ts — W3. Static URLs of assets/fonts/* (Vite rewrites each `new URL(…, import.meta.url)`
// to a served/hashed asset), plus one-shot registration used lazily by the rasterizer.
import { registerBundledFonts } from './fonts.ts';

/** Never throws at module init (e.g. bundled without import.meta support): unresolvable → ''. */
function fontUrl(make: () => URL): string {
  try { return make().href; } catch { return ''; }
}

export const BUNDLED_FONT_URLS: Readonly<Record<string, string>> = {
  'Inter.woff2': fontUrl(() => new URL('../../../assets/fonts/Inter.woff2', import.meta.url)),
  'Montserrat.woff2': fontUrl(() => new URL('../../../assets/fonts/Montserrat.woff2', import.meta.url)),
  'Poppins.woff2': fontUrl(() => new URL('../../../assets/fonts/Poppins.woff2', import.meta.url)),
  'BebasNeue.woff2': fontUrl(() => new URL('../../../assets/fonts/BebasNeue.woff2', import.meta.url)),
  'Oswald.woff2': fontUrl(() => new URL('../../../assets/fonts/Oswald.woff2', import.meta.url)),
  'PlayfairDisplay.woff2': fontUrl(() => new URL('../../../assets/fonts/PlayfairDisplay.woff2', import.meta.url)),
  'Lobster.woff2': fontUrl(() => new URL('../../../assets/fonts/Lobster.woff2', import.meta.url)),
  'Pacifico.woff2': fontUrl(() => new URL('../../../assets/fonts/Pacifico.woff2', import.meta.url)),
  'PermanentMarker.woff2': fontUrl(() => new URL('../../../assets/fonts/PermanentMarker.woff2', import.meta.url)),
  'Bangers.woff2': fontUrl(() => new URL('../../../assets/fonts/Bangers.woff2', import.meta.url)),
  'RobotoSlab.woff2': fontUrl(() => new URL('../../../assets/fonts/RobotoSlab.woff2', import.meta.url)),
  'NotoSansArabic.woff2': fontUrl(() => new URL('../../../assets/fonts/NotoSansArabic.woff2', import.meta.url)),
};

let pending: Promise<string[]> | null = null;
/** Register all bundled fonts once per window/worker (safe to call repeatedly; resolves with loaded families). */
export function registerAllBundledFonts(): Promise<string[]> {
  pending ??= registerBundledFonts((f) => BUNDLED_FONT_URLS[f] ?? '');
  return pending;
}
