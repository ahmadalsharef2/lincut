// Effect program interface shared by the registry and the compositor.
import type { ParamDef } from '../../../../catalog/types.ts';
import type { UniformMap } from '../../programs.ts';
import type { Fbo } from '../../fbo-pool.ts';

export type PassParams = Record<string, number | boolean | [number, number, number]>;

export interface EffectCtx {
  /** Target size in px. */
  w: number;
  h: number;
  timeSec: number;
  frameIndex: number;
  params: ParamReader;
}

/** Runs extra passes for multi-pass effects; implemented by the compositor. */
export interface EffectRunner {
  pass(key: string, frag: string, uniforms: UniformMap, inputs: Record<string, WebGLTexture>, target: Fbo): void;
  /** Gaussian blur of `input` with sigma in px of `input`; returns a new pooled target (caller releases). */
  blur(input: Fbo, sigmaPx: number, float?: boolean): Fbo;
  acquire(w: number, h: number, float?: boolean): Fbo;
  release(f: Fbo): void;
}

export interface SimpleEffect {
  kind: 'simple';
  /** Program cache key (shared by variants that only differ in uniforms). */
  key: string;
  frag: string;
  uniforms(ctx: EffectCtx): UniformMap;
}

export interface CustomEffect {
  kind: 'custom';
  run(r: EffectRunner, ctx: EffectCtx, input: Fbo, output: Fbo): void;
}

export type EffectProgram = SimpleEffect | CustomEffect;

/** Reads pass params in UI units with catalog defaults, plus conversion to shader units. */
export class ParamReader {
  private readonly defs: readonly ParamDef[];
  private readonly p: PassParams;
  constructor(defs: readonly ParamDef[], p: PassParams | undefined) {
    this.defs = defs;
    this.p = p ?? {};
  }
  private def(key: string): ParamDef | undefined {
    return this.defs.find((d) => d.key === key);
  }
  /** Raw UI-unit number (catalog default, then `fallback`). */
  num(key: string, fallback = 0): number {
    const v = this.p[key];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'boolean') return v ? 1 : 0;
    const d = this.def(key);
    if (d && (d.kind === 'number' || d.kind === 'enum')) return d.default;
    if (d && d.kind === 'bool') return d.default ? 1 : 0;
    return fallback;
  }
  /** 0..1 position of the value inside its UI range. */
  u01(key: string, fallback = 0): number {
    const d = this.def(key);
    const v = this.num(key, fallback);
    if (d && d.kind === 'number') return (v - d.min) / (d.max - d.min || 1);
    return v / 100;
  }
  /** Shader units via the catalog's [min,max] → shader map (falls back to u01 when no map is given). */
  sh(key: string, fallback = 0): number {
    const d = this.def(key);
    if (d && d.kind === 'number' && d.shader) {
      return d.shader[0] + this.u01(key, fallback) * (d.shader[1] - d.shader[0]);
    }
    return this.u01(key, fallback);
  }
  bool(key: string, fallback = false): boolean {
    const v = this.p[key];
    if (typeof v === 'boolean') return v;
    if (typeof v === 'number') return v !== 0;
    const d = this.def(key);
    if (d && d.kind === 'bool') return d.default;
    return fallback;
  }
  color(key: string, fallback: [number, number, number] = [0, 0, 0]): [number, number, number] {
    const v = this.p[key];
    if (Array.isArray(v) && v.length >= 3) return [v[0]!, v[1]!, v[2]!];
    const d = this.def(key);
    if (d && d.kind === 'color') return hexRgb(d.default) ?? fallback;
    return fallback;
  }
}

function hexRgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})/i.exec(hex);
  if (!m) return null;
  const n = parseInt(m[1]!, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
