// Reading the page behind the text on glass must never hold up a frame: the GPU is busiest just
// after another page has loaded, which is while the menu that led there is closing.

import assert from "node:assert/strict";
import test from "node:test";
import { createLegibilityTracker, GpuLegibilityMeter, meteredPoints } from "../src/engine/legibilityMeter.ts";
import { CanvasWatch } from "../src/engine/page/canvasWatch.ts";
import { Readback } from "../src/engine/primitives.ts";

const RECT = { left: 100, top: 100, width: 200, height: 60 };
const LOOK = { baseTintAlpha: 0.24 };
const FRAME = 1000 / 60;

/** WebGL2 as far as the meter goes, with a page of one grey and a GPU that is done when `finish` is called. */
function fakeGpu(grey) {
  const names = { SYNC_STATUS: "status", SIGNALED: "signaled" };
  const gpu = { grey, waits: 0, open: 0, asked: 0, picked: 0, finish: () => syncs.forEach((sync) => (sync.done = true)) };
  const syncs = new Set();
  let bound = null;
  const special = {
    readPixels(_x, _y, width, height, _format, _type, to) {
      if (typeof to === "number") {
        gpu.asked += 1;
        bound.data = Uint8Array.from({ length: 4 * width * height }, (_, i) => (i % 4 === 3 ? 255 : gpu.grey));
      }
      else {
        gpu.waits += 1;
        to.forEach((_, i) => (to[i] = i % 4 === 3 ? 255 : gpu.grey));
      }
    },
    createBuffer: () => ((gpu.open += 1), {}),
    deleteBuffer: () => (gpu.open -= 1),
    bindBuffer: (_target, buffer) => (bound = buffer),
    getBufferSubData: (_target, _offset, to) => ((gpu.picked += 1), to.set(bound.data)),
    fenceSync() {
      const sync = { done: false };
      syncs.add(sync);
      return sync;
    },
    deleteSync: (sync) => syncs.delete(sync),
    getSyncParameter: (sync) => (sync.done ? names.SIGNALED : "unsignaled"),
    getProgramParameter: () => true,
    getExtension: () => ({}),
    isContextLost: () => false,
    checkFramebufferStatus: () => "complete",
    FRAMEBUFFER_COMPLETE: "complete",
    ...names,
  };
  const gl = new Proxy(special, { get: (target, name) => target[name] ?? (/^[A-Z]/.test(String(name)) ? name : () => ({})) });
  return Object.assign(gpu, { gl, syncs });
}

const pageOf = (scene, theme = 0, version = scene) => ({
  texture: {}, width: 1000, height: 800, maxLod: 8, version, scene, theme,
  box: { x: 0, y: 0, w: 1000, h: 800 }, isBlind: () => false,
});

test("in a tall pane that asks for contrast, no bright stripe fits between the points", () => {
  const sidebar = { width: 270, height: 700 };
  const gap = (points) => {
    const rows = [...new Set(points.map(([, y]) => y))].sort((a, b) => a - b);
    return Math.max(...rows.slice(1).map((y, i) => y - rows[i])) * sidebar.height;
  };
  assert.equal(meteredPoints(sidebar, true).length, 16);
  assert.ok(gap(meteredPoints(sidebar, true)) < 90);
  // Everything else is looked at where it always was.
  const square = meteredPoints({ width: 200, height: 200 }, true);
  assert.deepEqual(meteredPoints(sidebar, false), square);
  assert.deepEqual(square[0], [0.15, 0.15]);
  assert.ok(Math.abs(square[15][0] - 0.85) < 1e-9 && Math.abs(square[15][1] - 0.85) < 1e-9);
});

function setUp(grey) {
  const gpu = fakeGpu(grey);
  const meter = new GpuLegibilityMeter(gpu.gl, {});
  const tracker = createLegibilityTracker();
  /** One frame with one piece of glass on it. */
  const look = (page, now, options = LOOK) => {
    const result = meter.sample(tracker, page, RECT, now, options);
    meter.send();
    return result;
  };
  return { gpu, meter, tracker, look };
}

test("the first look at the page behind some glass holds up no frame", () => {
  const { gpu, look } = setUp(10);
  for (let i = 0; i < 5; i++) assert.equal(look(pageOf(1), i * FRAME), null);
  assert.deepEqual([gpu.waits, gpu.asked], [0, 1], "it waited for the GPU, or asked again");
  gpu.finish();
  assert.equal(look(pageOf(1), 6 * FRAME).polarity, "light");
  assert.equal(gpu.waits, 0);
});

test("while glass moves, answers stay on the GPU, unless they are about a page the glass has not seen", (t) => {
  t.after(() => (Readback.held = false));
  const { gpu, look } = setUp(10);
  Readback.held = true;
  look(pageOf(1, 0, 1), 0);
  gpu.finish();
  assert.equal(look(pageOf(1, 0, 1), FRAME).polarity, "light", "the first look can't wait");
  look(pageOf(1, 0, 2), 200);
  gpu.finish();
  for (let now = 220; now < 600; now += FRAME) assert.equal(look(pageOf(1, 0, 2), now).polarity, "light");
  assert.deepEqual([gpu.asked, gpu.picked], [2, 1], "it fetched the second answer in the middle of a movement");
  gpu.grey = 245;
  look(pageOf(2, 0, 3), 620);
  assert.deepEqual([gpu.asked, gpu.picked, gpu.open], [3, 1, 1], "what was behind it before is asked about no more");
  gpu.finish();
  assert.equal(look(pageOf(2, 0, 3), 640).polarity, "dark", "another page can't wait either");
  look(pageOf(2, 0, 4), 900);
  gpu.finish();
  look(pageOf(2, 0, 4), 920);
  assert.equal(gpu.picked, 2);
  Readback.held = false;
  look(pageOf(2, 0, 4), 940);
  assert.deepEqual([gpu.picked, gpu.open], [3, 0], "it is fetched once the glass stands still");
});

test("answers that have piled up while glass moved are fetched one a frame", (t) => {
  t.after(() => (Readback.held = false));
  const { gpu, meter } = setUp(10);
  const trackers = Array.from({ length: 3 }, createLegibilityTracker);
  const frame = (version, now, asking = trackers) => {
    for (const tracker of asking) meter.sample(tracker, pageOf(1, 0, version), RECT, now, LOOK);
    meter.send();
    gpu.finish();
  };
  frame(1, 0);
  frame(1, FRAME);
  Readback.held = true;
  trackers.forEach((tracker, i) => frame(2, 200 + i * FRAME, [tracker]));
  assert.deepEqual([gpu.asked, gpu.picked], [4, 1]);
  Readback.held = false;
  for (const picked of [2, 3, 4]) {
    frame(2, 250 + picked);
    assert.equal(gpu.picked, picked);
  }
});

test("while glass moves, a canvas counts as moving and its picture stays on the GPU", (t) => {
  t.after(() => (Readback.held = false));
  const { gl, ...gpu } = fakeGpu(10);
  const taken = [];
  const watch = new CanvasWatch(() => {
    const picture = new Readback(gl, 2, 2);
    return { take: () => { const pixels = picture.take(); if (pixels) taken.push(pixels); return pixels; }, dispose() {} };
  });
  const canvas = {};
  Readback.held = true;
  for (let i = 0; i < 100; i++) {
    assert.equal(watch.moves(canvas, 1), true);
    gpu.finish();
  }
  assert.equal(taken.length, 0);
  Readback.held = false;
  let frames = 0;
  while (watch.moves(canvas, 1) && frames < 100) {
    gpu.finish();
    frames += 1;
  }
  assert.ok(taken.length >= 4 && frames < 100, "one that has stopped is found out afterwards");
});

test("all the glass on a page is one question and one answer a frame", () => {
  const { gpu, meter } = setUp(245);
  const trackers = Array.from({ length: 9 }, createLegibilityTracker);
  const frame = (now) => {
    const results = trackers.map((t, i) => meter.sample(t, pageOf(1), { ...RECT, top: 60 * i }, now, LOOK));
    meter.send();
    return results;
  };
  frame(0);
  gpu.finish();
  assert.ok(frame(FRAME).every((result) => result?.polarity === "dark"));
  assert.deepEqual([gpu.asked, gpu.picked, gpu.open], [1, 1, 0]);
});

test("glass that stands still over a page that does too asks nothing more", () => {
  const { gpu, look } = setUp(10);
  for (let now = 0; now < 1000; now += FRAME) {
    look(pageOf(1), now);
    gpu.finish();
  }
  assert.equal(gpu.asked, 1);
});

test("another page behind the glass turns its text once the GPU has the answer", () => {
  const { gpu, tracker, look } = setUp(10);
  look(pageOf(1), 0);
  gpu.finish();
  look(pageOf(1), FRAME);
  gpu.grey = 245;
  assert.equal(look(pageOf(2), 500).polarity, "light", "until then it keeps the old one");
  assert.equal(tracker.waiting, true, "and the engine keeps running for it");
  gpu.finish();
  assert.equal(look(pageOf(2), 520).polarity, "dark");
  assert.equal(tracker.cut, true, "which it takes without a fade");
  assert.equal(tracker.waiting, false);
  assert.equal(gpu.waits, 0);
});

test("scrolling asks every 120 ms, turns the text after a while, and keeps the engine running for none of it", () => {
  const { gpu, tracker, look } = setUp(10);
  let polarity;
  for (let now = 0, frame = 0; now < 1000; now += FRAME, frame++) {
    if (now > 300) gpu.grey = 245;
    polarity = look(pageOf(1, 0, frame), now)?.polarity;
    if (now > 100) assert.equal(tracker.waiting, false);
    gpu.finish();
  }
  assert.ok(gpu.asked >= 6 && gpu.asked <= 9, `asked ${gpu.asked} times`);
  assert.equal(gpu.waits, 0);
  assert.equal(polarity, "dark");
});

test("text that has yet to make up its mind when the scrolling stops still turns", () => {
  const { gpu, look } = setUp(10);
  look(pageOf(1, 0, 1), 0);
  gpu.finish();
  look(pageOf(1, 0, 1), FRAME);
  gpu.grey = 245;
  let polarity;
  for (let now = 200; now < 800; now += FRAME) {
    polarity = look(pageOf(1, 0, 2), now).polarity;
    gpu.finish();
  }
  assert.equal(polarity, "dark");
});

test("another theme is answered in the same frame", () => {
  const { gpu, tracker, look } = setUp(10);
  look(pageOf(1), 0);
  gpu.finish();
  look(pageOf(1), FRAME);
  gpu.grey = 245;
  assert.equal(look(pageOf(2, 1), 40).polarity, "dark");
  assert.equal(tracker.cut, true);
});

test("a menu that opens knows its text colour on its first frame", () => {
  const { look } = setUp(245);
  assert.equal(look(pageOf(1), 0, { ...LOOK, atOnce: true }).polarity, "dark");
});

test("a question asked of a lost context is forgotten, not waited for", () => {
  const { gpu, tracker, look } = setUp(10);
  look(pageOf(1), 0);
  const next = new GpuLegibilityMeter(gpu.gl, {});
  next.sample(tracker, pageOf(1), RECT, 500, LOOK);
  next.send();
  gpu.finish();
  assert.equal(next.sample(tracker, pageOf(1), RECT, 520, LOOK).polarity, "light");
});

test("glass that leaves before the answer leaves nothing behind", () => {
  const { gpu, tracker, look } = setUp(10);
  look(pageOf(1), 0);
  tracker.question.forget();
  assert.deepEqual([gpu.open, gpu.syncs.size, tracker.question, tracker.waiting], [0, 0, null, false]);
});

test("glass on its way to another page of light gets the answer while it moves, and never waits for the GPU", (t) => {
  t.after(() => (Readback.held = false));
  const { gpu, look } = setUp(10);
  look(pageOf(1), 0);
  gpu.finish();
  assert.equal(look(pageOf(1), 200).polarity, "light");
  Readback.held = true;
  gpu.grey = 250;
  const ahead = { ...LOOK, isAhead: true };
  assert.equal(look(pageOf(1, 0, 2), 400, ahead).polarity, "light");
  assert.equal(look(pageOf(1, 0, 2), 400 + FRAME, ahead).polarity, "light", "the GPU isn't done");
  gpu.finish();
  assert.equal(look(pageOf(1, 0, 2), 400 + 2 * FRAME, ahead).polarity, "dark");
  assert.equal(gpu.waits, 0);
});
