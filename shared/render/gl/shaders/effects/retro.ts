// Retro category: vhs, old-film, grain.
import { frag } from '../common.ts';
import type { EffectProgram } from './types.ts';

export const vhs: EffectProgram = {
  kind: 'simple',
  key: 'vhs',
  frag: frag(`
vec3 rgb2yiq(vec3 c){return mat3(.299,.596,.211, .587,-.274,-.523, .114,-.322,.312)*c;}
vec3 yiq2rgb(vec3 c){return mat3(1.,1.,1., .956,-.272,-1.106, .621,-.647,1.703)*c;}
void main(){ vec2 uv=vUv; float t=uTime, ln=floor(uv.y*480.0);
  uv.x+=(n1(uv.y*40.0+t*8.0)-0.5)*0.003*uAmt+(hash12(vec2(ln,floor(t*30.)))-0.5)*0.0015*uAmt;
  float band=(1.0-smoothstep(0.0,0.04,abs(uv.y-(1.0-fract(t*0.12)))))*uAmt;
  uv.x+=band*(hash12(vec2(ln,floor(t*30.)))-0.5)*0.03;
  vec4 s=texture(uTex,uv);
  vec3 yiq=rgb2yiq(unpre(s)); vec2 iq=vec2(0);
  for(int k=0;k<8;k++) iq+=rgb2yiq(unpre(texture(uTex,uv-vec2((float(k)+2.0)*1.5/uRes.x*uAmt*max(uHScale,0.5),0)))).yz;
  yiq.yz=mix(yiq.yz,iq/8.0,uAmt); vec3 c=yiq2rgb(yiq);
  c+=band*hash12(uv*uRes+floor(t*30.))*0.5+(hash12(floor(uv*1080.0*vec2(ASP(),1.0))+fract(uFrame*0.618)*100.)-0.5)*0.08*uAmt;
  c*=mix(1.0,0.9+0.1*sin(uv.y*1080.0*1.5),uAmt); c*=1.0-0.4*uAmt*dot(vUv-0.5,vUv-0.5)*2.0;
  o=pre(c,s.a); }
`),
  uniforms: ({ params: p }) => ({ uAmt: p.u01('intensity', 70) }),
};

export const oldFilm: EffectProgram = {
  kind: 'simple',
  key: 'old-film',
  frag: frag(`
void main(){ float fr=floor(uTime*24.0); vec2 uv=vUv+(vec2(hash11(fr),hash11(fr+5.))-0.5)*0.004*uAmt;
  vec4 s=texture(uTex,uv);
  vec3 c=unpre(s); c=mix(c,vec3(luma(c))*vec3(1.07,.98,.85),.8*uAmt);
  c*=1.0+(hash11(fr+11.)-0.5)*0.15*uAmt;
  for(int i=0;i<4;i++){ float f=float(i); if(hash11(fr*3.7+f*17.)<0.55*uAmt){
    float x=hash11(fr+f*31.)+sin(vUv.y*6.+f)*0.002, w=0.0008+0.0015*hash11(fr+f*7.);
    float ln=(1.0-smoothstep(0.0,w,abs(vUv.x-x)))*(0.5+0.5*n1(vUv.y*20.+fr)); c=mix(c,vec3(0.95),ln*0.6); } }
  vec2 g=vUv*vec2(ASP(),1.)*30.0, id=floor(g);
  if(hash12(id+fr*13.1)>1.0-0.02*uAmt){ vec2 cp=id+0.2+0.6*vec2(hash12(id+fr),hash12(id-fr));
    c*=mix(1.0,smoothstep(0.05,0.15+0.2*hash12(id),length(g-cp)),0.9); }
  c+=(hash12(floor(vUv*1080.0*vec2(ASP(),1.0))+fr)-0.5)*0.12*uAmt; c*=1.0-0.6*uAmt*dot(vUv-.5,vUv-.5)*2.;
  o=pre(c,s.a); }
`),
  uniforms: ({ params: p }) => ({ uAmt: p.u01('intensity', 70) }),
};

export const grain: EffectProgram = {
  kind: 'simple',
  key: 'grain',
  frag: frag(`
uniform float uColor;
void main(){ vec4 s=texture(uTex,vUv); vec3 c=unpre(s);
  vec2 cell=floor(vUv*vec2(1080.0*ASP(),1080.0)); vec2 fo=mod(uFrame,4096.0)*vec2(37.0,17.0);
  float g=hash12(cell+fo)-0.5;
  vec3 gc=vec3(hash12(cell+fo+vec2(5.3,1.7)),hash12(cell+fo+vec2(9.1,3.3)),hash12(cell+fo+vec2(2.9,7.7)))-0.5;
  vec3 n=mix(vec3(g),gc,uColor);
  c+=n*uAmt*0.35*(1.0-0.6*abs(2.0*luma(c)-1.0));
  o=pre(c,s.a); }
`),
  uniforms: ({ params: p }) => ({ uAmt: p.u01('amount', 40), uColor: p.bool('color') ? 1 : 0 }),
};
