// Transformed layer draw (used with VERT_QUAD): premultiplied texture × opacity.
export const FRAG_TRANSFORM = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uTex; uniform float uOpacity;
void main(){ o=texture(uTex,vUv)*uOpacity; }
`;
