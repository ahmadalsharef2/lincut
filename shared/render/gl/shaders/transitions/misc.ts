// Blur / Distort / Glitch / 3D & Light transitions:
// blur-dissolve (own disk defocus, DefocusBlur idea), ripple (Ripple, MIT gre), swirl (Swirl, MIT Sergey Kosarevsky),
// crosswarp (CrossWarp, MIT Eke Péter), glitch (own block glitch, GlitchMemories idea), pixelize (Pixelize, MIT gre),
// cube (Cube, MIT gre), burn (own, BurnThrough idea), film-burn (own light-leak burn, FilmBurn idea).
import type { TransitionProgram } from './types.ts';

export const blurDissolve: TransitionProgram = {
  key: 'blur-dissolve',
  body: `
uniform float uAmount;
vec4 transition(vec2 uv){
  float r=uAmount*0.03*sin(PI*progress); float j=hash12(uv*uRes)*6.2831853;
  vec4 a=vec4(0.0), b=vec4(0.0);
  for(int i=0;i<32;i++){ float fi=float(i)+0.5; float rr=r*sqrt(fi/32.0); float th=fi*2.39996323+j;
    vec2 off=rr*vec2(cos(th)/ratio,sin(th)); a+=getFromColor(uv+off); b+=getToColor(uv+off); }
  return mix(a/32.0,b/32.0,smoothstep(0.3,0.7,progress)); }`,
  uniforms: ({ params }) => ({ uAmount: params.sh('amount', 50) }),
};

export const ripple: TransitionProgram = {
  key: 'ripple',
  body: `
// Ripple — Author: gre, License: MIT
uniform float uAmplitude, uSpeed;
vec4 transition(vec2 uv){
  vec2 dir=uv-vec2(0.5); float dist=length(dir);
  vec2 offset=dir*(sin(progress*dist*uAmplitude-progress*uSpeed)+0.5)/30.0;
  return mix(getFromColor(uv+offset),getToColor(uv),smoothstep(0.2,1.0,progress)); }`,
  uniforms: ({ params }) => ({ uAmplitude: params.sh('amplitude', 50), uSpeed: params.sh('speed', 50) }),
};

export const swirlT: TransitionProgram = {
  key: 'swirl',
  body: `
// Swirl — Author: Sergey Kosarevsky, License: MIT
vec4 transition(vec2 UV){
  float Radius=1.0; float T=progress;
  UV-=vec2(0.5); float Dist=length(UV);
  if(Dist<Radius){ float Percent=(Radius-Dist)/Radius;
    float A=(T<=0.5)?mix(0.0,1.0,T/0.5):mix(1.0,0.0,(T-0.5)/0.5);
    float Theta=Percent*Percent*A*8.0*3.14159; float S=sin(Theta), C=cos(Theta);
    UV=vec2(dot(UV,vec2(C,-S)),dot(UV,vec2(S,C))); }
  UV+=vec2(0.5);
  return mix(getFromColor(UV),getToColor(UV),T); }`,
};

export const crosswarp: TransitionProgram = {
  key: 'crosswarp',
  body: `
// CrossWarp — Author: Eke Péter, License: MIT
vec4 transition(vec2 p){
  float x=smoothstep(0.0,1.0,progress*2.0+p.x-1.0);
  return mix(getFromColor((p-0.5)*(1.0-x)+0.5),getToColor((p-0.5)*x+0.5),x); }`,
};

export const glitchT: TransitionProgram = {
  key: 'glitch',
  body: `
vec4 transition(vec2 p){
  float amt=sin(PI*progress); float fr=floor(progress*30.0);
  vec2 block=floor(p*vec2(16.0*ratio,16.0));
  vec2 n=vec2(hash12(block+fr),hash12(block*1.7+fr+3.0))-0.5;
  float band=step(0.7,hash12(vec2(floor(p.y*24.0),fr)));
  vec2 dist=(n*0.3+vec2(band*(hash11(fr+floor(p.y*24.0))-0.5)*0.2,0.0))*amt;
  vec2 r=p+dist*0.2, g=p+dist*0.3, b=p+dist*0.5;
  vec4 cr=mix(getFromColor(r),getToColor(r),progress), cg=mix(getFromColor(g),getToColor(g),progress), cb=mix(getFromColor(b),getToColor(b),progress);
  return vec4(cr.r,cg.g,cb.b,max(cr.a,max(cg.a,cb.a))); }`,
};

export const pixelize: TransitionProgram = {
  key: 'pixelize',
  body: `
// Pixelize — Author: gre, License: MIT (squaresMin 20, steps 50)
vec4 transition(vec2 uv){
  vec2 squaresMin=vec2(20.0); float steps=50.0;
  float d=min(progress,1.0-progress);
  float dist=ceil(d*steps)/steps;
  vec2 squareSize=2.0*dist/squaresMin;
  vec2 p=dist>0.0?(floor(uv/squareSize)+0.5)*squareSize:uv;
  return mix(getFromColor(p),getToColor(p),progress); }`,
};

export const cube: TransitionProgram = {
  key: 'cube',
  body: `
// Cube — Author: gre, License: MIT
uniform float uReflection;
const float persp=0.7; const float unzoom=0.3; const float floating=3.0;
vec2 project(vec2 p){ return p*vec2(1.0,-1.2)+vec2(0.0,-floating/100.0); }
bool inBounds(vec2 p){ return all(lessThan(vec2(0.0),p))&&all(lessThan(p,vec2(1.0))); }
vec4 bgColor(vec2 p,vec2 pfr,vec2 pto){
  vec4 c=vec4(0.0,0.0,0.0,1.0);
  pfr=project(pfr); if(inBounds(pfr)) c+=mix(vec4(0.0),getFromColor(pfr),uReflection*mix(1.0,0.0,pfr.y));
  pto=project(pto); if(inBounds(pto)) c+=mix(vec4(0.0),getToColor(pto),uReflection*mix(1.0,0.0,pto.y));
  return c; }
vec2 xskew(vec2 p,float persp,float center){
  float x=mix(p.x,1.0-p.x,center);
  return ((vec2(x,(p.y-0.5*(1.0-persp)*x)/(1.0+(persp-1.0)*x))-vec2(0.5-distance(center,0.5),0.0))
    *vec2(0.5/distance(center,0.5)*(center<0.5?1.0:-1.0),1.0)+vec2(center<0.5?0.0:1.0,0.0)); }
vec4 transition(vec2 op){
  float pr=clamp(progress,1e-4,1.0-1e-4);
  float uz=unzoom*2.0*(0.5-distance(0.5,pr));
  vec2 p=-uz*0.5+(1.0+uz)*op;
  vec2 fromP=xskew((p-vec2(pr,0.0))/vec2(1.0-pr,1.0),1.0-mix(pr,0.0,persp),0.0);
  vec2 toP=xskew(p/vec2(pr,1.0),mix(pow(pr,2.0),1.0,persp),1.0);
  if(inBounds(fromP)) return getFromColor(fromP);
  else if(inBounds(toP)) return getToColor(toP);
  return bgColor(op,fromP,toP); }`,
  uniforms: ({ params }) => ({ uReflection: params.sh('reflection', 40) }),
};

export const burn: TransitionProgram = {
  key: 'burn',
  body: `
uniform vec3 uBurn;
float fbm(vec2 p){ float v=0.0, a=0.5; for(int i=0;i<4;i++){ v+=a*n2(p); p*=2.03; a*=0.5; } return v/0.9375; }
vec4 transition(vec2 uv){
  float n=fbm(uv*vec2(ratio,1.0)*4.0);
  float e=progress*1.1-0.05;
  float l=smoothstep(e,e+0.05,n);
  float edge=(1.0-l)*l*5.0*step(0.001,progress)*step(progress,0.999);
  vec4 c=mix(getToColor(uv),getFromColor(uv),l);
  return vec4(clamp(c.rgb+uBurn*edge*c.a,0.0,1.0),c.a); }`,
  uniforms: ({ params }) => ({ uBurn: params.color('color', [1, 0.5, 0]) }),
};

export const filmBurn: TransitionProgram = {
  key: 'film-burn',
  body: `
vec4 transition(vec2 uv){
  float k=sin(PI*progress);
  vec3 lk=vec3(0.0);
  for(int i=0;i<3;i++){ float f=float(i);
    vec2 ce=vec2(0.2+0.6*hash11(f*7.3)+0.3*(progress-0.5)*(f-1.0), 0.3+0.4*hash11(f*3.1+2.0));
    vec2 d=(uv-ce)*vec2(ratio,1.0);
    vec3 col=i==0?vec3(1.0,0.45,0.1):(i==1?vec3(1.0,0.25,0.15):vec3(1.0,0.8,0.4));
    lk+=col*exp(-dot(d,d)/(0.05+0.25*k)); }
  lk*=1.6*k;
  vec4 c=mix(getFromColor(uv),getToColor(uv),smoothstep(0.35,0.65,progress));
  vec3 rgb=c.a>0.0?c.rgb/c.a:vec3(0.0);
  rgb=1.0-(1.0-rgb)*(1.0-clamp(lk,0.0,1.0));
  float a=max(c.a,clamp(luma(lk),0.0,1.0)*k);
  return vec4(rgb*a,a); }`,
};
