// Small WebGL2 helpers shared by the compositor and by source providers (W5 preview, W6 export).
//
// Orientation convention (R§12.1): SourceTexture data is bottom-up (uv (0,0) = bottom-left), i.e. uploaded with
// UNPACK_FLIP_Y_WEBGL = true. Sources uploaded top-down must set `flipY: true` on the SourceTexture.

export function createTexture(gl: WebGL2RenderingContext, filter: number = gl.LINEAR): WebGLTexture {
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
}

export type TexImageSourceLike = TexImageSource;

/**
 * Uploads a DOM/bitmap source (HTMLVideoElement, VideoFrame, canvas, ImageData…) as a bottom-up RGBA texture.
 * `premultiply` should be true for sources with alpha (text, stickers); video is opaque either way.
 */
export function uploadRgba(
  gl: WebGL2RenderingContext,
  tex: WebGLTexture,
  src: TexImageSourceLike,
  premultiply = true,
): void {
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premultiply);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
}

/**
 * Uploads one raw plane (R8 for Y/U/V of I420, RG8 for NV12 UV) from top-down memory. The resulting texture is
 * top-down, so the SourceTexture that references it must carry `flipY: true`.
 */
export function uploadPlane(
  gl: WebGL2RenderingContext,
  tex: WebGLTexture,
  data: ArrayBufferView,
  width: number,
  height: number,
  channels: 1 | 2 | 4,
): void {
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  const ifmt = channels === 1 ? gl.R8 : channels === 2 ? gl.RG8 : gl.RGBA8;
  const fmt = channels === 1 ? gl.RED : channels === 2 ? gl.RG : gl.RGBA;
  gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, width, height, 0, fmt, gl.UNSIGNED_BYTE, data);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
}

/** '#RRGGBB' / '#RRGGBBAA' / '#RGB' → straight RGBA 0..1. Invalid input → opaque black. */
export function hexToRgba(hex: string | undefined | null): [number, number, number, number] {
  if (!hex || hex[0] !== '#') return [0, 0, 0, 1];
  let h = hex.slice(1);
  if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join('');
  const n = (i: number) => parseInt(h.slice(i, i + 2), 16) / 255;
  if (h.length !== 6 && h.length !== 8) return [0, 0, 0, 1];
  const r = n(0), g = n(2), b = n(4), a = h.length === 8 ? n(6) : 1;
  if ([r, g, b, a].some((v) => Number.isNaN(v))) return [0, 0, 0, 1];
  return [r, g, b, a];
}

/** True when the context runs on a software rasterizer (SwiftShader/llvmpipe): used for diagnostics. */
export function rendererInfo(gl: WebGL2RenderingContext): { renderer: string; software: boolean } {
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const renderer = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  return { renderer, software: /swiftshader|llvmpipe|software/i.test(renderer) };
}
