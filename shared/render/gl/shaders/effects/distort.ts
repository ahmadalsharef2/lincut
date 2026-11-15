// Distort category: mirror, kaleidoscope, fisheye, swirl, wave.
import { frag } from '../common.ts';
import type { EffectProgram } from './types.ts';

export const mirror: EffectProgram = {
  kind: 'simple',
  key: 'mirror',
  frag: frag(`
uniform float uMode;
void main(){ vec2 uv=vUv; int m=int(uMode+0.5);
  if(m==0||m==2) uv.x=0.5-abs(uv.x-0.5);
  if(m==1||m==2) uv.y=0.5+abs(uv.y-0.5);
  o=texture(uTex,uv); }
`),
  uniforms: ({ params: p }) => ({ uMode: p.num('mode', 0) }),
};

export const kaleidoscope: EffectProgram = {
  kind: 'simple',
  key: 'kaleidoscope',
  frag: frag(`
uniform float uSegments,uAngle;
void main(){ vec2 p=(vUv-0.5)*vec2(ASP(),1.0); float r=length(p),a=atan(p.y,p.x)+uAngle,seg=6.2831853/max(uSegments,2.0);
  a=mod(a,seg); a=abs(a-0.5*seg); p=r*vec2(cos(a),sin(a)); o=texture(uTex,mirrorRepeat(p/vec2(ASP(),1.0)+0.5)); }
`),
  uniforms: ({ params: p, timeSec }) => ({
    uSegments: Math.round(p.num('segments', 6)),
    uAngle: (p.num('angle', 0) * Math.PI) / 180 + timeSec * p.u01('spin', 0) * 3,
  }),
};

export const fisheye: EffectProgram = {
  kind: 'simple',
  key: 'fisheye',
  frag: frag(`
uniform float uStrength;
void main(){ vec2 p=(vUv-0.5)*vec2(ASP(),1.); float R=0.5*length(vec2(ASP(),1.)), r=length(p), rn=r/R, k=uStrength;
  float rs=k>=0.?pow(rn,1.0+1.5*k):pow(rn,1.0/(1.0-1.5*k)); if(r>0.0) p*=rs*R/r; o=texture(uTex,p/vec2(ASP(),1.)+0.5); }
`),
  uniforms: ({ params: p }) => ({ uStrength: p.sh('strength', 50) }),
};

export const swirl: EffectProgram = {
  kind: 'simple',
  key: 'swirl',
  frag: frag(`
uniform float uRadius,uAngle;
void main(){ vec2 c=vec2(0.5); vec2 p=(vUv-c)*vec2(ASP(),1.); float r=length(p);
  if(r<uRadius){float f=1.-r/uRadius; p=rot(uAngle*f*f)*p;}
  o=texture(uTex,mirrorRepeat(p/vec2(ASP(),1.)+c)); }
`),
  uniforms: ({ params: p }) => ({ uAngle: p.sh('angle', 50), uRadius: Math.max(1e-3, p.sh('radius', 50)) }),
};

export const wave: EffectProgram = {
  kind: 'simple',
  key: 'wave',
  frag: frag(`
uniform float uAmp,uFreq,uSpeed;
void main(){ vec2 uv=vUv;
  uv.x+=sin(uv.y*uFreq*6.2831+uTime*uSpeed)*uAmp; uv.y+=cos(uv.x*uFreq*4.4+uTime*uSpeed*1.3)*uAmp*0.5;
  o=texture(uTex,uv); }
`),
  uniforms: ({ params: p }) => ({ uAmp: p.sh('amplitude', 30), uFreq: p.sh('frequency', 40), uSpeed: 10 * p.u01('speed', 50) }),
};
