import assert from "node:assert/strict";
import test from "node:test";
import { Repeat, stepBy } from "../src/core/stepper.ts";
import { TypeAhead } from "../src/core/typeAhead.ts";

test("a step stays a round number", () => {
  assert.equal(stepBy(0.1, 1, { step: 0.2 }), 0.3);
  assert.equal(stepBy(0.7, 1, { step: 0.1 }), 0.8);
  assert.equal(stepBy(1.25, -1, { step: 0.5 }), 0.75);
  assert.equal(stepBy(1e-7, 1, { step: 1e-7 }), 2e-7);
  assert.equal(stepBy(1e21, 1, { step: 1 }), 1e21);
});

test("it stops at both ends, and comes back from beyond them", () => {
  const range = { min: 0, max: 10, step: 4 };
  assert.deepEqual([stepBy(8, 1, range), stepBy(2, -1, range), stepBy(40, -1, range), stepBy(-9, 1, range)], [10, 0, 10, 0]);
  assert.equal(stepBy(3, Infinity, range), 10);
  assert.equal(stepBy(3, -Infinity, range), 0);
  assert.equal(stepBy(3, Infinity, { step: 1 }), 3, "without an end there is nowhere to go");
});

test("a step that is no number is one", () => {
  assert.equal(stepBy(3, 1, { step: 0 }), 4);
  assert.equal(stepBy(3, 1, { step: Number.NaN }), 4);
  assert.equal(stepBy(Number.NaN, 1, { min: 5, max: 9, step: 1 }), 6);
  assert.equal(stepBy(Number.NaN, 1, { step: 1 }), 1);
});

/** Timers that go off when they are told to. */
function clock() {
  let now = 0;
  let next = null;
  return {
    set: (run, ms) => (next = { run, at: now + ms }),
    clear: () => (next = null),
    /** Lets `ms` pass, and says when it went off. */
    pass(ms) {
      const end = now + ms;
      const went = [];
      while (next && next.at <= end) {
        now = next.at;
        went.push(now);
        const { run } = next;
        next = null;
        run();
      }
      now = end;
      return went;
    },
    get isRunning() {
      return next !== null;
    },
  };
}

test("held down it waits, then repeats, faster and faster up to a limit", () => {
  const time = clock();
  const repeat = new Repeat(() => true, time);
  repeat.start();
  const went = time.pass(4000);
  assert.ok(went[0] >= 350 && went[0] <= 500, `a click is over before it repeats: ${went[0]}`);
  const gaps = went.slice(1).map((at, i) => at - went[i]);
  assert.ok(gaps[0] <= 150 && gaps.every((gap, i) => i === 0 || gap <= gaps[i - 1] + 1e-6), gaps.join());
  assert.ok(gaps.at(-1) >= 30, "slow enough to be stopped at a number");
  assert.ok(repeat.count === went.length);
});

test("it stops when it is let go, and by itself when there is nothing more to do", () => {
  const time = clock();
  let left = 3;
  const repeat = new Repeat(() => --left > 0, time);
  repeat.start();
  time.pass(5000);
  assert.deepEqual([left, time.isRunning], [0, false]);
  left = 100;
  repeat.start();
  time.pass(600);
  repeat.stop();
  const at = left;
  time.pass(5000);
  assert.deepEqual([left, time.isRunning], [at, false]);
});

const FRUIT = ["Apple", "Apricot", "Banana", "Blood orange", "Éclair", "Cherry"];
const typed = (keys, from = -1, gap = 100) => {
  const ahead = new TypeAhead();
  let at = from;
  let now = 0;
  for (const key of keys) at = ahead.find(key, FRUIT, at, (now += gap));
  return at;
};

test("a letter goes to the first row that starts with it, and again to the next one", () => {
  assert.equal(typed("a"), 0);
  assert.equal(typed("a", 0), 1);
  assert.equal(typed("a", 1), 0, "round to the first");
  assert.equal(typed("aa"), 1);
  assert.equal(typed("aaa"), 0);
});

test("several letters are one word, unless there was a pause", () => {
  assert.equal(typed("bl"), 3);
  assert.equal(typed("blood o"), 3, "spaces too");
  assert.equal(typed("ap", -1, 2000), -1, "p after a pause: nothing starts with it");
  assert.equal(typed("apr"), 1);
});

test("accents and capitals don't matter, and what isn't there changes nothing", () => {
  assert.equal(typed("e"), 4);
  assert.equal(typed("CH"), 5);
  assert.equal(typed("x", 2), -1);
});

test("only what writes something counts", () => {
  const ahead = new TypeAhead();
  for (const key of ["Shift", "F2", "ArrowDown", "Enter"]) assert.equal(TypeAhead.writes({ key }), false, key);
  assert.equal(TypeAhead.writes({ key: "a", ctrlKey: true }), false);
  assert.equal(TypeAhead.writes({ key: "a" }), true);
  assert.equal(TypeAhead.writes({ key: "é" }), true);
  assert.equal(ahead.isTyping(0), false);
  ahead.find("b", FRUIT, -1, 0);
  assert.deepEqual([ahead.isTyping(300), ahead.isTyping(3000)], [true, false], "a space right after a letter is part of the word");
});
