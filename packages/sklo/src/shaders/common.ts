/**
 * The GLSL (ES 3.00) every glass shader is put together from: where a pixel is, the shape of the
 * glass, the page behind it, what the options change, and how light falls on an edge.
 */

/** One triangle that covers the whole target; `gl_VertexID` is all it needs. */
export const VERT_FULLSCREEN = `#version 300 es
void main() {
  gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0);
}
`;

/**
 * The styled build of a shader, for glass whose options left their defaults. Everything it adds sits
 * behind `#ifdef STYLED`, so the default build pays nothing for it.
 */
export const styledShader = (source: string): string =>
  source.replace("#version 300 es\n", "#version 300 es\n#define STYLED\n");

export const GLSL_BASE = `
precision highp float;

uniform vec4 uSurface; // left, top, width, height of the canvas in the viewport, device px
uniform float uDensity;

out vec4 outColor;

// The viewport point of this pixel, y down.
vec2 here() {
  return vec2(uSurface.x + gl_FragCoord.x, uSurface.y + uSurface.w - gl_FragCoord.y);
}

float luma(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

vec2 unit(vec2 v) {
  return v / max(length(v), 1e-6);
}

// 0 up to \`from\`, then up to 1 at 1.
float past(float v, float from) {
  return clamp((v - from) / (1.0 - from), 0.0, 1.0);
}

// \`top\` painted on \`base\`, both premultiplied.
vec4 over(vec4 top, vec4 base) {
  return top + (1.0 - top.a) * base;
}
`;

/**
 * Shapes. A field is (distance to the edge, negative inside; outward normal). \`core/squircle.ts\`
 * is the same geometry on the CPU.
 */
export const GLSL_SHAPE = `
// A continuous corner starts 1.528665 radii before the side ends. Measured in that reach, ARC is the
// radius of the plain round corner it replaces.
const float ARC = 0.6541656;

// A rounded box around the origin.
vec3 shapeField(vec2 p, vec2 halfSize, vec2 radii) {
  vec2 gap = abs(p) - halfSize;
  vec2 squash = vec2(1.0);
  vec2 side = gap;
  float d = max(gap.x, gap.y);
  float radius = min(radii.x, radii.y);
  if (radius > 1e-6) {
    squash = radius / radii;
    float reach = radius / ARC;
    // 0 where the corner starts, 1 on the side.
    vec2 at = 1.0 + gap * squash / reach;
    // 1 when the side is too short for an eased corner, as on a capsule: then it is a plain arc.
    vec2 tight = clamp((1.0 - halfSize * squash / reach) / (1.0 - ARC), 0.0, 1.0);
    side = at - (1.0 - ARC) * max(tight.x, tight.y);

    vec2 z = max(at, 0.0);
    float low = min(z.x, z.y);
    float high = max(z.x, z.y);
    float t = low / max(high, 1e-6);
    float r = length(z);
    // How far the eased corner bulges past a circle, as a fit over the slope t.
    float bulge = t * t * (0.268531 + t * (1.26803 + t * (-3.64122 + t * (3.15601 - 0.926054 * t))));
    float eased = r + 1.0 - 1.0 / (1.0 - bulge * min(r, 1.0));
    float arc = 1.0 - ARC + length(max(at - 1.0 + ARC, 0.0));
    float towardsY = z.y > z.x ? max(t - 0.5, 0.0) : min(1.5 - t, 1.0);
    d = reach * (mix(eased, arc, mix(tight.x, tight.y, towardsY)) - 1.0 + min(max(side.x, side.y), 0.0));
  }
  vec2 n = radius > 1e-6 && max(side.x, side.y) > 0.0
    ? unit(max(side, 0.0))
    : side.x > side.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  n *= vec2(p.x < 0.0 ? -1.0 : 1.0, p.y < 0.0 ? -1.0 : 1.0);
  return vec3(d, n * squash);
}

// How two shapes run together here: x is b's share, y how far the bridge between them bulges out.
// Only edges that face each other are bridged, so sides that line up stay straight.
vec2 meet(vec3 a, vec3 b, float spacing) {
  float reach = spacing * clamp(0.5 - 0.5 * dot(unit(a.yz), unit(b.yz)), 0.0, 1.0);
  if (reach < 1e-4) return vec2(b.x < a.x ? 1.0 : 0.0, 0.0);
  float share = clamp(0.5 + 0.5 * (a.x - b.x) / reach, 0.0, 1.0);
  return vec2(share, reach * share * (1.0 - share));
}

vec3 joined(vec3 a, vec3 b, vec2 meeting) {
  return mix(a, b, meeting.x) - vec3(meeting.y, 0.0, 0.0);
}

// Distance to a capsule that fills a box (left, top, right, bottom) from end to end.
float capsule(vec2 p, vec4 box) {
  float r = 0.5 * (box.w - box.y);
  return distance(p, clamp(p, box.xy + r, max(box.zw - r, box.xy + r))) - r;
}
`;

export const GLSL_PAGE = `
uniform sampler2D uPage;
uniform vec4 uPageMap; // page uv = viewport px * zw + xy
uniform vec2 uPageMips; // page texels in a device px, and its coarsest mip level

// Premultiplied: past the page's edge there is nothing, which is not the same as black.
vec4 pageTexel(vec2 uv, float level) {
  return textureLod(uPage, clamp(uv, 0.0005, 0.9995), level);
}

vec3 colorOf(vec4 c) {
  return c.rgb / max(c.a, 1e-4);
}

vec2 pageUv(vec2 v) {
  return v * uPageMap.zw + uPageMap.xy;
}

// The mip level whose texels are \`px\` device px wide.
float pageLevel(float px) {
  return clamp(log2(max(px * uPageMips.x, 1.0)), 0.0, uPageMips.y);
}

// The page at a viewport point, blurred by \`sigma\` device px: 3 x 3 reads, weighted 1 : 3 : 1 each way.
vec3 page(vec2 v, float sigma) {
  vec2 uv = pageUv(v);
  if (sigma < 0.4) return pageTexel(uv, 0.0).rgb;
  float level = pageLevel(sigma);
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 9; i++) {
    vec2 at = vec2(i % 3 - 1, i / 3 - 1);
    vec2 weight = 0.6 - 0.4 * abs(at);
    sum += weight.x * weight.y * pageTexel(uv + 1.35 * sigma * at * uPageMap.zw, level).rgb;
  }
  return sum;
}
`;

/**
 * What the options change. \`s\` is \`GlassLook.style\`: s[0] saturation, brightness, contrast, bezel
 * curve; s[1] light axis, wrap, focus; s[2] specular, back bounce, shade, rim tint; s[3] shadow,
 * ring, light ring. Functions that depend on it take \`STYLE\` and are called with \`BY(style)\`; both
 * are nothing in the default build.
 */
export const GLSL_STYLE = `
#ifdef STYLED
#define STYLE , mat4 s
#define BY(style) , style

float steer(float base, float by) {
  return base * (1.0 + min(by, 0.0)) + max(by, 0.0);
}
#else
#define STYLE
#define BY(style)
#endif

// The page's colour as the glass shows it.
vec3 toned(vec3 c STYLE) {
#ifdef STYLED
  c = mix(vec3(luma(c)), c, s[0].x);
  c = clamp(((c - 0.5) * s[0].z + 0.5) * s[0].y, 0.0, 1.0);
#endif
  return c;
}

// How far the glass leans at x = depth / bezel, and with it how far it bends the view: 1 on the edge,
// 0 where it turns flat. The default bezel is a quarter circle.
float lean(float x STYLE) {
  float u = 1.0 - clamp(x, 0.0, 1.0);
#ifdef STYLED
  if (s[0].w > 0.5) {
    if (s[0].w < 1.5) u = mix(u, 1.0 - smoothstep(0.0, 1.0, 1.0 - u), 0.55);
    return 1.0 - pow(max(1.0 - u * u * u * u, 0.0), 0.25);
  }
#endif
  return 1.0 - sqrt(max(1.0 - u * u, 0.0));
}

// How squarely an edge faces the light (positive) or looks away from it (negative).
float towardsLight(vec2 n STYLE) {
#ifdef STYLED
  return dot(n, s[1].xy);
#else
  return -n.y;
#endif
}

// The light such an edge catches, from \`from\` on. The far side catches the bounce.
float lit(float towards, float from STYLE) {
#ifdef STYLED
  float start = clamp(from * 2.0 * s[1].z, 0.0, 0.95);
  return pow(past(abs(towards), start), s[1].w) * (towards > 0.0 ? 1.0 : s[2].y) * s[2].x;
#else
  return past(abs(towards), from);
#endif
}
`;
