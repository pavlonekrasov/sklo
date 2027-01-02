import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { relativeLuminance } from "../src/core/color.ts";
import { DEFAULT_POLARITY_DWELL_MS, solveAdaptiveLegibility, stabilizePolarity } from "../src/core/index.ts";
import { createLegibilityTracker, GpuLegibilityMeter, meteredPoints } from "../src/engine/legibilityMeter.ts";
import { CanvasWatch } from "../src/engine/page/canvasWatch.ts";
import { Readback } from "../src/engine/primitives.ts";

{
  test("scroll-adaptive legibility guarantees >= 4.5:1 WCAG AA across dark, light, coral, gold, and checkerboard scenes", () => {
    const scenes = [
      ["Dark Plasma + Gold Wave", [[7, 25, 29], [16, 48, 54], [202, 148, 30], [184, 132, 24]], 0.18],
      ["Pure Daylight White", [[255, 255, 255], [248, 250, 252], [240, 242, 246]], 0.3],
      ["Dark Alpine Card on Light UI", [[29, 62, 114], [43, 125, 233], [13, 27, 42]], 0.3],
      ["Shibuya + Citrus Split", [[11, 16, 38], [26, 11, 46], [0, 229, 255], [255, 81, 47], [255, 224, 0]], 0.3],
      ["Mid-Luminance Sunset Coral", [[44, 30, 90], [200, 75, 107], [255, 123, 84]], 0.3],
      ["High-Variance Checkerboard", [[24, 27, 34], [243, 244, 246], [24, 27, 34], [243, 244, 246]], 0.18],
      ["Half-and-Half Split", [[255, 255, 255], [255, 255, 255], [9, 11, 16], [9, 11, 16]], 0.18],
      ["Pure OLED Black", [[7, 9, 14], [10, 12, 18]], 0.18],
    ];

    for (const [name, samples, baseTintAlpha] of scenes) {
      const res = solveAdaptiveLegibility(samples, { baseTintAlpha });
      assert.ok(
        res.worstContrast >= 4.8,
        `${name}: worst-case WCAG contrast ${res.worstContrast.toFixed(2)}:1 < 4.8:1`,
      );
      assert.ok(
        res.scrimAlpha >= 0 && res.scrimAlpha <= 0.85,
        `${name}: scrimAlpha ${res.scrimAlpha} out of [0, 0.85]`,
      );
    }
  });

  test("anti-flash regressions: gold plasma crest and 2-of-10 card gaps never flash dark glass to white", () => {
    const alpine = solveAdaptiveLegibility(
      [
        [29, 62, 114],
        [13, 27, 42],
      ],
      { baseTintAlpha: 0.3, previousPolarity: "dark" },
    );
    assert.equal(alpine.polarity, "light");
    assert.equal(alpine.scrimAlpha, 0);

    const goldCrest = solveAdaptiveLegibility(
      [
        [206, 162, 42],
        [198, 150, 36],
      ],
      { baseTintAlpha: 0.18, previousPolarity: "light" },
    );
    assert.equal(goldCrest.polarity, "light");
    assert.ok(goldCrest.worstContrast >= 4.8);

    const gap = [
      [11, 16, 38],
      [26, 11, 46],
      [26, 11, 46],
      [44, 30, 90],
      [11, 16, 38],
      [26, 11, 46],
      [44, 30, 90],
      [200, 75, 107],
      [244, 245, 247],
      [244, 245, 247],
    ];
    const cardGap = solveAdaptiveLegibility(gap, { baseTintAlpha: 0.3, previousPolarity: "light" });
    assert.equal(cardGap.polarity, "light");
  });

  test("a polarity commits at once when the scene itself changed, as a theme switch does", () => {
    const { state } = stabilizePolarity({ committed: null, candidate: null, candidateSince: null }, "light", 0);
    assert.equal(stabilizePolarity(state, "dark", 5, 0).committed, "dark");
  });

  test("temporal polarity dwell prevents rapid chatter across scroll boundaries", () => {
    let state = { committed: null, candidate: null, candidateSince: null };
    const init = stabilizePolarity(state, "light", 0);
    assert.equal(init.committed, "light");
    state = init.state;

    const step1 = stabilizePolarity(state, "dark", 100);
    assert.equal(step1.committed, null);
    assert.equal(step1.state.committed, "light");
    state = step1.state;

    const step2 = stabilizePolarity(state, "dark", 260);
    assert.equal(step2.committed, null);
    state = step2.state;

    const step3 = stabilizePolarity(state, "dark", 100 + DEFAULT_POLARITY_DWELL_MS);
    assert.equal(step3.committed, "dark");
    assert.equal(step3.state.committed, "dark");
  });

  test("glass with fills and faint text on it asks for more contrast, and gets it", () => {
    for (const grey of [40, 100, 140, 200]) {
      const samples = [[grey, grey, grey]];
      const usual = solveAdaptiveLegibility(samples);
      const more = solveAdaptiveLegibility(samples, { contrast: 6.5 });
      assert.ok(usual.worstContrast >= 5 && more.worstContrast >= 6.5, `${grey}: ${usual.worstContrast} ${more.worstContrast}`);
      assert.equal(more.polarity, usual.polarity, "it is the same text, on more of a scrim");
      assert.ok(more.scrimAlpha >= usual.scrimAlpha);
    }
  });

  test("glass that asks for a contrast gets it under light text from what the shader draws, not from a guess", async () => {
    const { GLSL_PANE } = await import("../src/shaders/pane.ts");
    assert.match(GLSL_PANE, /VEIL = 0\.1255;[^]*vec3\(VEIL, 0\.961, -0\.361\), dark\)[^]*mix\(0\.95, 1\.07, dark\)[^]*VEIL \+ 0\.953 \* mix\(vec3\(luma\(c\)\), c, 1\.115\)/);
    const drawn = (page, glass, { scrimRgb, scrimAlpha }) => {
      const c = page.map((v) => v / 255);
      const y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
      return c.map((v, i) => {
        const seen = glass === "clear" ? 0.1255 + 0.953 * (y + 1.115 * (v - y)) : 0.1255 + y * (0.961 - 0.361 * y) + 1.07 * (v - y);
        return 255 * Math.min(1, Math.max(0, seen)) * (1 - scrimAlpha) + scrimRgb[i] * scrimAlpha;
      });
    };
    const pages = [[147, 78, 43], [125, 66, 55], [96, 218, 148], [253, 191, 60], [1, 178, 211], [32, 20, 88]];
    for (const glass of ["regular", "clear"]) {
      for (const page of pages) {
        const solved = solveAdaptiveLegibility([page], { contrast: 7.2, baseTintAlpha: glass === "clear" ? 0.08 : 0.24, forcedPolarity: "light", glass });
        const white = 1.05 / (relativeLuminance(drawn(page, glass, solved)) + 0.05);
        assert.ok(white >= 7.19, `${glass} over ${page}: ${white.toFixed(2)}`);
      }
    }
    const dim = 0.3;
    const dimmed = pages.map((page) => page.map((v) => v * (1 - dim)));
    for (const glass of ["regular", "clear"]) {
      dimmed.forEach((page, i) => {
        const solved = solveAdaptiveLegibility([page], { contrast: 7.2, forcedPolarity: "light", glass, dim });
        const seen = drawn(pages[i], glass, { scrimRgb: [0, 0, 0], scrimAlpha: dim });
        const under = seen.map((v, c) => v * (1 - solved.scrimAlpha) + solved.scrimRgb[c] * solved.scrimAlpha);
        const white = 1.05 / (relativeLuminance(under) + 0.05);
        assert.ok(white >= 7.19 && (solved.scrimAlpha === 0 || white < 7.6), `${glass} over ${pages[i]}, dimmed: ${white.toFixed(2)}`);
      });
    }
    assert.equal(solveAdaptiveLegibility([[14, 18, 28]], { contrast: 7.2, glass: "regular" }).scrimAlpha, 0);
    const bright = [[250, 250, 252], [206, 196, 210], [237, 178, 213]];
    const asked = { contrast: 7.2, baseTintAlpha: 0.24 };
    assert.deepEqual(solveAdaptiveLegibility(bright, { ...asked, glass: "regular" }), solveAdaptiveLegibility(bright, asked));
  });
}

describe("legibility-meter", () => {
  const RECT = { left: 100, top: 100, width: 200, height: 60 };
  const LOOK = { baseTintAlpha: 0.24 };
  const FRAME = 1000 / 60;

  function fakeGpu(grey) {
    const names = { SYNC_STATUS: "status", SIGNALED: "signaled" };
    const gpu = { grey, waits: 0, open: 0, asked: 0, picked: 0, finish: () => syncs.forEach((sync) => (sync.done = true)) };
    const syncs = new Set();
    let bound = null;
    const special = {
      readPixels(_x, _y, width, height, _format, _type, to) {
        if (typeof to === "number") {
          gpu.asked += 1;
          bound.data = Uint8Array.from({ length: 4 * width * height }, (_, i) => (i % 4 === 3 ? 255 : gpu.grey));
        }
        else {
          gpu.waits += 1;
          to.forEach((_, i) => (to[i] = i % 4 === 3 ? 255 : gpu.grey));
        }
      },
      createBuffer: () => ((gpu.open += 1), {}),
      deleteBuffer: () => (gpu.open -= 1),
      bindBuffer: (_target, buffer) => (bound = buffer),
      getBufferSubData: (_target, _offset, to) => ((gpu.picked += 1), to.set(bound.data)),
      fenceSync() {
        const sync = { done: false };
        syncs.add(sync);
        return sync;
      },
      deleteSync: (sync) => syncs.delete(sync),
      getSyncParameter: (sync) => (sync.done ? names.SIGNALED : "unsignaled"),
      getProgramParameter: () => true,
      getExtension: () => ({}),
      isContextLost: () => false,
      checkFramebufferStatus: () => "complete",
      FRAMEBUFFER_COMPLETE: "complete",
      ...names,
    };
    const gl = new Proxy(special, { get: (target, name) => target[name] ?? (/^[A-Z]/.test(String(name)) ? name : () => ({})) });
    return Object.assign(gpu, { gl, syncs });
  }

  const pageOf = (scene, theme = 0, version = scene) => ({
    texture: {}, width: 1000, height: 800, maxLod: 8, version, scene, theme,
    box: { x: 0, y: 0, w: 1000, h: 800 }, isBlind: () => false,
  });

  test("in a tall pane that asks for contrast, no bright stripe fits between the points", () => {
    const sidebar = { width: 270, height: 700 };
    const gap = (points) => {
      const rows = [...new Set(points.map(([, y]) => y))].sort((a, b) => a - b);
      return Math.max(...rows.slice(1).map((y, i) => y - rows[i])) * sidebar.height;
    };
    assert.equal(meteredPoints(sidebar, true).length, 16);
    assert.ok(gap(meteredPoints(sidebar, true)) < 90);
    const square = meteredPoints({ width: 200, height: 200 }, true);
    assert.deepEqual(meteredPoints(sidebar, false), square);
    assert.deepEqual(square[0], [0.15, 0.15]);
    assert.ok(Math.abs(square[15][0] - 0.85) < 1e-9 && Math.abs(square[15][1] - 0.85) < 1e-9);
  });

  function setUp(grey) {
    const gpu = fakeGpu(grey);
    const meter = new GpuLegibilityMeter(gpu.gl, {});
    const tracker = createLegibilityTracker();
    const look = (page, now, options = LOOK) => {
      const result = meter.sample(tracker, page, RECT, now, options);
      meter.send();
      return result;
    };
    return { gpu, meter, tracker, look };
  }

  test("the first look at the page behind some glass holds up no frame", () => {
    const { gpu, look } = setUp(10);
    for (let i = 0; i < 5; i++) assert.equal(look(pageOf(1), i * FRAME), null);
    assert.deepEqual([gpu.waits, gpu.asked], [0, 1], "it waited for the GPU, or asked again");
    gpu.finish();
    assert.equal(look(pageOf(1), 6 * FRAME).polarity, "light");
    assert.equal(gpu.waits, 0);
  });

  test("while glass moves, answers stay on the GPU, unless they are about a page the glass has not seen", (t) => {
    t.after(() => (Readback.held = false));
    const { gpu, look } = setUp(10);
    Readback.held = true;
    look(pageOf(1, 0, 1), 0);
    gpu.finish();
    assert.equal(look(pageOf(1, 0, 1), FRAME).polarity, "light", "the first look can't wait");
    look(pageOf(1, 0, 2), 200);
    gpu.finish();
    for (let now = 220; now < 600; now += FRAME) assert.equal(look(pageOf(1, 0, 2), now).polarity, "light");
    assert.deepEqual([gpu.asked, gpu.picked], [2, 1], "it fetched the second answer in the middle of a movement");
    gpu.grey = 245;
    look(pageOf(2, 0, 3), 620);
    assert.deepEqual([gpu.asked, gpu.picked, gpu.open], [3, 1, 1], "what was behind it before is asked about no more");
    gpu.finish();
    assert.equal(look(pageOf(2, 0, 3), 640).polarity, "dark", "another page can't wait either");
    look(pageOf(2, 0, 4), 900);
    gpu.finish();
    look(pageOf(2, 0, 4), 920);
    assert.equal(gpu.picked, 2);
    Readback.held = false;
    look(pageOf(2, 0, 4), 940);
    assert.deepEqual([gpu.picked, gpu.open], [3, 0], "it is fetched once the glass stands still");
  });

  test("answers that have piled up while glass moved are fetched one a frame", (t) => {
    t.after(() => (Readback.held = false));
    const { gpu, meter } = setUp(10);
    const trackers = Array.from({ length: 3 }, createLegibilityTracker);
    const frame = (version, now, asking = trackers) => {
      for (const tracker of asking) meter.sample(tracker, pageOf(1, 0, version), RECT, now, LOOK);
      meter.send();
      gpu.finish();
    };
    frame(1, 0);
    frame(1, FRAME);
    Readback.held = true;
    trackers.forEach((tracker, i) => frame(2, 200 + i * FRAME, [tracker]));
    assert.deepEqual([gpu.asked, gpu.picked], [4, 1]);
    Readback.held = false;
    for (const picked of [2, 3, 4]) {
      frame(2, 250 + picked);
      assert.equal(gpu.picked, picked);
    }
  });

  test("while glass moves, a canvas counts as moving and its picture stays on the GPU", (t) => {
    t.after(() => (Readback.held = false));
    const { gl, ...gpu } = fakeGpu(10);
    const taken = [];
    const watch = new CanvasWatch(() => {
      const picture = new Readback(gl, 2, 2);
      return { take: () => { const pixels = picture.take(); if (pixels) taken.push(pixels); return pixels; }, dispose() {} };
    });
    const canvas = {};
    Readback.held = true;
    for (let i = 0; i < 100; i++) {
      assert.equal(watch.moves(canvas, 1), true);
      gpu.finish();
    }
    assert.equal(taken.length, 0);
    Readback.held = false;
    let frames = 0;
    while (watch.moves(canvas, 1) && frames < 100) {
      gpu.finish();
      frames += 1;
    }
    assert.ok(taken.length >= 4 && frames < 100, "one that has stopped is found out afterwards");
  });

  test("all the glass on a page is one question and one answer a frame", () => {
    const { gpu, meter } = setUp(245);
    const trackers = Array.from({ length: 9 }, createLegibilityTracker);
    const frame = (now) => {
      const results = trackers.map((t, i) => meter.sample(t, pageOf(1), { ...RECT, top: 60 * i }, now, LOOK));
      meter.send();
      return results;
    };
    frame(0);
    gpu.finish();
    assert.ok(frame(FRAME).every((result) => result?.polarity === "dark"));
    assert.deepEqual([gpu.asked, gpu.picked, gpu.open], [1, 1, 0]);
  });

  test("glass that stands still over a page that does too asks nothing more", () => {
    const { gpu, look } = setUp(10);
    for (let now = 0; now < 1000; now += FRAME) {
      look(pageOf(1), now);
      gpu.finish();
    }
    assert.equal(gpu.asked, 1);
  });

  test("another page behind the glass turns its text once the GPU has the answer", () => {
    const { gpu, tracker, look } = setUp(10);
    look(pageOf(1), 0);
    gpu.finish();
    look(pageOf(1), FRAME);
    gpu.grey = 245;
    assert.equal(look(pageOf(2), 500).polarity, "light", "until then it keeps the old one");
    assert.equal(tracker.waiting, true, "and the engine keeps running for it");
    gpu.finish();
    assert.equal(look(pageOf(2), 520).polarity, "dark");
    assert.equal(tracker.cut, true, "which it takes without a fade");
    assert.equal(tracker.waiting, false);
    assert.equal(gpu.waits, 0);
  });

  test("scrolling asks every 120 ms, turns the text after a while, and keeps the engine running for none of it", () => {
    const { gpu, tracker, look } = setUp(10);
    let polarity;
    for (let now = 0, frame = 0; now < 1000; now += FRAME, frame++) {
      if (now > 300) gpu.grey = 245;
      polarity = look(pageOf(1, 0, frame), now)?.polarity;
      if (now > 100) assert.equal(tracker.waiting, false);
      gpu.finish();
    }
    assert.ok(gpu.asked >= 6 && gpu.asked <= 9, `asked ${gpu.asked} times`);
    assert.equal(gpu.waits, 0);
    assert.equal(polarity, "dark");
  });

  test("text that has yet to make up its mind when the scrolling stops still turns", () => {
    const { gpu, look } = setUp(10);
    look(pageOf(1, 0, 1), 0);
    gpu.finish();
    look(pageOf(1, 0, 1), FRAME);
    gpu.grey = 245;
    let polarity;
    for (let now = 200; now < 800; now += FRAME) {
      polarity = look(pageOf(1, 0, 2), now).polarity;
      gpu.finish();
    }
    assert.equal(polarity, "dark");
  });

  test("another theme is answered in the same frame", () => {
    const { gpu, tracker, look } = setUp(10);
    look(pageOf(1), 0);
    gpu.finish();
    look(pageOf(1), FRAME);
    gpu.grey = 245;
    assert.equal(look(pageOf(2, 1), 40).polarity, "dark");
    assert.equal(tracker.cut, true);
  });

  test("a menu that opens knows its text colour on its first frame", () => {
    const { look } = setUp(245);
    assert.equal(look(pageOf(1), 0, { ...LOOK, atOnce: true }).polarity, "dark");
  });

  test("a question asked of a lost context is forgotten, not waited for", () => {
    const { gpu, tracker, look } = setUp(10);
    look(pageOf(1), 0);
    const next = new GpuLegibilityMeter(gpu.gl, {});
    next.sample(tracker, pageOf(1), RECT, 500, LOOK);
    next.send();
    gpu.finish();
    assert.equal(next.sample(tracker, pageOf(1), RECT, 520, LOOK).polarity, "light");
  });

  test("glass that leaves before the answer leaves nothing behind", () => {
    const { gpu, tracker, look } = setUp(10);
    look(pageOf(1), 0);
    tracker.question.forget();
    assert.deepEqual([gpu.open, gpu.syncs.size, tracker.question, tracker.waiting], [0, 0, null, false]);
  });

  test("glass on its way to another page of light gets the answer while it moves, and never waits for the GPU", (t) => {
    t.after(() => (Readback.held = false));
    const { gpu, look } = setUp(10);
    look(pageOf(1), 0);
    gpu.finish();
    assert.equal(look(pageOf(1), 200).polarity, "light");
    Readback.held = true;
    gpu.grey = 250;
    const ahead = { ...LOOK, isAhead: true };
    assert.equal(look(pageOf(1, 0, 2), 400, ahead).polarity, "light");
    assert.equal(look(pageOf(1, 0, 2), 400 + FRAME, ahead).polarity, "light", "the GPU isn't done");
    gpu.finish();
    assert.equal(look(pageOf(1, 0, 2), 400 + 2 * FRAME, ahead).polarity, "dark");
    assert.equal(gpu.waits, 0);
  });
});

{
  globalThis.getComputedStyle = () => ({ color: "rgb(0, 0, 0)" });
  const { AdaptiveInk } = await import("../src/engine/layers/shared.ts");

  const DARK_PAGE = { polarity: "light", scrimRgb: [8, 10, 16], scrimAlpha: 0.5 };
  const LIGHT_PAGE = { polarity: "dark", scrimRgb: [255, 255, 255], scrimAlpha: 0.4 };
  const HERE = { left: 100, top: 0, width: 200, height: 44 };
  const THERE = { left: 0, top: 0, width: 800, height: 44 };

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
}
