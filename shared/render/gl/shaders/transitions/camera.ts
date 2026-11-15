// Camera: zoom-in (SimpleZoom, MIT 0gust1), zoom-out (mirror of SimpleZoom), zoom-in-out (ZoomInOut idea, MIT),
// pull-in (CrossZoom, MIT rectalogic; glfx.js zoom-blur weights), spin (RotateScaleFade, MIT Fernando Kuteken).
import type { TransitionProgram } from './types.ts';

const ZOOM_FN = `vec2 zoom(vec2 uv,float amount){ return 0.5+((uv-0.5)*(1.0-amount)); }`;

export const zoomIn: TransitionProgram = {
  key: 'zoom-in',
  body: `${ZOOM_FN}
vec4 transition(vec2 uv){ float q=0.8;
  return mix(getFromColor(zoom(uv,smoothstep(0.0,q,progress))),getToColor(uv),smoothstep(q-0.2,1.0,progress)); }`,
};

export const zoomOut: TransitionProgram = {
  key: 'zoom-out',
  body: `${ZOOM_FN}
vec4 transition(vec2 uv){ float q=0.8; float r=1.0-progress;
  return mix(getFromColor(uv),getToColor(zoom(uv,smoothstep(0.0,q,r))),1.0-smoothstep(q-0.2,1.0,r)); }`,
};

export const zoomInOut: TransitionProgram = {
  key: 'zoom-in-out',
  body: `${ZOOM_FN}
vec4 transition(vec2 uv){
  float zf=smoothstep(0.0,1.0,progress*2.0)*0.85, zt=smoothstep(0.0,1.0,(1.0-progress)*2.0)*0.85;
  return mix(getFromColor(zoom(uv,zf)),getToColor(zoom(uv,zt)),smoothstep(0.4,0.6,progress)); }`,
};

export const pullIn: TransitionProgram = {
  key: 'pull-in',
  body: `
// CrossZoom — License: MIT, Author: rectalogic (ported by gre); zoom blur weights from glfx.js (MIT)
uniform float uStrength;
float expoInOut(float t){ if(t<=0.0) return 0.0; if(t>=1.0) return 1.0; t*=2.0;
  return t<1.0 ? 0.5*pow(2.0,10.0*(t-1.0)) : 0.5*(2.0-pow(2.0,-10.0*(t-1.0))); }
vec4 transition(vec2 uv){
  vec2 center=vec2(0.25+0.5*progress,0.5);
  float dissolve=expoInOut(progress);
  float s=-uStrength*0.5*(cos(PI*progress/0.5)-1.0);
  vec4 color=vec4(0.0); float total=0.0; vec2 toCenter=center-uv; float offset=hash12(uv*uRes);
  for(int i=0;i<=40;i++){ float pc=(float(i)+offset)/40.0; float w=4.0*(pc-pc*pc);
    vec2 p=uv+toCenter*pc*s; color+=mix(getFromColor(p),getToColor(p),dissolve)*w; total+=w; }
  return color/max(total,1e-4); }`,
  uniforms: ({ params }) => ({ uStrength: params.sh('strength', 40) }),
};

export const spin: TransitionProgram = {
  key: 'spin',
  body: `
// RotateScaleFade — Author: Fernando Kuteken, License: MIT
vec4 transition(vec2 uv){
  vec2 center=vec2(0.5); float rotations=1.0, scale=8.0;
  vec2 diff=(uv-center)*vec2(ratio,1.0);
  float angle=2.0*PI*rotations*progress;
  float currentScale=mix(scale,1.0,2.0*abs(progress-0.5));
  vec2 r=rot(angle)*diff/currentScale;
  vec2 ruv=center+r/vec2(ratio,1.0);
  if(ruv.x<0.0||ruv.x>1.0||ruv.y<0.0||ruv.y>1.0) return vec4(0.0);
  return mix(getFromColor(ruv),getToColor(ruv),progress); }`,
};
