import { GLSL_BASE, GLSL_PAGE, GLSL_SHAPE, GLSL_STYLE } from "./common.ts";
import { GLSL_DROPLET } from "./droplet.ts";

/** A slider or switch: its track, the symbols at its ends, and the thumb that lifts into a droplet. */
export const FRAG_SLIDER_SWITCH = `#version 300 es
${GLSL_BASE}
${GLSL_SHAPE}
${GLSL_PAGE}
${GLSL_STYLE}
${GLSL_DROPLET}
// Colours are premultiplied, boxes left, top, right, bottom.
uniform vec4 uTrack;
uniform vec4 uTrackColor;
uniform vec4 uFillColor;
uniform float uFillEnd;
uniform sampler2D uLowSymbol;
uniform sampler2D uHighSymbol;
uniform vec4 uLowBox; // centre and half size; empty: no symbol
uniform vec4 uHighBox;

uniform vec4 uThumb; // centre and half size
uniform vec4 uThumbColor;
uniform float uLift; // may spring past 1
uniform float uUnderPull; // how far a switch's track is drawn in under the thumb
uniform float uShade;
uniform float uFringe;
uniform vec2 uShadow; // of the resting and of the lifted thumb
uniform float uOpacity;

vec4 symbol(sampler2D image, vec4 box, vec2 v, float sigma) {
  vec2 off = v - box.xy;
  if (box.z <= 0.0 || any(greaterThan(abs(off), box.zw))) return vec4(0.0);
  return textureLod(image, 0.5 + 0.5 * off / box.zw, log2(max(sigma, 1.0)));
}

vec4 controls(vec2 v, float sigma) {
  float soft = max(2.0 * sigma, 1.0);
  vec4 track = uTrackColor * clamp(0.5 - capsule(v, uTrack) / soft, 0.0, 1.0);
  if (uFillEnd > uTrack.x) {
    // Two capsules overlap in the fill, so that one shorter than its own ends is a sliver, not a dot.
    float height = uTrack.w - uTrack.y;
    float from = capsule(v, vec4(uTrack.xy, max(uFillEnd, uTrack.x + height), uTrack.w));
    float to = capsule(v, vec4(min(uTrack.x, uFillEnd - height), uTrack.y, uFillEnd, uTrack.w));
    track = over(uFillColor * clamp(0.5 - max(from, to) / soft, 0.0, 1.0), track);
  }
  vec4 symbols = over(symbol(uLowSymbol, uLowBox, v, sigma), symbol(uHighSymbol, uHighBox, v, sigma));
  return over(symbols, track);
}

vec4 scene(vec2 v, float sigma) {
  return over(controls(v, sigma), pageTexel(pageUv(v), pageLevel(2.0 * sigma)));
}

// What the droplet looks down on: the scene, out of focus until the thumb is up, and what is left of
// the resting thumb.
vec4 beneath(vec2 v, float sigma) {
  Rim rim = rimOf(uThumb, v);
  float rest = 1.0 - min(uLift, 1.0);
  vec4 c = scene(v, sigma);
  if (rest > 0.0 || uUnderPull != 0.0) {
    vec2 to = v + rim.n * uUnderPull * lean(rim.depth / (36.0 * uDensity) BY(uStyle));
    float share = uUnderPull != 0.0 ? rim.cover : 1.0;
    c = over(scene(to, max(6.0 * uDensity * rest, sigma)) * share * uLift, c);
  }
  return over(uThumbColor * rest * rim.cover, c);
}

vec4 lifted(vec2 p, Rim rim) {
  float height = 2.0 * uThumb.w * uLift;
  float bend = lean(rim.depth / max(0.28 * height * uLoupe.x, 1e-6) BY(uStyle));
  vec2 pull = -rim.n * bend * 0.5 * height * uLoupe.y;

  // Straight down, then through the lens: green, with red bent further and blue less towards the lip.
  // In a loop, because Direct3D compiles a copy of beneath() for every call.
  float split = bend * uFringe;
  int reads = bend <= 0.0 ? 1 : bend > 0.01 && uFringe > 0.0 ? 4 : 2;
  float bends[4] = float[4](0.0, 1.0, 1.0 + split, 1.0 - split);
  vec3 seen[4];
  for (int i = 0; i < reads; i++) {
    seen[i] = colorOf(beneath(p + pull * bends[i], i == 0 ? 0.0 : 8.0 * uDensity * min(uLift, 1.0) * bend));
  }
  vec3 through = reads == 4 ? vec3(seen[2].r, seen[1].g, seen[3].b) : seen[reads - 1];
#ifdef STYLED
  through = mix(through, toned(through, uStyle), min(uLift, 1.0));
#endif
  through += 0.1 * (1.0 - luma(through)) * uLift;

  float shade = uShade * bandAt(-rimOf(uThumb, p - vec2(0.0, 8.0 * uDensity)).depth);
  vec4 glass = dropletOn(seen[0], through, rim, shade, uLift);
  vec4 color = vec4(glass.rgb, 1.0) * glass.a;
#ifdef STYLED
  color = over(ring(rim) * min(uLift, 1.0), color);
#endif
  return over(lip(rim, glass.rgb, uLift), color);
}

float shadowOf(vec2 p, float drop, float soft) {
  return blurred(-rimOf(uThumb, p - vec2(0.0, drop * uDensity)).depth, soft * uDensity);
}

void main() {
  vec2 p = here();
  vec4 color = controls(p, 0.0);
  if (uShadow.x > 0.0) color = over(vec4(0.0, 0.0, 0.0, uShadow.x * shadowOf(p, 1.0, 5.0)), color);
  if (uShadow.y > 0.0) color = over(vec4(0.0, 0.0, 0.0, uShadow.y * shadowOf(p, 3.0, 9.0)), color);
  Rim rim = rimOf(uThumb, p);
  if (rim.depth > -12.0 * uDensity) {
    color = over(uLift > 0.0 ? lifted(p, rim) : uThumbColor * rim.cover, color);
  }
  outColor = color * uOpacity;
}
`;
