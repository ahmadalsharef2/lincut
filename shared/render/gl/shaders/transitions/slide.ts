// Slide: slide-* (B over static A), push-* (both move), whip-pan (push with jittered motion blur).
import type { TransitionProgram } from './types.ts';

type Dir = 'left' | 'right' | 'up' | 'down';
/** Direction of motion in bottom-up uv. */
const DIR: Record<Dir, [number, number]> = { left: [-1, 0], right: [1, 0], up: [0, 1], down: [0, -1] };

const SLIDE_BODY = `
uniform vec2 uDir;
float inside(vec2 p){ return step(0.0,p.x)*step(p.x,1.0)*step(0.0,p.y)*step(p.y,1.0); }
vec4 transition(vec2 uv){ vec2 ub=uv+uDir*(1.0-progress); return mix(getFromColor(uv),getToColor(ub),inside(ub)); }`;

const PUSH_BODY = `
uniform vec2 uDir;
float inside(vec2 p){ return step(0.0,p.x)*step(p.x,1.0)*step(0.0,p.y)*step(p.y,1.0); }
vec4 transition(vec2 uv){ vec2 ub=uv+uDir*(1.0-progress); vec2 ua=uv-uDir*progress;
  return mix(getFromColor(ua)*inside(ua),getToColor(ub),inside(ub)); }`;

export const slide = (d: Dir): TransitionProgram => ({ key: 'slide', body: SLIDE_BODY, uniforms: () => ({ uDir: DIR[d] }) });
export const push = (d: Dir): TransitionProgram => ({ key: 'push', body: PUSH_BODY, uniforms: () => ({ uDir: DIR[d] }) });

export const whipPan: TransitionProgram = {
  key: 'whip-pan',
  body: `
float inside(vec2 p){ return step(0.0,p.x)*step(p.x,1.0)*step(0.0,p.y)*step(p.y,1.0); }
vec4 sampleAt(vec2 uv,float e){ vec2 dir=vec2(-1.0,0.0); vec2 ub=uv+dir*(1.0-e); vec2 ua=uv-dir*e;
  return mix(getFromColor(ua)*inside(ua),getToColor(ub),inside(ub)); }
vec4 transition(vec2 uv){
  float e=smoothstep(0.0,1.0,progress); float len=0.12*sin(PI*progress);
  float j=hash12(uv*uRes); vec4 acc=vec4(0.0);
  for(int i=0;i<24;i++){ float t=(float(i)+j)/24.0-0.5; acc+=sampleAt(uv+vec2(t*len,0.0),e); }
  return acc/24.0; }`,
};
