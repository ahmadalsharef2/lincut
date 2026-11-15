// Chroma key in BT.709 CbCr (R§12.7, independent implementation). Input/output premultiplied.
import type { ChromaPlan } from '../../plan/types.ts';
import type { UniformMap } from '../programs.ts';
import { frag } from './common.ts';

export const FRAG_CHROMA = frag(`
uniform vec2 uKey; uniform float uSim,uSmooth,uSpill;
vec2 cbcr(vec3 c){float y=dot(c,LUMA);return vec2((c.b-y)/1.8556,(c.r-y)/1.5748);}
float kd(vec2 uv){return distance(cbcr(unpre(texture(uTex,uv))),uKey);}
void main(){ vec4 s=texture(uTex,vUv); vec3 rgb=unpre(s); vec2 px=1.0/uRes;
  float d=(kd(vUv)+2.0*(kd(vUv+vec2(px.x,0))+kd(vUv-vec2(px.x,0))+kd(vUv+vec2(0,px.y))+kd(vUv-vec2(0,px.y))))/9.0;
  float base=d-uSim;
  float a=pow(clamp(base/max(uSmooth,1e-4),0.,1.),1.5);
  float sp=1.0-pow(clamp(base/max(uSpill,1e-4),0.,1.),1.5);
  float Y=dot(rgb,LUMA); vec2 cc=cbcr(rgb); vec2 k=length(uKey)>1e-5?normalize(uKey):vec2(0.0);
  float pr=max(dot(cc,k),0.0); cc-=k*pr*sp;
  float R=Y+1.5748*cc.y, B=Y+1.8556*cc.x, G=(Y-0.2126*R-0.0722*B)/0.7152;
  float A=s.a*a; o=vec4(clamp(vec3(R,G,B),0.,1.)*A,A); }
`);

export function chromaUniforms(c: ChromaPlan): UniformMap {
  return { uKey: c.keyCbCr, uSim: c.similarity, uSmooth: c.smoothness, uSpill: c.spill };
}
