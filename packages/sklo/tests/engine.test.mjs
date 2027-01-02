import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import { readFileSync } from "node:fs";
import { isIosWebKit, VSyncPhaseTracker } from "../src/core/index.ts";
import { AnalyticalSpring, AnalyticalSpringSpec, appleRubberBand, computeLiquidFlex, computeTactilePress, sliderEndSymbolScale } from "../src/core/spring.ts";
import { lineMiddle, wrapText } from "../src/engine/fieldPainter.ts";
import { insideWindow } from "../src/engine/layers/shared.ts";
import { ContextCache, GlProgram, StyledPrograms } from "../src/engine/primitives.ts";
import { acquireProMotion120Hz, createProMotionController, getProMotionStatus } from "../src/engine/proMotion.ts";
import * as shaders from "../src/shaders/index.ts";

{
  test("AnalyticalSpring is step-size invariant between 60 Hz and 120 Hz (< 1e-4 error)", () => {
    for (const spec of [
      new AnalyticalSpringSpec(1.0, 0.35),
      new AnalyticalSpringSpec(0.65, 0.32),
      new AnalyticalSpringSpec(0.82, 0.36),
    ]) {
      const s60 = new AnalyticalSpring(1e-6, 1e-5);
      const s120 = new AnalyticalSpring(1e-6, 1e-5);
      s60.reset(0);
      s120.reset(0);
      s60.target(100, spec);
      s120.target(100, spec);

      for (let i = 0; i < 30; i++) {
        s60.advance(1 / 60);
        s120.advance(1 / 120);
        s120.advance(1 / 120);
        assert.ok(
          Math.abs(s60.value - s120.value) < 1e-4,
          `step invariance mismatch at frame ${i}: 60Hz=${s60.value}, 120Hz=${s120.value}`,
        );
      }

      s60.advance(5);
      assert.equal(s60.isSettled, true);
      assert.equal(s60.value, 100);
      assert.equal(s60.velocity, 0);
    }
  });

  test("computeLiquidFlex stretches on positive acceleration and adds directional center drift", () => {
    const spec = { minScale: 0.75, maxScale: 1.15, scalePoints: 100, normalization: 2500 };
    const accel = computeLiquidFlex(1200, 300, 96, 62, spec);
    assert.ok(accel.scaleX > 1, `expected stretchX > 1, got ${accel.scaleX}`);
    assert.ok(accel.scaleY < 1, `expected squashY < 1, got ${accel.scaleY}`);
    assert.ok(accel.driftPx < 0, `leading edge drift expected negative for +v stretch, got ${accel.driftPx}`);

    const extreme = computeLiquidFlex(1e6, 500, 96, 62, spec);
    assert.ok(extreme.scaleX < spec.maxScale + 0.15 && Number.isFinite(extreme.scaleX));
  });

  test("computeTactilePress swells compact controls more than large panels and shears on drag", () => {
    const btn = computeTactilePress(0, 0, 1, 56, 56);
    const card = computeTactilePress(0, 0, 1, 240, 180);
    assert.ok(btn.scaleX > 1.15 && card.scaleX > 1 && btn.scaleX > card.scaleX);

    const dragged = computeTactilePress(40, 0, 1, 80, 44);
    assert.ok(dragged.scaleX > dragged.scaleY, "horizontal drag stretches X and squashes Y");
    assert.ok(dragged.shiftX > 0 && Math.abs(dragged.shiftY) < 1e-6);

    assert.ok(appleRubberBand(100, 50) > 0 && appleRubberBand(100, 50) < 50);
    assert.equal(sliderEndSymbolScale(0), 1);
    assert.ok(sliderEndSymbolScale(0.1) > 1);
    assert.equal(sliderEndSymbolScale(0.8), 1);
  });

  test("every shader is complete GLSL ES 3.00", () => {
    const sources = Object.entries(shaders).filter(([name]) => /^(FRAG|VERT)_/.test(name));
    assert.ok(sources.length > 0);
    for (const [name, src] of sources) {
      assert.ok(src.startsWith("#version 300 es\n"), `${name} must start with its version`);
      assert.ok(src.includes("void main()"), `${name} must define main()`);
      assert.doesNotMatch(src, /undefined|\$\{|#include/, `${name} must have all its parts`);
    }
  });

  test("shaders read textures every WebGL2 device can filter", () => {
    assert.match(shaders.FRAG_GLASS, /texture\(uField, [^;]+\* 2\.0 - 1\.0\)[^;]+uFieldRange/);
  });
}

{
  test("a line of text stands on whole pixels, as the browser's own does", () => {
    const [up, down] = [16.18, 3.77];
    const baseline = (ratio) => +(lineMiddle(20, up, down, ratio) + (up - down) / 2).toFixed(6);
    assert.equal(baseline(1), 26);
    assert.equal(baseline(2), 26);
    for (const ratio of [1, 1.25, 1.5, 2, 3]) {
      const pixels = baseline(ratio) * ratio;
      assert.ok(Math.abs(pixels - Math.round(pixels)) < 1e-4, `${ratio}: ${pixels}`);
    }
  });

  const wrap = (text, room) => wrapText(text, room, (line) => line.length).map((line) => line.trimEnd());

  test("the text of a field breaks between words, where it no longer fits", () => {
    assert.deepEqual(wrap("one two three", 7), ["one two", "three"]);
    assert.deepEqual(wrap("one two", 100), ["one two"]);
  });

  test("a break in the text is a break, and an empty line stays one", () => {
    assert.deepEqual(wrap("one\n\ntwo", 100), ["one", "", "two"]);
  });

  test("a word that is too long has a line of its own, and none is lost", () => {
    assert.deepEqual(wrap("a incomprehensible b", 6), ["a", "incomprehensible", "b"]);
    assert.deepEqual(wrap("incomprehensible", 6), ["incomprehensible"]);
  });
}

{
  test("VSyncPhaseTracker detects 60 Hz cap vs native 120 Hz, enforces work budget, and tracks effective Hz", () => {
    const tracker = new VSyncPhaseTracker();

    let t = 1000;
    for (let i = 0; i < 8; i++) {
      tracker.recordRaf(t);
      tracker.recordWorkMs(1.8);
      t += 16.67;
    }
    const snap60 = tracker.snapshot();
    assert.ok(Math.abs(snap60.rafPeriodMs - 16.67) < 0.05, `expected ~16.67 ms, got ${snap60.rafPeriodMs}`);
    assert.equal(snap60.needsMidpoint, true);

    const plan = tracker.nextMidpointTarget(t, t + 1.5);
    assert.equal(plan.reason, "ok");
    assert.ok(plan.targetAt !== null && Math.abs(plan.targetAt - (t + 8.335)) < 0.05);

    const late = tracker.nextMidpointTarget(t, t + 15.2);
    assert.equal(late.targetAt, null);
    assert.equal(late.reason, "too-late");

    tracker.recordRaf(t + 500);
    assert.ok(Math.abs(tracker.snapshot().rafPeriodMs - 16.67) < 0.05);

    let p = 2000;
    for (let i = 0; i < 6; i++) {
      tracker.recordRaf(p);
      tracker.recordMidpoint(p + 8.33, p + 8.33);
      p += 16.67;
    }
    const snap120 = tracker.snapshot();
    assert.ok(snap120.effectiveHz >= 110 && snap120.effectiveHz <= 130, `expected ~120 Hz, got ${snap120.effectiveHz}`);

    for (let i = 0; i < 12; i++) tracker.recordWorkMs(9.0);
    const overBudget = tracker.nextMidpointTarget(p, p + 2.0);
    assert.equal(overBudget.targetAt, null);
    assert.equal(overBudget.reason, "over-budget");

    tracker.reset();
    let hi = 3000;
    for (let i = 0; i < 8; i++) {
      tracker.recordRaf(hi);
      tracker.recordWorkMs(1.2);
      hi += 8.33;
    }
    const native120 = tracker.snapshot();
    assert.equal(native120.needsMidpoint, false);
    assert.equal(tracker.nextMidpointTarget(hi, hi + 1.0).reason, "native-high-hz");
  });

  test("createProMotionController paces phase-locked MessageChannel midpoint frames and cleans up cleanly", async () => {
    const ctrl = createProMotionController({ forceIos: true });
    try {
      assert.equal(ctrl.status().enabled, false);
      assert.equal(ctrl.status().boosting, false);
      assert.equal(ctrl.status().desynchronized, false);

      ctrl.setEnabled(true);
      assert.equal(ctrl.status().desynchronized, true);

      const now = performance.now();
      ctrl.recordRaf(now - 33.34);
      ctrl.recordRaf(now - 16.67);
      ctrl.recordRaf(now);
      ctrl.recordWork(1.0);

      let firedAt = 0;
      await new Promise((resolve, reject) => {
        const failTimer = setTimeout(() => reject(new Error("Midpoint tick did not fire within 250 ms")), 250);
        ctrl.notifyActivity(now, (actualAt) => {
          clearTimeout(failTimer);
          firedAt = actualAt;
          resolve();
        });
      });

      const elapsed = firedAt - now;
      assert.ok(elapsed >= 5 && elapsed <= 200, `midpoint should fire after ~8.33 ms delay, got ${elapsed.toFixed(2)} ms`);
      assert.equal(ctrl.status().midpointTicks, 1);
      assert.equal(ctrl.status().boosting, true);

      let cancelledFired = false;
      const t2 = performance.now();
      ctrl.recordRaf(t2);
      ctrl.notifyActivity(t2, () => {
        cancelledFired = true;
      });
      ctrl.recordRaf(t2 + 16.67);
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(cancelledFired, false, "real rAF arrival must cancel stale pending midpoint");

      for (let i = 0; i < 12; i++) ctrl.recordWork(10.0);
      const t3 = performance.now();
      ctrl.notifyActivity(t3, () => {
        assert.fail("over-budget midpoint should not fire");
      });
      assert.ok(ctrl.status().skippedOverBudget >= 1);

      ctrl.pause();
      assert.equal(ctrl.status().boosting, false);
    } finally {
      ctrl.dispose();
    }
    assert.equal(ctrl.status().enabled, false);
    assert.equal(ctrl.status().desynchronized, false);
  });

  test("120 Hz stays off under Reduce Motion, and follows the setting while it is in use", () => {
    let reduce = true;
    const changed = new Set();
    const listeners = new Set();
    const before = ["window", "navigator"].map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
    const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
    define("navigator", { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15", maxTouchPoints: 5 });
    define("window", {
      matchMedia: (query) => ({
        get matches() {
          return query === "(prefers-reduced-motion: reduce)" && reduce;
        },
        addEventListener: (_, listener) => changed.add(listener),
        removeEventListener: (_, listener) => changed.delete(listener),
      }),
      addEventListener: (type) => listeners.add(type),
      removeEventListener: (type) => listeners.delete(type),
    });
    const set = (next) => {
      reduce = next;
      for (const listener of changed) listener();
    };
    try {
      const release = acquireProMotion120Hz();
      assert.equal(getProMotionStatus().enabled, false, "off when the setting is on from the start");
      assert.deepEqual([...listeners], [], "and it listens for no touches");
      set(false);
      assert.equal(getProMotionStatus().enabled, true, "on once the setting is turned off");
      assert.ok(listeners.has("touchstart"));
      set(true);
      assert.equal(getProMotionStatus().enabled, false, "off again when it is turned on");
      assert.deepEqual([...listeners], []);
      set(false);
      release();
      assert.equal(getProMotionStatus().enabled, false, "off once nobody wants it");
      assert.equal(changed.size, 0, "and it no longer watches the setting");
    } finally {
      for (const [name, descriptor] of before) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else delete globalThis[name];
      }
    }
  });

  test("ProMotion defaults off and detects iOS WebKit", () => {
    assert.equal(getProMotionStatus().enabled, false);
    assert.equal(
      isIosWebKit("Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1", 5),
      true,
    );
    assert.equal(isIosWebKit("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/158.0.0.0", 0), false);
  });
}

{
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
}

{
  const VIEWPORT = 7;

  class FakeCanvas extends EventTarget {
    #width = 300;
    height = 150;
    resizes = 0;
    get width() {
      return this.#width;
    }
    set width(px) {
      this.#width = px;
      this.resizes += 1;
    }
    getContext(type) {
      if (type !== "webgl2") return null;
      if (!canvases.includes(this)) canvases.push(this);
      if (!available) return null;
      return (this.gl ??= new Proxy({}, {
        get: (_, name) => {
          if (name === "isContextLost") return () => false;
          if (name === "MAX_VIEWPORT_DIMS") return VIEWPORT;
          if (name === "getParameter") return (what) => (what === VIEWPORT ? [4096, 4096] : 4096);
          if (name === "getExtension" || name === "fenceSync") return () => null;
          if (/^create/.test(name)) return () => ({});
          if (/Parameter$|Status$/.test(name)) return () => true;
          return /^[A-Z_0-9]+$/.test(name) ? 1 : () => null;
        },
      }));
    }
  }
  let available = true;
  let canvases = [];
  let made = 0;
  let frames = [];

  const { GlassEngine } = await import("../src/engine/glassEngine.ts");
  const { SharedCanvas } = await import("../src/engine/sharedCanvas.ts");

  let log;
  let savedGlobals;
  const open = () => new SharedCanvas(() => log.push("lost"), () => log.push("back"));
  const lose = (canvas) => canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));

  describe("shared-canvas", () => {
    beforeEach(() => {
      savedGlobals = ["window", "document", "MutationObserver", "requestAnimationFrame", "cancelAnimationFrame"].map(
        (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)],
      );
      available = true;
      canvases = [];
      log = [];
      frames = [];
      globalThis.window = globalThis;
      globalThis.document = {
        createElement: () => ((made += 1), new FakeCanvas()),
        documentElement: {},
        addEventListener: () => {},
      };
      globalThis.window.addEventListener ??= () => {};
      globalThis.MutationObserver = class {
        observe() {}
      };
      globalThis.requestAnimationFrame = (run) => frames.push(run);
      globalThis.cancelAnimationFrame = () => (frames = []);
    });

    afterEach(() => {
      for (const [name, descriptor] of savedGlobals) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else delete globalThis[name];
      }
    });

    test("grows at once, and shrinks only after sixty frames that needed less", () => {
      const shared = open();
      const [canvas] = canvases;
      shared.target(500, 200);
      assert.deepEqual([canvas.width, canvas.height], [512, 256]);
      const before = canvas.resizes;
      for (let i = 0; i < 59; i++) shared.target(100, 100);
      assert.deepEqual([canvas.width, canvas.height], [512, 256], "the large frame is still among the last sixty");
      shared.target(100, 100);
      assert.deepEqual([canvas.width, canvas.height], [128, 128]);
      assert.equal(canvas.resizes - before, 1, "resized once");
    });

    test("every copy goes straight to the glass, however slow the ones before it were", () => {
      const shared = open();
      shared.target(200, 100);
      let clock = 0;
      const now = mock.method(performance, "now", () => (clock += 50));
      const before = made;
      const from = [];
      const to = { drawImage: (source, ...rect) => from.push([source, ...rect]) };
      for (let i = 0; i < 5; i++) shared.present(to, 200, 100);
      now.mock.restore();
      assert.equal(made, before, "no other canvas in between");
      for (const copy of from) assert.deepEqual(copy, [canvases[0], 0, 28, 200, 100, 0, 0, 200, 100]);
    });

    test("a lost context comes back, or is replaced after a second, and an old one no longer matters", () => {
      mock.timers.enable({ apis: ["setTimeout"] });
      try {
        const shared = open();
        const first = canvases[0];
        lose(first);
        assert.equal(shared.lost, true);
        first.dispatchEvent(new Event("webglcontextrestored"));
        assert.equal(shared.lost, false);
        mock.timers.tick(5000);
        assert.equal(canvases.length, 1, "restored in time, so not replaced");
        assert.deepEqual(log, ["lost", "back"]);

        lose(first);
        available = false;
        mock.timers.tick(1000);
        assert.equal(shared.lost, true, "none to be had yet");
        available = true;
        mock.timers.tick(4000);
        assert.equal(shared.lost, false);
        assert.deepEqual(log, ["lost", "back", "lost", "back"]);
        const { tools } = shared;
        first.dispatchEvent(new Event("webglcontextrestored"));
        lose(first);
        assert.equal(shared.tools, tools);
        assert.equal(shared.lost, false);
      } finally {
        mock.timers.reset();
      }
    });

    function runFrames(most = 1000) {
      let ran = 0;
      for (; frames.length > 0 && ran < most; ran++) {
        mock.timers.tick(16);
        const due = frames;
        frames = [];
        assert.equal(due.length, 1, "one frame at a time");
        due[0](ran * 16);
      }
      return ran;
    }

    test("the loop goes on while a layer moves, stops 0.6 s later, and survives a layer that throws", () => {
      let clock = 0;
      const now = mock.method(performance, "now", () => clock);
      mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
      const tick = mock.timers.tick.bind(mock.timers);
      mock.timers.tick = (ms) => ((clock += ms), tick(ms));
      try {
        const engine = GlassEngine.get();
        const page = { busy: false, read: () => null, reset: () => log.push("page let go"), stats: () => ({}), destroy: () => log.push("page gone") };
        engine.page = page;
        let moving = 20;
        let drawn = 0;
        const broken = { render() { throw new Error("no"); }, reset() {} };
        let slow = 0;
        const layer = {
          render() {
            drawn += 1;
            clock += slow;
            return moving-- > 0;
          },
          reset: () => log.push("layer let go"),
        };
        const leave = [engine.addLayer(broken), engine.addLayer(layer)];
        const ran = runFrames();
        assert.ok(ran >= 20 + 600 / 16 - 1 && ran <= 20 + 600 / 16 + 2, `${ran} frames`);
        assert.equal(drawn, ran);
        assert.equal(engine.getTelemetry().fps, 0);

        moving = 3;
        slow = 700;
        engine.wake();
        assert.ok(runFrames() > 3, "a slow frame doesn't stop what is moving");
        slow = 0;

        lose(canvases[0]);
        assert.deepEqual(log, ["page let go", "layer let go"]);
        engine.wake();
        assert.equal(frames.length, 0, "nothing to draw with");
        canvases[0].dispatchEvent(new Event("webglcontextrestored"));
        assert.equal(frames.length, 1, "draws again by itself");

        page.busy = true;
        assert.equal(runFrames(200), 200, "a video behind the glass keeps it going");
        page.read = () => {
          throw new Error("no such page");
        };
        const before = drawn;
        assert.equal(runFrames(5), 5, "and so does a page that can't be read");
        assert.equal(drawn, before + 5, "over which glass is still drawn, as frost");
        for (const stop of leave) stop();
        assert.equal(frames.length, 0, "no glass, no loop");
        assert.equal(log.at(-1), "page gone");
      } finally {
        delete mock.timers.tick;
        mock.timers.reset();
        now.mock.restore();
      }
    });
  });
}

{
  const { glass } = await import("../src/engine/glass.ts");

  function makeElement(initialClasses = [], initialDataset = {}) {
    const classes = new Set(initialClasses);
    const listeners = new Map();
    const children = [];
    const el = {
      dataset: { ...initialDataset },
      style: {},
      parentElement: null,
      children,
      classList: {
        add: (c) => classes.add(c),
        remove: (c) => classes.delete(c),
        contains: (c) => classes.has(c),
      },
      prepend: (node) => {
        node.parentNode = el;
        children.unshift(node);
      },
      removeChild: (node) => {
        const i = children.indexOf(node);
        if (i >= 0) children.splice(i, 1);
      },
      addEventListener: (type, fn, opts) => {
        let set = listeners.get(type);
        if (!set) listeners.set(type, (set = new Set()));
        set.add(fn);
        opts?.signal?.addEventListener("abort", () => set.delete(fn));
      },
      removeEventListener: (type, fn) => {
        listeners.get(type)?.delete(fn);
      },
      dispatchEvent: (event) => {
        for (const fn of listeners.get(event.type) ?? []) fn(event);
        return !event.defaultPrevented;
      },
      getBoundingClientRect: () => ({ left: 0, top: 0, right: 120, bottom: 44, width: 120, height: 44 }),
      listenerCount: (type) => listeners.get(type)?.size ?? 0,
    };
    return el;
  }

  describe("glass() vanilla attachment", () => {
    let savedGlobals;
    let mediaState;
    let mediaListeners;
    let observers;
    let pageColor;
    let createdCanvases;

    const triggerMedia = (query, matches) => {
      mediaState[query] = matches;
      for (const fn of mediaListeners.get(query) ?? []) fn({ matches });
    };

    beforeEach(() => {
      savedGlobals = [
        "window",
        "document",
        "WebGL2RenderingContext",
        "MutationObserver",
        "ResizeObserver",
        "getComputedStyle",
        "requestAnimationFrame",
        "cancelAnimationFrame",
      ].map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);

      mediaState = {};
      mediaListeners = new Map();
      observers = [];
      pageColor = "rgb(10, 12, 18)";
      createdCanvases = [];

      const makeCanvas = () => {
        const c = new EventTarget();
        const canvasClasses = new Set();
        c.width = 0;
        c.height = 0;
        c.className = "";
        c.classList = {
          add: (name) => canvasClasses.add(name),
          remove: (name) => canvasClasses.delete(name),
          contains: (name) => canvasClasses.has(name),
        };
        c.style = {};
        c.attrs = {};
        c.parentNode = null;
        c.setAttribute = (k, v) => (c.attrs[k] = v);
        c.remove = () => c.parentNode?.removeChild(c);
        c.getContext = (type) => {
          if (type === "2d") return { clearRect() {}, drawImage() {} };
          if (type !== "webgl2") return null;
          return (c.gl ??= new Proxy({}, {
            get: (_, name) => {
              if (name === "isContextLost") return () => false;
              if (name === "getParameter") return () => 4096;
              if (name === "getExtension" || name === "fenceSync") return () => null;
              if (/^create/.test(name)) return () => ({});
              if (/Parameter$|Status$/.test(name)) return () => true;
              return /^[A-Z_0-9]+$/.test(name) ? 1 : () => null;
            },
          }));
        };
        createdCanvases.push(c);
        return c;
      };

      globalThis.WebGL2RenderingContext = class {};
      globalThis.window = {
        devicePixelRatio: 1,
        addEventListener() {},
        removeEventListener() {},
        matchMedia: (query) => ({
          get matches() {
            return mediaState[query] === true;
          },
          addEventListener: (_type, fn, opts) => {
            let set = mediaListeners.get(query);
            if (!set) mediaListeners.set(query, (set = new Set()));
            set.add(fn);
            opts?.signal?.addEventListener("abort", () => set.delete(fn));
          },
          removeEventListener: (_type, fn) => {
            mediaListeners.get(query)?.delete(fn);
          },
        }),
      };
      globalThis.document = {
        documentElement: { clientWidth: 1024, clientHeight: 768 },
        body: {},
        createElement: () => makeCanvas(),
        addEventListener() {},
        removeEventListener() {},
      };
      globalThis.getComputedStyle = () => ({ backgroundColor: "rgb(255, 255, 255)", color: pageColor });
      globalThis.MutationObserver = class {
        disconnected = false;
        constructor(cb) {
          this.cb = cb;
          observers.push(this);
        }
        observe() {}
        disconnect() {
          this.disconnected = true;
        }
      };
      globalThis.ResizeObserver = class {
        observe() {}
        disconnect() {}
      };
      globalThis.requestAnimationFrame = () => 1;
      globalThis.cancelAnimationFrame = () => {};
    });

    afterEach(() => {
      for (const [name, descriptor] of savedGlobals) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else delete globalThis[name];
      }
    });

    test("attaches WebGL2 glass, updates in place, switches tiers, and cleans up with zero leaks", () => {
      const el = makeElement();
      const handle = glass(el, { variant: "regular", refraction: 0.9 });

      assert.equal(handle.tier, "webgl2");
      assert.equal(el.classList.contains("sklo-glass-surface"), true);
      assert.equal(el.children.length, 1);
      assert.equal(el.children[0].className, "sklo-gl-canvas");
      assert.equal(el.children[0].attrs["aria-hidden"], "true");

      const selectBlocked = new Event("selectstart", { cancelable: true });
      el.dispatchEvent(selectBlocked);
      assert.equal(selectBlocked.defaultPrevented, true);

      const canvasesBefore = createdCanvases.length;
      handle.update({ variant: "clear", refraction: 0.7, selectable: true });
      assert.equal(handle.tier, "webgl2");
      assert.equal(createdCanvases.length, canvasesBefore);
      assert.equal(el.listenerCount("selectstart"), 0);

      handle.update({ engine: "frost" });
      assert.equal(handle.tier, "frost");
      assert.equal(el.dataset.glassMode, "frost");
      assert.equal(el.dataset.fg, "dark");

      handle.update({ engine: "auto", adaptiveContrast: false, optics: { foreground: "light" } });
      assert.equal(handle.tier, "webgl2");
      assert.equal(el.dataset.glassMode, undefined);
      assert.equal(el.dataset.fg, "light");

      handle.destroy();
      assert.equal(el.children.length, 0);
      assert.equal(el.classList.contains("sklo-glass-surface"), false);
      assert.equal(el.dataset.glassMode, undefined);
      assert.equal(el.dataset.fg, undefined);
      assert.equal(el.listenerCount("selectstart"), 0);
      for (const set of mediaListeners.values()) assert.equal(set.size, 0);

      assert.doesNotThrow(() => {
        handle.update({ variant: "tinted" });
        handle.destroy();
      });
    });

    test("preserves existing sklo-glass-surface class and data-fg attribute on destroy", () => {
      const el = makeElement(["sklo-glass-surface"], { fg: "dark" });
      const handle = glass(el, { engine: "frost", adaptiveContrast: false, optics: { foreground: "light" } });
      assert.equal(el.dataset.fg, "light");
      handle.destroy();
      assert.equal(el.classList.contains("sklo-glass-surface"), true);
      assert.equal(el.dataset.fg, "dark");
    });

    test("live OS accessibility toggles switch between WebGL2 and CSS frost with adaptive page ink", () => {
      pageColor = "rgb(245, 247, 250)";
      const el = makeElement();
      const handle = glass(el, { variant: "regular" });
      assert.equal(handle.tier, "webgl2");

      triggerMedia("(prefers-reduced-transparency: reduce)", true);
      assert.equal(handle.tier, "frost");
      assert.equal(el.dataset.glassMode, "frost");
      assert.equal(el.dataset.fg, "light");
      const frostObserver = observers.at(-1);
      assert.equal(frostObserver.disconnected, false);

      triggerMedia("(prefers-reduced-transparency: reduce)", false);
      assert.equal(handle.tier, "webgl2");
      assert.equal(el.dataset.glassMode, undefined);
      assert.equal(frostObserver.disconnected, true);

      handle.destroy();
    });

    test("returns a safe frost no-op handle when document is unavailable", () => {
      delete globalThis.document;
      const handle = glass({});
      assert.equal(handle.tier, "frost");
      assert.doesNotThrow(() => {
        handle.update({ variant: "clear" });
        handle.destroy();
      });
    });
  });
}
