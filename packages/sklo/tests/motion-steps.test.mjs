import assert from "node:assert/strict";
import test from "node:test";

/** A browser's frames, run by hand. */
let waiting = new Map();
let id = 0;
globalThis.requestAnimationFrame = (callback) => (waiting.set(++id, callback), id);
globalThis.cancelAnimationFrame = (which) => void waiting.delete(which);
const frame = (now) => {
  const due = waiting;
  waiting = new Map();
  for (const callback of due.values()) callback(now);
};

const { Steps } = await import("../src/engine/steps.ts");

test("steps run on every frame until they say they are done, and then ask for none", () => {
  const seen = [];
  const steps = new Steps((seconds) => (seen.push(seconds), seen.length < 3));
  steps.start();
  steps.start();
  for (const now of [1000, 1010, 1020, 1030]) frame(now);
  assert.equal(seen.length, 3, "three frames, although it was started twice");
  assert.ok(Math.abs(seen[1] - 0.01) < 1e-9, "told how long the frame took");
  assert.equal(waiting.size, 0, "no frame is asked for at rest");
});

test("glass that asks for this frame's steps gets them before it draws, and they run once", () => {
  let ran = 0;
  const steps = new Steps(() => ++ran < 5);
  steps.start();
  Steps.run(2000); // the engine, on the same frame
  assert.equal(ran, 1);
  frame(2000);
  assert.equal(ran, 1, "the page's own turn comes later in that frame, and has nothing left to do");
  frame(2016);
  assert.equal(ran, 2);
  steps.stop();
  frame(2032);
  assert.equal(ran, 2, "stopped");
  assert.equal(waiting.size, 0);
});

test("steps that throw don't hold up the others, nor the glass", (t) => {
  let ran = 0;
  const heard = [];
  t.mock.method(globalThis, "queueMicrotask", (task) => heard.push(task));
  const bad = new Steps(() => {
    throw new Error("no");
  });
  const good = new Steps(() => ++ran < 2);
  bad.start();
  good.start();
  frame(3000);
  frame(3016);
  assert.equal(heard.length, 1, "it is given up after the first time");
  assert.throws(heard[0], /no/, "and the page hears of it");
  assert.equal(ran, 2);
  assert.equal(waiting.size, 0);
});
