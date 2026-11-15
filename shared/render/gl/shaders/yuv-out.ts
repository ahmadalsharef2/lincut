// Final export pass: packs the canvas (bottom-up, premultiplied, opaque) into yuv420p BT.709 limited range in a
// W/4 × 1.5H RGBA8 target whose rows read back top-down (SPEC §9.5). W must be a multiple of 8, H of 4.
export const FRAG_YUV_OUT = `#version 300 es
precision highp float;
out vec4 o;
uniform sampler2D uTex; uniform vec2 uSize;
const vec3 LUMA=vec3(0.2126,0.7152,0.0722);
vec3 rgbAt(vec2 px){ return clamp(texture(uTex, vec2(px.x, uSize.y-px.y)/uSize).rgb,0.0,1.0); }
float yAt(vec2 px){ return (16.0+219.0*dot(rgbAt(px),LUMA))/255.0; }
float cAt(vec2 px,bool isV){ vec3 c=rgbAt(px); float y=dot(c,LUMA);
  return isV ? 0.5+(224.0/255.0)*(c.r-y)/1.5748 : 0.5+(224.0/255.0)*(c.b-y)/1.8556; }
void main(){
  float W=uSize.x, H=uSize.y;
  float fx=floor(gl_FragCoord.x), row=floor(gl_FragCoord.y);
  if(row<H){
    float x=4.0*fx+0.5, y=row+0.5;
    o=vec4(yAt(vec2(x,y)),yAt(vec2(x+1.0,y)),yAt(vec2(x+2.0,y)),yAt(vec2(x+3.0,y)));
  } else {
    float q=H/4.0; bool isV=row>=H+q; float j=row-(isV?H+q:H);
    float bx=4.0*fx; float cy=2.0*j; float cx=bx;
    if(bx>=W*0.5){ cy+=1.0; cx=bx-W*0.5; }
    float py=2.0*cy+1.0;
    o=vec4(cAt(vec2(2.0*cx+1.0,py),isV),cAt(vec2(2.0*cx+3.0,py),isV),cAt(vec2(2.0*cx+5.0,py),isV),cAt(vec2(2.0*cx+7.0,py),isV));
  }
}
`;
