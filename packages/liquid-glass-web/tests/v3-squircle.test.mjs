import assert from "node:assert/strict";
import test from "node:test";
import { meet, Squircle } from "../src/core/squircle.ts";

/** One point of a rounded box around the origin. */
const squircleField = (x, y, halfW, halfH, radius) => {
  const { distance, nx, ny } = new Squircle()
    .place({ x: 0, y: 0, width: 2 * halfW, height: 2 * halfH }, radius)
    .sampleAt(x, y);
  return { distance, nx, ny };
};

function roundedRectDist(px, py, hw, hh, r) {
  const qx = Math.abs(px) - (hw - r);
  const qy = Math.abs(py) - (hh - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

test("Apple G2 squircle matches capsule SDF on full pills and softens 45 deg corners on cards", () => {
  const pillHalfW = 120;
  const pillHalfH = 28;
  const pillR = 28;
  for (const [px, py] of [
    [0, -pillHalfH],
    [pillHalfW, 0],
    [pillHalfW - pillR + pillR * Math.SQRT1_2, pillR * Math.SQRT1_2],
    [0, 0],
  ]) {
    const sq = squircleField(px, py, pillHalfW, pillHalfH, pillR);
    const circ = roundedRectDist(px, py, pillHalfW, pillHalfH, pillR);
    assert.ok(
      Math.abs(sq.distance - circ) < 0.05,
      `capsule point (${px},${py}): squircle ${sq.distance} vs circle ${circ}`,
    );
  }

  const cardSqTop = squircleField(0, -80, 110, 80, 28);
  assert.ok(Math.abs(cardSqTop.distance) < 1e-4, `top edge distance should be 0, got ${cardSqTop.distance}`);
  assert.ok(Math.abs(cardSqTop.nx) < 1e-4 && Math.abs(cardSqTop.ny + 1) < 1e-4);

  const cornerX = 110 - 28 + 28 * Math.SQRT1_2;
  const cornerY = 80 - 28 + 28 * Math.SQRT1_2;
  const cardCorner = squircleField(cornerX, cornerY, 110, 80, 28);
  assert.ok(
    Math.abs(cardCorner.distance) < 3.0 && cardCorner.distance > -0.5,
    `G2 corner distance should stay smoothly near boundary, got ${cardCorner.distance}`,
  );
});

test("shapes run together where they face each other, and not where their sides line up", () => {
  const up = { distance: 0, nx: 0, ny: -1 };
  assert.equal(meet(up, up, 28)[1], 0, "sides that line up stay straight");

  // Half way between a bar and a round button, 12 px apart.
  const bar = squircleField(86, 0, 80, 30, 30);
  const button = squircleField(-36, 0, 30, 30, 30);
  const [share, bulge] = meet(bar, button, 28);
  assert.ok(Math.abs(share - 0.5) < 1e-4);
  assert.ok((bar.distance + button.distance) / 2 - bulge < 0, "there is glass between them");
});

test("corners keep their shape", () => {
  // Half width, half height, radius; point; distance and normal there.
  for (const [halfW, halfH, radius, x, y, distance, nx, ny] of [
    [100, 60, 24, 92, 52, -1.372, 0.707, 0.707],
    [100, 60, 24, -85, -48, -8.406, -0.66, -0.751],
    [100, 60, 24, 99, 40, -0.272, 0.906, 0.424],
    [100, 60, 24, 70, 59, -0.893, 0.184, 0.983],
    [100, 60, 24, 120, 80, 38.226, 0.707, 0.707],
    [63, 31, 31, 60, 8, -1.863, 0.962, 0.275],
    [63, 31, 31, 50, 25, -0.19, 0.584, 0.812],
  ]) {
    const seen = squircleField(x, y, halfW, halfH, radius);
    const want = { distance, nx, ny };
    for (const key in want) {
      assert.ok(Math.abs(seen[key] - want[key]) < 1e-3, `${key} at ${x},${y}: ${seen[key]}, want ${want[key]}`);
    }
  }
});

test("a box that is sampled many times gives the same as one that is made for each point", () => {
  const shape = new Squircle().place({ x: 300, y: 200, width: 200, height: 120 }, 24);
  for (const [x, y] of [[0, 0], [100, 0], [0, -60], [92, 52], [-85, -48], [120, 80]]) {
    const { distance, nx, ny } = shape.sampleAt(300 + x, 200 + y);
    assert.deepEqual({ distance, nx, ny }, squircleField(x, y, 100, 60, 24));
    assert.ok(Math.abs(Math.hypot(nx, ny) - 1) < 1e-6, "unit normal");
  }
});
