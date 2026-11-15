// Transition program interface + GLSL ES 3.00 adapter for gl-transitions style bodies (R§12.8).
import { GLSL_LIB } from '../common.ts';
import type { UniformMap } from '../../programs.ts';
import type { ParamReader } from '../effects/types.ts';

export interface TransitionCtx {
  progress: number;
  /** Canvas aspect w/h. */
  ratio: number;
  w: number;
  h: number;
  params: ParamReader;
}

export interface TransitionProgram {
  /** Program cache key (variants share one program and differ by uniforms). */
  key: string;
  /** Body defining `vec4 transition(vec2 uv)` using getFromColor/getToColor/progress/ratio. */
  body: string;
  uniforms?(ctx: TransitionCtx): UniformMap;
}

export function transitionFrag(body: string): string {
  return `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uFrom, uTo; uniform float progress, ratio; uniform vec2 uRes;
vec4 getFromColor(vec2 uv){return texture(uFrom,uv);}
vec4 getToColor(vec2 uv){return texture(uTo,uv);}
${GLSL_LIB}
${body}
void main(){ o=transition(vUv); }
`;
}
