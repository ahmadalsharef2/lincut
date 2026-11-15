// shared/render/text/index.ts — W3.
export { rasterizeText, measureTextRaster, loadTextFonts } from './rasterize.ts';
export type { TextRaster, RasterizeOptions } from './rasterize.ts';
export { layoutText, wrapParagraph, splitGraphemes, applyCase, fontString } from './layout.ts';
export type { TextLayout, LaidLine, LaidUnit, TextMeasurer } from './layout.ts';
export { registerBundledFonts, waitForFont, getFontEpoch } from './fonts.ts';
export { registerAllBundledFonts, BUNDLED_FONT_URLS } from './bundled-fonts.ts';
export { rasterizeEmoji, loadEmojiFont, emojiFont, createCanvas, context2d } from './emoji.ts';
export type { AnyCanvas, AnyContext2D } from './emoji.ts';
