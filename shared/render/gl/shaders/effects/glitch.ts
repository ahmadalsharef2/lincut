// Glitch category: rgb-split, glitch.
import { frag } from '../common.ts';
import type { EffectProgram } from './types.ts';

export const rgbSplit: EffectProgram = {
  kind: 'simple',
  key: 'rgb-split',
  frag: frag(`
uniform vec2 uOffset; uniform float uRadial; uniform float uAnimate;
void main(){ vec2 off=uOffset*mix(1.0,0.35+1.3*n1(uTime*6.0),uAnimate);
  off=mix(off,(vUv-0.5)*length(off)*2.0,uRadial);
  vec4 c=texture(uTex,vUv); vec4 r=texture(uTex,vUv+off); vec4 b=texture(uTex,vUv-off);
  float a=max(c.a,max(r.a,b.a));
  o=vec4(r.r,c.g,b.b,a); }
`),
  uniforms: ({ params: p }) => ({
    uOffset: [p.sh('offset', 40), 0],
    uRadial: p.u01('radial'),
    uAnimate: p.bool('animate', true) ? 1 : 0,
  }),
};

export const glitch: EffectProgram = {
  kind: 'simple',
  key: 'glitch',
  frag: frag(`
uniform float uSpeed;
void main(){ float fr=floor(uTime*uSpeed); vec2 uv=vUv;
  float b=floor(uv.y*mix(6.0,30.0,hash11(fr+3.1))); float r=hash12(vec2(b,fr));
  float on=step(1.0-0.35*uAmt,r); uv.x+=on*(hash12(vec2(fr,b+7.0))-0.5)*0.2*uAmt;
  vec2 blk=floor(vUv*vec2(16.0,9.0)); float bo=step(1.0-0.08*uAmt,hash12(blk+fr));
  uv+=bo*(vec2(hash12(blk*1.3+fr),hash12(blk*2.1+fr))-0.5)*0.1;
  float ca=(0.004+0.02*on)*uAmt; vec4 s=texture(uTex,uv);
  vec3 c=unpre(s);
  c.r=unpre(texture(uTex,uv+vec2(ca,0))).r; c.b=unpre(texture(uTex,uv-vec2(ca,0))).b;
  c=mix(c,1.0-c,bo*step(0.5,hash12(blk+fr+9.0)));
  c*=0.95+0.05*sin(vUv.y*uRes.y*3.14159); o=pre(c,s.a); }
`),
  uniforms: ({ params: p }) => ({ uAmt: p.u01('intensity', 60), uSpeed: p.sh('speed', 50) }),
};
