/** The glass droplet a tab bar, segmented control, slider or switch lifts under a finger. */
export const GLSL_DROPLET = `
#ifdef STYLED
uniform mat4 uStyle;
uniform vec2 uLoupe; // how much deeper its bezel is, and how much stronger it bends
#else
const vec2 uLoupe = vec2(1.0);
#endif

// The edge of the droplet at one pixel. Everything drawn along it starts from this.
struct Rim {
  float depth; // into the glass
  vec2 n;
  float grain; // width of a pixel across the edge
  float cover;
};

Rim rimOf(vec4 box, vec2 v) {
  vec3 field = shapeField(v - box.xy, box.zw, vec2(min(box.z, box.w)));
  float grain = max(abs(field.y) + abs(field.z), 1e-4);
  return Rim(-field.x, field.yz, grain, clamp(0.5 - field.x / grain, 0.0, 1.0));
}

// How much of a shape blurred by \`soft\` px covers a point \`outside\` px from its edge.
float blurred(float outside, float soft) {
  float x = clamp(outside / soft, -2.0, 2.0);
  float q = x * x;
  return 0.5 - x * (0.5543498 + q * (-0.1570446 + q * (0.0282218 - q * 0.0019956)));
}

// The shade inside the droplet: a soft band 4 px deep along the edge of the same shape 8 px lower.
float bandAt(float outside) {
  float soft = 4.2426 * uDensity;
  return clamp(blurred(outside, soft) - blurred(outside + 4.0 * uDensity, soft), 0.0, 1.0);
}

// A line \`height\` px deep from \`depth\` 0 on, fading inwards by \`slope\` of itself.
float streak(Rim rim, float depth, float height, float slope) {
  if (depth >= height) return 0.0;
  return (1.0 - slope * max(depth, 0.0) / height)
    * clamp(depth / rim.grain + 0.5, 0.0, 1.0)
    * clamp((height - depth) / rim.grain + 0.5, 0.0, 1.0);
}

// Light on the lip: a crisp line where the edge faces the light or its bounce, and a wide faint glow.
float lipLight(Rim rim) {
  float height = 2.0 * uDensity;
  float towards = towardsLight(unit(rim.n) BY(uStyle));
  float crisp = streak(rim, rim.depth, height, 1.0) * lit(towards, 0.17365 BY(uStyle));
  float glow = streak(rim, rim.depth, 8.0 * height, 1.0) * min(lit(towards, 0.61566 BY(uStyle)), 1.0);
  return 0.45 * (crisp + glow / (1.0 + 11.3333 * (1.0 - glow)));
}

vec4 lip(Rim rim, vec3 glass, float strength) {
  return vec4(mix(glass, vec3(1.0), 0.35), 1.0) * min(lipLight(rim) * strength, 1.0);
}

// The droplet laid on \`under\`: \`seen\` through it, the shade inside, and a dark hairline around it,
// strongest at the sides, where the lip has no light. Alpha is how much of the pixel is any of these.
vec4 dropletOn(vec3 under, vec3 seen, Rim rim, float shade, float lift) {
  float hairline = lift * streak(rim, rim.depth + uDensity / 1.5, uDensity, 0.75)
    * (max(abs(rim.n.x), 0.5) + 0.5) / 1.5;
  vec3 c = (1.0 - shade) * mix(under, seen, rim.cover);
  c *= 1.0 - 0.3 * hairline * (3.0 - 2.0 * c);
  return vec4(c, 1.0 - (1.0 - rim.cover) * (1.0 - shade) * (1.0 - hairline));
}

#ifdef STYLED
// The outline \`optics.edgeRingAlpha\` asks for, premultiplied.
vec4 ring(Rim rim) {
  float line = clamp(1.0 - abs(rim.depth) / (0.9 * uDensity), 0.0, 1.0);
  return vec4(vec3(uStyle[3].z), 1.0) * line * max(uStyle[3].y, 0.0);
}
#endif
`;
