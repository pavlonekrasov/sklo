import assert from "node:assert/strict";
import test from "node:test";
import { foldAt, ScrollSense } from "../src/core/tabFold.ts";

const follow = (sense, places, end = 2000) => places.map((at) => sense.follow(at, end));

test("going down the page folds the bar, and going up unfolds it, after a few px of either", () => {
  const sense = new ScrollSense(0);
  assert.deepEqual(follow(sense, [4, 8, 30, 60, 400]), [null, null, true, null, null]);
  assert.deepEqual(follow(sense, [396, 392, 370, 300]), [null, null, false, null]);
  // A finger that trembles turns nothing around.
  assert.deepEqual(follow(sense, [304, 298, 303, 299]), [null, null, null, null]);
});

test("at the top of the page it is always unfolded", () => {
  const sense = new ScrollSense(0);
  sense.follow(100, 2000);
  assert.equal(sense.follow(0, 2000), false);
  const near = new ScrollSense(0);
  assert.equal(near.follow(18, 2000), true);
  assert.equal(near.follow(6, 2000), null);
  assert.equal(near.follow(0, 2000), false);
});

test("the bounce at either end of the page on iOS counts for nothing", () => {
  const sense = new ScrollSense(0);
  assert.deepEqual(follow(sense, [-40, -80, -30, 0]), [null, null, null, null]);
  sense.follow(1990, 2000);
  assert.deepEqual(follow(sense, [2000, 2060, 2090, 2030, 2000]), [null, null, null, null, null]);
});

test("a page that has nothing to scroll leaves it as it is", () => {
  const sense = new ScrollSense(0);
  assert.deepEqual(follow(sense, [30, 0, 30], 0), [null, null, null]);
});

test("unfolded it is the whole bar, and folded only the tab, which it never loses sight of", () => {
  const bar = { width: 360, tab: 70.4, center: 215.2, inset: 4 };
  assert.deepEqual(foldAt(bar, 0), { width: 360, shift: 0 });
  const folded = foldAt(bar, 1);
  assert.ok(Math.abs(folded.width - 78.4) < 1e-9 && Math.abs(folded.shift - (215.2 - 39.2)) < 1e-9, JSON.stringify(folded));
  let before = foldAt(bar, 0);
  for (let share = 0; share <= 1; share += 0.01) {
    const { width, shift } = foldAt(bar, share);
    assert.ok(width <= before.width && shift >= before.shift, "one way all the way");
    assert.ok(bar.center - shift - 35.2 >= -0.001 && bar.center - shift + 35.2 <= width + 0.001, `the tab is inside at ${share}`);
    before = { width, shift };
  }
});

test("the last tab stays inside as well, and so does the first", () => {
  for (const center of [39.2, 320.8]) {
    const bar = { width: 360, tab: 70.4, center, inset: 4 };
    for (let share = 0; share <= 1; share += 0.05) {
      const { width, shift } = foldAt(bar, share);
      assert.ok(center - shift - 35.2 >= 0 && center - shift + 35.2 <= width, `${center} at ${share}: ${width} ${shift}`);
    }
  }
});
