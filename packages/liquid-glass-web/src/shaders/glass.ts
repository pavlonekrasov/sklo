import { GLSL_BASE, GLSL_PAGE, GLSL_SHAPE, GLSL_STYLE } from "./common.ts";
import { GLSL_PANE } from "./pane.ts";

/**
 * The outline of a piece of glass: one rounded box, or a menu joined to the trigger it pours out of.
 * While they are joined it is read from `GaussianField`, which has smoothed the neck between them;
 * `encodeRgba8()` packs that as distance / range and normal, each from -1..1 to 0..1.
 */
export const GLSL_BODY = `
${GLSL_SHAPE}
uniform vec4 uBody; // centre and half size
uniform vec2 uBodyRadius;
uniform vec4 uLobe; // the trigger's end of the glass
uniform float uLobeRadius; // below 0: there is none
uniform float uNeck; // how far apart the two still join
uniform sampler2D uField;
uniform vec3 uFieldMap; // field texel = viewport px * z + xy
uniform vec4 uFieldSize; // texels in use, and 1 / those in the texture
uniform float uFieldRange;

vec3 boxField(vec2 p) {
  vec3 body = shapeField(p - uBody.xy, uBody.zw, uBodyRadius);
  if (uLobeRadius < 0.0) return body;
  vec3 lobe = shapeField(p - uLobe.xy, uLobe.zw, vec2(uLobeRadius));
  return joined(body, lobe, meet(body, lobe, uNeck));
}

vec3 fieldTexel(vec2 at) {
  return (texture(uField, at * uFieldSize.zw).rgb * 2.0 - 1.0) * vec3(uFieldRange, 1.0, 1.0);
}

// One axis of a cubic B-spline in two bilinear reads (GPU Gems 2, chapter 20): where they go, and
// the share of the second.
vec3 spline(float at) {
  float cell = floor(at - 0.5);
  float t = at - 0.5 - cell;
  float u = 1.0 - t;
  float w0 = u * u * u / 6.0;
  float w1 = (4.0 + t * t * (3.0 * t - 6.0)) / 6.0;
  float w3 = t * t * t / 6.0;
  float second = 1.0 - w0 - w1;
  return vec3(cell - 0.5 + w1 / (w0 + w1), cell + 1.5 + w3 / second, second);
}

vec3 bodyField(vec2 p) {
  vec2 at = p * uFieldMap.z + uFieldMap.xy;
  if (any(lessThan(at, vec2(1.5))) || any(greaterThan(at, uFieldSize.xy - 1.5))) return boxField(p);
  vec3 x = spline(at.x);
  vec3 y = spline(at.y);
  return mix(
    mix(fieldTexel(vec2(x.x, y.x)), fieldTexel(vec2(x.y, y.x)), x.z),
    mix(fieldTexel(vec2(x.x, y.y)), fieldTexel(vec2(x.y, y.y)), x.z),
    y.z
  );
}
`;

/** The glass itself: of a button, a tab bar, a segmented control or a menu, and the same for all. */
export const FRAG_GLASS = `#version 300 es
${GLSL_BASE}
${GLSL_BODY}
${GLSL_PAGE}
${GLSL_STYLE}
${GLSL_PANE}
#ifdef STYLED
uniform mat4 uStyle;
#endif
uniform vec4 uLens; // bezel, pull, most blur of the sharp view, share of the frost
uniform vec3 uLook; // regular, dark, large
uniform vec4 uTint; // premultiplied
uniform vec4 uScrim; // premultiplied; what the text on the glass needs to be legible
uniform vec4 uTouch; // finger, how far its light reaches, how strong it is
uniform float uFringe; // how far the lens splits colours
uniform float uClear; // 1 while a morph has thinned the frost
uniform float uOpacity;

void main() {
  vec2 p = here();
  vec3 field = bodyField(p);
  vec2 n = unit(field.yz);

  vec2 around = outline(p, field.x, n, uLook BY(uStyle));
  float cover = clamp(0.5 - field.x, 0.0, 1.0);
  if (cover <= 0.0) {
    outColor = vec4(around.xxxy) * uOpacity;
    return;
  }

  // The page as this glass bends it, sharp and frosted.
  float regular = uLook.x;
  float depth = max(-field.x, 0.0);
  float pull = pullAt(depth, field, uLens.x, uLens.y BY(uStyle));
  vec2 v = p - n * pull;
  // The rim of a frosted sheet is as clear as a control; its text begins 18 px in.
  float calm = uLook.z * smoothstep(6.0, 28.0, depth / uDensity);
  float soft = uLens.z * mix(1.0, calm, regular * uLens.w);
  vec3 sharp = page(v, soft);
  if (uFringe > 0.005 && pull > 0.35) {
    vec2 split = n * pull * uFringe;
    sharp.r = page(v + split, soft).r;
    sharp.b = page(v - split, soft).b;
  }
  vec3 wide = uLens.w > 0.0 ? frosted(v) : sharp;
  if (uClear > 0.0) wide = mix(wide, page(v, 1.5 * uDensity), uClear);
  sharp = toned(sharp BY(uStyle));
  wide = uLens.w > 0.0 ? toned(wide BY(uStyle)) : sharp;

  vec3 through = mix(sharp, wide, uLens.w * (1.0 - regular));
  vec3 col = mix(clearGlass(through), regularGlass(mix(sharp, wide, uLens.w), sharp, uLook.y, calm), regular);

  // Tinted glass takes its shade from the page: it stays a dye, not a coat of paint.
  float dye = tintAt(uTint.a, depth, uLens.x BY(uStyle));
  if (dye > 0.0) {
    vec3 hue = uTint.rgb / max(uTint.a, 1e-4);
    float y = luma(mix(through, wide, regular * mix(0.65, 1.0, calm)));
    vec3 onClear = hue * (0.62 + 0.38 * y);
    onClear = max(mix(vec3(luma(onClear)), onClear, 1.17 - 0.17 * y), 0.0);
    vec3 onLight = hue * (0.79 + 0.21 * y);
    vec3 onDark = mix(hue, vec3(0.97), 0.127 * y);
    col = mix(col, mix(onClear, mix(onLight, onDark, uLook.y), regular), dye);
  }
  col = clamp(col * (1.0 - uScrim.a) + uScrim.rgb, 0.0, 1.0);

  float px = depth / uDensity;
  vec2 off = (p - uTouch.xy) / max(uTouch.z, 1.0);
  float light = uTouch.w * exp(-0.5 * dot(off, off));
  col = rimmed(col, px, n, uLook BY(uStyle));
  col += light * (1.0 - min(col, 1.0) + 0.25 * rimAt(px));

  float outside = 1.0 - cover;
  outColor = vec4(clamp(col, 0.0, 1.0) * cover + around.x * outside, cover + around.y * outside) * uOpacity;
}
`;
