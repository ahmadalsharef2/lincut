// Shared GLSL ES 3.00 snippets (R§12.1 conventions).
// Textures are bottom-up (uv (0,0) = bottom-left) and premultiplied unless stated otherwise.

/** Fullscreen triangle, no buffers. */
export const VERT_FULLSCREEN = `#version 300 es
out vec2 vUv;
void main(){ vec2 p=vec2((gl_VertexID<<1)&2, gl_VertexID&2); vUv=p; gl_Position=vec4(p*2.0-1.0,0.0,1.0); }
`;

/** Unit quad (−0.5..0.5, +y down) mapped by uMat (column-major, canvas px, +y down) into a uCanvas-sized target. */
export const VERT_QUAD = `#version 300 es
uniform mat3 uMat; uniform vec2 uCanvas;
out vec2 vUv;
void main(){ vec2 c=vec2(float(gl_VertexID&1), float((gl_VertexID>>1)&1)); vec3 p=uMat*vec3(c-0.5,1.0);
  vUv=vec2(c.x,1.0-c.y); gl_Position=vec4(p.x/uCanvas.x*2.0-1.0, 1.0-p.y/uCanvas.y*2.0, 0.0, 1.0); }
`;

/** Common helpers available to every fragment program. */
export const GLSL_LIB = `
const vec3 LUMA=vec3(0.2126,0.7152,0.0722);
const float PI=3.14159265359;
float luma(vec3 c){return dot(c,LUMA);}
float hash11(float p){p=fract(p*.1031);p*=p+33.33;p*=p+p;return fract(p);}
float hash12(vec2 p){vec3 p3=fract(vec3(p.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
float n1(float x){float i=floor(x),f=fract(x);return mix(hash11(i),hash11(i+1.0),f*f*(3.0-2.0*f));}
float n2(vec2 p){vec2 i=floor(p),f=fract(p);vec2 u=f*f*(3.0-2.0*f);
  return mix(mix(hash12(i),hash12(i+vec2(1,0)),u.x),mix(hash12(i+vec2(0,1)),hash12(i+vec2(1,1)),u.x),u.y);}
vec2 mirrorRepeat(vec2 v){vec2 m=mod(v,2.0);return mix(m,2.0-m,step(1.0,m));}
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,s,-s,c);}
vec3 unpre(vec4 s){return s.a>0.0?s.rgb/s.a:vec3(0.0);}
vec4 pre(vec3 c,float a){return vec4(clamp(c,0.0,1.0)*a,a);}
vec3 toLin(vec3 c){return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(.04045,c));}
vec3 toSrgb(vec3 c){return mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));}
`;

/** Header for single-input effect/filter programs: uTex (premultiplied), uRes (target px), uTime (clip-local s),
 *  uFrame (frame index), uAmt (0..1), uHScale (target height / 1080). */
export const FRAG_HEADER = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uTex; uniform vec2 uRes; uniform float uTime; uniform float uFrame; uniform float uAmt; uniform float uHScale;
float ASP(){return uRes.x/uRes.y;}
${GLSL_LIB}
`;

/** Builds a complete single-input fragment shader from a body that defines main(). */
export function frag(body: string): string {
  return FRAG_HEADER + body;
}

/** Plain copy (premultiplied in, premultiplied out) with opacity. */
export const FRAG_COPY = frag(`
uniform float uOpacity;
void main(){ o=texture(uTex,vUv)*uOpacity; }
`);

/** Solid fill. */
export const FRAG_FILL = `#version 300 es
precision highp float;
out vec4 o; uniform vec4 uColor;
void main(){ o=uColor; }
`;
