// Basic: dissolve, fade-black / fade-white (FadeColor idea, own code with the smoothstep trap avoided), flash.
import type { TransitionProgram } from './types.ts';

export const dissolve: TransitionProgram = {
  key: 'dissolve',
  body: `vec4 transition(vec2 uv){ return mix(getFromColor(uv),getToColor(uv),progress); }`,
};

const FADE_COLOR_BODY = `
uniform vec3 uColor;
vec4 transition(vec2 uv){
  vec4 C=vec4(uColor,1.0);
  return progress<0.5 ? mix(getFromColor(uv),C,smoothstep(0.0,1.0,progress*2.0))
                      : mix(C,getToColor(uv),smoothstep(0.0,1.0,progress*2.0-1.0));
}`;

export const fadeBlack: TransitionProgram = { key: 'fade-color', body: FADE_COLOR_BODY, uniforms: () => ({ uColor: [0, 0, 0] }) };
export const fadeWhite: TransitionProgram = { key: 'fade-color', body: FADE_COLOR_BODY, uniforms: () => ({ uColor: [1, 1, 1] }) };

export const flashT: TransitionProgram = {
  key: 'flash',
  body: `vec4 transition(vec2 uv){ float f=pow(1.0-abs(2.0*progress-1.0),2.0);
  vec4 c=progress<0.5?getFromColor(uv):getToColor(uv); return mix(c,vec4(1.0),f); }`,
};
