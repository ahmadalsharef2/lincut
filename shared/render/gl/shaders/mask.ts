// SDF masks in layer pixel space (R§12.6). Heart SDF adapted from gl-transitions HeartWipe (MIT).
import type { MaskPlan } from '../../plan/types.ts';
import type { UniformMap } from '../programs.ts';
import { frag } from './common.ts';

export const MASK_SHAPE_ID: Record<MaskPlan['shape'], number> = {
  linear: 0, mirror: 1, circle: 2, rectangle: 3, heart: 4, star: 5,
};

export const FRAG_MASK = frag(`
uniform vec2 uLayerRes,uC,uSize; uniform float uRot,uFeather,uRound,uType,uInvert;
float sdRoundRect(vec2 p,vec2 b,float r){vec2 q=abs(p)-b+r;return min(max(q.x,q.y),0.0)+length(max(q,0.0))-r;}
float sdEllipse(vec2 p,vec2 r){r=max(r,vec2(1e-3));float k0=length(p/r),k1=length(p/(r*r));return k1>0.0?k0*(k0-1.0)/k1:-min(r.x,r.y);}
float dot2(vec2 v){return dot(v,v);}
float sdHeart(vec2 p){p.x=abs(p.x); if(p.x+p.y>1.0) return sqrt(dot2(p-vec2(.25,.75)))-0.35355339;
  return sqrt(min(dot2(p-vec2(0,1)),dot2(p-0.5*max(p.x+p.y,0.0))))*sign(p.x-p.y);}
float sdStar(vec2 p,float r,float n,float inner){
  float seg=6.2831853/n, b=mod(atan(p.y,p.x)+0.5*seg,seg)-0.5*seg; vec2 q=length(p)*vec2(cos(b),abs(sin(b)));
  vec2 T=vec2(r,0), V=inner*r*vec2(cos(0.5*seg),sin(0.5*seg)), e=V-T, w=q-T;
  float h=clamp(dot(w,e)/dot(e,e),0.,1.); return -sign(e.x*w.y-e.y*w.x)*length(w-e*h);}
void main(){ vec2 p=rot(-uRot)*(vUv*uLayerRes-uC); float d; int t=int(uType+0.5);
  vec2 sz=max(uSize,vec2(1e-3));
  if(t==0) d=p.y;
  else if(t==1) d=abs(p.y)-sz.y;
  else if(t==2) d=sdEllipse(p,sz);
  else if(t==3) d=sdRoundRect(p,sz,uRound*min(sz.x,sz.y));
  else if(t==4){ float s=2.0*sz.y/1.104; d=sdHeart(vec2(p.x*sz.y/sz.x,p.y)/s+vec2(0,.55))*s; }
  else { d=sdStar(rot(-1.5707963)*vec2(p.x*sz.y/sz.x,p.y),sz.y,5.0,0.45); }
  float F=max(uFeather,0.75);
  float m=1.0-smoothstep(-0.5*F,0.5*F,d); if(uInvert>0.5) m=1.0-m;
  o=texture(uTex,vUv)*m; }
`);

/** MaskPlan (model units: centre offset/extents in layer fractions, +y down, degrees clockwise, feather 0..1 of
 *  half the short side) → uniforms for a layer target of w×h px (bottom-up). */
export function maskUniforms(m: MaskPlan, w: number, h: number): UniformMap {
  const short = Math.min(w, h);
  return {
    uLayerRes: [w, h],
    uC: [(0.5 + m.cx) * w, (0.5 - m.cy) * h],
    uSize: [Math.max(1e-3, (m.w * w) / 2), Math.max(1e-3, (m.h * h) / 2)],
    uRot: (-m.rotation * Math.PI) / 180,
    uFeather: m.feather * 0.5 * short,
    uRound: m.roundness,
    uType: MASK_SHAPE_ID[m.shape] ?? 2,
    uInvert: m.invert ? 1 : 0,
  };
}
