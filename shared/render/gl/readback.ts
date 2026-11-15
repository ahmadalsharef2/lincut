// Triple-buffered PBO readback (SPEC §9.5): readPixels into PIXEL_PACK_BUFFER, fence, poll, getBufferSubData.

const tick: () => Promise<void> = (() => {
  if (typeof MessageChannel === 'undefined') return () => new Promise<void>((r) => setTimeout(r, 0));
  const ch = new MessageChannel();
  const queue: (() => void)[] = [];
  ch.port1.onmessage = () => queue.shift()?.();
  return () =>
    new Promise<void>((r) => {
      queue.push(r);
      ch.port2.postMessage(0);
    });
})();

export class PboReadback {
  private readonly gl: WebGL2RenderingContext;
  private readonly pbos: WebGLBuffer[] = [];
  private readonly bufs: Uint8Array[] = [];
  private size = 0;
  private n = 0;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
  }

  /** Reads `w×h` RGBA8 from `fb` asynchronously. The returned view stays valid until two more calls. */
  read(fb: WebGLFramebuffer | null, w: number, h: number): Promise<Uint8Array> {
    const gl = this.gl;
    const size = w * h * 4;
    if (size !== this.size) this.realloc(size);
    const i = this.n++ % 3;
    const pbo = this.pbos[i]!;
    const buf = this.bufs[i]!;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
    gl.pixelStorei(gl.PACK_ALIGNMENT, 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    return this.wait(sync).then(() => {
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, buf);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      return buf;
    });
  }

  private async wait(sync: WebGLSync | null): Promise<void> {
    const gl = this.gl;
    if (!sync) return;
    const t0 = performance.now();
    try {
      for (;;) {
        const r = gl.clientWaitSync(sync, 0, 0);
        if (r === gl.ALREADY_SIGNALED || r === gl.CONDITION_SATISFIED || r === gl.WAIT_FAILED) return;
        if (gl.isContextLost() || performance.now() - t0 > 3000) return;
        await tick();
      }
    } finally {
      gl.deleteSync(sync);
    }
  }

  private realloc(size: number): void {
    const gl = this.gl;
    for (const p of this.pbos) gl.deleteBuffer(p);
    this.pbos.length = 0;
    this.bufs.length = 0;
    for (let i = 0; i < 3; i++) {
      const b = gl.createBuffer()!;
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, b);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, size, gl.STREAM_READ);
      this.pbos.push(b);
      this.bufs.push(new Uint8Array(size));
    }
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.size = size;
  }

  dispose(): void {
    for (const p of this.pbos) this.gl.deleteBuffer(p);
    this.pbos.length = 0;
    this.bufs.length = 0;
    this.size = 0;
  }
}
