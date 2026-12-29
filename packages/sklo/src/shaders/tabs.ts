import { GLSL_BASE, GLSL_PAGE, GLSL_SHAPE, GLSL_STYLE } from "./common.ts";
import { GLSL_DROPLET } from "./droplet.ts";

/** A tab bar or segmented control over the glass that `FRAG_BODY` has drawn for it. */
const GLSL_TABS = `
${GLSL_BASE}
${GLSL_SHAPE}
${GLSL_PAGE}
${GLSL_STYLE}
${GLSL_DROPLET}
uniform sampler2D uBar; // the bar's glass; it and the droplet's view are the size of the canvas or larger
uniform sampler2D uActiveRow; // all labels as they look when selected
uniform vec3 uRowMap; // row px = viewport px * z + xy
uniform vec3 uTabs; // centre of the first tab, the step to the next (negative right to left), their count
uniform vec4 uAccent;
uniform float uZoom; // of the label under the droplet
uniform vec4 uLens; // centre and half size
uniform float uHeight; // of the droplet before motion stretches it
uniform float uLift;
uniform mat4x3 uPill; // the resting pill's colour, out of the colour behind it

vec4 canvasAt(sampler2D image, vec2 v) {
  vec2 at = v - uSurface.xy;
  if (at != clamp(at, vec2(0.0), uSurface.zw)) return vec4(0.0);
  return texture(image, vec2(at.x, uSurface.w - at.y) / vec2(textureSize(image, 0)));
}

vec4 behind(vec2 v) {
  vec4 c = pageTexel(pageUv(v), 0.0);
  return over(canvasAt(uBar, v), vec4(toned(colorOf(c) BY(uStyle)), 1.0) * c.a);
}

vec4 pill(vec4 back) {
  return vec4(uPill * vec4(colorOf(back), 1.0), 1.0);
}

float tabAt(float x) {
  return clamp(round((x - uTabs.x) / uTabs.y), 0.0, uTabs.z - 1.0);
}

// A label from a row. Grey ones are ink and take the control's colour; coloured ones keep their own.
vec4 labelAt(sampler2D row, vec2 at, vec4 ink) {
  vec2 uv = at / vec2(textureSize(row, 0));
  vec4 c = uv == clamp(uv, 0.0, 1.0) ? textureLod(row, uv, 0.0) : vec4(0.0);
  if (c.a <= 0.001) return vec4(0.0);
  vec3 hue = c.rgb / c.a;
  float chroma = max(hue.r, max(hue.g, hue.b)) - min(hue.r, min(hue.g, hue.b));
  vec4 color = mix(ink, vec4(hue, 1.0), smoothstep(0.04, 0.14, chroma));
  return vec4(color.rgb, 1.0) * color.a * c.a;
}

// The selected label, enlarged about the middle of its tab.
vec4 activeLabel(vec2 v) {
  vec2 at = v * uRowMap.z + uRowMap.xy;
  vec2 middle = vec2(uTabs.x + uTabs.y * tabAt(at.x), 0.5 * float(textureSize(uActiveRow, 0).y));
  return labelAt(uActiveRow, middle + (at - middle) / uZoom, uAccent);
}

// The same as the droplet shows it: pulled in along the lip, and cut off there.
vec4 lensLabel(vec2 v, Rim rim) {
  float pull = 17.5 * uDensity * uLift * uLoupe.y * lean(rim.depth / (11.2 * uDensity) BY(uStyle));
  return activeLabel(v - rim.n * pull) * rim.cover;
}
`;

/** The track of a bar that lies on somebody else's glass: a fill, and no glass of its own. */
export const FRAG_TRACK = `#version 300 es
${GLSL_BASE}
${GLSL_SHAPE}
uniform vec4 uBox; // left, top, right, bottom
uniform vec4 uFill; // premultiplied

void main() {
  outColor = uFill * clamp(0.5 - capsule(here(), uBox), 0.0, 1.0);
}
`;

/** Pass 1, only where the droplet is: the bar and page bent by it, and the label under it. */
export const FRAG_TAB_LENS = `#version 300 es
${GLSL_TABS}
uniform float uShade;

vec4 beneath(vec2 v, Rim rim) {
  vec4 c = behind(v);
  vec2 to = v + rim.n * 9.0 * uDensity * uLift * uLoupe.y * lean(rim.depth / (36.0 * uDensity) BY(uStyle));
  vec4 bent = over(behind(to) * rim.cover * uLift, c);
  return over(pill(c) * rim.cover * max(1.0 - uLift, 0.0), bent);
}

void main() {
  vec2 p = here();
  Rim rim = rimOf(uLens, p);
  float height = max(uHeight * uLift, 1e-4);
  vec2 bezel = height * uLoupe.x * vec2(0.1, 0.16);
  vec2 pull = height * uLoupe.y * vec2(0.15, 0.2);
  // The glass bends the page a little and the label, which floats higher in it, a little more.
  vec2 pageAt = p - rim.n * pull.x * lean(rim.depth / bezel.x BY(uStyle));
  vec2 labelFrom = p - rim.n * pull.y * lean(rim.depth / bezel.y BY(uStyle));

  // In loops, because Direct3D compiles a copy of a function for every call.
  vec2 at[5] = vec2[5](
    p, pageAt, labelFrom,
    p - vec2(0.0, 8.0 * uDensity),
    labelFrom - vec2(0.0, 7.0 * uDensity * uLift)
  );
  Rim rims[5];
  for (int i = 0; i < 5; i++) rims[i] = rimOf(uLens, at[i]);
  vec4 seen[2];
  for (int i = 0; i < 2; i++) seen[i] = beneath(at[i], rims[i]);

  vec4 glass = dropletOn(colorOf(seen[0]), colorOf(seen[1]), rim, uShade * bandAt(-rims[3].depth), uLift);
  glass = vec4(glass.rgb, 1.0) * mix(seen[0].a, 1.0, glass.a);
  float inside = rims[2].cover * mix(1.0, rim.cover, uLift);
  float dim = 0.06 * uLift * inside * (1.0 - blurred(-rims[4].depth, 3.0 * uDensity * max(uLift, 0.01)));
  vec4 label = lensLabel(labelFrom, rims[2]) * mix(1.0, rim.cover, uLift);
  outColor = over(vec4(0.0, 0.0, 0.0, dim), over(label, glass));
}
`;

/** Pass 2: the bar with its labels, and on it the resting pill or the droplet. */
export const FRAG_TABS = `#version 300 es
${GLSL_TABS}
uniform sampler2D uRow; // all labels unselected
uniform sampler2D uView; // pass 1
uniform vec4 uWindow; // left, top, right, bottom: only labels in there can be seen; empty: all of them
uniform vec4 uInk;
uniform vec4 uHoverInk;
uniform vec2 uHover; // the tab under the mouse, and how far it has lit up
uniform float uFringe; // px

vec4 labels(vec2 v) {
  vec2 at = v * uRowMap.z + uRowMap.xy;
  float hover = tabAt(at.x) == uHover.x ? uHover.y : 0.0;
  vec4 label = labelAt(uRow, at, mix(uInk, uHoverInk, 0.75 * hover));
  if (uWindow.z > uWindow.x) label *= clamp(0.5 - capsule(v, uWindow), 0.0, 1.0);
  return label;
}

// The droplet's view split into its colours near the lip: 7 reads along a line, red weighted to one
// end, blue to the other and green to the middle.
vec3 view(vec2 v, Rim rim) {
  vec3 c = canvasAt(uView, v).rgb;
  float share = rim.cover * clamp(1.0 - 5.0 * rim.depth / uHeight, 0.0, 1.0);
  if (share <= 0.0) return c;
  // 15 degrees off the lip, mirrored about the diagonal.
  vec2 along = uFringe * (mat2(-0.258819, 0.965926, 0.965926, 0.258819) * rim.n);
  vec3 split = vec3(0.0);
  for (int i = -3; i <= 3; i++) {
    float t = float(i) / 3.0;
    vec3 weight = vec3(0.5 * max(t, 0.0), (1.0 - abs(t)) / 3.0, 0.5 * max(-t, 0.0));
    vec4 there = canvasAt(uView, v + along * t);
    split += weight * (there.rgb + (1.0 - there.a) * c);
  }
  return mix(c, split, share);
}

void main() {
  vec2 v = here();
  Rim rim = rimOf(uLens, v);
  vec4 color = over(labels(v), canvasAt(uBar, v));
  if (rim.depth > -2.0 * uDensity) {
    vec4 lens = vec4(0.0);
    if (uLift <= 0.0) {
      if (rim.cover > 0.0) lens = over(activeLabel(v), pill(behind(v))) * rim.cover;
    } else {
      vec3 glass = view(v, rim);
      float up = min(uLift, 1.0);
      lens = vec4(glass, 1.0) * rim.cover;
#ifdef STYLED
      lens = over(ring(rim) * up * rim.cover, lens);
#endif
      lens = over(lip(rim, glass, up), lens);
    }
    color = over(lens, color);
  }
  outColor = color;
}
`;
