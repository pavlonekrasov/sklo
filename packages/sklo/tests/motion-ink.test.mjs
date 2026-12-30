// The ink on glass that moves to another place, and the scrim under it.
import assert from "node:assert/strict";
import test from "node:test";

globalThis.getComputedStyle = () => ({ color: "rgb(0, 0, 0)" });
const { AdaptiveInk } = await import("../src/engine/layers/shared.ts");

const DARK_PAGE = { polarity: "light", scrimRgb: [8, 10, 16], scrimAlpha: 0.5 };
const LIGHT_PAGE = { polarity: "dark", scrimRgb: [255, 255, 255], scrimAlpha: 0.4 };
const HERE = { left: 100, top: 0, width: 200, height: 44 };
const THERE = { left: 0, top: 0, width: 800, height: 44 };

/** Ink on glass whose page says what `page.now` says, and what it was asked. */
function ink(options) {
  const page = { now: DARK_PAGE };
  const asked = [];
  const legibility = {
    sample(_tracker, _page, rect, _now, look) {
      asked.push({ rect, look });
      return page.now;
    },
  };
  const made = new AdaptiveInk({ dataset: {}, parentElement: null }, undefined);
  let now = 0;
  const frame = () => {
    now += 1000 / 120;
    made.dark.advance(1 / 120);
    return made.read({ legibility, now }, {}, HERE, options);
  };
  return { made, page, asked, frame };
}

/** What a scrim makes of a grey page. */
const over = ([r, , , a]) => r * a + 0.5 * (1 - a);

test("the scrim under fills turns with the ink, and not in one frame", () => {
  const { page, frame } = ink({ contrast: 7 });
  let last = over(frame());
  for (let i = 0; i < 60; i++) last = over(frame());
  const from = last;
  page.now = LIGHT_PAGE;
  let most = 0;
  for (let i = 0; i < 120; i++) {
    const now = over(frame());
    most = Math.max(most, Math.abs(now - last));
    last = now;
  }
  assert.ok(last - from > 0.3, `it has turned: ${from} -> ${last}`);
  assert.ok(most < 0.05, `the largest step is ${most}`);
});

test("at rest the scrim is what was asked for, to the last digit", () => {
  const { page, frame } = ink({ contrast: 7 });
  const { frame: plain } = ink({});
  // Under light text what the glass does by itself has been counted already, and under dark text it is taken off.
  for (const [now, own] of [[DARK_PAGE, 0], [LIGHT_PAGE, 0.06]]) {
    page.now = now;
    for (let i = 0; i < 200; i++) frame();
    const [r, g, b, a] = frame();
    assert.deepEqual([r, g, b].map((v) => Math.round(v * 255)), now.scrimRgb);
    assert.ok(Math.abs(a - (now.scrimAlpha - own)) < 1e-9);
  }
  assert.equal(plain()[3], 0.42, "other glass has its old limit");
});

test("glass on its way somewhere has the ink for there from the start", () => {
  const { made, asked, frame } = ink({ contrast: 7 });
  frame();
  assert.equal(asked.at(-1).rect, HERE);
  made.headFor(THERE);
  frame();
  assert.equal(asked.at(-1).rect, THERE);
  assert.equal(asked.at(-1).look.isAhead, true, "it can't wait for the answer");
  made.headFor(null);
  frame();
  assert.equal(asked.at(-1).rect, HERE);
  assert.equal(asked.at(-1).look.isAhead, false);
});
