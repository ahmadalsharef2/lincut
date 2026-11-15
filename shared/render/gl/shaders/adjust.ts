// Colour adjust uber shader (R§12.2) — used for the Adjust panel and every filter preset.
import type { UberParams } from '../../plan/types.ts';
import { frag } from './common.ts';
import type { UniformMap } from '../programs.ts';

export const FRAG_UBER = frag(`
uniform float uExposure, uBrightness, uContrast, uSaturation, uVibrance, uTemp, uTint, uHue, uHighlights, uShadows;
uniform vec3 uLift, uGamma, uGain;
uniform float uMono, uSepia;
uniform vec3 uSplitSh, uSplitHi; uniform float uSplitAmt, uSplitBal;
uniform float uFade, uVignette, uVigSoft, uSharpen, uGrain;
vec3 hueRot(vec3 c,float a){const vec3 k=vec3(0.57735);float ca=cos(a);return c*ca+cross(k,c)*sin(a)+k*dot(k,c)*(1.0-ca);}
void main(){
  vec4 s=texture(uTex,vUv); if(s.a<=0.0){o=vec4(0.0);return;}
  vec3 c=s.rgb/s.a;
  vec2 px=1.0/uRes;
  if(uSharpen>0.0){
    vec3 n=unpre(texture(uTex,vUv+vec2(0,px.y)))+unpre(texture(uTex,vUv-vec2(0,px.y)))+unpre(texture(uTex,vUv+vec2(px.x,0)))+unpre(texture(uTex,vUv-vec2(px.x,0)));
    c=clamp(c+uSharpen*0.6*(4.0*c-n),0.0,1.0);}
  vec3 l=toLin(c)*exp2(uExposure);
  vec3 wb=vec3(1.0+0.25*uTemp+0.1*uTint, 1.0-0.2*uTint, 1.0-0.25*uTemp+0.1*uTint);
  l*=wb/dot(wb,LUMA);
  c=toSrgb(max(l,0.0));
  c=pow(max(c,0.0),vec3(exp2(-uBrightness)));
  c=(c-0.5)*(1.0+uContrast)+0.5;
  float L=luma(c);
  float sw=1.0-smoothstep(0.0,0.5,L), hw=smoothstep(0.5,1.0,L);
  c+=0.3*(uShadows*sw+uHighlights*hw);
  c=uGain*(c+uLift*(1.0-c)); c=pow(max(c,0.0),1.0/max(uGamma,vec3(0.01)));
  c=hueRot(c,radians(uHue));
  L=luma(c); float sat=max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b));
  c=mix(vec3(L),c,uSaturation*(1.0+uVibrance*(1.0-sat)));
  c=mix(c,vec3(luma(c)),uMono);
  L=luma(c); float piv=0.5+0.25*uSplitBal;
  c+=uSplitAmt*((uSplitSh-luma(uSplitSh))*(1.0-smoothstep(0.0,piv,L))+(uSplitHi-luma(uSplitHi))*smoothstep(piv,1.0,L));
  vec3 sep=mat3(.393,.349,.272, .769,.686,.534, .189,.168,.131)*c; c=mix(c,sep,uSepia);
  c=uFade*vec3(0.22)+c*(1.0-uFade*0.3);
  vec2 d=(vUv-0.5)*vec2(ASP(),1.0); float r=length(d)/length(vec2(ASP(),1.0)*0.5);
  float vs=max(uVigSoft,0.05);
  float v=smoothstep(1.0-vs,1.0+0.2*vs,r*1.15);
  c=uVignette>=0.0?c*(1.0-uVignette*v):mix(c,vec3(1.0),-uVignette*v);
  float g=hash12(floor(vUv*vec2(1080.0*ASP(),1080.0))+mod(uFrame,4096.0)*vec2(37.0,17.0))-0.5;
  c+=g*uGrain*0.25*(1.0-0.6*abs(2.0*luma(c)-1.0));
  o=pre(c,s.a);
}
`);

export const NEUTRAL_UBER: UberParams = {
  exposure: 0, brightness: 0, contrast: 0, saturation: 1, vibrance: 0,
  temp: 0, tint: 0, hueDeg: 0, highlights: 0, shadows: 0,
  lift: [0, 0, 0], gamma: [1, 1, 1], gain: [1, 1, 1],
  mono: 0, sepia: 0,
  splitSh: [0, 0, 0], splitHi: [0, 0, 0], splitAmt: 0, splitBal: 0,
  fade: 0, vignette: 0, vigSoft: 0.6, sharpen: 0, grain: 0,
};

/** Merges partial params over neutral (missing keys → neutral). */
export function fullUber(p: Partial<UberParams> | undefined | null): UberParams {
  return { ...NEUTRAL_UBER, ...(p ?? {}) };
}

export function uberUniforms(p: UberParams): UniformMap {
  return {
    uExposure: p.exposure, uBrightness: p.brightness, uContrast: p.contrast, uSaturation: p.saturation,
    uVibrance: p.vibrance, uTemp: p.temp, uTint: p.tint, uHue: p.hueDeg, uHighlights: p.highlights,
    uShadows: p.shadows, uLift: p.lift, uGamma: p.gamma, uGain: p.gain, uMono: p.mono, uSepia: p.sepia,
    uSplitSh: p.splitSh, uSplitHi: p.splitHi, uSplitAmt: p.splitAmt, uSplitBal: p.splitBal, uFade: p.fade,
    uVignette: p.vignette, uVigSoft: p.vigSoft, uSharpen: p.sharpen, uGrain: p.grain,
  };
}
