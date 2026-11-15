// Shader compile/link cache with uniform-location lookup.
import { VERT_FULLSCREEN, VERT_QUAD } from './shaders/common.ts';

export type UniformValue = number | boolean | readonly number[];
export type UniformMap = Record<string, UniformValue>;

export interface Program {
  key: string;
  prog: WebGLProgram;
  loc(name: string): WebGLUniformLocation | null;
}

export class ProgramCache {
  private readonly gl: WebGL2RenderingContext;
  private readonly progs = new Map<string, Program>();
  private readonly shaders = new Map<string, WebGLShader>();
  private readonly failed = new Set<string>();

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
  }

  /** Returns a linked program, compiling on first use. Returns null (and logs once) if compilation fails. */
  get(key: string, fragSrc: string, vert: 'fullscreen' | 'quad' = 'fullscreen'): Program | null {
    const fullKey = `${vert}:${key}`;
    const hit = this.progs.get(fullKey);
    if (hit) return hit;
    if (this.failed.has(fullKey)) return null;
    const gl = this.gl;
    try {
      const vs = this.shader(gl.VERTEX_SHADER, vert === 'quad' ? VERT_QUAD : VERT_FULLSCREEN);
      const fs = this.shader(gl.FRAGMENT_SHADER, fragSrc);
      const prog = gl.createProgram();
      if (!prog) throw new Error('createProgram failed');
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS) && !gl.isContextLost()) {
        const log = gl.getProgramInfoLog(prog);
        gl.deleteProgram(prog);
        throw new Error(`link ${key}: ${log ?? ''}`);
      }
      const locs = new Map<string, WebGLUniformLocation | null>();
      const p: Program = {
        key: fullKey,
        prog,
        loc(name: string) {
          let l = locs.get(name);
          if (l === undefined) {
            l = gl.getUniformLocation(prog, name);
            locs.set(name, l);
          }
          return l;
        },
      };
      this.progs.set(fullKey, p);
      return p;
    } catch (e) {
      this.failed.add(fullKey);
      console.error('[lincut/gl] program failed', key, e);
      return null;
    }
  }

  private shader(type: number, src: string): WebGLShader {
    const cached = this.shaders.get(src);
    if (cached) return cached;
    const gl = this.gl;
    const sh = gl.createShader(type);
    if (!sh) throw new Error('createShader failed');
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS) && !gl.isContextLost()) {
      const log = gl.getShaderInfoLog(sh);
      gl.deleteShader(sh);
      throw new Error(`compile: ${log ?? ''}\n${numbered(src)}`);
    }
    this.shaders.set(src, sh);
    return sh;
  }

  /** Sets float-family uniforms by value shape: number/boolean → 1f, arrays of 2/3/4 → vecN, 9 → mat3. */
  static setUniforms(gl: WebGL2RenderingContext, p: Program, u: UniformMap): void {
    for (const name in u) {
      const l = p.loc(name);
      if (!l) continue;
      const v = u[name]!;
      if (typeof v === 'number') gl.uniform1f(l, v);
      else if (typeof v === 'boolean') gl.uniform1f(l, v ? 1 : 0);
      else if (v.length === 2) gl.uniform2f(l, v[0]!, v[1]!);
      else if (v.length === 3) gl.uniform3f(l, v[0]!, v[1]!, v[2]!);
      else if (v.length === 4) gl.uniform4f(l, v[0]!, v[1]!, v[2]!, v[3]!);
      else if (v.length === 9) gl.uniformMatrix3fv(l, false, v as number[]);
      else if (v.length === 1) gl.uniform1f(l, v[0]!);
    }
  }

  dispose(): void {
    const gl = this.gl;
    for (const p of this.progs.values()) gl.deleteProgram(p.prog);
    for (const s of this.shaders.values()) gl.deleteShader(s);
    this.progs.clear();
    this.shaders.clear();
    this.failed.clear();
  }
}

function numbered(src: string): string {
  return src
    .split('\n')
    .map((l, i) => `${String(i + 1).padStart(4)} ${l}`)
    .join('\n');
}
