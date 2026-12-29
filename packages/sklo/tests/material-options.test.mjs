import assert from "node:assert/strict";
import test from "node:test";

import { GLASS_MOTION_PRESETS, resolveGlassConfig, resolveGlassMotion } from "../src/core/index.ts";
import { radiusToSigma } from "../src/core/material.ts";

test("semantic material variants resolve human-first props cleanly", () => {
  const reg = resolveGlassConfig({ variant: "regular" });
  const clr = resolveGlassConfig({ variant: "clear" });
  const tnt = resolveGlassConfig({ variant: "tinted" });

  assert.equal(reg.profile, "circle");
  // Only tinted glass is frosted. Clear shows the page as it is, and regular just softens it enough
  // that text behind a menu can't be read between its rows.
  for (const [config, least, most] of [[clr, 0, 1], [reg, 1.5, 2], [tnt, 5, 7]]) {
    const sigma = radiusToSigma(config.blur);
    assert.ok(sigma >= least && sigma <= most, `${config.variant}: blurs by ${sigma} px, not ${least} to ${most}`);
  }
  assert.ok(clr.tintAlpha === 0 && reg.tintAlpha === 0 && tnt.tintAlpha > 0);

  const custom = resolveGlassConfig({
    variant: "regular",
    shapeProfile: "c2squircle",
    refraction: 1.15,
    dispersion: 0.8,
    frost: 3.5,
    interactive: false,
    optics: { tintColor: "#112233", lightAngle: -90 },
  });
  assert.equal(custom.profile, "c2squircle");
  assert.equal(custom.strength, 1.15);
  assert.equal(custom.loupeDispersion, 0.8);
  assert.equal(custom.blur, 3.5);
  assert.equal(custom.pressCompression, false);
  assert.deepEqual(custom.tintColor, { r: 17, g: 34, b: 51 });
  assert.equal(custom.lightAngleDeg, -90);
});

test("motion presets differ, and what is asked for stays within what looks right", () => {
  const [snappy, smooth, bouncy] = ["snappy", "smooth", "bouncy"].map((preset) => resolveGlassMotion({ preset }));
  assert.deepEqual(resolveGlassMotion(), snappy);
  assert.deepEqual(Object.keys(GLASS_MOTION_PRESETS).sort(), ["bouncy", "smooth", "snappy"]);
  assert.ok(smooth.bounce === 0 && smooth.bounce < snappy.bounce && snappy.bounce < bouncy.bounce);
  assert.ok(bouncy.elasticity > snappy.elasticity && snappy.elasticity > smooth.elasticity);
  assert.deepEqual(resolveGlassMotion({ response: 0.001, bounce: 9, elasticity: -5 }), {
    preset: "snappy",
    response: 0.2,
    bounce: 0.45,
    elasticity: 0,
  });
  assert.equal(resolveGlassMotion({ preset: "wobbly" }).preset, "snappy");
});

test("core motion and material resolvers sanitize NaN and Infinity without propagating NaN", () => {
  const cfg = resolveGlassConfig({
    refraction: NaN,
    dispersion: Infinity,
    frost: NaN,
    motion: { response: NaN, bounce: NaN, elasticity: NaN },
    optics: {
      ior: NaN,
      bezel: NaN,
      thickness: NaN,
      bodyOpacity: NaN,
      lightAngle: NaN,
      specular: NaN,
      backBounce: NaN,
      shadowStrength: NaN,
    },
  });
  for (const [k, v] of [
    ["strength", cfg.strength],
    ["loupeDispersion", cfg.loupeDispersion],
    ["blur", cfg.blur],
    ["ior", cfg.ior],
    ["bezel", cfg.bezel],
    ["thickness", cfg.thickness],
    ["tintAlpha", cfg.tintAlpha],
    ["lightAngleDeg", cfg.lightAngleDeg],
    ["highlightAlpha", cfg.highlightColor.a],
    ["backBounce", cfg.backBounce],
    ["shadowAlpha", cfg.shadowAlpha],
    ["motion.response", cfg.motion.response],
    ["motion.bounce", cfg.motion.bounce],
    ["motion.elasticity", cfg.motion.elasticity],
  ]) {
    assert.ok(Number.isFinite(v), `resolveGlassConfig(NaN) leaked non-finite ${k}: ${v}`);
  }
});
