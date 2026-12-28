import assert from "node:assert/strict";
import test from "node:test";
import { setReducedMotion, slider, tabBar, toggle } from "./helpers/motion-rig.mjs";

test("a short flick flips the switch, either way", () => {
  for (const checked of [false, true]) {
    const s = toggle({ checked });
    s.down(checked ? 42 : 20);
    s.run(60);
    s.drag(s.x + (checked ? -8 : 8), 25);
    s.up();
    s.settle();
    assert.deepEqual(s.calls, [!checked]);
    assert.equal(s.see().at, checked ? 0 : 1);
  }
});

test("a slow drag that stops short springs back", () => {
  const s = toggle();
  s.down(20);
  s.drag(28, 300);
  s.run(150);
  s.up();
  s.settle();
  assert.deepEqual(s.calls, []);
  assert.equal(s.see().at, 0);
});

test("a switch the parent refuses goes back", () => {
  const s = toggle({ accept: () => null });
  s.down(20);
  s.up();
  s.run(4000);
  assert.equal(s.see().at, 0);
  assert.equal(s.running, false);
});

test("five quick taps end where the last one put it", () => {
  const s = toggle();
  for (let i = 0; i < 5; i++) {
    s.down(30);
    s.run(40);
    s.up();
    s.run(60);
  }
  s.settle();
  assert.equal(s.calls.length, 5);
  assert.equal(s.props.checked, true);
  assert.equal(s.see().at, 1);
});

test("Reduce Motion switched on during a press lets every control rest", () => {
  for (const create of [slider, toggle, tabBar]) {
    const c = create();
    c.down(20);
    c.run(100);
    c.drag(50, 60);
    setReducedMotion(true);
    try {
      c.up();
      assert.ok(c.settle() < 1500, `${create.name} keeps redrawing`);
      assert.equal(c.see().lift ?? 0, 0);
    } finally {
      setReducedMotion(false);
    }
  }
});

test("slow frames don't slow the motion down", () => {
  const after200ms = (create, change, read, step) => {
    const c = create();
    c.set(change);
    c.frame(step);
    return read(c.run(200, step).at(-1));
  };
  for (const [name, create, change, read, range] of [
    ["tab bar", tabBar, { selected: 3 }, (s) => s.center, 258],
    ["switch", toggle, { checked: true }, (s) => s.at, 1],
    ["slider", slider, { value: 100 }, (s) => s.progress, 0.5],
  ]) {
    const smooth = after200ms(create, change, read, 1000 / 120);
    for (const fps of [60, 20, 10]) {
      const slow = after200ms(create, change, read, 1000 / fps);
      const behind = Math.abs(slow - smooth) / range;
      assert.ok(behind < 0.05, `${name} at ${fps} fps is ${(behind * 100).toFixed(0)}% of the way behind`);
    }
  }
});
