import assert from "node:assert/strict";
import test from "node:test";
import { dotSize, firstShown, MOST_DOTS } from "../src/core/pages.ts";

test("as many dots as fit are all there, in full size", () => {
  for (const count of [2, 5, MOST_DOTS]) {
    for (let page = 0; page < count; page++) {
      assert.equal(firstShown(count, page, 0), 0);
      assert.equal(dotSize(page, 0, count), 1);
    }
  }
});

test("of more it shows a part, which only moves on when the page comes near its end", () => {
  const count = 40;
  const seen = [];
  let first = 0;
  for (let page = 0; page < count; page++) {
    first = firstShown(count, page, first);
    seen.push(first);
    assert.ok(page >= first && page < first + MOST_DOTS, `page ${page} is in sight from ${first}`);
    assert.equal(dotSize(page, first, count), 1, `page ${page} is in full size`);
  }
  assert.deepEqual([seen[0], seen.at(-1)], [0, count - MOST_DOTS]);
  assert.ok(seen.every((at, i) => i === 0 || (at - seen[i - 1] >= 0 && at - seen[i - 1] <= 1)), seen.join());
  // And back again: the first few steps don't move it.
  assert.equal(firstShown(count, count - 3, first), first);
  assert.equal(firstShown(count, 0, first), 0);
});

test("dots shrink towards an end that has more behind it", () => {
  const count = 40;
  const sizes = Array.from({ length: MOST_DOTS }, (_, i) => dotSize(10 + i, 10, count));
  assert.ok(sizes[0] < sizes[1] && sizes[1] < 1 && sizes[2] === 1, sizes.join());
  assert.deepEqual(sizes, [...sizes].reverse(), "the same on both sides");
  assert.equal(dotSize(0, 0, count), 1, "nothing before the first one");
  assert.equal(dotSize(count - 1, count - MOST_DOTS, count), 1, "nothing after the last one");
  assert.equal(dotSize(5, 10, count), 0);
});

test("on its way there is no jump in a dot's size", () => {
  const count = 40;
  for (const dot of [0, 1, 2, 11, 20, 28, 38, 39]) {
    let before = dotSize(dot, 0, count);
    for (let first = 0; first <= count - MOST_DOTS; first += 0.02) {
      const now = dotSize(dot, first, count);
      assert.ok(Math.abs(now - before) < 0.03, `dot ${dot} at ${first}: ${before} ${now}`);
      before = now;
    }
  }
});
