import { GLSL_BASE, GLSL_STYLE } from "./common.ts";
import { GLSL_BODY } from "./glass.ts";

/** What is on a morphing menu, bent by its rim: its rows, and under the glass the trigger's label. */
export const FRAG_MENU_CONTENT = `#version 300 es
${GLSL_BASE}
${GLSL_BODY}
${GLSL_STYLE}
uniform float uWarp; // 0 once the morph is over and the rows lie flat
uniform vec2 uLens; // bezel, pull

// Each image lies on the glass at map.xy, scaled by map.zw, and is blurred by \`sigma\` px.
uniform sampler2D uRows;
uniform vec4 uRowsMap;
uniform float uRowsBlur;
uniform vec2 uRowsAlpha; // of the rows with their plate, and of their ink alone
uniform sampler2D uTrigger;
uniform vec4 uTriggerMap;
uniform float uTriggerBlur;
uniform float uTriggerAlpha;

// The plate behind the active row, in the coordinates of the rows.
uniform vec4 uPlate; // left, top, right, bottom
uniform vec3 uPlateLight; // its brightest point, and how far that reaches
uniform vec3 uPlateInk; // grey level, alpha at that point, alpha beyond its reach
uniform float uPlateSoft;

vec4 imageAt(sampler2D image, vec2 uv, float level) {
  return uv == clamp(uv, 0.0, 1.0) ? textureLod(image, uv, level) : vec4(0.0);
}

// Blurred with 12 reads along a sunflower spiral. \`turn\` spins it differently at every pixel, which
// makes fine noise of what would be ghost images.
vec4 printed(sampler2D image, vec4 map, float sigma, vec2 p, float turn) {
  vec2 size = vec2(textureSize(image, 0));
  vec2 scale = max(map.zw, 1e-4);
  vec2 at = (p - map.xy) / scale;
  float spread = sigma / min(scale.x, scale.y);
  if (spread < 0.35) return imageAt(image, at / size, 0.0);

  const mat2 GOLDEN = mat2(-0.7373689, 0.6754903, -0.6754903, -0.7373689);
  float level = max(log2(spread), 0.0);
  vec4 sum = imageAt(image, at / size, level);
  float total = 1.0;
  vec2 ray = vec2(cos(turn), sin(turn));
  for (float ring = 0.5; ring < 12.0; ring++) {
    float weight = exp(-ring / 6.0);
    sum += weight * imageAt(image, (at + ray * spread * sqrt(ring / 3.0)) / size, level);
    total += weight;
    ray = GOLDEN * ray;
  }
  return sum / total;
}

vec4 plateAt(vec2 at) {
  float cover = clamp(0.5 - capsule(at, uPlate) / uPlateSoft, 0.0, 1.0);
  float off = min(distance(at, uPlateLight.xy) / uPlateLight.z, 1.0);
  return vec4(vec3(uPlateInk.x), 1.0) * cover * mix(uPlateInk.y, uPlateInk.z, off);
}

void main() {
  vec2 p = here();
  vec2 q = p;
  float cover = 1.0;
  if (uWarp > 0.5) {
    vec3 field = bodyField(p);
    if (uUnion > 0.0) beyond(panelField(p), lobeField(p), field);
    cover = clamp(0.5 - field.x / max(abs(field.y) + abs(field.z), 1e-4), 0.0, 1.0);
    q += uLens.y * field.yz * lean(-field.x / max(uLens.x, 1e-4));
  }
  // Interleaved gradient noise (Jimenez 2014).
  float turn = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));

  if (cover <= 0.0) {
    outColor = vec4(0.0);
    return;
  }

  vec4 label = vec4(0.0);
  // The trigger shows its own label beside this one, so the lens leaves it where it is.
  if (uTriggerAlpha > 0.0) label = uTriggerAlpha * printed(uTrigger, uTriggerMap, uTriggerBlur, mix(q, p, uUnion), turn);
  vec4 rows = vec4(0.0);
  if (uRowsAlpha.x > 0.0) {
    if (uRowsAlpha.y > 0.0) rows = printed(uRows, uRowsMap, uRowsBlur, q, turn + 1.7);
    if (uPlateInk.y > 0.0) rows = over(rows, plateAt((q - uRowsMap.xy) / max(uRowsMap.zw, 1e-4)));
    rows *= uRowsAlpha.x;
  }
  outColor = cover * over(rows, label);
}
`;
