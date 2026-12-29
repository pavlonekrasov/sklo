// The page's one GL canvas and the engine's loop, on a fake context and a clock of their own.
import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";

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
/** Those that were asked for WebGL2, and how many canvases there are of any kind. */
let canvases = [];
let made = 0;
globalThis.window ??= globalThis;
globalThis.document ??= {};
document.createElement = () => ((made += 1), new FakeCanvas());

globalThis.document.documentElement ??= {};
globalThis.window.addEventListener ??= () => {};
document.addEventListener ??= () => {};
globalThis.MutationObserver ??= class {
  observe() {}
};
let frames = [];
globalThis.requestAnimationFrame = (run) => frames.push(run);
globalThis.cancelAnimationFrame = () => (frames = []);

const { GlassEngine } = await import("../src/engine/glassEngine.ts");
const { SharedCanvas } = await import("../src/engine/sharedCanvas.ts");

let log;
const open = () => new SharedCanvas(() => log.push("lost"), () => log.push("back"));
const lose = (canvas) => canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));

beforeEach(() => {
  available = true;
  canvases = [];
  log = [];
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

/** Runs the frames the engine asks for until it stops asking; returns how many there were. */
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

    // Let go while it is lost: WebKit reports an error for every late delete.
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
