// Motion category: shake, heartbeat.
import { frag } from '../common.ts';
import type { EffectProgram } from './types.ts';

export const shake: EffectProgram = {
  kind: 'simple',
  key: 'shake',
  frag: frag(`
uniform float uFreq;
void main(){ float t=uTime*uFreq; vec2 off=vec2(n1(t),n1(t+31.7))-0.5; float ang=(n1(t+77.)-0.5)*0.05*uAmt;
  vec2 p=(vUv-0.5)*vec2(ASP(),1.0); p=rot(ang)*p/(1.0+0.1*uAmt); p+=off*0.06*uAmt*vec2(ASP(),1.0);
  o=texture(uTex,p/vec2(ASP(),1.0)+0.5); }
`),
  uniforms: ({ params: p }) => ({ uAmt: p.u01('intensity', 50), uFreq: p.sh('frequency', 50) }),
};

export const heartbeat: EffectProgram = {
  kind: 'simple',
  key: 'heartbeat',
  frag: frag(`
uniform float uBpm;
void main(){ float ph=fract(uTime*uBpm/60.0); float beat=exp(-pow((ph-0.08)/0.045,2.))+0.6*exp(-pow((ph-0.28)/0.045,2.));
  vec2 uv=(vUv-0.5)/(1.0+0.08*uAmt*beat)+0.5; vec4 s=texture(uTex,uv); vec3 c=unpre(s);
  float v=smoothstep(0.3,0.9,length((vUv-0.5)*vec2(ASP(),1.))); c=mix(c,c*vec3(1.,.55,.55),v*beat*uAmt*0.6);
  o=pre(c,s.a); }
`),
  uniforms: ({ params: p }) => ({ uAmt: p.u01('intensity', 60), uBpm: p.num('bpm', 100) }),
};
