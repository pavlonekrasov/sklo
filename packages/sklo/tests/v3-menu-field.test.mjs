import assert from "node:assert/strict";
import test from "node:test";
import { Squircle } from "../src/core/squircle.ts";
import { GaussianField } from "../src/engine/gaussianField.ts";
import { MenuJelly, MenuMorph } from "../src/engine/layers/menuMotion.ts";
import { Box } from "../src/engine/primitives.ts";

test("GaussianField computes smoothed SDF with unit normals and accurate RGBA8 iOS 16 round-trip", () => {
  const field = new GaussianField(4);
  const panel = Box.ofEdges(100, 120, 320, 360);
  const trigger = Box.ofEdges(100, 60, 148, 108);

  const ok = field.update(panel, 28, trigger, 24, 24);
  assert.equal(ok, true);
  assert.ok(field.width >= 4 && field.height >= 4);
  assert.ok(field.range > 10);

  // Check unit normals and finite distances across the entire float field
  const nPixels = field.width * field.height;
  for (let i = 0; i < nPixels; i++) {
    const d = field.cells[i * 3];
    const nx = field.cells[i * 3 + 1];
    const ny = field.cells[i * 3 + 2];
    assert.ok(Number.isFinite(d) && Number.isFinite(nx) && Number.isFinite(ny));
    const len = Math.hypot(nx, ny);
    assert.ok(len <= 1.001, `normal length must be <= 1, got ${len}`);
  }

  // Verify RGBA8 encoding round-trips within <= 1 LSB of float distance and normal
  const bytes = field.encodeRgba8();
  assert.equal(bytes.length, nPixels * 4);
  const maxDistErr = field.range / 127 + 0.01;
  let observedMaxDistErr = 0;
  let observedMaxNormErr = 0;
  for (let i = 0; i < nPixels; i++) {
    const dRaw = field.cells[i * 3];
    const nxRaw = field.cells[i * 3 + 1];
    const nyRaw = field.cells[i * 3 + 2];

    const dDec = ((bytes[i * 4] / 255) * 2 - 1) * field.range;
    const nxDec = (bytes[i * 4 + 1] / 255) * 2 - 1;
    const nyDec = (bytes[i * 4 + 2] / 255) * 2 - 1;

    observedMaxDistErr = Math.max(observedMaxDistErr, Math.abs(dRaw - dDec));
    observedMaxNormErr = Math.max(
      observedMaxNormErr,
      Math.abs(nxRaw - nxDec),
      Math.abs(nyRaw - nyDec),
    );
  }
  assert.ok(
    observedMaxDistErr <= maxDistErr,
    `RGBA8 distance decode error ${observedMaxDistErr} exceeded ${maxDistErr}`,
  );
  assert.ok(
    observedMaxNormErr <= 0.01,
    `RGBA8 normal decode error ${observedMaxNormErr} exceeded 0.01`,
  );
});

test("the smoothed outline of a menu and its button takes in the whole button, and nothing beyond its far side", () => {
  const button = Box.ofEdges(200, 400, 534, 488);
  const pill = new Squircle().place(button, 44);
  // As it lifts off, half out of the button, and nearly back in it.
  for (const [left, top, right, bottom] of [[90, 100, 640, 380], [150, 250, 584, 470], [200, 376, 534, 450]]) {
    const field = new GaussianField(4);
    const panel = Box.ofEdges(left, top, right, bottom);
    assert.equal(field.update(panel, 37, button, 44, 40, 8, [0, -1]), true);
    let inside = 0;
    let below = 0;
    for (let i = 0; i < field.width * field.height; i++) {
      const x = field.originX + (i % field.width) * field.step;
      const y = field.originY + Math.floor(i / field.width) * field.step;
      const past = field.cells[i * 3] - pill.sampleAt(x, y).distance;
      inside = Math.max(inside, past);
      // Beneath the button's middle there is nothing of a menu that lies above it.
      if (y > button.bottom - field.step && x > button.left + 44 && x < button.right - 44) below = Math.max(below, -past);
    }
    // Where it ran inside the button, the neck met the button's own edge in a corner.
    assert.ok(inside < 0.1, `panel at ${top}: ${inside.toFixed(1)} px inside the button`);
    assert.ok(below < 0.5, `panel at ${top}: ${below.toFixed(1)} px out of its far side`);
  }
});

const PANEL = Box.ofEdges(80, 140, 300, 380);

/** Seconds at 60 fps until the morph has arrived, or Infinity after two. */
const arrive = (morph) => {
  for (let i = 1; i <= 120; i++) if (morph.advance(1 / 60)) return i / 60;
  return Infinity;
};

test("a menu pours out of its trigger as one piece of glass, and back into it", () => {
  const trigger = Box.ofEdges(80, 80, 128, 128);
  const morph = new MenuMorph();
  morph.start(trigger, PANEL, 28, 2);
  assert.ok(morph.pose.panel.width <= trigger.width, "closed, the panel fits in its trigger");

  morph.turn(true);
  morph.advance(0.08);
  assert.ok(morph.pose.neck > 1, "a neck joins the two");
  assert.ok(morph.pose.clarity > 0.1, "the frost clears while the glass moves");
  assert.ok(morph.pose.panel.width > trigger.width, "the panel grows");
  assert.ok(arrive(morph) < 2);
  const { panel, rowsAlpha, neck, blur, zoom } = morph.pose;
  assert.deepEqual([panel.left, panel.top, panel.right, panel.bottom], [80, 140, 300, 380]);
  assert.deepEqual({ rowsAlpha, neck, blur, zoom }, { rowsAlpha: 1, neck: 0, blur: 0, zoom: 1 });

  morph.turn(false);
  morph.advance(0.06);
  assert.ok(morph.pose.neck > 1, "a neck again");
  assert.ok(arrive(morph) < 2);
  assert.ok(morph.pose.progress === 0 && morph.pose.triggerAlpha === 1);
});

test("the way a menu goes doesn't depend on the frame rate", () => {
  const [fast, slow] = [0, 1].map(() => {
    const morph = new MenuMorph();
    morph.start(Box.ofEdges(80, 80, 128, 128), PANEL, 28, 2);
    morph.turn(true);
    return morph;
  });
  for (let i = 1; i <= 24; i++) {
    fast.advance(1 / 120);
    if (i % 4 === 0) slow.advance(4 / 120);
    if (i % 4 !== 0) continue;
    const off = Math.max(
      ...["left", "top", "right", "bottom"].map((side) => Math.abs(fast.pose.panel[side] - slow.pose.panel[side])),
    );
    assert.ok(off < 0.05, `${off.toFixed(3)} px apart after ${i} frames at 120 fps`);
  }
});

test("with reduced motion a menu fades in where it is", () => {
  const morph = new MenuMorph();
  morph.start(Box.ofEdges(40, 40, 84, 84), PANEL, 24, 2);
  morph.turn(true, true);
  morph.advance(0.05);
  const { panel, neck, lens, blur, progress } = morph.pose;
  assert.deepEqual([panel.left, panel.top, panel.width, panel.height], [80, 140, 220, 240]);
  assert.deepEqual({ neck, lens, blur }, { neck: 0, lens: 0, blur: 0 });
  assert.ok(progress > 0 && progress < 1);
});

test("with reduced motion a menu fades out where it is, and leaves its button alone", () => {
  const morph = new MenuMorph();
  morph.start(Box.ofEdges(40, 40, 84, 84), PANEL, 24, 2);
  morph.turn(true, true);
  for (let i = 0; i < 60; i++) morph.advance(1 / 60);
  assert.equal(morph.fades, true, "none of its glass is the button's");
  morph.turn(false, true);
  for (let done = false, i = 0; !done; i++) {
    assert.ok(i < 60, "never closed");
    done = morph.advance(1 / 60);
    const { panel } = morph.pose;
    assert.deepEqual([panel.left, panel.top, panel.width, panel.height], [80, 140, 220, 240], `frame ${i + 1}`);
  }
  morph.turn(true, false);
  assert.equal(morph.fades, false, "poured again once motion is allowed");
});

test("an open menu gives under a finger that pulls it, and springs back", () => {
  const jelly = new MenuJelly();
  jelly.down(100, 100);
  jelly.move(100, 180);
  jelly.advance(0.12);
  const pulled = jelly.deform(PANEL, 1, 1, 2, 1);
  assert.ok(pulled.height > PANEL.height && pulled.width < PANEL.width, "longer along the pull, thinner across");
  assert.ok(pulled.y > PANEL.y, "and it goes along");
  jelly.release();
  for (let i = 0; i < 180; i++) jelly.advance(1 / 60);
  assert.equal(jelly.isSettled, true);
  assert.deepEqual({ ...jelly.deform(PANEL, 1, 1, 2, 1) }, { ...PANEL });
});
