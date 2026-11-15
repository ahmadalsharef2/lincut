// Blur category: blur (2-pass Gaussian), zoom-blur (glfx.js weights, MIT), motion-blur.
import { frag } from '../common.ts';
import type { EffectProgram } from './types.ts';

const FRAG_COPY_FULL = frag(`void main(){ o=texture(uTex,vUv); }`);

export const blur: EffectProgram = {
  kind: 'custom',
  run(r, ctx, input, output) {
    const sigma = ctx.params.sh('amount', 50) * ctx.h;
    if (sigma < 0.3) {
      r.pass('copy-full', FRAG_COPY_FULL, {}, { uTex: input.tex }, output);
      return;
    }
    const b = r.blur(input, sigma);
    r.pass('copy-full', FRAG_COPY_FULL, {}, { uTex: b.tex }, output);
    r.release(b);
  },
};

export const zoomBlur: EffectProgram = {
  kind: 'simple',
  key: 'zoom-blur',
  frag: frag(`
uniform vec2 uCenter; uniform float uStrength;
void main(){ vec2 toC=uCenter-vUv; float j=hash12(gl_FragCoord.xy); vec4 a=vec4(0); float t=0.0;
  for(int i=0;i<32;i++){ float p=(float(i)+j)/32.0, w=4.0*(p-p*p); a+=texture(uTex,vUv+toC*p*uStrength)*w; t+=w; }
  o=a/max(t,1e-4); }
`),
  uniforms: ({ params: p }) => ({
    uCenter: [0.5 + p.sh('centerX'), 0.5 - p.sh('centerY')],
    uStrength: p.sh('strength', 50),
  }),
};

export const motionBlur: EffectProgram = {
  kind: 'simple',
  key: 'motion-blur',
  frag: frag(`
uniform vec2 uDir; uniform float uLen;
void main(){ float j=hash12(gl_FragCoord.xy); vec4 a=vec4(0);
  vec2 d=uDir*vec2(1.0/ASP(),1.0)*uLen;
  for(int i=0;i<32;i++){ float p=(float(i)+j)/32.0; a+=texture(uTex,vUv+d*(p-0.5)); }
  o=a/32.0; }
`),
  uniforms: ({ params: p }) => {
    const a = (p.num('angle', 0) * Math.PI) / 180;
    return { uDir: [Math.cos(a), -Math.sin(a)], uLen: p.sh('length', 40) };
  },
};
