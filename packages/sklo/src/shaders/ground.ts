import { GLSL_PAGE } from "./common.ts";

/** The page with a panel on it, the way the page's own texture lies: from the top down. */
export const FRAG_GROUND = `#version 300 es
precision highp float;
${GLSL_PAGE}
uniform vec3 uRegion; // left, top in the viewport, and device px there to one here
uniform sampler2D uPanel; // premultiplied, from the bottom up
uniform vec4 uPanelBox; // left, top, width, height in the viewport
uniform vec2 uPanelPart; // the part of the image that is in use
uniform vec4 uVeil; // what the page is under around it

out vec4 outColor;

void main() {
  vec2 v = uRegion.xy + gl_FragCoord.xy * uRegion.z;
  vec4 c = pageTexel(pageUv(v), 0.0);
  c.rgb = mix(c.rgb, uVeil.rgb, uVeil.a);
  vec2 at = (v - uPanelBox.xy) / uPanelBox.zw;
  if (at == clamp(at, 0.0, 1.0)) {
    vec4 panel = textureLod(uPanel, vec2(at.x, 1.0 - at.y) * uPanelPart, 0.0);
    c = panel + (1.0 - panel.a) * c;
  }
  outColor = c;
}
`;
