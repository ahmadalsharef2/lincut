// Wipe & Shape: wipe-* (DirectionalWipe, MIT gre), circle-open/close (CircleOpen, MIT gre, aspect-corrected),
// clock-wipe (own), heart (HeartWipe, MIT gre), star (own SDF).
import type { TransitionProgram } from './types.ts';

type Dir = 'left' | 'right' | 'up' | 'down';
const DIR: Record<Dir, [number, number]> = { left: [-1, 0], right: [1, 0], up: [0, 1], down: [0, -1] };

const WIPE_BODY = `
// DirectionalWipe — Author: gre, License: MIT
uniform vec2 uDir; uniform float uSmooth;
vec4 transition(vec2 uv){
  vec2 v=normalize(uDir); v/=abs(v.x)+abs(v.y);
  float d=v.x*0.5+v.y*0.5;
  float m=(1.0-step(progress,0.0))*(1.0-smoothstep(-uSmooth,0.0,v.x*uv.x+v.y*uv.y-(d-0.5+progress*(1.0+uSmooth))));
  return mix(getFromColor(uv),getToColor(uv),m);
}`;

export const wipe = (d: Dir): TransitionProgram => ({
  key: 'wipe',
  body: WIPE_BODY,
  uniforms: ({ params }) => ({ uDir: DIR[d], uSmooth: Math.max(0.001, params.sh('smoothness', 50)) }),
});

const CIRCLE_BODY = `
// CircleOpen — Author: gre, License: MIT (aspect-corrected)
uniform float uSmooth, uOpening;
vec4 transition(vec2 uv){
  float x=uOpening>0.5?progress:1.0-progress;
  float dn=length((uv-0.5)*vec2(ratio,1.0))/length(vec2(ratio,1.0)*0.5);
  float m=smoothstep(-uSmooth,0.0,dn-x*(1.0+uSmooth));
  return mix(getFromColor(uv),getToColor(uv),uOpening>0.5?1.0-m:m);
}`;

export const circle = (opening: boolean): TransitionProgram => ({
  key: 'circle',
  body: CIRCLE_BODY,
  uniforms: ({ params }) => ({ uOpening: opening ? 1 : 0, uSmooth: Math.max(0.001, params.sh('smoothness', 30)) }),
});

export const clockWipe: TransitionProgram = {
  key: 'clock-wipe',
  body: `
vec4 transition(vec2 uv){ vec2 q=(uv-0.5)*vec2(ratio,1.0);
  float a=fract(atan(q.x,q.y)/6.2831853);
  float m=smoothstep(a-0.004,a+0.004,progress*1.008);
  return mix(getFromColor(uv),getToColor(uv),m); }`,
};

export const heart: TransitionProgram = {
  key: 'heart',
  body: `
// HeartWipe — Author: gre, License: MIT (scaled so it always covers the frame)
float inHeart(vec2 p,vec2 center,float size){
  if(size<=0.0) return 0.0;
  vec2 o=(p-center)*vec2(ratio,1.0)/(1.6*size);
  float a=o.x*o.x+o.y*o.y-0.3;
  return step(a*a*a,o.x*o.x*o.y*o.y*o.y);
}
vec4 transition(vec2 uv){
  float m=max(inHeart(uv,vec2(0.5,0.4),progress*2.4),smoothstep(0.92,1.0,progress));
  return mix(getFromColor(uv),getToColor(uv),m);
}`,
};

export const star: TransitionProgram = {
  key: 'star',
  body: `
float sdStar(vec2 p,float r,float n,float inner){
  float seg=6.2831853/n, b=mod(atan(p.y,p.x)+0.5*seg,seg)-0.5*seg; vec2 q=length(p)*vec2(cos(b),abs(sin(b)));
  vec2 T=vec2(r,0), V=inner*r*vec2(cos(0.5*seg),sin(0.5*seg)), e=V-T, w=q-T;
  float h=clamp(dot(w,e)/dot(e,e),0.,1.); return -sign(e.x*w.y-e.y*w.x)*length(w-e*h);}
vec4 transition(vec2 uv){
  vec2 p=rot(-1.5707963+progress*1.2)*((uv-0.5)*vec2(ratio,1.0));
  float d=sdStar(p,progress*2.2*max(ratio,1.0),5.0,0.45);
  float m=max(1.0-smoothstep(-0.004,0.004,d),smoothstep(0.95,1.0,progress));
  return mix(getFromColor(uv),getToColor(uv),m); }`,
};
