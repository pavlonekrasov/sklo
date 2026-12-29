/** What a pane of glass does with the light: shared by surfaces, bars and menus. */
export const GLSL_PANE = `
uniform sampler2D uFrost; // the page under the glass, blurred
uniform vec4 uFrostMap; // frost uv = viewport px * zw + xy
uniform vec2 uFrostLast; // centre of its last texel

vec3 frosted(vec2 v) {
  return textureLod(uFrost, clamp(v * uFrostMap.zw + uFrostMap.xy, vec2(0.0), uFrostLast), 0.0).rgb;
}

// Every look below is (regular, dark, large): 0 clear to 1 regular, 0 light to 1 dark glass, and
// 0 for a control to 1 for a sheet. A sheet is the same glass as a control, with a deeper shadow.

const float VEIL = 0.1255; // the least light any glass gives off

// Regular glass: a tone curve over the brightness of the blurred page, its colour, and some of the
// sharp detail, more of the bright side of it so that highlights still glint. In the middle of a
// sheet, where \`calm\` is 1, there is less of that under the text.
vec3 regularGlass(vec3 wide, vec3 sharp, float dark, float calm) {
  float y = luma(wide);
  vec3 curve = mix(vec3(0.5216, 0.484, 0.0), vec3(VEIL, 0.961, -0.361), dark);
  float vivid = mix(0.95, 1.07, dark);
  vec2 glint = mix(vec2(0.263, 0.045), max(vec2(0.325, 0.51) - 0.36 * y, 0.0), dark) * (1.0 - 0.6 * calm);
  vec3 detail = sharp - wide;
  return curve.x + y * (curve.y + y * curve.z) + vivid * (wide - y)
    + glint.x * max(detail, 0.0) + glint.y * min(detail, 0.0);
}

vec3 clearGlass(vec3 c) {
  return VEIL + 0.953 * mix(vec3(luma(c)), c, 1.115);
}

// How far the glass pulls the view towards its middle, \`depth\` px in from the edge.
float pullAt(float depth, vec3 field, float bezel, float strength STYLE) {
  float lip = 0.6 * uDensity;
  return strength * min(length(field.yz), 1.0) * lean((depth + lip) / max(bezel + lip, 0.001) BY(s));
}

// Around the glass: its shadow, and the hairline that sets it off from the page along its sides.
// x is white light, y is coverage.
vec2 outline(vec2 p, float d, vec2 n, vec3 look STYLE) {
  if (d <= -1.0) return vec2(0.0);
  float px = d / uDensity;
  float drop = px - 8.0 * n.y;
  float shadow = look.x * mix(0.012, mix(0.11, 0.175, look.y), look.z) / (1.0 + exp(0.1 * drop));
#ifdef STYLED
  shadow = shadow * (1.0 + min(s[3].x, 0.0)) + max(s[3].x, 0.0) / (1.0 + exp(0.2 * drop));
#endif
  float line = clamp(1.0 - max(px, 0.0) / 0.9, 0.0, 1.0);
  if (line <= 0.0) return vec2(0.0, shadow);

  // A bright page needs less of it, except around dark glass.
  float bright = smoothstep(0.5, 1.0, luma(page(p + n * uDensity, 0.0)));
  float strength = 0.62 * (1.0 - 0.5 * bright * (1.0 - look.x * look.y));
  float hoop = 0.3 * look.x * (1.0 - look.y);
#ifdef STYLED
  float sides = past(abs(dot(n, vec2(-s[1].y, s[1].x))), 0.5) * (1.0 + min(s[2].z, 0.0));
  if (s[3].z > 0.5) {
    float ring = line * s[3].y;
    return vec2(ring, 1.0 - (1.0 - shadow) * (1.0 - line * strength * sides) * (1.0 - ring));
  }
  float ink = min(max(strength * sides, steer(strength * hoop, s[3].y)), 1.0);
#else
  float ink = strength * max(past(abs(n.x), 0.5), hoop);
#endif
  return vec2(0.0, 1.0 - (1.0 - shadow) * (1.0 - line * ink));
}

// Light on the rim \`px\` CSS px in: a line on the edge, and a glow that fades inwards.
float rimAt(float px) {
  return 0.32 * max(1.0 - px / 1.15, 0.0) + 0.13 * exp(-0.5 * px);
}

// Glass lit by it where the rim faces the light. Clear glass passes on more of it the brighter it is,
// regular glass less.
vec3 rimmed(vec3 col, float px, vec2 n, vec3 look STYLE) {
  vec3 over = col - VEIL;
  vec3 gain = mix(1.0 + 1.1 * over, 0.59 * (1.0 - 0.55 * over), look.x);
#ifdef STYLED
  float away = clamp(0.5 - 1.5 * dot(n, s[1].xy), 0.0, 1.0);
  col = mix(col, vec3(0.04, 0.055, 0.094), max(s[2].z, 0.0) * away * exp(-0.35 * px));
#endif
  return col + rimAt(px) * lit(towardsLight(n BY(s)), 0.5 BY(s)) * gain;
}

// Strength of a tint \`depth\` px in: \`optics.rimAlphaMin\` thickens it towards the rim.
float tintAt(float alpha, float depth, float bezel STYLE) {
#ifdef STYLED
  float x = 1.0 - clamp(depth / max(bezel, 0.001), 0.0, 1.0);
  alpha = max(alpha, s[2].w * x * x);
#endif
  return alpha;
}
`;
