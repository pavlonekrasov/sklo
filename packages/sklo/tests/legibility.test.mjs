import assert from "node:assert/strict";
import test from "node:test";

import {
  DEFAULT_POLARITY_DWELL_MS,
  solveAdaptiveLegibility,
  stabilizePolarity,
} from "../src/core/index.ts";
import { relativeLuminance } from "../src/core/color.ts";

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
  // Dark Alpine card over daylight UI flips cleanly to light text on dark glass
  const alpine = solveAdaptiveLegibility(
    [
      [29, 62, 114],
      [13, 27, 42],
    ],
    { baseTintAlpha: 0.3, previousPolarity: "dark" },
  );
  assert.equal(alpine.polarity, "light");
  assert.equal(alpine.scrimAlpha, 0);

  // Moving bright gold plasma crest must stay light-on-dark
  const goldCrest = solveAdaptiveLegibility(
    [
      [206, 162, 42],
      [198, 150, 36],
    ],
    { baseTintAlpha: 0.18, previousPolarity: "light" },
  );
  assert.equal(goldCrest.polarity, "light");
  assert.ok(goldCrest.worstContrast >= 4.8);

  // 2-of-10 white gap samples between dark cards must never glitch polarity to dark-on-white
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

  // Brief dark foreground observation at t=100ms does not commit immediately
  const step1 = stabilizePolarity(state, "dark", 100);
  assert.equal(step1.committed, null);
  assert.equal(step1.state.committed, "light");
  state = step1.state;

  // Still below 220ms dwell at t=260ms
  const step2 = stabilizePolarity(state, "dark", 260);
  assert.equal(step2.committed, null);
  state = step2.state;

  // Commits cleanly once dwell >= DEFAULT_POLARITY_DWELL_MS (220ms)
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
  /** Dark glass over one colour of the page, as the shader has it, with a scrim over that. */
  const drawn = (page, glass, { scrimRgb, scrimAlpha }) => {
    const c = page.map((v) => v / 255);
    const y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    return c.map((v, i) => {
      const seen = glass === "clear" ? 0.1255 + 0.953 * (y + 1.115 * (v - y)) : 0.1255 + y * (0.961 - 0.361 * y) + 1.07 * (v - y);
      return 255 * Math.min(1, Math.max(0, seen)) * (1 - scrimAlpha) + scrimRgb[i] * scrimAlpha;
    });
  };
  // Behind the menu of /lab/choices?backdrop=ribbon, where white was down to 4.0:1 and the red row to 3.5:1.
  const pages = [[147, 78, 43], [125, 66, 55], [96, 218, 148], [253, 191, 60], [1, 178, 211], [32, 20, 88]];
  for (const glass of ["regular", "clear"]) {
    for (const page of pages) {
      const solved = solveAdaptiveLegibility([page], { contrast: 7.2, baseTintAlpha: glass === "clear" ? 0.08 : 0.24, forcedPolarity: "light", glass });
      const white = 1.05 / (relativeLuminance(drawn(page, glass, solved)) + 0.05);
      assert.ok(white >= 7.19, `${glass} over ${page}: ${white.toFixed(2)}`);
    }
  }
  // A modal panel dims the page, and the engine draws that over its glass. So it needs less of a scrim, and gets no more.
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
  // A dark page needs no more than the glass itself, and dark text gets what it always got.
  assert.equal(solveAdaptiveLegibility([[14, 18, 28]], { contrast: 7.2, glass: "regular" }).scrimAlpha, 0);
  const bright = [[250, 250, 252], [206, 196, 210], [237, 178, 213]];
  const asked = { contrast: 7.2, baseTintAlpha: 0.24 };
  assert.deepEqual(solveAdaptiveLegibility(bright, { ...asked, glass: "regular" }), solveAdaptiveLegibility(bright, asked));
});
