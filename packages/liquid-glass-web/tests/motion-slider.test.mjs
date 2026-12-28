import assert from "node:assert/strict";
import test from "node:test";
import { setReducedMotion, slider } from "./helpers/motion-rig.mjs";

const near = (actual, expected, tolerance, what) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${what}: ${actual.toFixed(2)}, want ${expected.toFixed(2)} ± ${tolerance}`);

/** Holds the thumb where it is, long enough to lift it. */
const grab = (s) => {
  s.down(s.see().x);
  s.run(500);
};

test("the thumb moves as far as the finger", () => {
  for (const width of [120, 156, 320]) {
    const s = slider({ width });
    grab(s);
    const from = s.see().x;
    const [start, value] = [s.x, s.props.value];
    assert.equal(value, 50, "picking the thumb up doesn't change the value");
    s.drag(start + 30, 300);
    near(s.see().x - from, 30, 0.5, `${width} px slider, finger +30`);
  }
});

test("a tap brings the thumb under the finger", () => {
  for (const x of [30, 78, 120]) {
    const s = slider();
    s.down(x);
    s.run(600);
    near(s.see().x, x, 0.5, `tap at ${x}`);
  }
});

test("a drag that starts off the thumb catches up and then keeps up", () => {
  const s = slider({ width: 400, value: 10 });
  s.down(200);
  s.run(300);
  s.drag(300, 200);
  near(s.see().x, 300, 1, "thumb under a finger moving at 500 px/s");
});

test("letting go of a moving thumb keeps its speed", () => {
  const s = slider({ width: 400, value: 20 });
  grab(s);
  const held = s.drag(s.x + 80, 160);
  const speed = held.at(-1).x - held.at(-2).x;
  s.up();
  const after = s.frame().x - held.at(-1).x;
  assert.ok(after > speed * 0.6, `moved ${speed.toFixed(2)} px a frame, then ${after.toFixed(2)} on release`);
});

test("a flick coasts on, and the value it lands on is reported at once", () => {
  const s = slider({ width: 400, value: 20 });
  grab(s);
  s.drag(s.x + 60, 80);
  const released = s.props.value;
  s.up();
  const landing = s.props.value;
  assert.ok(landing > released + 5, `released at ${released.toFixed(1)}, lands at ${landing.toFixed(1)}`);
  const seen = s.run(1500);
  assert.equal(s.props.value, landing, "the value doesn't drift while the thumb coasts");
  for (let i = 1; i < seen.length; i++) assert.ok(seen[i].x >= seen[i - 1].x - 0.6, "coasts forward, without turning back");
});

test("a careful release stays exactly where it was let go", () => {
  const s = slider({ width: 400, value: 20 });
  grab(s);
  s.drag(s.x + 60, 800);
  s.run(150);
  const { value } = s.props;
  s.up();
  s.settle();
  assert.equal(s.props.value, value);
});

test("a flick into the end stretches the track, and settles", () => {
  const s = slider({ width: 200, value: 70 });
  grab(s);
  s.drag(s.x + 40, 40);
  s.up();
  assert.equal(s.props.value, 100);
  const widest = Math.max(...s.run(400).map((p) => p.trackWidth));
  assert.ok(widest > 201, `the track reached ${widest.toFixed(1)} px`);
  assert.ok(s.settle() < 2000);
  near(s.see().trackWidth, 200, 0.05, "track at rest");
});

test("the lifted thumb stretches while it moves", () => {
  const s = slider({ width: 400 });
  grab(s);
  const still = s.see();
  const moving = s.drag(s.x + 120, 160).at(-1);
  const ratio = (p) => p.thumbWidth / p.thumbHeight;
  assert.ok(ratio(moving) > ratio(still) * 1.05, `${ratio(still).toFixed(3)} still, ${ratio(moving).toFixed(3)} moving`);
  s.run(600);
  near(ratio(s.see()), ratio(still), 0.005, "held still again");
});

test("a value the parent caps is what the thumb goes back to", () => {
  const s = slider({ accept: (v) => ({ value: Math.min(v, 60) }) });
  grab(s);
  s.drag(130, 300);
  s.up();
  s.run(2000);
  near(s.see().progress, 0.6, 0.002, "thumb");
  assert.equal(s.running, false);
});

test("a second finger can't take the thumb away from the first", () => {
  const s = slider();
  grab(s);
  s.fire("pointerdown", 20, { pointerId: 2 });
  s.run(200);
  s.fire("pointerup", 20, { pointerId: 2 });
  s.x = 78;
  s.drag(100, 200);
  near(s.see().x, 100, 1, "thumb under the first finger");
});

test("Reduce Motion: no coasting and no stretch, but the thumb still follows", () => {
  setReducedMotion(true);
  try {
    const s = slider({ width: 400, value: 20 });
    grab(s);
    const { thumbWidth: still, x } = s.see();
    s.drag(s.x + 60, 80);
    near(s.see().x, x + 60, 0.5, "thumb under the finger");
    near(s.see().thumbWidth, still, 0.01, "thumb width while moving");
    const { value } = s.props;
    s.up();
    s.settle();
    assert.equal(s.props.value, value);
  } finally {
    setReducedMotion(false);
  }
});
