import assert from "node:assert/strict";
import test from "node:test";
import {
  AnalyticalSpring,
  AnalyticalSpringSpec,
  appleRubberBand,
  computeLiquidFlex,
  computeTactilePress,
  sliderEndSymbolScale,
} from "../src/core/spring.ts";
import * as shaders from "../src/shaders/index.ts";

test("AnalyticalSpring is step-size invariant between 60 Hz and 120 Hz (< 1e-4 error)", () => {
  for (const spec of [
    new AnalyticalSpringSpec(1.0, 0.35), // critically damped
    new AnalyticalSpringSpec(0.65, 0.32), // underdamped
    new AnalyticalSpringSpec(0.82, 0.36), // the snappy feel
  ]) {
    const s60 = new AnalyticalSpring(1e-6, 1e-5);
    const s120 = new AnalyticalSpring(1e-6, 1e-5);
    s60.reset(0);
    s120.reset(0);
    s60.target(100, spec);
    s120.target(100, spec);

    for (let i = 0; i < 30; i++) {
      s60.advance(1 / 60);
      s120.advance(1 / 120);
      s120.advance(1 / 120);
      assert.ok(
        Math.abs(s60.value - s120.value) < 1e-4,
        `step invariance mismatch at frame ${i}: 60Hz=${s60.value}, 120Hz=${s120.value}`,
      );
    }

    // Long advance settles cleanly to exact target
    s60.advance(5);
    assert.equal(s60.isSettled, true);
    assert.equal(s60.value, 100);
    assert.equal(s60.velocity, 0);
  }
});

test("computeLiquidFlex stretches on positive acceleration and adds directional center drift", () => {
  const spec = { minScale: 0.75, maxScale: 1.15, scalePoints: 100, normalization: 2500 };
  const accel = computeLiquidFlex(1200, 300, 96, 62, spec);
  assert.ok(accel.scaleX > 1, `expected stretchX > 1, got ${accel.scaleX}`);
  assert.ok(accel.scaleY < 1, `expected squashY < 1, got ${accel.scaleY}`);
  assert.ok(accel.driftPx < 0, `leading edge drift expected negative for +v stretch, got ${accel.driftPx}`);

  // Extreme acceleration stays smoothly bounded by tanh softClamp
  const extreme = computeLiquidFlex(1e6, 500, 96, 62, spec);
  assert.ok(extreme.scaleX < spec.maxScale + 0.15 && Number.isFinite(extreme.scaleX));
});

test("computeTactilePress swells compact controls more than large panels and shears on drag", () => {
  const btn = computeTactilePress(0, 0, 1, 56, 56);
  const card = computeTactilePress(0, 0, 1, 240, 180);
  assert.ok(btn.scaleX > 1.15 && card.scaleX > 1 && btn.scaleX > card.scaleX);

  const dragged = computeTactilePress(40, 0, 1, 80, 44);
  assert.ok(dragged.scaleX > dragged.scaleY, "horizontal drag stretches X and squashes Y");
  assert.ok(dragged.shiftX > 0 && Math.abs(dragged.shiftY) < 1e-6);

  // Rubber-band & end-symbol bounce sanity
  assert.ok(appleRubberBand(100, 50) > 0 && appleRubberBand(100, 50) < 50);
  assert.equal(sliderEndSymbolScale(0), 1);
  assert.ok(sliderEndSymbolScale(0.1) > 1);
  assert.equal(sliderEndSymbolScale(0.8), 1);
});

test("every shader is complete GLSL ES 3.00", () => {
  const sources = Object.entries(shaders).filter(([name]) => /^(FRAG|VERT)_/.test(name));
  assert.ok(sources.length > 0);
  for (const [name, src] of sources) {
    assert.ok(src.startsWith("#version 300 es\n"), `${name} must start with its version`);
    assert.ok(src.includes("void main()"), `${name} must define main()`);
    assert.doesNotMatch(src, /undefined|\$\{|#include/, `${name} must have all its parts`);
  }
});

test("shaders read textures every WebGL2 device can filter", () => {
  // Half floats aren't filterable on iOS 16, so the menu's outline comes packed in bytes.
  assert.match(shaders.FRAG_GLASS, /texture\(uField, [^;]+\* 2\.0 - 1\.0\)[^;]+uFieldRange/);
});
