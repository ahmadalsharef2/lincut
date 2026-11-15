// Stylize category: neon-edge (Sobel), pixelate, posterize, duotone, invert.
import { frag } from '../common.ts';
import type { EffectProgram } from './types.ts';

export const neonEdge: EffectProgram = {
  kind: 'simple',
  key: 'neon-edge',
  frag: frag(`
uniform float uThresh,uDarken; uniform vec3 uColor; uniform float uCycle;
float Lx(vec2 o2){return luma(unpre(texture(uTex,vUv+o2*max(uHScale,1.0)/uRes)));}
void main(){ float gx=-Lx(vec2(-1,-1))-2.*Lx(vec2(-1,0))-Lx(vec2(-1,1))+Lx(vec2(1,-1))+2.*Lx(vec2(1,0))+Lx(vec2(1,1));
  float gy=-Lx(vec2(-1,-1))-2.*Lx(vec2(0,-1))-Lx(vec2(1,-1))+Lx(vec2(-1,1))+2.*Lx(vec2(0,1))+Lx(vec2(1,1));
  float e=smoothstep(uThresh,uThresh+0.3,length(vec2(gx,gy)));
  vec3 col=mix(uColor,0.5+0.5*cos(6.2831*(uTime*0.2+vUv.x+vec3(0,.33,.67))),uCycle);
  vec4 s=texture(uTex,vUv); vec3 c=unpre(s); c=c*(1.0-uDarken*uAmt)+e*col*uAmt*2.0; o=pre(c,s.a); }
`),
  uniforms: ({ params: p }) => ({
    uAmt: p.u01('intensity', 70),
    uThresh: p.u01('threshold', 30),
    uDarken: p.u01('darken', 60),
    uColor: p.color('color', [0.24, 0.86, 0.59]),
    uCycle: p.bool('cycle') ? 1 : 0,
  }),
};

export const pixelate: EffectProgram = {
  kind: 'simple',
  key: 'pixelate',
  frag: frag(`
uniform float uSize;
void main(){ vec2 cell=max(uSize*uHScale,1.0)/uRes; o=texture(uTex,(floor(vUv/cell)+0.5)*cell); }
`),
  uniforms: ({ params: p }) => ({ uSize: p.sh('size', 30) }),
};

export const posterize: EffectProgram = {
  kind: 'simple',
  key: 'posterize',
  frag: frag(`
uniform float uLevels;
void main(){ vec4 s=texture(uTex,vUv); vec3 c=unpre(s); float n=max(uLevels-1.0,1.0); c=floor(c*n+0.5)/n; o=pre(c,s.a); }
`),
  uniforms: ({ params: p }) => ({ uLevels: Math.round(p.num('levels', 5)) }),
};

export const duotone: EffectProgram = {
  kind: 'simple',
  key: 'duotone',
  frag: frag(`
uniform vec3 uA,uB;
void main(){ vec4 s=texture(uTex,vUv); vec3 c=unpre(s); vec3 d=mix(uA,uB,smoothstep(0.0,1.0,luma(c))); o=pre(mix(c,d,uAmt),s.a); }
`),
  uniforms: ({ params: p }) => ({
    uA: p.color('colorA', [0.106, 0.078, 0.392]),
    uB: p.color('colorB', [1, 0.702, 0.278]),
    uAmt: p.u01('amount', 100),
  }),
};

export const invert: EffectProgram = {
  kind: 'simple',
  key: 'invert',
  frag: frag(`
void main(){ vec4 s=texture(uTex,vUv); vec3 c=unpre(s); o=pre(mix(c,1.0-c,uAmt),s.a); }
`),
  uniforms: ({ params: p }) => ({ uAmt: p.u01('amount', 100) }),
};
