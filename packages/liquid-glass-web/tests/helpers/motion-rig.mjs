/**
 * Drives the real control layers in Node: fake element, real pointer handlers, a clock the test owns.
 *
 * The element sits outside the viewport, so a layer moves its springs and returns before it draws.
 * Reading private springs is confined to the `look` functions here.
 */

const media = { reduced: false, dark: false };
/** Flips an OS setting mid-test. */
export const setReducedMotion = (on) => {
  media.reduced = on;
};

globalThis.window ??= Object.assign(new EventTarget(), {
  innerWidth: 1000,
  innerHeight: 800,
  devicePixelRatio: 2,
  matchMedia: (query) => ({
    get matches() {
      if (query.includes("prefers-reduced-motion")) return media.reduced;
      return query.includes("dark") ? media.dark : false;
    },
    addEventListener() {},
    removeEventListener() {},
  }),
});
globalThis.document ??= { createElement: () => fakeCanvas() };
globalThis.getComputedStyle ??= (element) => ({
  scale: "none",
  translate: "none",
  color: "rgb(0, 0, 0)",
  boxSizing: "border-box",
  get width() {
    return `${element.width}px`;
  },
  get height() {
    return `${element.height}px`;
  },
});

const fakeCanvas = () => ({
  width: 0,
  height: 0,
  style: {},
  classList: { add() {}, contains: () => false },
  getContext: () => ({ clearRect() {} }),
});

const OFFSCREEN_TOP = 5000;
const GL = { isContextLost: () => true };

class FakeElement extends EventTarget {
  dataset = {};
  style = { scale: "", translate: "" };
  constructor(width, height) {
    super();
    this.width = width;
    this.height = height;
  }
  get offsetWidth() {
    return this.width;
  }
  get offsetHeight() {
    return this.height;
  }
  getBoundingClientRect() {
    const { width, height } = this;
    return { left: 0, top: OFFSCREEN_TOP, right: width, bottom: OFFSCREEN_TOP + height, width, height };
  }
  setPointerCapture() {}
}

function pointerEvent(type, timeStamp, x, y, extra) {
  const event = new Event(type, { cancelable: true });
  const props = { pointerId: 1, pointerType: "touch", button: 0, clientX: x, clientY: OFFSCREEN_TOP + y, ...extra };
  for (const [key, value] of Object.entries({ timeStamp, ...props })) Object.defineProperty(event, key, { value });
  return event;
}

export class MotionRig {
  now = 1000;
  running = false;

  /** `create(element, canvas)` returns the layer; `look(layer, rig)` what a person would see of it. */
  constructor({ width, height, create, look }) {
    this.element = new FakeElement(width, height);
    this.layer = create(this.element, fakeCanvas());
    this.look = look;
    this.layer.listen(new AbortController().signal);
    this.frame(16);
    this.settle();
  }

  see() {
    return this.look(this.layer, this);
  }

  /** One frame `ms` after the last. */
  frame(ms = 1000 / 120) {
    this.now += ms;
    this.running = this.layer.render({ now: this.now, dpr: 2, gl: GL });
    return this.see();
  }

  /** Frames for `ms`; returns what was seen on each. */
  run(ms, step = 1000 / 120) {
    const seen = [];
    for (let left = ms; left > 1e-6; left -= step) seen.push(this.frame(Math.min(step, left)));
    return seen;
  }

  /** Frames until the layer goes idle; how long that took, or Infinity if it never does. */
  settle(limit = 6000) {
    const start = this.now;
    while (this.now - start < limit) {
      this.frame();
      if (!this.running) return this.now - start;
    }
    return Infinity;
  }

  fire(type, x = 0, extra = {}) {
    this.x = x;
    this.element.dispatchEvent(pointerEvent(type, this.now, x, this.element.height / 2, extra));
  }
  down(x) {
    this.fire("pointerdown", x);
  }
  move(x) {
    this.fire("pointermove", x);
  }
  up(x = this.x) {
    this.fire("pointerup", x);
    this.fire("lostpointercapture", x);
  }
  cancel(x = this.x) {
    this.fire("pointercancel", x);
    this.fire("lostpointercapture", x);
  }

  /** Moves the held pointer to `x` at a steady speed, a frame at a time. */
  drag(x, ms, step = 1000 / 120) {
    const from = this.x;
    const frames = Math.max(1, Math.round(ms / step));
    const seen = [];
    for (let i = 1; i <= frames; i++) {
      this.move(from + ((x - from) * i) / frames);
      seen.push(this.frame(step));
    }
    return seen;
  }

  resize(width, height = this.element.height) {
    this.element.width = width;
    this.element.height = height;
  }
}

// ---------------------------------------------------------------------------
// The controls, held by a parent that stores what they report
// ---------------------------------------------------------------------------

const { SliderLayer, SwitchLayer } = await import("../../src/engine/layers/sliderSwitchLayer.ts");
const { TabBarLayer } = await import("../../src/engine/layers/tabBarLayer.ts");
const { ButtonLayer } = await import("../../src/engine/layers/buttonLayer.ts");

/**
 * Mounts `Layer` with `props`. `accept` is the parent: it turns a reported value into the props it
 * passes back, or null when it refuses.
 */
function mount(Layer, { width, height, props, report, accept, look, placed }) {
  const calls = [];
  const rig = new MotionRig({
    width,
    height,
    look,
    create: (element, canvas) => {
      placed?.(element);
      return new Layer(element, canvas, props);
    },
  });
  rig.calls = calls;
  rig.props = props;
  rig.set = (next) => {
    rig.props = { ...rig.props, ...next };
    rig.layer.setOptions(rig.props);
  };
  if (!report) return rig;
  rig.set({
    [report]: (value) => {
      calls.push(value);
      const next = accept(value);
      if (next) rig.set(next);
    },
  });
  rig.settle();
  return rig;
}

export function slider({ width = 156, value = 50, accept = (v) => ({ value: v }), ...props } = {}) {
  return mount(SliderLayer, {
    width,
    height: 44,
    props: { value, min: 0, max: 100, onValueCommit: () => {}, ...props },
    report: "onValueChange",
    accept,
    look: (layer) => layer.pose(layer.element.getBoundingClientRect()),
  });
}

export function toggle({ checked = false, accept = (v) => ({ checked: v }), ...props } = {}) {
  return mount(SwitchLayer, {
    width: 63,
    height: 44,
    props: { checked, ...props },
    report: "onCheckedChange",
    accept,
    look: (layer) => ({ at: layer.value.value, lift: layer.lift.spring.value }),
  });
}

export function tabBar({ width = 352, height = 60, rtl = false, accept = (i) => ({ selected: i }), ...props } = {}) {
  /** The buttons as a page lays them out: evenly, from the right on a right-to-left one. */
  const page = { rtl, element: null, count: props.count ?? 4 };
  const slot = (index) => {
    const wide = (page.element.width - 8) / page.count;
    const left = 4 + wide * (page.rtl ? page.count - 1 - index : index);
    return { getBoundingClientRect: () => ({ left, right: left + wide, width: wide }) };
  };
  const rig = mount(TabBarLayer, {
    width,
    height,
    props: { count: page.count, selected: 0, slot, ...props },
    report: "onSelect",
    accept,
    placed: (element) => (page.element = element),
    look: (layer) => ({
      x: layer.pill.x.value + layer.pill.drift.value,
      center: layer.pill.x.value,
      width: layer.pill.width.value,
      stretch: layer.pill.stretch.value,
      squash: layer.pill.squash.value,
      lift: layer.lift.spring.value,
      lit: layer.hover.value,
      hovered: layer.hovered,
      glow: layer.bar.glow.value,
    }),
  });
  const { set } = rig;
  rig.set = (next) => {
    page.count = next.count ?? page.count;
    set(next);
  };
  rig.turn = (toRtl) => (page.rtl = toRtl);
  return rig;
}

export function button({ width = 120, height = 44, ...props } = {}) {
  return mount(ButtonLayer, {
    width,
    height,
    props,
    look: (layer) => ({ scale: Number(layer.element.style.scale.split(" ")[0]) || 1, glow: layer.touch?.light.amount ?? 0 }),
  });
}

const { TouchDriver } = await import("../../src/engine/touch.ts");

/** A pressable piece of glass, without the layer that draws it. */
export function pressable({ width = 120, height = 44 } = {}) {
  const element = new FakeElement(width, height);
  const driver = new TouchDriver(element, () => {});
  let now = 1000;
  return {
    element,
    driver,
    fire: (type, x, y, target = window, extra = {}) =>
      target.dispatchEvent(pointerEvent(type, now, x, y, extra)),
    run(ms, step = 1000 / 120) {
      for (let left = ms; left > 1e-6; left -= step) driver.advance((now += Math.min(step, left)));
      return Number(element.style.scale.split(" ")[0]) || 1;
    },
    /** Like the engine: frames only while there is something to move. */
    untilIdle() {
      while (driver.active) driver.advance((now += 1000 / 120));
    },
    wait: (ms) => (now += ms),
  };
}
