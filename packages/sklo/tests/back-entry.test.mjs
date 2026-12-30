import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { BackEntry } from "../src/components/backEntry.ts";

// A history like the browser's: `back` arrives later, and only then is there a popstate.
let entries;
let at;
let hear;
let waiting;

function arrive() {
  const steps = waiting.splice(0);
  for (const by of steps) {
    if (!entries[at + by]) continue;
    at += by;
    let isStopped = false;
    hear?.({ stopImmediatePropagation: () => (isStopped = true) });
    heard.push(isStopped ? "stopped" : "heard");
  }
}
let heard;

beforeEach(() => {
  entries = [{ href: "/a", state: { router: 7 } }];
  at = 0;
  hear = null;
  waiting = [];
  heard = [];
  globalThis.window = {
    history: {
      get state() {
        return entries[at].state;
      },
      pushState: (state) => {
        entries = [...entries.slice(0, at + 1), { href: entries[at].href, state }];
        at += 1;
      },
      back: () => waiting.push(-1),
    },
    location: {
      get href() {
        return entries[at].href;
      },
    },
    addEventListener: (_, listener) => (hear = listener),
    removeEventListener: () => (hear = null),
  };
});
afterEach(() => delete globalThis.window);

function panel() {
  const said = [];
  const entry = new BackEntry((open) => {
    said.push(open);
    if (open) entry.open();
    else entry.close();
  });
  const deafen = entry.listen();
  return { entry, said, deafen };
}

test("an open panel has one entry, which keeps what the router wrote", () => {
  const { entry } = panel();
  entry.open();
  assert.equal(entries.length, 2);
  assert.equal(entries[1].state.router, 7);
});

test("back closes it, and the router doesn't hear of that", () => {
  const { entry, said } = panel();
  entry.open();
  window.history.back();
  arrive();
  assert.deepEqual([said, at, heard], [[false], 0, ["stopped"]]);
});

test("closed in another way it takes its entry along, and tells nobody", () => {
  const { entry, said } = panel();
  entry.open();
  entry.close();
  arrive();
  assert.deepEqual([said, at], [[], 0]);
});

test("opened again before the history has arrived, it ends with an entry", () => {
  const { entry, said } = panel();
  entry.open();
  entry.close();
  entry.open();
  entry.close();
  entry.open();
  assert.deepEqual(waiting, [-1], "it goes back once, however often it is closed");
  arrive();
  assert.deepEqual([said, at, entries.length, Boolean(window.history.state.skloPanel)], [[], 1, 2, true]);
});

test("a page that was chosen takes the place of the entry", () => {
  const { entry } = panel();
  entry.open();
  entry.leave();
  entry.close();
  assert.deepEqual(waiting, []);
  assert.equal(entry.yields(), true);
});

test("forward opens it again", () => {
  const { entry, said } = panel();
  entry.open();
  window.history.back();
  arrive();
  waiting.push(1);
  arrive();
  assert.deepEqual([said, entries.length], [[false, true], 2]);
});

test("what the history does while no panel is open is none of its business", () => {
  const { said } = panel();
  entries = [{ href: "/z", state: null }, ...entries];
  at = 1;
  window.history.back();
  arrive();
  assert.deepEqual([said, heard], [[], ["heard"]]);
});
