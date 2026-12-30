import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("library CSS enforces -webkit-backdrop-filter order, no mask-mode: luminance, and all 4 a11y media queries", () => {
  const css = readFileSync(new URL("../src/styles/styles.css", import.meta.url), "utf8").replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );

  // Every backdrop-filter declaration block must have -webkit-backdrop-filter before backdrop-filter
  const rules = css.split("}");
  for (const rule of rules) {
    if (!/(?<!-webkit-)backdrop-filter/.test(rule)) continue;
    const wk = rule.indexOf("-webkit-backdrop-filter");
    const std = rule.search(/(?<!-webkit-)backdrop-filter/);
    assert.ok(
      wk >= 0 && std > wk,
      `Every rule using backdrop-filter must put -webkit-backdrop-filter before backdrop-filter:\n${rule.trim()}`,
    );
  }

  // Rule W1: never rely on CSS mask-mode: luminance
  assert.equal(/mask-mode\s*:\s*luminance/.test(css), false, "mask-mode: luminance is forbidden (Rule W1)");

  // All 4 accessibility media queries must be honored
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /prefers-reduced-transparency:\s*reduce/);
  assert.match(css, /prefers-contrast:\s*more/);
  assert.match(css, /forced-colors:\s*active/);

  // They make every pane light until a script has given it an ink. A dark page's own text would vanish on that.
  for (const setting of ["prefers-reduced-transparency: reduce", "prefers-contrast: more"]) {
    const block = css.slice(css.indexOf("{", css.lastIndexOf(`(${setting})`)));
    assert.match(block.slice(0, block.search(/\n}/)), /\.sklo-glass-surface:not\(\[data-fg\]\) \{ color: rgb\(10 12 18/, setting);
  }

  // Shared GL canvases must never intercept pointer events
  assert.match(
    css,
    /\.sklo-gl-canvas\s*\{[^}]*pointer-events:\s*none/s,
    ".sklo-gl-canvas must set pointer-events: none",
  );

  // ScrollEdge tint uses flat background + alpha mask (avoids Chromium color-mix oklch hue drop)
  assert.equal(
    /color-mix\(in oklch/.test(css),
    false,
    "styles.css must not use color-mix(in oklch, ...) on scroll edge tint",
  );
});

test("controls blur what is behind them only as a fallback, never while they wait for the engine", () => {
  const css = readFileSync(new URL("../src/styles/styles.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const blurred = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, , body]) => /backdrop-filter:[^;]*blur\(/.test(body))
    .flatMap(([, selectors]) => selectors.split(",").map((selector) => selector.trim()))
    .filter((selector) => !selector.startsWith(".sklo-scroll-edge"));
  // `:where` adds no weight, so Reduce Transparency and Increase Contrast can still turn it off.
  assert.deepEqual(blurred, ['.sklo-glass-surface:where([data-glass-mode="frost"])']);
});
