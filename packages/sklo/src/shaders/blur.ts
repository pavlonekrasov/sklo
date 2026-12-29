import { MATERIAL_BLUR_TAPS } from "../core/material.ts";
import { GLSL_PAGE } from "./common.ts";

/** Copies a region of the page into a smaller target, from the mip level that matches its texels. */
export const FRAG_SHRINK = `#version 300 es
precision highp float;
${GLSL_PAGE}
uniform vec3 uRegion; // left, top, and device px per texel of the target
out vec4 outColor;

void main() {
  vec2 v = uRegion.xy + gl_FragCoord.xy * uRegion.z;
  outColor = vec4(pageTexel(pageUv(v), pageLevel(uRegion.z)).rgb, 1.0);
}
`;

/**
 * One axis of a Gaussian blur. Each tap reads two neighbouring texels at once, on both sides of the
 * pixel; `gaussianTaps()` works out where.
 */
export const FRAG_BLUR = `#version 300 es
precision highp float;

uniform sampler2D uImage;
uniform vec2 uAxis; // one texel along the axis, in uv
uniform vec2 uLast; // centre of the last texel in use, in uv
uniform vec2 uTaps[${MATERIAL_BLUR_TAPS}]; // offset in texels, weight
uniform int uCount;
out vec4 outColor;

void main() {
  vec2 uv = gl_FragCoord.xy / vec2(textureSize(uImage, 0));
  vec4 sum = vec4(0.0);
  for (int i = 0; i < uCount; i++) {
    vec2 to = uAxis * uTaps[i].x;
    sum += uTaps[i].y * (texture(uImage, max(uv - to, 0.0)) + texture(uImage, min(uv + to, uLast)));
  }
  outColor = sum;
}
`;
