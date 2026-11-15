// Blend modes (W3C Compositing L1, R§12.5) as a ping-pong shader: reads uDst (accumulator) and uSrc (layer),
// both premultiplied, writes source-over with the blend function applied.
import type { BlendMode } from '../../../model/types.ts';

export const BLEND_MODE_ID: Record<BlendMode, number> = {
  normal: 0, darken: 1, multiply: 2, colorBurn: 3, linearBurn: 4, lighten: 5, screen: 6, colorDodge: 7,
  add: 8, overlay: 9, softLight: 10, hardLight: 11, difference: 12, exclusion: 13,
};

export const FRAG_BLEND = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uDst; uniform sampler2D uSrc; uniform float uMode; uniform float uOpacity;
vec3 bMultiply(vec3 b,vec3 s){return b*s;}
vec3 bScreen(vec3 b,vec3 s){return b+s-b*s;}
vec3 bHard(vec3 b,vec3 s){return mix(b*2.0*s,bScreen(b,2.0*s-1.0),step(0.5,s));}
vec3 bOverlay(vec3 b,vec3 s){return bHard(s,b);}
float dodge(float b,float s){return b<=0.0?0.0:(s>=1.0?1.0:min(1.0,b/(1.0-s)));}
float burn(float b,float s){return b>=1.0?1.0:(s<=0.0?0.0:1.0-min(1.0,(1.0-b)/s));}
float softL(float b,float s){float D=b<=0.25?((16.0*b-12.0)*b+4.0)*b:sqrt(b);return s<=0.5?b-(1.0-2.0*s)*b*(1.0-b):b+(2.0*s-1.0)*(D-b);}
vec3 blendFn(vec3 b,vec3 s,int m){
  if(m==1) return min(b,s);
  if(m==2) return b*s;
  if(m==3) return vec3(burn(b.r,s.r),burn(b.g,s.g),burn(b.b,s.b));
  if(m==4) return max(b+s-1.0,0.0);
  if(m==5) return max(b,s);
  if(m==6) return bScreen(b,s);
  if(m==7) return vec3(dodge(b.r,s.r),dodge(b.g,s.g),dodge(b.b,s.b));
  if(m==8) return min(b+s,1.0);
  if(m==9) return bOverlay(b,s);
  if(m==10) return vec3(softL(b.r,s.r),softL(b.g,s.g),softL(b.b,s.b));
  if(m==11) return bHard(b,s);
  if(m==12) return abs(b-s);
  if(m==13) return b+s-2.0*b*s;
  return s;
}
void main(){
  vec4 S=texture(uSrc,vUv)*uOpacity; vec4 D=texture(uDst,vUv);
  float as=S.a, ab=D.a;
  vec3 Cs=as>0.0?S.rgb/as:vec3(0.0); vec3 Cb=ab>0.0?D.rgb/ab:vec3(0.0);
  vec3 Bl=clamp(blendFn(Cb,Cs,int(uMode+0.5)),0.0,1.0);
  vec3 Cs2=(1.0-ab)*Cs+ab*Bl;
  o=vec4(as*Cs2+(1.0-as)*D.rgb, as+ab*(1.0-as));
}
`;
