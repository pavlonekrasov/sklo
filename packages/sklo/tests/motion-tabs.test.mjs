import assert from "node:assert/strict";
import test from "node:test";
import { setReducedMotion, tabBar } from "./helpers/motion-rig.mjs";

const near = (actual, expected, tolerance, what) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${what}: ${actual.toFixed(2)}, want ${expected.toFixed(2)} ± ${tolerance}`);

/** Centre of tab `i` of `count` on a bar `width` px wide. */
const tabAt = (i, { width = 352, count = 4 } = {}) => 4 + ((width - 8) / count) * (i + 0.5);

test("the droplet stays under the finger", () => {
  const t = tabBar();
  t.down(tabAt(0));
  t.run(300);
  t.drag(tabAt(2), 400);
  t.run(300);
  near(t.see().center, tabAt(2), 0.5, "held still over the third tab");
});

test("a drag selects the tab under the finger, however fast it was", () => {
  const t = tabBar();
  t.down(tabAt(0));
  t.run(100);
  t.drag(tabAt(2) - 10, 120);
  t.up();
  t.settle();
  assert.deepEqual(t.calls, [2]);
  near(t.see().center, tabAt(2), 0.1, "pill");
});

test("a flick that never leaves its tab goes to the next one", () => {
  for (const [from, by, want] of [[1, 30, 2], [1, -30, 0], [3, 30, 3], [0, -30, 0]]) {
    const t = tabBar({ selected: from });
    t.down(tabAt(from));
    t.run(60);
    t.drag(t.x + by, 40);
    t.up();
    t.settle();
    assert.equal(t.props.selected, want, `flick of ${by} px on tab ${from}`);
  }
});

test("a slow nudge that never leaves its tab stays there", () => {
  const t = tabBar({ selected: 1 });
  t.down(tabAt(1));
  t.drag(t.x + 30, 400);
  t.up();
  t.settle();
  assert.deepEqual(t.calls, []);
});

test("letting go keeps the droplet's speed", () => {
  const t = tabBar();
  t.down(tabAt(0));
  t.run(200);
  const held = t.drag(tabAt(2), 250);
  const speed = held.at(-1).center - held.at(-2).center;
  t.up();
  const after = t.frame().center - held.at(-1).center;
  assert.ok(after > speed * 0.6 && after < speed * 1.6, `${speed.toFixed(2)} px a frame, then ${after.toFixed(2)}`);
});

test("a resize carries a moving droplet along with its tabs", () => {
  const t = tabBar();
  t.set({ selected: 3 });
  t.run(100);
  const before = t.see().center;
  t.resize(360);
  const after = t.frame().center;
  assert.ok(Math.abs(after - before) < 25, `jumped ${before.toFixed(1)} -> ${after.toFixed(1)}`);
  t.settle();
  near(t.see().center, tabAt(3, { width: 360 }), 0.1, "arrives");
});

test("a resize during a drag keeps the droplet under the finger", () => {
  const t = tabBar();
  t.down(tabAt(0));
  t.run(100);
  t.drag(tabAt(2), 200);
  t.run(200);
  t.resize(420);
  t.run(300);
  near(t.see().center, t.x, 1.5, "droplet");
  t.up();
  t.settle();
  assert.equal(t.props.selected, 2);
});

test("tabs added or removed move the pill to its tab", () => {
  const t = tabBar({ count: 3 });
  for (const count of [4, 5, 2]) {
    t.set({ count });
    t.run(1200);
    near(t.see().center, tabAt(0, { count }), 0.1, `centre with ${count} tabs`);
    near(t.see().width, 344 / count, 0.1, `width with ${count} tabs`);
  }
});

test("a tab the parent refuses gives the pill back", () => {
  const t = tabBar({ accept: () => null });
  t.down(tabAt(3));
  t.up();
  t.run(4000);
  near(t.see().center, tabAt(0), 0.1, "pill");
  assert.equal(t.running, false, "and the bar goes idle");
});

test("a parent that answers late doesn't make the pill turn back", () => {
  const t = tabBar({ accept: () => null });
  t.down(tabAt(3));
  t.up();
  t.run(700);
  const waiting = t.see().center;
  t.set({ selected: 3 });
  const seen = t.run(1500);
  near(waiting, tabAt(3), 0.5, "while waiting");
  assert.ok(seen.every((s) => Math.abs(s.center - tabAt(3)) < 0.5));
});

test("a second finger can't take the droplet away from the first", () => {
  const t = tabBar();
  t.down(tabAt(0));
  t.run(100);
  t.fire("pointerdown", tabAt(3), { pointerId: 2 });
  t.fire("pointerup", tabAt(3), { pointerId: 2 });
  t.x = tabAt(0);
  t.drag(tabAt(1), 200);
  t.up();
  t.settle();
  assert.deepEqual(t.calls, [1]);
});

test("Reduce Motion switched on during a drag lets the droplet rest", () => {
  const t = tabBar();
  t.down(tabAt(0));
  t.run(100);
  t.drag(tabAt(2), 150);
  setReducedMotion(true);
  try {
    t.run(50);
    t.up();
    assert.ok(t.settle() < 1000, "still redrawing");
    near(t.see().stretch, 1, 0.001, "stretch");
    near(t.see().squash, 1, 0.001, "squash");
  } finally {
    setReducedMotion(false);
  }
});

test("a pill that doesn't lift keeps its shape as it slides", () => {
  for (const pill of ["tint", "solid"]) {
    const t = tabBar({ pill });
    t.down(tabAt(0));
    t.run(200);
    const seen = [...t.drag(tabAt(3), 200), ...t.run(300)];
    const lowest = Math.min(...seen.map((s) => s.squash));
    assert.ok(lowest > 0.99, `"${pill}" was squashed to ${lowest.toFixed(2)} of its height`);
  }
});

test("a small droplet bends less than a big one", () => {
  const squashed = (height) => {
    const t = tabBar({ height, count: 3 });
    t.down(tabAt(0, { count: 3 }));
    t.run(250);
    const seen = [...t.drag(tabAt(2, { count: 3 }), 200), ...t.run(300)];
    return 1 - Math.min(...seen.map((s) => s.squash));
  };
  const [small, big] = [squashed(28), squashed(60)];
  assert.ok(big > 0.2, `a 60 px bar bends its droplet by ${big.toFixed(2)}`);
  assert.ok(small < big * 0.6, `28 px bar ${small.toFixed(2)}, 60 px bar ${big.toFixed(2)}`);
});

test("300 storms of taps, drags, resizes and outside changes never leave the bar wrong", () => {
  let seed = 1;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let run = 1; run <= 300; run++) {
    seed = run * 7919;
    const t = tabBar();
    let held = false;
    for (let i = 0; i < 40; i++) {
      const dice = random();
      if (!held && dice < 0.45) {
        t.down(random() * t.element.width);
        held = true;
      } else if (held && dice < 0.6) t.move(t.x + (random() - 0.5) * 120);
      else if (held && dice < 0.8) {
        if (random() < 0.8) t.up();
        else t.cancel();
        held = false;
      } else if (dice > 0.97) t.resize(300 + Math.round(random() * 100));
      else if (dice > 0.94) t.set({ selected: Math.floor(random() * 4) });
      else if (dice > 0.91) t.set({ count: 4 + Math.floor(random() * 3) });
      const { stretch, squash } = t.frame(4 + random() * 40);
      assert.ok(stretch > 0.6 && stretch < 1.4 && squash > 0.6 && squash < 1.4, `run ${run}: ${stretch} × ${squash}`);
    }
    if (held) t.up();
    assert.ok(t.settle() < 4000, `run ${run} never goes idle`);
    const { selected, count } = t.props;
    near(t.see().center, tabAt(selected, { width: t.element.width, count }), 0.1, `run ${run}: pill`);
  }
});

test("on a right-to-left page the tabs run from the right, and so does everything else", () => {
  const right = (i) => 352 - tabAt(i);
  const t = tabBar({ rtl: true });
  near(t.see().center, right(0), 0.1, "resting on the first tab");
  near(t.see().width, 86, 0.1, "pill width");
  for (const i of [3, 1, 2, 0]) {
    t.down(right(i));
    t.up();
    t.settle();
    near(t.see().center, right(i), 0.1, `tapped tab ${i}`);
  }
  assert.deepEqual(t.calls, [3, 1, 2, 0]);

  t.down(right(0));
  t.run(200);
  t.drag(right(2), 300);
  t.run(300);
  near(t.see().center, right(2), 0.5, "dragged under the finger");
  t.up();
  t.settle();
  assert.equal(t.calls.at(-1), 2);

  t.down(right(2));
  t.run(60);
  t.drag(right(2) - 24, 30);
  t.up();
  assert.equal(t.calls.at(-1), 3, "a flick to the left goes to the tab on the left");
});

test("a page that turns around under the bar takes the pill along", () => {
  const t = tabBar({ selected: 1 });
  t.turn(true);
  t.run(20);
  near(t.see().center, 352 - tabAt(1), 0.5, "pill");
  near(t.see().width, 86, 0.1, "pill width");
  assert.ok(Number.isFinite(t.settle()));
});

test("a page hidden for a minute mid-slide picks up where it was", () => {
  const t = tabBar();
  t.down(tabAt(3));
  t.up();
  t.run(60);
  const before = t.see().center;
  const back = t.frame(60_000).center;
  assert.ok(back > before && back < tabAt(3) - 5, `still on its way: ${before.toFixed(0)} -> ${back.toFixed(0)}`);
  assert.ok(Number.isFinite(t.settle()));
  near(t.see().center, tabAt(3), 0.1, "pill");
});

test("switching the theme mid-slide changes the ink, not the motion", () => {
  const slide = (switched) => {
    const t = tabBar({ foreground: "light" });
    t.down(tabAt(3));
    t.up();
    t.run(60);
    if (switched) t.set({ foreground: "dark" });
    return t.run(400).map((s) => s.center);
  };
  assert.deepEqual(slide(true), slide(false));
});

test("a tab lights up under the mouse, and again when the mouse comes back to it", () => {
  const t = tabBar();
  const mouse = { pointerType: "mouse" };
  for (const visit of ["first", "second"]) {
    t.fire("pointermove", tabAt(2), mouse);
    t.run(400);
    near(t.see().lit, 1, 0.02, `${visit} visit`);
    t.fire("pointerleave", tabAt(2), mouse);
    t.settle();
    near(t.see().lit, 0, 0.02, `after the ${visit}`);
  }
});

test("a mouse that returns while the light fades brings it back from there", () => {
  const t = tabBar();
  const mouse = { pointerType: "mouse" };
  t.fire("pointermove", tabAt(2), mouse);
  t.run(400);
  t.fire("pointerleave", tabAt(2), mouse);
  const faded = t.run(60).at(-1).lit;
  assert.ok(faded > 0.05 && faded < 0.95, `half faded: ${faded.toFixed(2)}`);
  t.fire("pointermove", tabAt(2) + 1, mouse);
  assert.ok(t.frame().lit > faded - 0.1, `no jump: ${faded.toFixed(2)} -> ${t.see().lit.toFixed(2)}`);
  t.run(400);
  near(t.see().lit, 1, 0.02, "lit again");
});

test("the tab a drag starts on goes dark at once, and the one it ends on lights up", () => {
  const t = tabBar();
  const mouse = { pointerType: "mouse" };
  t.fire("pointermove", tabAt(0), mouse);
  t.run(400);
  near(t.see().lit, 1, 0.02, "under the mouse");
  t.fire("pointerdown", tabAt(0), mouse);
  for (const x of [tabAt(1), tabAt(2)]) {
    t.fire("pointermove", x, mouse);
    t.run(300);
  }
  near(t.see().lit, 0, 0.02, "while the droplet is dragged");
  t.fire("pointerup", tabAt(2), mouse);
  t.fire("lostpointercapture", tabAt(2), mouse);
  t.run(400);
  near(t.see().lit, 1, 0.02, "let go");
  assert.equal(t.see().hovered, 2, "the tab under the mouse, not the one it came from");
});

test("a drag that ends off the bar leaves no tab lit", () => {
  const t = tabBar();
  const mouse = { pointerType: "mouse" };
  t.fire("pointermove", tabAt(0), mouse);
  t.run(400);
  t.fire("pointerdown", tabAt(0), mouse);
  t.fire("pointermove", tabAt(2), { ...mouse, clientY: 0 });
  t.run(100);
  t.fire("pointerup", tabAt(2), { ...mouse, clientY: 0 });
  t.fire("lostpointercapture", tabAt(2), { ...mouse, clientY: 0 });
  t.settle();
  near(t.see().lit, 0, 0.02, "lit");
});

test("the bar lights up under a finger that drags the droplet, not under a mouse", () => {
  for (const pointerType of ["touch", "mouse"]) {
    const t = tabBar();
    t.fire("pointerdown", tabAt(0), { pointerType });
    const seen = t.run(150);
    t.fire("pointermove", tabAt(2), { pointerType });
    seen.push(...t.run(150));
    const [glow, lift] = [Math.max(...seen.map((s) => s.glow)), Math.max(...seen.map((s) => s.lift))];
    assert.ok(lift > 0.9, `${pointerType}: the droplet lifts, ${lift}`);
    if (pointerType === "mouse") assert.equal(glow, 0);
    else assert.ok(glow > 0.9, `touch: ${glow}`);
  }
});

test("a finger lights up no tab, during a drag or after it", () => {
  const t = tabBar();
  t.down(tabAt(0));
  t.drag(tabAt(2), 200);
  t.up();
  assert.ok(t.run(600).every((s) => s.lit === 0));
});
