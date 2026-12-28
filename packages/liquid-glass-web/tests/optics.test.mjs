import assert from "node:assert/strict";
import test from "node:test";

import {
  BK7 as BK7_IOR,
  buildClampTable,
  GLASS_VARIANTS,
  rawDisplacementAt,
} from "../src/core/index.ts";

const near = (actual, expected, tol, label) =>
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${label}: got ${actual}, expected ${expected} ± ${tol}`,
  );


test("Snell profiles reproduce physical table (circle & c2squircle, h(0)=0)", () => {
  const cases = [
    ["circle", 12, 16, BK7_IOR, null, 4.59, 2.3, 0.39, 12.0],
    ["circle", 16, 22, BK7_IOR, null, 6.45, 3.12, 0.36, 16.0],
    ["circle", 18, 24, BK7_IOR, null, 6.89, 3.45, 0.39, 18.0],
    ["circle", 20, 28, BK7_IOR, null, 8.3, 3.95, 0.33, 20.0],
    ["circle", 24, 34, BK7_IOR, null, 10.16, 4.78, 0.32, 24.0],
    ["c2squircle", 16, 22, BK7_IOR, 0.25, 7.58, 0.12, 0.25, 16.0],
    ["c2squircle", 20, 28, BK7_IOR, 0.25, 9.54, 0.15, 0.25, 20.0],
    ["c2squircle", 24, 34, 1.55, 0.25, 11.61, 0.14, 0.25, 24.0],
  ];

  for (const [profile, bezel, thickness, ior, clampJ, dMax, atS, minJ, maxReach] of cases) {
    const res = buildClampTable({
      profile,
      bezel,
      thickness,
      ior,
      minJacobian: clampJ ?? 0.2,
      maxMultiplier: 1,
    });
    const step = bezel / (res.clamped.length - 1);
    let peakS = 0;
    let peakD = 0;
    let reach = 0;
    for (let i = 0; i < res.clamped.length; i++) {
      const s = i * step;
      if (res.clamped[i] > peakD) {
        peakD = res.clamped[i];
        peakS = s;
      }
      reach = Math.max(reach, s + res.clamped[i]);
    }
    near(res.dMax, dMax, 0.08, `${profile} b=${bezel} T=${thickness} dMax`);
    near(peakS, atS, 0.15, `${profile} b=${bezel} T=${thickness} s_peak`);
    near(res.clampedMinJacobian, minJ, 0.04, `${profile} b=${bezel} T=${thickness} minJ`);
    near(reach, maxReach, 0.08, `${profile} b=${bezel} T=${thickness} maxReach`);
  }
});

test("boundary continuity: d(0) === 0 and d(b) === 0 for every shipped variant (no H0 teleport)", () => {
  for (const [name, c] of Object.entries(GLASS_VARIANTS)) {
    assert.ok(
      c.profile === "circle" || c.profile === "c2squircle" || c.profile === "squircle",
      `${name}: non-physical profile "${c.profile}" is forbidden`,
    );
    assert.equal("elevation" in c, false, `${name}: H0 elevation breaks h(0)=0 continuity`);

    for (const [part, bezel, thickness] of [
      ["bar", c.bezel, c.thickness],
      ["loupe", c.loupeBezel, c.loupeThickness],
    ]) {
      const optics = {
        profile: c.profile,
        bezel,
        thickness,
        ior: c.ior,
        minJacobian: c.minJacobian,
      };
      assert.equal(rawDisplacementAt(optics, 0), 0, `${name} ${part}: d(0) must be 0`);
      assert.equal(rawDisplacementAt(optics, bezel), 0, `${name} ${part}: d(b) must be 0`);
      assert.ok(
        rawDisplacementAt(optics, bezel * 0.1) > 0,
        `${name} ${part}: must refract inward inside bezel`,
      );
    }
  }
});

test("every shipped variant stays strictly fold-free (minJ >= 0.20) on Blue under press and b <= R", () => {
  const BAR_RADIUS = 30;
  const LOUPE_RADIUS = 33;
  const PRESS_GAIN = 1.12;

  for (const [name, c] of Object.entries(GLASS_VARIANTS)) {
    assert.ok(c.bezel <= BAR_RADIUS, `${name}: bar bezel ${c.bezel} > R ${BAR_RADIUS}`);
    assert.ok(c.loupeBezel <= LOUPE_RADIUS, `${name}: loupe bezel ${c.loupeBezel} > R ${LOUPE_RADIUS}`);

    for (const [part, bezel, thickness, strength, disp] of [
      ["bar", c.bezel, c.thickness, c.strength, c.dispersion],
      ["loupe", c.loupeBezel, c.loupeThickness, c.loupeStrength, c.loupeDispersion],
    ]) {
      const bFactor = 1 + disp * 0.14 * 1.1;
      const maxMultiplier = Math.max(1, strength) * (c.pressCompression ? PRESS_GAIN : 1) * bFactor;
      const stats = buildClampTable({
        profile: c.profile,
        bezel,
        thickness,
        ior: c.ior,
        minJacobian: c.minJacobian,
        maxMultiplier,
      });
      assert.ok(
        stats.clampedMinJacobian >= 0.2 - 1e-3,
        `${name} ${part}: Blue minJacobian ${stats.clampedMinJacobian.toFixed(3)} < 0.20`,
      );
    }
  }
});
