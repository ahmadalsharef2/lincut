// Pool of RGBA8 / RGBA16F framebuffer targets, reused across frames.

export interface Fbo {
  fb: WebGLFramebuffer;
  tex: WebGLTexture;
  w: number;
  h: number;
  float: boolean;
  bytes: number;
}

interface Entry {
  fbo: Fbo;
  inUse: boolean;
  lastUsed: number;
}

export class FboPool {
  private readonly gl: WebGL2RenderingContext;
  private readonly entries: Entry[] = [];
  private frame = 0;
  readonly floatSupported: boolean;
  bytes = 0;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.floatSupported = !!gl.getExtension('EXT_color_buffer_float');
  }

  acquire(w: number, h: number, float = false): Fbo {
    w = Math.max(1, Math.round(w));
    h = Math.max(1, Math.round(h));
    const wantFloat = float && this.floatSupported;
    for (const e of this.entries) {
      if (!e.inUse && e.fbo.w === w && e.fbo.h === h && e.fbo.float === wantFloat) {
        e.inUse = true;
        e.lastUsed = this.frame;
        return e.fbo;
      }
    }
    const fbo = this.create(w, h, wantFloat);
    this.entries.push({ fbo, inUse: true, lastUsed: this.frame });
    return fbo;
  }

  release(fbo: Fbo | null | undefined): void {
    if (!fbo) return;
    for (const e of this.entries) {
      if (e.fbo === fbo) {
        e.inUse = false;
        return;
      }
    }
  }

  /** Called once per rendered frame: frees targets idle for more than `maxIdle` frames. */
  endFrame(maxIdle = 90): void {
    this.frame++;
    for (let i = this.entries.length - 1; i >= 0; i--) {
      const e = this.entries[i]!;
      if (e.inUse) e.inUse = false; // safety: nothing survives across frames except via keep()
      if (this.frame - e.lastUsed > maxIdle) {
        this.destroy(e.fbo);
        this.entries.splice(i, 1);
      }
    }
  }

  private create(w: number, h: number, float: boolean): Fbo {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    if (float) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const bytes = w * h * (float ? 8 : 4);
    this.bytes += bytes;
    return { fb, tex, w, h, float, bytes };
  }

  private destroy(f: Fbo): void {
    this.gl.deleteFramebuffer(f.fb);
    this.gl.deleteTexture(f.tex);
    this.bytes -= f.bytes;
  }

  dispose(): void {
    for (const e of this.entries) this.destroy(e.fbo);
    this.entries.length = 0;
    this.bytes = 0;
  }
}
