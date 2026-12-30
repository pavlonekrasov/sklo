import assert from "node:assert/strict";
import test from "node:test";
import { lineMiddle, wrapText } from "../src/engine/fieldPainter.ts";

test("a line of text stands on whole pixels, as the browser's own does", () => {
  // Segoe UI at 15 px in a field 40 px high.
  const [up, down] = [16.18, 3.77];
  const baseline = (ratio) => +(lineMiddle(20, up, down, ratio) + (up - down) / 2).toFixed(6);
  assert.equal(baseline(1), 26);
  assert.equal(baseline(2), 26);
  for (const ratio of [1, 1.25, 1.5, 2, 3]) {
    const pixels = baseline(ratio) * ratio;
    assert.ok(Math.abs(pixels - Math.round(pixels)) < 1e-4, `${ratio}: ${pixels}`);
  }
});

// A letter is one wide.
const wrap = (text, room) => wrapText(text, room, (line) => line.length).map((line) => line.trimEnd());

test("the text of a field breaks between words, where it no longer fits", () => {
  assert.deepEqual(wrap("one two three", 7), ["one two", "three"]);
  assert.deepEqual(wrap("one two", 100), ["one two"]);
});

test("a break in the text is a break, and an empty line stays one", () => {
  assert.deepEqual(wrap("one\n\ntwo", 100), ["one", "", "two"]);
});

test("a word that is too long has a line of its own, and none is lost", () => {
  assert.deepEqual(wrap("a incomprehensible b", 6), ["a", "incomprehensible", "b"]);
  assert.deepEqual(wrap("incomprehensible", 6), ["incomprehensible"]);
});
