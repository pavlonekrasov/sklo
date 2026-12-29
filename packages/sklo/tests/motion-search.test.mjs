import assert from "node:assert/strict";
import test from "node:test";

const { SearchMotion } = await import("../src/core/search.ts");

const HEIGHT = 44;
const run = (motion, ms, step = 1000 / 120) => {
  const seen = [];
  for (let t = 0; t < ms; t += step) {
    motion.advance(step / 1000);
    seen.push(motion.pose(HEIGHT));
  }
  return seen;
};
const settle = (motion) => {
  let ms = 0;
  while (!motion.isSettled && ms < 5000) {
    motion.advance(1 / 120);
    ms += 1000 / 120;
  }
  return ms;
};

test("at rest the drop is inside the end of the field, and an active field has let go of it", () => {
  const m = new SearchMotion();
  assert.deepEqual(m.pose(HEIGHT), { grow: 0, room: 0, neck: 0, cross: 0 });
  m.turn(true);
  settle(m);
  const { grow, room, neck, cross } = m.pose(HEIGHT);
  assert.deepEqual([grow, neck, cross], [1, 0, 1]);
  assert.ok(room > HEIGHT, `${room} px for a drop of ${HEIGHT}`);
});

test("it knows where it will be before it leaves", () => {
  const m = new SearchMotion();
  m.turn(true);
  const end = m.end(HEIGHT);
  assert.equal(m.pose(HEIGHT).grow, 0);
  settle(m);
  assert.deepEqual(m.pose(HEIGHT), end);
});

test("the drop hangs on to the field by a neck on its way, in both directions", () => {
  const m = new SearchMotion();
  for (const active of [true, false]) {
    m.turn(active);
    const seen = run(m, 250);
    assert.ok(seen.some(({ neck, room }) => neck > 8 && room > HEIGHT / 2), "joined while it comes away");
    settle(m);
    assert.equal(m.pose(HEIGHT).neck, 0);
  }
});

test("focus that comes and goes never makes it jump, and it ends as it was last told", () => {
  for (const at of [8, 50, 110, 190, 300]) {
    const m = new SearchMotion();
    let last = m.pose(HEIGHT);
    for (let i = 0; i < 7; i++) {
      m.turn(i % 2 === 0);
      for (const now of run(m, at)) {
        assert.ok(Math.abs(now.room - last.room) < 9, `room ${last.room} -> ${now.room}`);
        assert.ok(Math.abs(now.grow - last.grow) < 0.16, `grow ${last.grow} -> ${now.grow}`);
        assert.ok(Math.abs(now.neck - last.neck) < 9, `neck ${last.neck} -> ${now.neck}`);
        last = now;
      }
    }
    assert.ok(settle(m) < 1200);
    assert.equal(m.pose(HEIGHT).grow, 1);
  }
});

test("with Reduce Motion the field is there at once", () => {
  const m = new SearchMotion();
  m.turn(true, true);
  m.advance(1 / 120);
  assert.equal(m.pose(HEIGHT).grow, 1);
  assert.ok(m.isSettled);
});
