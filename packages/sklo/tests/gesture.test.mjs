import assert from "node:assert/strict";
import test from "node:test";
import { PointerSpeed, projectFlick } from "../src/core/gesture.ts";

const move = (from, by, ms, every, rest = 0) => {
  const finger = new PointerSpeed();
  finger.start(from, 0);
  let at = rest;
  for (let t = every; t <= ms + 1e-6; t += every) finger.add(from + (by * t) / ms, (at = rest + t));
  return { finger, at };
};

test("a steady finger reads the same speed however often it is sampled", () => {
  for (const every of [4, 8, 16, 33]) {
    const { finger, at } = move(0, 200, 400, every);
    assert.ok(Math.abs(finger.read(at) - 500) < 1, `every ${every} ms: ${finger.read(at)}`);
  }
});

test("resting before a flick doesn't slow it down, resting after it stops it", () => {
  const { finger, at } = move(0, 8, 24, 8, 60);
  assert.ok(Math.abs(finger.read(at) - 333) < 5, `${finger.read(at)}`);
  assert.equal(finger.read(at + 120), 0);
});

test("a tap has no speed", () => {
  const finger = new PointerSpeed();
  finger.start(40, 0);
  assert.equal(finger.read(5), 0);
});

test("a careful release goes nowhere; a flick goes as far as Apple's projection, both ways", () => {
  assert.equal(projectFlick(120), 0);
  assert.ok(Math.abs(projectFlick(1150) - 99) < 0.01);
  assert.equal(projectFlick(-1150), -projectFlick(1150));
});

test("a flick is a flick when a busy page hears of it in one event", () => {
  const finger = new PointerSpeed();
  finger.start(100, 0);
  const moves = [[108, 80], [116, 88], [124, 96]].map(([clientX, timeStamp]) => ({ clientX, timeStamp }));
  finger.follow({ ...moves[2], getCoalescedEvents: () => moves });
  assert.ok(Math.abs(finger.read(98) - 1000) < 1, `${finger.read(98).toFixed(0)} px/s`);

  const plain = new PointerSpeed();
  plain.start(100, 0);
  plain.follow({ clientX: 116, timeStamp: 16 });
  plain.follow({ clientX: 132, timeStamp: 32, getCoalescedEvents: () => [] });
  assert.ok(Math.abs(plain.read(32) - 1000) < 1, "without getCoalescedEvents (older Safari), or with none");
});
