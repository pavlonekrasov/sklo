import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.resolve(__dirname, "../src");

test("Single-context WebGL2 engine enforces 128 px canvas quantization, 60-frame shrink hysteresis, separable frost, and WebKit Bug 267291 recovery", () => {
  const engineSrc = readFileSync(path.join(srcDir, "engine/glassEngine.ts"), "utf8");
  const canvasSrc = readFileSync(path.join(srcDir, "engine/sharedCanvas.ts"), "utf8");
  const frostSrc = readFileSync(path.join(srcDir, "engine/frost.ts"), "utf8");
  const layoutSrc = readFileSync(path.join(srcDir, "core/gpuLayout.ts"), "utf8");
  const blurShaderSrc = readFileSync(path.join(srcDir, "shaders/blur.ts"), "utf8");

  assert.match(layoutSrc, /GPU_CANVAS_STEP\s*=\s*128/, "gpuLayout must quantize GL canvas to 128px steps");
  assert.match(canvasSrc, /SHRINK_HYSTERESIS_FRAMES\s*=\s*60/, "SharedCanvas must keep 60-frame shrink hysteresis");
  assert.match(canvasSrc, /gl\.disable\(gl\.DITHER\)/, "SharedCanvas must disable GL dithering (Rule W8)");
  assert.match(engineSrc, /visibilitychange/, "GlassEngine must repaint on visibilitychange (WebKit Bug 267291)");
  assert.match(engineSrc, /pageshow/, "GlassEngine must repaint on bfcache pageshow");
  assert.match(canvasSrc, /webglcontextlost/, "SharedCanvas must recover from WebGL context loss");
  assert.match(frostSrc, /FRAG_SHRINK/, "a wide blur must run on a smaller copy");
  assert.match(blurShaderSrc, /uniform vec2 uTaps\[/, "the blur must take its weights from gaussianTaps()");
});
