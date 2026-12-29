// Bugs found in the 3.0 engine that need no browser to catch. The pixels are checked in
// scripts/verify-cross-browser.mjs.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { insideWindow } from "../src/engine/layers/shared.ts";
import { ContextCache, GlProgram, StyledPrograms } from "../src/engine/primitives.ts";

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const css = read("../src/styles/styles.css");

test("ContextCache rebuilds after a restored context, which is the same object with nothing in it", () => {
  const gl = {};
  let builds = 0;
  const cache = new ContextCache((_gl, vertex) => ({ id: ++builds, vertex, dispose() {} }));
  const before = {};
  const first = cache.get(gl, before);
  assert.equal(cache.get(gl, before), first, "a live context keeps its build");
  const after = {};
  const second = cache.get(gl, after);
  assert.equal(second.vertex, after, "a recompiled vertex shader means the old programs are gone");
  assert.equal(cache.get(gl, after), second);
  assert.equal(builds, 2);
});

test("labels the engine draws are hidden without touching color, which the focus ring uses", () => {
  const hidden = [...css.matchAll(/([^{}]+)\{([^{}]*-webkit-text-fill-color: transparent[^{}]*)\}/g)];
  assert.ok(hidden.some(([, selector]) => /\.sklo-tab\b/.test(selector) && /\.sklo-segment\b/.test(selector)));
  for (const [, selector, body] of hidden) {
    assert.doesNotMatch(body, /(?<![-\w])color:\s*transparent/, `${selector.trim()} must keep its color`);
  }
});

test("text polarity comes from the glass it lies on, not from glass around that", () => {
  for (const polarity of ["dark", "light"]) {
    assert.match(css, new RegExp(`^\\.sklo-glass-surface\\[data-fg="${polarity}"\\] \\{[^}]*(?<![-\\w])color:`, "m"));
  }
  assert.doesNotMatch(css, /\[data-fg="\w+"\] \.sklo-/, "a reading reaches into the controls inside");
});

/** Enough of WebGL2 to link programs; `linked` says when the compiler is done. */
function compilerStub({ parallel }) {
  const calls = [];
  const gl = {
    linked: false,
    calls,
    LINK_STATUS: 1,
    SIGNALED: 2,
    getExtension: () => (parallel ? {} : null),
    isContextLost: () => false,
    createShader: () => ({}),
    programs: [],
    createProgram: () => gl.programs[gl.programs.push({}) - 1],
    fenceSync: () => ({}),
    getSyncParameter: () => (gl.linked ? gl.SIGNALED : 0),
    clientWaitSync: () => calls.push("waited for the compiler"),
    getProgramParameter(program, name) {
      if (name === gl.LINK_STATUS) calls.push("waited for the compiler");
      return name === gl.LINK_STATUS || (typeof gl.linked === "function" ? gl.linked(program) : gl.linked);
    },
  };
  for (const name of ["shaderSource", "compileShader", "attachShader", "linkProgram", "flush", "deleteShader", "deleteSync"]) {
    gl[name] = () => {};
  }
  return gl;
}

for (const parallel of [true, false]) {
  test(`${parallel ? "Chrome and WebKit" : "Firefox"}: glass never waits for a shader to compile, and draws with the build it has`, async () => {
    const nextPoll = () => new Promise((resolve) => setTimeout(resolve, 130));
    const gl = compilerStub({ parallel });
    const vertex = {};
    const programs = new StyledPrograms((context, vs, variant) => new GlProgram(context, vs, variant("void main() {}")));

    assert.equal(programs.pick(gl, vertex, false), null, "nothing to draw with yet");
    assert.equal(GlProgram.compiling, true);
    assert.equal(GlProgram.queueBlocked, !parallel, "only Firefox has to hold every GL call");
    gl.linked = true;
    await nextPoll();
    assert.deepEqual({ ...programs.pick(gl, vertex, false), programs: 0 }, { programs: 0, styled: false, settled: true });

    const waits = gl.calls.length;
    gl.linked = false;
    const standIn = programs.pick(gl, vertex, true);
    if (parallel) assert.deepEqual({ ...standIn, programs: 0 }, { programs: 0, styled: false, settled: false });
    else assert.equal(standIn, null, "the last frame stays up");
    assert.equal(gl.calls.length, waits, "asking for the styled build did not wait for it");
    gl.linked = true;
    await nextPoll();
    assert.equal(programs.pick(gl, vertex, true).styled, true);
    assert.equal(GlProgram.compiling, false);
  });
}

test("controls on a page turn to glass together, once the last of their shaders is ready", () => {
  const done = new Set();
  const gl = compilerStub({ parallel: true });
  gl.linked = (program) => done.has(program);
  const build = () => new StyledPrograms((context, vs) => new GlProgram(context, vs, "void main() {}"));
  const [bar, slider, late] = [build(), build(), build()];
  const vertex = {};
  assert.equal(bar.pick(gl, vertex, false), null);
  assert.equal(slider.pick(gl, vertex, false), null);
  const [first, second] = gl.programs;
  done.add(first);
  assert.equal(bar.pick(gl, vertex, false), null, "the bar waits for the slider");
  done.add(second);
  assert.ok(bar.pick(gl, vertex, false));
  assert.ok(slider.pick(gl, vertex, false));
  assert.equal(late.pick(gl, vertex, false), null);
  assert.ok(bar.pick(gl, vertex, false), "glass already in use never goes back to waiting");
  done.add(gl.programs[2]);
  assert.ok(late.pick(gl, vertex, false));
});

test("a glass canvas ends at the sides of the window, on the pixel grid it was on", () => {
  globalThis.document ??= {};
  document.documentElement = { clientWidth: 390 };
  assert.deepEqual(insideWindow(20, 300, 2), [20, 300], "inside, nothing changes");
  assert.deepEqual(insideWindow(-48, 432, 2), [0, 390]);
  for (const density of [1, 1.25, 1.5, 2, 3]) {
    const [left, right] = insideWindow(-48.3, 431.7, density);
    assert.ok(left > -0.02 && left < 1 / density, `starts at ${left} at ${density}x`);
    assert.ok(right < 390.02 && right > 390 - 1 / density, `ends at ${right} at ${density}x`);
    for (const cut of [left + 48.3, 431.7 - right]) {
      assert.ok(Math.abs(cut * density - Math.round(cut * density)) < 1e-6, `${cut * density} px cut at ${density}x`);
    }
  }
});
