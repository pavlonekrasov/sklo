import assert from "node:assert/strict";
import test from "node:test";
import "./helpers/motion-rig.mjs";

const { MenuMorph } = await import("../src/engine/layers/menuMotion.ts");
const { RowMark } = await import("../src/core/mark.ts");
const { Box } = await import("../src/engine/primitives.ts");
const { SpringFeel } = await import("../src/core/look.ts");
const { GLASS_MOTION_PRESETS } = await import("../src/core/motion.ts");

const TRIGGER = [400, 100, 520, 144];
const PANEL = [360, 160, 580, 360];
const rect = ([l, t, r, b], dx = 0) => Box.ofEdges(l + dx, t, r + dx, b);
const openMenu = () => {
  const m = new MenuMorph();
  m.start(rect(TRIGGER), rect(PANEL), 28, 1);
  m.turn(true);
  return m;
};
const edges = ({ pose: { panel: b } }) => [b.left, b.top, b.right, b.bottom];
const run = (m, ms) => {
  let done = false;
  for (let t = 0; t < ms; t += 1000 / 120) done = m.advance(1 / 120);
  return done;
};
const near = (actual, expected, what) =>
  assert.ok(Math.abs(actual - expected) < 0.5, `${what}: ${actual.toFixed(1)}, want ${expected}`);

test("an open menu's glass goes where its panel goes", () => {
  const m = openMenu();
  assert.equal(run(m, 2500), true);
  m.follow(rect(TRIGGER, 80), rect([360, 160, 640, 460], 80), 28);
  const { panel } = m.pose;
  near(panel.left, 440, "left");
  near(panel.right, 720, "right");
  near(panel.bottom, 460, "bottom, after a row was added");
});

test("a panel that moves while it opens is met where it is now", () => {
  const m = openMenu();
  run(m, 90);
  const { left } = m.pose.panel;
  m.follow(rect(TRIGGER, 30), rect(PANEL, 30), 28);
  assert.ok(Math.abs(m.pose.panel.left - left) < 20, "without a jump");
  run(m, 2500);
  near(m.pose.panel.left, 390, "left");
});

test("closing and reopening at any moment never jumps, and ends as asked", () => {
  for (const open of [true, false]) {
    for (const at of [10, 40, 90, 180, 300, 450]) {
      const m = openMenu();
      if (!open) {
        run(m, 2500);
        m.turn(false);
      }
      run(m, at);
      const before = edges(m);
      m.advance(1 / 120);
      const now = edges(m);
      m.turn(!open);
      m.advance(1 / 120);
      const jerk = Math.max(...edges(m).map((v, i) => Math.abs(v - now[i] - (now[i] - before[i]))));
      assert.ok(jerk < 8, `${open ? "closed" : "reopened"} at ${at} ms: ${jerk.toFixed(1)} px off its course in a frame`);
      assert.equal(run(m, 3000), true);
      if (!open) near(m.pose.panel.left, PANEL[0], "reopened");
      else assert.ok(m.pose.progress < 0.02 && m.pose.triggerAlpha > 0.98, "closed");
    }
  }
});

test("a closing menu heads for its button from the first frame, and is back in it within 0.4 s", () => {
  const above = [PANEL[0], TRIGGER[1] - 216, PANEL[2], TRIGGER[1] - 16];
  for (const [where, panel] of [["below", PANEL], ["above", above]]) {
    const m = new MenuMorph();
    m.start(rect(TRIGGER), rect(panel), 28, 1);
    m.turn(true);
    run(m, 2500);
    const away = () => Math.abs(m.pose.panel.y - 122);
    const start = away();
    let last = start;
    m.turn(false);
    let ms = 0;
    for (let done = false; !done; ms += 1000 / 60) {
      assert.ok(ms < 1000, "never closed");
      done = m.advance(1 / 60);
      if (ms < 200) assert.ok(away() < last, `${where}: ${(away() - last).toFixed(1)} px the wrong way after ${Math.round(ms)} ms`);
      if (ms > 40 && ms < 60) assert.ok(start - away() > 12, `${where}: only ${(start - away()).toFixed(1)} px on its way after 50 ms`);
      last = away();
    }
    assert.ok(ms <= 400, `${where}: back after ${Math.round(ms)} ms`);
  }
});

test("a closing menu is out of sight as soon as its panel is inside its button, well before it settles", () => {
  for (const reduced of [false, true]) {
    const m = openMenu();
    run(m, 2500);
    assert.equal(m.outOfSight, false, "open");
    m.turn(false, reduced);
    let ms = 0;
    while (!m.outOfSight && ms < 1000) {
      m.advance(1 / 120);
      ms += 1000 / 120;
    }
    const { panel, progress } = m.pose;
    const [l, t, r, b] = TRIGGER;
    const inside = panel.left >= l - 0.5 && panel.top >= t - 0.5 && panel.right <= r + 0.5 && panel.bottom <= b + 0.5;
    assert.ok(reduced || inside, "nothing of it shows past the button");
    assert.ok(progress < 0.02, `it has faded: ${progress}`);
    assert.ok(ms < 280, `after ${ms.toFixed(0)} ms`);
    m.turn(true, reduced);
    assert.equal(m.outOfSight, false, "opened again");
  }
});

test("a menu toggled 40 times in a second still closes", () => {
  const m = openMenu();
  for (let i = 0; i < 40; i++) {
    run(m, 25);
    m.turn(i % 2 === 0);
  }
  m.turn(false);
  assert.equal(run(m, 1500), true);
});

/** Every frame of a menu opening and closing again. */
function* film(m = openMenu()) {
  for (const open of [true, false]) {
    if (!open) m.turn(false);
    for (let frame = 0; frame < 90; frame++) {
      m.advance(1 / 60);
      yield [`${open ? "open" : "close"} ${frame + 1}`, m.pose];
    }
  }
}

test("the glass never shows past the button that it pours out of, which stays where it is", () => {
  const button = rect(TRIGGER);
  for (const [frame, { lobe }] of film()) {
    const past = Math.max(button.top - lobe.top, button.left - lobe.left, lobe.right - button.right);
    assert.ok(past < 1.5, `${frame}: ${past.toFixed(1)} px past the button`);
  }
});

test("the rim of a menu on the move bends its rows without folding them", () => {
  for (const [frame, { lens, bend }] of film()) {
    assert.ok(bend >= 0, "bend");
    // What shows `depth` px in lies this deep in the image; where that shrinks, the rows are mirrored.
    const seen = (depth) => depth + bend * (1 - Math.sqrt(1 - (1 - Math.min(depth / lens, 1)) ** 2));
    let fold = 0;
    for (let depth = 0.1; depth < lens; depth += 0.1) if (seen(depth) < seen(depth - 0.1)) fold = depth;
    assert.ok(fold < 2.5, `${frame}: the outer ${fold.toFixed(1)} px are mirrored`);
  }
});

test("a menu on the move is a round drop, without points where its corners meet", () => {
  for (const [frame, { panel, radius }] of film()) {
    const over = radius - Math.min(panel.width, panel.height) / 2;
    assert.ok(over < 1e-6, `${frame}: its corners are ${over.toFixed(1)} px too round for it`);
  }
});

test("a menu on the move, round as it is, doesn't cut off the text of its rows", () => {
  const [width, height] = [PANEL[2] - PANEL[0], PANEL[3] - PANEL[1]];
  let round = 0;
  for (const [frame, { panel, radius, zoom }] of film()) {
    // The corner of the text: past the padding of the panel and of a row.
    const x = (panel.width / 2) * (1 - 40 / width) * zoom;
    const y = (panel.height / 2) * (1 - 37 / height) * zoom;
    const [cx, cy] = [panel.width / 2 - radius, panel.height / 2 - radius];
    const outside = x > cx && y > cy ? Math.hypot(x - cx, y - cy) - radius : Math.max(x - panel.width / 2, y - panel.height / 2);
    // The rim bends what is right at the edge.
    const room = (-outside * width) / panel.width;
    assert.ok(room > 8, `${frame}: the text has ${room.toFixed(1)} px of room`);
    round = Math.max(round, radius / Math.min(panel.width, panel.height));
    if (frame === "open 90") assert.equal(zoom, 1, "at rest the text has its own size");
  }
  assert.ok(round > 0.4, "it is round on the way");
});

const ROW = 38;
const markAt = (top, feel) => {
  const mark = new RowMark(8, 7);
  if (feel) mark.feel = feel;
  mark.goTo({ top, height: ROW });
  mark.advance(2);
  return mark;
};
/** Height, and how much slimmer than at rest, on each of `frames` frames. */
const watch = (mark, frames, fps = 120) =>
  Array.from({ length: frames }, () => {
    mark.advance(1 / fps);
    const { top, bottom, inset } = mark.shape;
    return { top, bottom, inset, height: bottom - top };
  });

test("a panel as tall as the window springs like a small one, and never runs off the window", () => {
  const [width, height] = [390, 780];
  const farthest = (trigger, panel, motion, setUp = () => {}) => {
    const m = new MenuMorph();
    m.feel = new SpringFeel(GLASS_MOTION_PRESETS[motion]);
    setUp(m);
    m.start(rect(trigger), rect(panel), 28, 1);
    m.turn(true);
    let [grown, there] = [0, 0];
    const out = [Infinity, Infinity, Infinity, Infinity];
    for (let i = 1; i <= 120; i++) {
      m.advance(1 / 120);
      const [left, top, right, bottom] = edges(m);
      grown = Math.max(grown, bottom - panel[3], right - panel[2]);
      if (!there && bottom - top > 0.97 * (panel[3] - panel[1])) there = (i * 1000) / 120;
      [left, top, width - right, height - bottom].forEach((room, side) => (out[side] = Math.min(out[side], room)));
    }
    return { grown, there, out: Math.min(...out) };
  };
  const tall = (m) => (m.fillsWindow = true);
  const menu = farthest([133, 200, 177, 244], [70, 252, 240, 402], "snappy");
  for (const [where, trigger, panel] of [
    ["under its button", [20, 16, 64, 60], [20, 68, 284, 764]],
    ["beside its button", [173, 434, 217, 478], [12, 12, 276, 764]],
    ["on the right", [326, 16, 370, 60], [114, 68, 378, 764]],
  ]) {
    const bar = farthest(trigger, panel, "snappy", tall);
    assert.ok(bar.there < menu.there + 40, `${where}: there after ${bar.there} ms, a menu after ${menu.there}`);
    assert.ok(bar.grown > 3, `${where}: it swings ${bar.grown.toFixed(1)} px past its place`);
    for (const motion of ["snappy", "bouncy"]) {
      const { out } = farthest(trigger, panel, motion, tall);
      assert.ok(out > 0, `${where}, ${motion}: ${out.toFixed(1)} px to the edge of the window`);
    }
  }
});

test("the mark behind a row stretches on its way to another, and springs back into shape", () => {
  for (const way of [40, -40, 91, -400]) {
    const mark = markAt(500);
    const still = mark.shape;
    mark.goTo({ top: 500 + way, height: ROW });
    const seen = watch(mark, 90);
    const longest = seen.reduce((a, b) => (b.height > a.height ? b : a));
    assert.ok(longest.height > ROW + 12 && longest.height < ROW * 1.75, `${way} px: ${longest.height.toFixed(1)} high`);
    assert.ok(longest.inset > still.inset + 3, "and slimmer while it is longer");
    assert.ok(Math.min(...seen.map((s) => s.height)) < ROW - 1.5, "it lands a little short");
    const front = seen.findIndex((s) => (way > 0 ? s.bottom - (500 + way + ROW) > -2 : s.top - (500 + way) < 2));
    assert.ok(front >= 0 && front < 14, `its front is there after ${front} frames of 120 a second`);
    assert.ok(mark.isSettled);
    assert.deepEqual(mark.shape, { top: 500 + way, bottom: 500 + way + ROW, inset: still.inset });
  }
});

test("a mark sent elsewhere at any moment never jumps or turns inside out", () => {
  for (const first of [40, 91, 400]) {
    for (const second of [-400, -40, 0, 40]) {
      for (let cut = 1; cut < 40; cut++) {
        const mark = markAt(500);
        const seen = [];
        for (const [to, frames] of [[first, cut], [second, 7], [first, 60]]) {
          const before = mark.shape;
          mark.goTo({ top: 500 + to, height: ROW });
          assert.deepEqual(mark.shape, before);
          seen.push(before, ...watch(mark, 4 * frames, 480));
        }
        // The most an edge can move in 1/480 s on a way this long.
        const fastest = 0.06 * (Math.abs(first) + Math.abs(first - second));
        for (const [i, { top, bottom, inset }] of seen.entries()) {
          const height = bottom - top;
          assert.ok(height > ROW * 0.6 && height < ROW * 1.75, `${first}, then ${second} after ${cut}: ${height.toFixed(1)} high`);
          assert.ok(inset > 0 && inset < 16);
          if (i === 0) continue;
          const moved = Math.max(Math.abs(top - seen[i - 1].top), Math.abs(bottom - seen[i - 1].bottom));
          assert.ok(moved < fastest, `${first}, then ${second} after ${cut}: an edge jumps ${moved.toFixed(1)} px`);
        }
      }
    }
  }
});

test("a mark keeps its shape with reduced motion or no elasticity, and comes up in place", () => {
  const rigid = new SpringFeel({ ...GLASS_MOTION_PRESETS.snappy, elasticity: 0 });
  for (const [feel, stiff] of [[undefined, true], [rigid, false]]) {
    const mark = markAt(500, feel);
    mark.goTo({ top: 591, height: ROW }, stiff);
    for (const { height } of watch(mark, 60)) assert.ok(Math.abs(height - ROW) < 0.3, `${height.toFixed(2)} high`);
  }
  const mark = markAt(500);
  mark.goTo(null);
  watch(mark, 60);
  mark.goTo({ top: 591, height: ROW });
  assert.equal(mark.shape.top, 591);
});

test("a mark that still shows as it fades goes on from where it is", () => {
  const mark = markAt(500);
  mark.goTo(null);
  watch(mark, 4);
  assert.ok(mark.opacity > 0.4 && mark.opacity < 0.95);
  mark.goTo({ top: 591, height: ROW });
  assert.equal(mark.shape.top, 500);
  watch(mark, 90);
  assert.deepEqual([mark.shape.top, mark.shape.bottom, mark.opacity], [591, 591 + ROW, 1]);
});

test("a mark between rows of different sizes takes on the size of the next without a jump", () => {
  for (const [from, to] of [[[0, 120], [122, 50]], [[122, 50], [0, 120]], [[0, 40], [300, 160]]]) {
    const mark = new RowMark(0, 2);
    mark.goTo({ top: from[0], height: from[1] });
    mark.advance(2);
    let before = mark.shape;
    mark.goTo({ top: to[0], height: to[1] });
    assert.deepEqual(mark.shape, before);
    for (const now of watch(mark, 480, 480)) {
      const moved = Math.max(Math.abs(now.top - before.top), Math.abs(now.bottom - before.bottom));
      assert.ok(moved < 0.06 * Math.abs(to[0] + to[1] - from[0] - from[1]) + 3, `${from} to ${to}: an edge jumps ${moved.toFixed(1)} px`);
      assert.ok(now.height > Math.min(from[1], to[1]) * 0.6, `${from} to ${to}: ${now.height.toFixed(1)} long`);
      before = now;
    }
    assert.deepEqual(mark.shape, { top: to[0], bottom: to[0] + to[1], inset: 0 });
  }
});
