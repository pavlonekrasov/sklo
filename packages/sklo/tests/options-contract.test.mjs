import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import {
  GLASS_MOTION_PRESETS,
  GLASS_VARIANTS,
  resolveGlassConfig,
  resolveGlassMotion,
} from "../src/core/index.ts";
import { NEUTRAL_LOOK, resolveLook, springFeel } from "../src/core/look.ts";
import { AnalyticalSpringSpec } from "../src/core/spring.ts";

// 3.0 first shipped with 21 optics keys, `shapeProfile` and two motion keys that were typed, resolved and then
// read by nobody. These checks fail when an option stops reaching the engine, or when a default stops being
// neutral. scripts/verify-cross-browser.mjs checks the pixels.

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const presets = read("../src/core/presets.ts");

function interfaceKeys(source, name) {
  const body = source.match(new RegExp(`export interface ${name} \\{([\\s\\S]*?)\\n\\}`))?.[1];
  assert.ok(body, `${name} not found`);
  return [...body.matchAll(/^\s+readonly (\w+)\??:/gm)].map((m) => m[1]);
}

/** One value off its default for every optics key. */
const MOVED = {
  bezel: 26,
  thickness: 38,
  ior: 1.8,
  minJacobian: 0.55,
  barDispersion: 1,
  loupeBezel: 28,
  loupeThickness: 38,
  loupeStrength: 0.3,
  saturate: 2,
  brightness: 1.35,
  contrast: 1.4,
  tintColor: "#ff2d55",
  bodyOpacity: 0.5,
  rimAlphaMin: 0.5,
  lightAngle: -35,
  lightLift: 1.5,
  lightExponent: 6,
  specular: 0,
  backBounce: 0,
  shadeAlpha: 0.5,
  edgeRingAlpha: 0.4,
  edgeRingLight: true,
  shadowStrength: 0.25,
  foreground: "dark",
  activePill: "solid",
  pressCompression: false,
};
/** Keys the layers read off the resolved config; every other key reaches them through the look. */
const READ_FROM_CONFIG = {
  barDispersion: "dispersion",
  tintColor: "tintColor",
  bodyOpacity: "tintAlpha",
  foreground: "foreground",
  activePill: "activePill",
  pressCompression: "pressCompression",
};

test("a variant's defaults leave the material exactly as the engine draws it", () => {
  for (const variant of Object.keys(GLASS_VARIANTS)) {
    const look = resolveLook(resolveGlassConfig({ variant }));
    assert.deepEqual({ ...look, minJacobian: 0 }, { ...NEUTRAL_LOOK, minJacobian: 0 }, variant);
  }
  assert.deepEqual(resolveLook(resolveGlassConfig({ optics: { lightAngle: -90, bezel: 16 } })), NEUTRAL_LOOK);
});

test("every optics key changes what the engine gets, and going back to the default undoes it", () => {
  assert.deepEqual(Object.keys(MOVED).sort(), interfaceKeys(presets, "GlassOpticsOverride").sort());
  const base = resolveGlassConfig();
  for (const [key, value] of Object.entries(MOVED)) {
    const config = resolveGlassConfig({ optics: { [key]: value } });
    const field = READ_FROM_CONFIG[key];
    if (field) assert.notDeepEqual(config[field], base[field], key);
    else assert.notDeepEqual(resolveLook(config), NEUTRAL_LOOK, key);
  }
});

test("every bezel curve gives a look of its own", () => {
  const looks = ["circle", "c2squircle", "squircle"].map((shapeProfile) =>
    String(resolveLook(resolveGlassConfig({ shapeProfile })).style),
  );
  assert.equal(new Set(looks).size, 3);
});

test("every resolved config field is read outside presets.ts", () => {
  const files = (dir) =>
    readdirSync(new URL(dir, import.meta.url), { withFileTypes: true }).flatMap((entry) => {
      if (entry.isDirectory()) return files(`${dir}${entry.name}/`);
      return /\.tsx?$/.test(entry.name) && entry.name !== "presets.ts" ? [read(`${dir}${entry.name}`)] : [];
    });
  const source = files("../src/").join("\n");
  const unread = interfaceKeys(presets, "ResolvedGlassConfig").filter(
    (key) => !new RegExp(`[cC]onfig\\.${key}\\b|\\b${key}\\b[^}\\n]*\\} = config;`).test(source),
  );
  assert.deepEqual(unread, []);
});

test("motion: response sets the pace, bounce the overshoot, and the presets differ", () => {
  const feel = (motion) => springFeel(resolveGlassMotion(motion));
  const loose = new AnalyticalSpringSpec(0.7, 0.4);
  const tight = new AnalyticalSpringSpec(1, 0.4);

  assert.equal(feel().pace, 1);
  assert.equal(feel().of(loose), loose, "the default feel leaves a spring alone");
  assert.ok(Math.abs(feel({ response: 0.6 }).pace - 1.2) < 1e-9);
  assert.ok(feel({ response: 0.2 }).pace < 1);

  assert.equal(feel({ bounce: 0 }).of(loose).dampingRatio, 1);
  assert.ok(feel({ bounce: 0.4 }).of(loose).dampingRatio < loose.dampingRatio);
  assert.equal(feel({ bounce: 0.4 }).of(tight), tight, "a spring that never overshoots stays that way");

  const presetFeels = Object.keys(GLASS_MOTION_PRESETS).map((preset) => {
    const { pace, elasticity, of } = feel({ preset });
    return `${pace} ${elasticity} ${of.call(feel({ preset }), loose).dampingRatio}`;
  });
  assert.equal(new Set(presetFeels).size, 3);
});
