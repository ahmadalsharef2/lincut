// Light category: flash, bw-flash, light-leak, bloom (3-pass), vignette-pulse.
import { frag } from '../common.ts';
import type { EffectProgram } from './types.ts';

export const flash: EffectProgram = {
  kind: 'simple',
  key: 'flash',
  frag: frag(`
uniform float uRate, uDecay;
void main(){ vec4 s=texture(uTex,vUv); vec3 c=unpre(s);
  float ph=fract(uTime*uRate); float f=exp(-ph*uDecay);
  c=mix(c,vec3(1.0),f*uAmt); o=pre(c,s.a); }
`),
  uniforms: ({ params: p }) => ({ uAmt: p.u01('intensity', 70), uRate: p.sh('rate', 30), uDecay: p.sh('decay', 50) }),
};

export const bwFlash: EffectProgram = {
  kind: 'simple',
  key: 'bw-flash',
  frag: frag(`
uniform float uRate;
void main(){ vec4 s=texture(uTex,vUv); vec3 c=unpre(s);
  float bt=floor(uTime*uRate), ph=fract(uTime*uRate); vec3 g=vec3(luma(c));
  vec3 bw=mod(bt,2.0)>0.5?1.0-g:g; bw=(bw-0.5)*1.6+0.5; c=mix(c,clamp(bw,0.,1.),uAmt);
  c=mix(c,vec3(1),exp(-ph*10.)*uAmt*0.7); o=pre(c,s.a); }
`),
  uniforms: ({ params: p }) => ({ uAmt: p.u01('intensity', 80), uRate: p.sh('rate', 30) }),
};

export const lightLeak: EffectProgram = {
  kind: 'simple',
  key: 'light-leak',
  frag: frag(`
uniform float uSpeed;
const vec3 LC0=vec3(1.,.45,.1), LC1=vec3(1.,.2,.3), LC2=vec3(1.,.8,.4);
void main(){ vec4 s=texture(uTex,vUv); vec3 c=unpre(s), lk=vec3(0); float t=uTime*uSpeed;
  for(int i=0;i<3;i++){ float f=float(i); vec2 ce=vec2(.5)+.6*vec2(sin(t*.3*(f+1.)+f*2.1),cos(t*.23*(f+1.)+f*1.3));
    vec2 d=(vUv-ce)*vec2(ASP(),1.); vec3 lc=i==0?LC0:(i==1?LC1:LC2); lk+=lc*exp(-dot(d,d)/(.15+.1*f)); }
  lk*=uAmt; c=1.0-(1.0-c)*(1.0-clamp(lk,0.,1.)); o=pre(c,s.a); }
`),
  uniforms: ({ params: p }) => ({ uAmt: p.u01('intensity', 60), uSpeed: 0.2 + 2.6 * p.u01('speed', 30) }),
};

const FRAG_BLOOM_THRESH = frag(`
uniform float uThr;
void main(){ vec4 s=texture(uTex,vUv); vec3 c=unpre(s); o=vec4(max(c-uThr,0.0)/max(1.0-uThr,1e-3)*s.a,s.a); }
`);
const FRAG_BLOOM_COMP = frag(`
uniform sampler2D uBloom;
void main(){ vec4 s=texture(uTex,vUv); vec3 c=unpre(s); vec3 b=texture(uBloom,vUv).rgb*uAmt*1.6;
  c=1.0-(1.0-c)*(1.0-clamp(b,0.0,1.0)); float a=max(s.a,clamp(luma(b),0.0,1.0)); o=vec4(clamp(c,0.0,1.0)*a,a); }
`);

export const bloom: EffectProgram = {
  kind: 'custom',
  run(r, ctx, input, output) {
    const p = ctx.params;
    const amt = p.u01('intensity', 40);
    const thr = Math.min(0.95, p.u01('threshold', 60));
    const sigma = p.sh('radius', 40) * ctx.h;
    const hw = Math.max(1, Math.round(input.w / 2));
    const hh = Math.max(1, Math.round(input.h / 2));
    const half = r.acquire(hw, hh, true);
    r.pass('bloom-thresh', FRAG_BLOOM_THRESH, { uThr: thr }, { uTex: input.tex }, half);
    const blurred = r.blur(half, sigma / 2, true);
    r.release(half);
    r.pass('bloom-comp', FRAG_BLOOM_COMP, { uAmt: amt }, { uTex: input.tex, uBloom: blurred.tex }, output);
    r.release(blurred);
  },
};

export const vignettePulse: EffectProgram = {
  kind: 'simple',
  key: 'vignette-pulse',
  frag: frag(`
uniform float uRate; uniform vec3 uTint;
void main(){ vec4 s=texture(uTex,vUv); vec3 c=unpre(s);
  float amt=uAmt*(0.5+0.5*sin(6.2831853*uTime*uRate));
  vec2 d=(vUv-0.5)*vec2(ASP(),1.0); float r=length(d)/length(vec2(ASP(),1.0)*0.5);
  float v=smoothstep(0.4,1.12,r*1.15);
  c=mix(c,uTint,v*amt); o=pre(c,s.a); }
`),
  uniforms: ({ params: p }) => ({ uAmt: p.u01('intensity', 60), uRate: p.sh('rate', 30), uTint: p.color('tint') }),
};
