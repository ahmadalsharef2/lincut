// shared/render/text/fonts.ts — W3. Registers the bundled OFL fonts (assets/fonts) with the window's or worker's FontFaceSet.
import { BUNDLED_FONTS } from '../../catalog/fonts.ts';

function fontSet(): FontFaceSet | undefined {
  const g = globalThis as { document?: { fonts?: FontFaceSet }; fonts?: FontFaceSet };
  return g.document?.fonts ?? g.fonts;
}

let epoch = 0;
let listening = false;
/** Bumped whenever font faces finish loading; part of text raster keys so cached bitmaps re-render with the real font. */
export function getFontEpoch(): number {
  if (!listening) {
    listening = true;
    fontSet()?.addEventListener?.('loadingdone', (e) => { if (((e as FontFaceSetLoadEvent).fontfaces?.length ?? 1) > 0) epoch++; });
  }
  return epoch;
}

/** Load every bundled font file; `urlFor(file)` maps e.g. 'Inter.woff2' to a fetchable URL.
 *  Missing files are skipped (the system font of that family, or the fallback stack, is used). Returns the loaded families. */
export async function registerBundledFonts(urlFor: (file: string) => string): Promise<string[]> {
  const set = fontSet();
  if (!set || typeof FontFace === 'undefined') return [];
  const loaded: string[] = [];
  await Promise.all(BUNDLED_FONTS.map(async (f) => {
    const url = f.file ? urlFor(f.file) : '';
    if (!url) return;
    try {
      const weight = f.weights.length > 1 ? `${Math.min(...f.weights)} ${Math.max(...f.weights)}` : String(f.weights[0] ?? 400);
      const face = new FontFace(f.family, `url("${url}")`, { weight, display: 'block' });
      await face.load();
      set.add(face);
      loaded.push(f.family);
      epoch++;
    } catch { /* not shipped */ }
  }));
  return loaded;
}

/** Resolve once the given CSS font (e.g. layout.font) is ready, or after `timeoutMs`. */
export async function waitForFont(font: string, sample = 'A', timeoutMs = 1500): Promise<void> {
  const set = fontSet();
  if (!set) return;
  await Promise.race([set.load(font, sample).catch(() => undefined), new Promise((r) => setTimeout(r, timeoutMs))]);
}
