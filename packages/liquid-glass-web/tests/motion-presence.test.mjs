import assert from "node:assert/strict";
import test from "node:test";

const { Presence } = await import("../src/core/presence.ts");

const run = (presence, ms, step = 1000 / 120) => {
  const seen = [];
  for (let t = 0; t < ms; t += step) {
    presence.advance(step / 1000);
    seen.push({ opacity: presence.opacity, scale: presence.scale });
  }
  return seen;
};
const settle = (presence) => {
  let ms = 0;
  while (!presence.isSettled && ms < 5000) {
    presence.advance(1 / 120);
    ms += 1000 / 120;
  }
  return ms;
};

test("a panel comes up in its place a little small, and rests at its size", () => {
  const p = new Presence();
  assert.deepEqual([p.opacity, p.isGone], [0, true]);
  p.turn(true);
  const seen = run(p, 60);
  assert.ok(seen[0].scale < 0.95 && seen[0].opacity > 0, JSON.stringify(seen[0]));
  assert.ok(settle(p) < 1000);
  assert.deepEqual([p.opacity, p.scale, p.isGone], [1, 1, false]);
});

test("it can turn around at any moment without a jump, and ends as it was last told", () => {
  for (const at of [8, 40, 90, 160, 260]) {
    const p = new Presence();
    p.turn(true);
    let last = { opacity: 0, scale: null };
    for (let i = 0; i < 6; i++) {
      for (const now of run(p, at)) {
        assert.ok(Math.abs(now.opacity - last.opacity) < 0.2, `opacity ${last.opacity} -> ${now.opacity}`);
        // A panel that can't be seen may begin again at its small size.
        if (last.scale !== null && last.opacity > 0.1) assert.ok(Math.abs(now.scale - last.scale) < 0.02, `scale ${last.scale} -> ${now.scale}`);
        last = now;
      }
      p.turn(i % 2 === 1);
    }
    settle(p);
    assert.equal(p.opacity, 1, "the last word was to open");
  }
});

test("closing is quicker than opening, and over within a quarter of a second to the eye", () => {
  const p = new Presence();
  p.turn(true);
  settle(p);
  p.turn(false);
  run(p, 220);
  assert.ok(p.opacity < 0.05, `opacity ${p.opacity} after 220 ms`);
  settle(p);
  assert.ok(p.isGone);
});

test("with Reduce Motion it only fades", () => {
  const p = new Presence();
  p.turn(true, true);
  for (const { scale } of run(p, 300)) assert.equal(scale, 1);
  p.turn(false, true);
  for (const { scale } of run(p, 300)) assert.equal(scale, 1);
  assert.ok(p.isGone);
});
