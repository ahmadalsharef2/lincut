// Separable Gaussian blur (R§12.4): run twice with uDir=(1,0) then (0,1). uSigma in target px.
import { frag } from './common.ts';

export const FRAG_GAUSS = frag(`
uniform vec2 uDir; uniform float uSigma;
void main(){ vec2 st=uDir/uRes; float s=max(uSigma,1e-3); int R=int(ceil(3.0*s));
  vec4 acc=texture(uTex,vUv); float ws=1.0;
  for(int i=1;i<=96;i+=2){ if(i>R) break;
    float w1=exp(-float(i*i)/(2.0*s*s)), w2=exp(-float((i+1)*(i+1))/(2.0*s*s)), w=w1+w2;
    float off=(float(i)*w1+float(i+1)*w2)/w;
    acc+=(texture(uTex,vUv+st*off)+texture(uTex,vUv-st*off))*w; ws+=2.0*w; }
  o=acc/ws; }
`);
