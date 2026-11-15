// Source pass: samples an RGBA or YUV (I420/NV12) source with crop + display rotation into a premultiplied
// layer-sized target. Variants are selected with #defines (one program each).

export type SourceVariant = 'rgba' | 'rgba-straight' | 'i420' | 'nv12';

export function sourceFrag(variant: SourceVariant): string {
  const def =
    variant === 'rgba' ? '#define RGBA_PRE 1' :
    variant === 'rgba-straight' ? '#define RGBA_STRAIGHT 1' :
    variant === 'i420' ? '#define YUV_I420 1' : '#define YUV_NV12 1';
  return `#version 300 es
precision highp float;
${def}
in vec2 vUv; out vec4 o;
uniform sampler2D uY; uniform sampler2D uU; uniform sampler2D uV;
uniform vec4 uCrop;     // l, t, r, b (fractions of the upright source)
uniform float uRot;     // quarter turns clockwise to make the stored image upright
uniform float uFlipY;   // 1 = stored top-down
uniform mat3 uYuvM; uniform vec3 uYuvOff; uniform vec3 uYuvScale;
void main(){
  vec2 u=vec2(uCrop.x+vUv.x*(1.0-uCrop.x-uCrop.z), uCrop.w+vUv.y*(1.0-uCrop.y-uCrop.w));
  vec2 s;
  if(uRot<0.5) s=u; else if(uRot<1.5) s=vec2(1.0-u.y,u.x); else if(uRot<2.5) s=1.0-u; else s=vec2(u.y,1.0-u.x);
  if(uFlipY>0.5) s.y=1.0-s.y;
#if defined(RGBA_PRE)
  o=texture(uY,s);
#elif defined(RGBA_STRAIGHT)
  vec4 c=texture(uY,s); o=vec4(c.rgb*c.a,c.a);
#else
  float y=texture(uY,s).r;
#if defined(YUV_I420)
  vec2 cbcr=vec2(texture(uU,s).r,texture(uV,s).r);
#else
  vec2 cbcr=texture(uU,s).rg;
#endif
  vec3 yuv=(vec3(y,cbcr)-uYuvOff)*uYuvScale;
  o=vec4(clamp(uYuvM*yuv,0.0,1.0),1.0);
#endif
}
`;
}

/** Column-major YCbCr → RGB matrices (input: Y 0..1, Cb/Cr −0.5..0.5). */
export const YUV_MATRICES: Record<'bt709' | 'bt601' | 'bt2020', number[]> = {
  bt709: [1, 1, 1, 0, -0.187324, 1.8556, 1.5748, -0.468124, 0],
  bt601: [1, 1, 1, 0, -0.344136, 1.772, 1.402, -0.714136, 0],
  bt2020: [1, 1, 1, 0, -0.164553, 1.8814, 1.4746, -0.571353, 0],
};

export function yuvRange(range: 'tv' | 'pc'): { off: [number, number, number]; scale: [number, number, number] } {
  return range === 'tv'
    ? { off: [16 / 255, 128 / 255, 128 / 255], scale: [255 / 219, 255 / 224, 255 / 224] }
    : { off: [0, 128 / 255, 128 / 255], scale: [1, 1, 1] };
}
