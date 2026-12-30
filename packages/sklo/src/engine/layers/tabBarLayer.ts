/**
 * Tab bars and segmented controls: a bar of glass, its labels, and the pill that marks the selected
 * one. Under a finger the pill lifts into a droplet that bends and magnifies what it passes over.
 */

import { PointerSpeed, projectFlick } from "../../core/gesture.ts";
import { NEUTRAL_LOOK, steer, type GlassLook } from "../../core/look.ts";
import { touchLightGain } from "../../core/material.ts";
import { clamp, clamp01, lerp, ramp } from "../../core/math.ts";
import type { GlassActivePillStyle } from "../../core/presets.ts";
import {
  AnalyticalSpring,
  AnalyticalSpringSpec,
  advanceAll,
  allSettled,
  appleRubberBand,
  computeLiquidFlex,
  lowPassAlpha,
} from "../../core/spring.ts";
import type { RgbaTuple } from "../../core/squircle.ts";
import { FRAG_TAB_LENS, FRAG_TABS, FRAG_TRACK } from "../../shaders/tabs.ts";
import { isReducedMotion } from "../capabilities.ts";
import { rasterizeChromeRow } from "../chromeTexture.ts";
import type { GlassLayerFrame } from "../glassEngine.ts";
import { isOnFrost } from "../ground.ts";
import { bindPage, type PageTexture } from "../page/backdrop.ts";
import { Box, ContextCache, GlProgram, isEmpty, LayerTexture, StyledPrograms, TargetPair } from "../primitives.ts";
import { FINGER_REACH, lightsUp } from "../touch.ts";
import { drawGlass, glassPrograms } from "./glass.ts";
import {
  ANSWER_SEC,
  AdaptiveInk,
  ControlLayer,
  HeldLift,
  MAX_DENSITY,
  Proposal,
  bindLook,
  boxUniform,
  followPress,
  isDarkAround,
  isOffscreen,
  keyOf,
  startPass,
  type LayerOptions,
} from "./shared.ts";

export interface TabBarLayerOptions extends LayerOptions {
  readonly count: number;
  readonly selected: number;
  /** Holds the droplet between the first two tabs, to look at it. */
  readonly parkedLoupe?: boolean;
  /** Only the refracting loupe lifts off the bar. */
  readonly pill?: GlassActivePillStyle;
  /** Touch light under a pressed tab (default true). */
  readonly interactive?: boolean;
  /** Swell of the pressed bar (default true). */
  readonly pressCompression?: boolean;
  /** It lies on other glass, so its track is only a fill on that. */
  readonly isFlat?: boolean;
  /** The row of tabs, in a bar that may be narrower than that. */
  readonly row?: () => HTMLElement | null;
  /** Only the selected tab is left, or is about to be, and a press isn't for a tab. */
  readonly folded?: boolean;
  readonly slot: (index: number) => HTMLElement | null;
  readonly onSelect: (index: number) => void;
}

/** A tab with this class looks selected. */
const ACTIVE = "is-active";

const tabPrograms = new StyledPrograms((gl, vertex, variant) => {
  const lens = new GlProgram(gl, vertex, variant(FRAG_TAB_LENS));
  const tabs = new GlProgram(gl, vertex, variant(FRAG_TABS));
  return {
    lens,
    tabs,
    get ready() {
      return lens.ready && tabs.ready;
    },
    dispose() {
      lens.dispose();
      tabs.dispose();
    },
  };
});

const trackPrograms = /* @__PURE__ */ new ContextCache((gl, vertex) => new GlProgram(gl, vertex, FRAG_TRACK));
/** Premultiplied, under dark and under light labels. The stylesheet has the same as `--sklo-fill`. */
const FILL = { light: [0.003, 0.004, 0.006, 0.08], dark: [0.1, 0.1, 0.1, 0.1] } as const;

// Lengths are in CSS px.
/** Room around the bar for its shadow and the lifted droplet. */
const MARGIN = 28;
/** Between the bar's edge and its tabs. */
const INSET = 4;
/** A droplet is this much larger than the pill, and shows its label this much larger. */
const LIFT_GROWTH = 16;
const LABEL_ZOOM = 0.16;
/** Strength of a label that isn't selected. */
const RESTING_INK = 0.72;
const TAP_SLOP = 6;
/** A dragged droplet goes at most this far past the last tab. */
const OVERSHOOT = 12;
/** The lens stays up until it is this close to its tab. */
const ARRIVED = 8;
/** With reduced motion a spring is where it is going after one frame. */
const AT_ONCE_SEC = 10;

const spec = (dampingRatio: number, response: number) => new AnalyticalSpringSpec(dampingRatio, response);
/** A spring as Core Animation describes it, for a mass of 1. */
const stiff = (dampingRatio: number, stiffness: number) =>
  spec(dampingRatio, (2 * Math.PI) / Math.sqrt(stiffness));

/** How the pill moves: under a finger (SwiftUI's `interactiveSpring`), and on its own to a tab. */
const DRAGGED = { x: spec(0.86, 0.15), width: spec(0.85, 0.3), bend: spec(0.9, 0.5) };
const LET_GO = { x: spec(0.85, 0.4), width: spec(0.85, 0.6), bend: spec(1, 0.5) };
const LENS_LIFT = spec(1, 0.25);
const GLOW_IN = stiff(1, 3947.8418);
const GLOW_OUT = stiff(1, 157.91367);
const SLIDE_BACK = stiff(1, 300);
const HOVER_IN = spec(1, 0.18);
const HOVER_OUT = spec(1, 0.3);

/** How far speed may stretch or squash a droplet: by shares, by px, and at what px/s². */
const FLEX = { minScale: 0.75, maxScale: 1.15, scalePoints: 100, normalization: 2500 };
/** The smallest droplets bend this much of that. */
const SMALL_BEND = 0.45;

/** Colour of the resting pill out of the colour behind it: a 3 x 4 matrix, row by row. */
type PillColor = readonly number[];
const veil = ([r, g, b]: readonly number[], share: number): PillColor => {
  const kept = 1 - share;
  return [kept, 0, 0, r * share, 0, kept, 0, g * share, 0, 0, kept, b * share];
};
const WHITE = [1, 1, 1];
const LUMA = [0.2126, 0.7152, 0.0722];
/** On a light bar the pill deepens what is behind it: 1.2 c - 0.07 luma(c) - 0.2. */
const DEEPER: PillColor = [0, 1, 2].flatMap((row) => [
  ...LUMA.map((weight, column) => (row === column ? 1.2 : 0) - 0.07 * weight),
  -0.2,
]);
/** The colour behind it: no pill. */
const CLEAR: PillColor = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
const PILL = {
  light: DEEPER,
  dark: veil(WHITE, 0.15),
  /** `activePill="solid"`: opaque, under a light label. */
  solid: veil([23 / 255, 26 / 255, 33 / 255], 1),
};
const SOLID_INK: RgbaTuple = [250 / 255, 249 / 255, 246 / 255, 0.98];

const mixed = (a: RgbaTuple, b: RgbaTuple, t: number): RgbaTuple => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t),
  lerp(a[3], b[3], t),
];

/** Where the tabs are, from the left end of the bar. */
interface TabLayout {
  readonly width: number;
  readonly height: number;
  readonly count: number;
  readonly tabWidth: number;
  readonly pillHeight: number;
  /** Centre of the first tab, and from there to the next: negative from right to left. */
  readonly first: number;
  readonly step: number;
}

function layoutOf(rect: DOMRect, count: number, mirrored: boolean): TabLayout {
  const { width, height } = rect;
  const tabWidth = Math.max(1, width - 2 * INSET) / count;
  const start = INSET + tabWidth / 2;
  return {
    width,
    height,
    count,
    tabWidth,
    pillHeight: Math.max(12, height - 2 * INSET),
    first: mirrored ? width - start : start,
    step: mirrored ? -tabWidth : tabWidth,
  };
}

const sameLayout = (a: TabLayout, b: TabLayout): boolean =>
  a.count === b.count &&
  Math.max(Math.abs(a.width - b.width), Math.abs(a.height - b.height)) <= 0.25 &&
  Math.abs(a.step - b.step) <= 0.01;

const centerOf = (layout: TabLayout, index: number): number => layout.first + index * layout.step;

/** How much of a bar whose row of tabs is `row` has folded away, 0..1. */
const foldOf = (rect: DOMRect, row: DOMRect, { tabWidth }: TabLayout): number => {
  const spare = row.width - tabWidth - 2 * INSET;
  return row === rect || spare <= 0 ? 0 : clamp01((row.width - rect.width) / spare);
};

/** The tab nearest to `x`. (`Math.max` last: just before the first tab, `Math.round` returns -0.) */
const indexAt = ({ first, step, count }: TabLayout, x: number): number =>
  Math.max(0, Math.min(Math.round((x - first) / step), count - 1));

/** How a bar this size takes a press: a small one quicker and by more, and it bounces more. */
function swellOf({ width, height }: Pick<TabLayout, "width" | "height">) {
  const [short, long] = width < height ? [width, height] : [height, width];
  const large = long < 120 ? 0 : ramp(long, 44, 160);
  const px = long < 120 ? 16 : lerp(16, 4, ramp(short, 44, 160));
  return {
    share: px / Math.max(long, 1),
    down: spec(0.625, lerp(0.262, 0.314, large)),
    up: spec(lerp(0.375, 0.6, large), lerp(0.4, 0.36, large)),
  };
}

/** Where something is, its velocity, and how fast it gains speed, each smoothed over a few frames. */
class Momentum {
  private position = 0;
  velocity = 0;
  gain = 0;

  rest(position: number): void {
    this.position = position;
    this.velocity = this.gain = 0;
  }

  /** The same motion in a layout that has changed under it. */
  carry(position: number): void {
    this.position = position;
  }

  follow(position: number, seconds: number): void {
    const share = lowPassAlpha(0.3, seconds);
    const dt = Math.max(seconds, 1e-4);
    const moved = share * (position - this.position);
    const before = Math.abs(this.velocity);
    this.position += moved;
    this.velocity += share * (moved / dt - this.velocity);
    this.gain += share * ((Math.abs(this.velocity) - before) / dt - this.gain);
  }

  hasSettled(position: number): boolean {
    const near = Math.abs(this.position - position) <= 0.01;
    return near && Math.abs(this.velocity) <= 0.1 && Math.abs(this.gain) <= 2;
  }
}

const pixels = () => new AnalyticalSpring(0.025, 0.25);
const shares = () => new AnalyticalSpring(0.001, 0.015);

interface TabDrag {
  readonly startX: number;
  /** The tab it started on, and where on it, from its centre (-0.5..0.5 of its width). */
  readonly index: number;
  readonly grip: number;
  /** Where the finger is now. */
  x: number;
  moved: boolean;
}

export class TabBarLayer extends ControlLayer<TabBarLayerOptions> {
  /** The pill: its centre, what speed does to it, and how far it has lifted off the bar. */
  private readonly pill = { x: pixels(), width: pixels(), drift: pixels(), stretch: shares(), squash: shares() };
  private readonly lift = new HeldLift();
  private readonly momentum = new Momentum();
  /** The pressed bar: it swells, lights up, lets go of that light, and gives way to a drag. */
  private readonly bar = { swell: shares(), glow: shares(), fade: shares(), slide: pixels() };
  private readonly hover = new AnalyticalSpring(0.002, 0.02);
  private readonly ink: AdaptiveInk;
  private readonly springs: readonly AnalyticalSpring[];

  private readonly targets = new TargetPair();
  private readonly labels = new LayerTexture();
  private readonly activeLabels = new LayerTexture();
  private readonly scratch = document.createElement("canvas");
  private labelsVersion = 0;
  private labelsKey = "";
  private observer: MutationObserver | null = null;

  private layout: TabLayout | null = null;
  private drag: TabDrag | null = null;
  private pressed = false;
  private readonly finger = new PointerSpeed();
  private readonly proposal = new Proposal();
  /** The tab the pill rests on, or is on its way to. */
  private shown: number;
  private hovered = -1;

  constructor(element: HTMLElement, canvas: HTMLCanvasElement, options: TabBarLayerOptions) {
    super(element, canvas, options);
    this.shown = options.selected;
    this.ink = new AdaptiveInk(element, options.foreground);
    this.pill.stretch.reset(1);
    this.pill.squash.reset(1);
    this.springs = [...Object.values(this.pill), ...Object.values(this.bar), this.lift.spring];
  }

  setOptions(next: TabBarLayerOptions): void {
    const { selected, count } = this.options;
    this.options = next;
    this.version += 1;
    if ((next.selected !== selected || next.count !== count) && !this.drag) this.show(next.selected);
    this.wake();
  }

  repaintRows(): void {
    this.labelsVersion += 1;
    this.wake();
  }

  destroy(): void {
    super.destroy();
    this.ink.leave();
  }

  protected dropPrograms(gl: WebGL2RenderingContext): void {
    glassPrograms.drop(gl);
    tabPrograms.drop(gl);
    if (this.options.isFlat) trackPrograms.drop(gl);
  }

  protected releaseGl(gl: WebGL2RenderingContext): void {
    this.targets.release(gl);
    this.labels.release(gl);
    this.activeLabels.release(gl);
  }

  // -------------------------------------------------------------------------
  // Input
  // -------------------------------------------------------------------------

  /** Whether the pill lifts into a droplet; a solid or tinted one slides instead. */
  private get lifts(): boolean {
    return (this.options.pill ?? "refracting-loupe") === "refracting-loupe";
  }

  private moveTo(x: number, width: number, how: typeof DRAGGED): void {
    this.pill.x.target(x, this.feel.of(how.x));
    this.pill.width.target(width, this.feel.of(how.width));
  }

  /** Sends the pill to a tab. */
  private show(index: number): void {
    this.shown = clamp(index, 0, Math.max(0, this.options.count - 1));
    if (this.layout) this.moveTo(centerOf(this.layout, this.shown), this.layout.tabWidth, LET_GO);
  }

  /** Keeps the droplet under the finger that drags it. */
  private track(drag: TabDrag, layout: TabLayout): void {
    const x = drag.x - this.rowOf(this.element.getBoundingClientRect()).left - drag.grip * layout.tabWidth;
    const ends = [centerOf(layout, 0), centerOf(layout, layout.count - 1)];
    const inside = clamp(x, Math.min(...ends), Math.max(...ends));
    this.moveTo(inside + appleRubberBand(x - inside, OVERSHOOT), layout.tabWidth, DRAGGED);
    this.bar.slide.reset(drag.x - drag.startX);
  }

  /** The tab a finger that lets go at `x` picks; a flick inside its first tab picks the next one. */
  private pick(drag: TabDrag, layout: TabLayout, x: number, now: number): number {
    const index = indexAt(layout, x);
    if (!drag.moved || index !== drag.index) return index;
    return clamp(indexAt(layout, x + projectFlick(this.finger.read(now))), index - 1, index + 1);
  }

  private press(layout: TabLayout, lit: boolean): void {
    if (isReducedMotion()) return;
    const { swell, glow, fade } = this.bar;
    this.pressed = true;
    if (this.lifts && !this.options.folded) this.lift.press(LENS_LIFT);
    if (this.options.pressCompression !== false) swell.target(1, this.feel.of(swellOf(layout).down));
    if (lit) glow.target(1, GLOW_IN);
    fade.reset(0);
  }

  private release(layout: TabLayout): void {
    const { swell, glow, fade, slide } = this.bar;
    if (this.pressed) {
      swell.target(0, this.feel.of(swellOf(layout).up));
      glow.target(0, GLOW_OUT);
      fade.target(1, GLOW_OUT);
    }
    this.pressed = false;
    slide.target(0, SLIDE_BACK);
    this.lift.release();
  }

  protected listen(signal: AbortSignal): void {
    const { element } = this;
    const localX = (event: PointerEvent) => event.clientX - this.rowOf(element.getBoundingClientRect()).left;
    followPress(element, signal, {
      down: (event) => {
        const { layout } = this;
        if (!layout || this.options.count < 1) return false;
        if (this.options.folded) {
          this.press(layout, lightsUp(event));
          this.wake();
          return true;
        }
        const x = localX(event);
        const index = indexAt(layout, x);
        const center = centerOf(layout, index);
        const grip = clamp((x - center) / layout.tabWidth, -0.5, 0.5);
        this.drag = { startX: event.clientX, index, grip, x: event.clientX, moved: false };
        this.finger.start(event.clientX, event.timeStamp);
        this.moveTo(center, layout.tabWidth, LET_GO);
        this.point(-1);
        this.press(layout, lightsUp(event));
        this.wake();
        return true;
      },
      move: (event) => {
        const { drag, layout } = this;
        if (!drag || !layout) return;
        drag.x = event.clientX;
        this.finger.follow(event);
        drag.moved ||= Math.abs(event.clientX - drag.startX) > TAP_SLOP;
        if (!drag.moved) return;
        this.track(drag, layout);
        this.wake();
      },
      up: (event, cancelled) => {
        const { drag, layout, options } = this;
        this.drag = null;
        if (!layout) return;
        if (!drag) {
          this.release(layout);
          this.wake();
          return;
        }
        const target = cancelled ? options.selected : this.pick(drag, layout, localX(event), event.timeStamp);
        this.show(target);
        this.release(layout);
        if (target !== options.selected) {
          this.proposal.make(ANSWER_SEC);
          options.onSelect(target);
        }
        if (event.pointerType === "mouse") this.point(this.isOver(event) ? indexAt(layout, localX(event)) : -1);
        this.wake();
      },
    });
    element.addEventListener(
      "pointermove",
      (event) => {
        if (event.pointerType === "mouse" && !this.drag && this.layout) this.point(indexAt(this.layout, localX(event)));
      },
      { passive: true, signal },
    );
    element.addEventListener("pointerleave", () => this.point(-1), { signal });
    this.watchLabels(signal);
  }

  private isOver({ clientX, clientY }: PointerEvent): boolean {
    const { left, top, right, bottom } = this.element.getBoundingClientRect();
    return clientX >= left && clientX <= right && clientY >= top && clientY <= bottom;
  }

  /** Lights up the tab under the mouse, or none (-1) as while something is dragged over them. */
  private point(index: number): void {
    if (index < 0) {
      if (this.hover.targetValue === 0) return;
      this.hover.target(0, HOVER_OUT);
    } else {
      if (index === this.hovered && this.hover.targetValue === 1) return;
      if (index !== this.hovered) this.hover.reset(0);
      this.hovered = index;
      this.hover.target(1, HOVER_IN);
    }
    this.wake();
  }

  /** Paints the labels again when anything about them changes: text, an icon, a style. */
  private watchLabels(signal: AbortSignal): void {
    if (typeof MutationObserver === "undefined") return;
    // Which tab is selected changes its class, but both looks of every label are painted already.
    const isNews = ({ target, attributeName }: MutationRecord) =>
      target !== this.element && target !== this.canvas && target !== this.options.row?.() && !(attributeName === "class" && this.slots.includes(target));
    const observer = new MutationObserver((records) => {
      if (records.some(isNews)) this.repaintRows();
    });
    observer.observe(this.element, {
      subtree: true,
      childList: true,
      characterData: true,
      attributeFilter: ["style", "class", "hidden"],
    });
    this.observer = observer;
    signal.addEventListener("abort", () => observer.disconnect());
  }

  // -------------------------------------------------------------------------
  // Motion
  // -------------------------------------------------------------------------

  private get slots(): (Node | null)[] {
    return Array.from({ length: this.options.count }, (_, index) => this.options.slot(index));
  }

  /** Whether the tabs run from right to left, as on a right-to-left page. */
  private get mirrored(): boolean {
    const { count, slot } = this.options;
    const [first, second] = count > 1 ? [slot(0), slot(1)] : [];
    return !!first && !!second && second.getBoundingClientRect().left < first.getBoundingClientRect().left;
  }

  /** What the bar at `rect` would be with all of its tabs in it. */
  private rowOf(rect: DOMRect): DOMRect {
    const row = this.options.row?.()?.getBoundingClientRect();
    return row ? new DOMRect(row.left - INSET, rect.top, row.width + 2 * INSET, rect.height) : rect;
  }

  /** Lays the tabs out in `rect`. When that changes, the labels jump to their new places and take the
   * pill along, still moving. */
  private arrange(rect: DOMRect): TabLayout {
    const { pill, momentum, layout: old } = this;
    const next = layoutOf(rect, this.options.count, this.mirrored);
    if (old && sameLayout(old, next)) return old;
    this.layout = next;
    this.drawnKey = "";
    if (old) {
      const scale = next.step / old.step;
      pill.x.remap(scale, next.first - old.first * scale);
      pill.width.remap(Math.abs(scale), 0);
      momentum.carry(pill.x.value);
      if (this.drag?.moved) this.track(this.drag, next);
    } else {
      this.shown = clamp(this.options.selected, 0, next.count - 1);
      pill.x.reset(centerOf(next, this.shown));
      pill.width.reset(next.tabWidth);
      momentum.rest(pill.x.value);
    }
    return next;
  }

  private advance(now: number, layout: TabLayout): boolean {
    const { pill, bar, momentum, lift, hover, ink, options } = this;
    const dt = this.tick(now);
    const reduced = isReducedMotion();
    const step = reduced ? AT_ONCE_SEC : dt;
    if (this.proposal.expire(dt) && !this.drag && this.shown !== options.selected) this.show(options.selected);

    const wasMoving = !pill.x.isSettled || !momentum.hasSettled(pill.x.value);
    advanceAll([pill.x, pill.width, lift.spring], step);
    advanceAll([ink.dark, hover], dt);
    lift.hold(dt, LENS_LIFT, Math.abs(pill.x.value - pill.x.targetValue) <= ARRIVED);

    // Only a droplet bends: a pill that stays on the bar slides in one piece.
    const bends = this.lifts && !reduced;
    if (!bends) momentum.rest(pill.x.value);
    else if (wasMoving) momentum.follow(pill.x.value, dt);
    const stillMoving = !pill.x.isSettled || !momentum.hasSettled(pill.x.value);
    if (!bends || wasMoving) this.bend(layout, bends && stillMoving);
    advanceAll([pill.stretch, pill.squash, pill.drift, ...Object.values(bar)], step);

    const waiting = this.proposal.open && this.shown !== options.selected;
    const held = this.drag !== null || lift.releasing || waiting;
    const still = allSettled(this.springs) && allSettled([hover, ink.dark]) && !stillMoving;
    if (!held && still) this.lastNow = 0;
    return held || !still;
  }

  /** Aims the shape of the droplet by how its speed changes: longer as it sets off, flatter as it brakes. */
  private bend(layout: TabLayout, moving: boolean): void {
    const { pill, momentum, lift, feel } = this;
    const grown = LIFT_GROWTH * lift.spring.value;
    const flex = moving
      ? computeLiquidFlex(
          momentum.gain,
          momentum.velocity,
          Math.max(pill.width.value + grown, 1),
          layout.pillHeight + grown,
          FLEX,
        )
      : { scaleX: 1, scaleY: 1, driftPx: 0 };
    const amount = feel.elasticity * lerp(SMALL_BEND, 1, ramp(layout.pillHeight, 20, 52));
    const how = feel.of(this.drag?.moved ? DRAGGED.bend : LET_GO.bend);
    pill.stretch.target(1 + (flex.scaleX - 1) * amount, how);
    pill.squash.target(1 + (flex.scaleY - 1) * amount, how);
    pill.drift.target(flex.driftPx * amount, how);
  }

  // -------------------------------------------------------------------------
  // Drawing
  // -------------------------------------------------------------------------

  /** Paints both rows of labels again when they, their size or their colour have changed. */
  private paintLabels(gl: WebGL2RenderingContext, layout: TabLayout, density: number): void {
    const { element, options, observer } = this;
    const { width, height, count } = layout;
    const size = [width, height].map((px) => Math.round(px * density));
    const key = [...size, count, layout.step > 0, this.labelsVersion, this.ink.polarity].join();
    if (key === this.labelsKey && this.labels.texture && this.activeLabels.texture) return;
    this.labelsKey = key;
    // GL mode comes first: the CSS fallback's pill and colour transition must not be baked in. The
    // second attribute shows the labels that GL mode hides.
    this.showAs("gl");
    element.dataset.glassRasterizing = "true";
    const slots = Array.from({ length: count }, (_, i) => ({
      element: options.slot(i),
      centerX: centerOf(layout, i),
      centerY: height / 2,
    }));
    const selected = slots.map((slot) => slot.element?.classList.contains(ACTIVE));
    try {
      for (const [texture, active] of [[this.labels, false], [this.activeLabels, true]] as const) {
        for (const slot of slots) slot.element?.classList.toggle(ACTIVE, active);
        rasterizeChromeRow(gl, this.scratch, texture, width, height, density, slots, () => this.repaintRows());
      }
    } finally {
      slots.forEach((slot, i) => slot.element?.classList.toggle(ACTIVE, selected[i]));
      delete element.dataset.glassRasterizing;
      observer?.takeRecords(); // that was us
    }
  }

  render(frame: GlassLayerFrame): boolean {
    const { element, ctx, options, ink } = this;
    const rect = element.getBoundingClientRect();
    if (!ctx || isEmpty(rect) || options.count < 1) return false;
    const { gl } = frame;
    const d = Math.min(frame.dpr, MAX_DENSITY);
    this.adopt(gl);
    const row = this.rowOf(rect);
    const layout = this.arrange(row);
    const moving = this.advance(frame.now, layout);
    if (isOffscreen(rect, MARGIN, MARGIN)) return moving;
    // Before the page is there, so that the compiler runs while that is being read.
    const look = options.look ?? NEUTRAL_LOOK;
    const glass = glassPrograms.pick(gl, frame.vertexShader, look.styled);
    const picked = tabPrograms.pick(gl, frame.vertexShader, look.styled);
    const track = options.isFlat ? trackPrograms.get(gl, frame.vertexShader) : null;
    if (track && isOnFrost(element)) {
      this.showAs("frost");
      this.drawnKey = "";
      return moving;
    }
    const page = this.pageBehind(frame, rect);
    if (!page) return moving;
    if (!glass || !picked || track?.ready === false) return true;

    // On a panel it has the ink of that.
    const scrim =
      track && !options.foreground
        ? ink.follow(isDarkAround(element) ? "light" : "dark")
        : ink.read(frame, page, rect, options);
    if (!scrim) return true;
    const running = moving || !glass.settled || !picked.settled || !ink.dark.isSettled || ink.waiting;
    this.paintLabels(gl, layout, d);

    const key = [
      keyOf(1, rect.left, rect.top, rect.width, rect.height, row.left - rect.left, page.box.x, page.box.y),
      page.version,
      this.version,
      this.labelsVersion,
      keyOf(3, ink.dark.value, scrim[3], d),
    ].join();
    if (!running && key === this.drawnKey) return running;
    this.drawnKey = running ? "" : key;

    const surface = this.fitCanvas(rect, MARGIN, MARGIN, d);
    const shape = this.shape(rect, row, layout, d);
    this.targets.fit(gl, surface.width, surface.height);
    if (track) this.drawTrack(gl, track, surface, shape.box, d);
    else this.drawBar(frame, glass.programs, surface, page, shape, scrim, look, d);
    this.drawTabs(frame, picked.programs, surface, page, shape, layout, look, d);
    frame.present(ctx, surface.width, surface.height);
    return running;
  }

  /** Where the bar and the pill or droplet are, in device px of the viewport. */
  private shape(rect: DOMRect, row: DOMRect, layout: TabLayout, density: number) {
    const { pill, bar, lift, options, feel } = this;
    const size = row === rect ? layout : rect;
    const swell = 1 + swellOf(size).share * bar.swell.value * feel.elasticity;
    // Dragged past its own width the bar gives way by no more than the inset.
    const pulled = clamp(bar.slide.value / rect.width, -1, 1);
    const slide = INSET * pulled * (2 - Math.abs(pulled));
    const box = new Box(
      (rect.left + rect.width / 2 + slide) * density,
      (rect.top + rect.height / 2) * density,
      rect.width * swell * density,
      rect.height * swell * density,
    );

    // The middle of the row of tabs.
    const middle = row === rect ? box.x : box.x + (row.left + row.width / 2 - rect.left - rect.width / 2) * swell * density;

    const parked = options.parkedLoupe === true && this.lifts;
    const wanted = parked ? 1 : this.lifts ? clamp(lift.spring.value, 0, 1.2) : 0;
    const lifted = wanted > 0.001 ? wanted : 0;
    const between = layout.count > 1 ? layout.first + layout.step / 2 : pill.x.value;
    const x = parked ? between : pill.x.value + pill.drift.value;
    const height = layout.pillHeight + LIFT_GROWTH * lifted;
    const lens = new Box(
      middle + (x - layout.width / 2) * swell * density,
      box.y,
      (pill.width.value + LIFT_GROWTH * lifted) * pill.stretch.value * swell * density,
      height * pill.squash.value * swell * density,
    );
    return { box, size, middle, fold: foldOf(rect, row, layout), swell, lens, lifted, height: height * density };
  }

  /** What there is of a flat bar, into side 0 of the targets. */
  private drawTrack(gl: WebGL2RenderingContext, program: GlProgram, surface: Box, box: Box, density: number): void {
    const { targets, ink } = this;
    targets.drawTo(gl, 0, surface.width, surface.height);
    startPass(program, surface, density)
      .set("uBox", box.left, box.top, box.right, box.bottom)
      .set("uFill", ...mixed(FILL.light, FILL.dark, clamp01(ink.dark.value)))
      .draw();
  }

  /** The bar's glass, into side 0 of the targets. */
  private drawBar(
    frame: GlassLayerFrame,
    program: GlProgram,
    surface: Box,
    page: PageTexture,
    { box, lens, size: { width, height } }: ReturnType<TabBarLayer["shape"]>,
    scrim: RgbaTuple,
    look: GlassLook,
    d: number,
  ): void {
    const { options, ink, bar, targets } = this;
    const lit = options.interactive === false ? 0 : bar.glow.value * touchLightGain(width, height);
    // Let go, the light runs out along the bar.
    const reach = Math.min(0.75 * Math.min(width, height), FINGER_REACH) * (1 + 3 * bar.fade.value);
    const piece = {
      page,
      surface,
      density: d,
      shape: { box, radius: [box.height / 2, box.height / 2] as const },
      glass: options.glass,
      look,
      width,
      height,
      dark: ink.dark.value,
      scrim,
      touch: [lens.x, box.y, reach * d, lit] as const,
    };
    drawGlass(frame, program, piece, () => targets.drawTo(frame.gl, 0, surface.width, surface.height));
  }

  /** The labels and the pill or droplet on it; what a droplet shows comes from side 1. */
  private drawTabs(
    frame: GlassLayerFrame,
    programs: { readonly lens: GlProgram; readonly tabs: GlProgram },
    surface: Box,
    page: PageTexture,
    { box, middle, fold, swell, lens, lifted, height }: ReturnType<TabBarLayer["shape"]>,
    layout: TabLayout,
    look: GlassLook,
    d: number,
  ): void {
    const { gl } = frame;
    const { options, targets, hover } = this;
    const dark = clamp01(this.ink.dark.value);
    const side = dark < 0.5 ? "light" : "dark";
    const solid = options.pill === "solid";
    const strong: RgbaTuple = dark < 0.5 ? [0, 0, 0, 1] : [1, 1, 1, 1];
    const shared = (program: GlProgram) => {
      startPass(program, surface, d);
      bindPage(program, 1, page, d);
      bindLook(program, look);
      program
        .sample("uBar", 0, targets.texture(0))
        .sample("uActiveRow", 3, this.activeLabels.texture)
        .set("uRowMap", (layout.width * d) / 2 - middle / swell, (layout.height * d) / 2 - box.y / swell, 1 / swell)
        .set("uTabs", layout.first * d, layout.step * d, layout.count)
        .set("uAccent", ...(solid ? SOLID_INK : strong))
        .set("uZoom", 1 + LABEL_ZOOM * Math.min(lifted, 1))
        .set("uLens", ...boxUniform(lens))
        .set("uHeight", height)
        .set("uLift", lifted);
      const pill = solid ? PILL.solid : PILL[side];
      // Around a single tab there is only the bar.
      gl.uniformMatrix4x3fv(program.u("uPill"), true, fold > 0 && !solid ? pill.map((v, i) => lerp(v, CLEAR[i], fold)) : pill);
      return program;
    };

    if (lifted > 0) {
      const part = lens.grown(6 * d).within(surface);
      if (part.width > 0 && part.height > 0) {
        targets.drawTo(gl, 1, surface.width, surface.height);
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(part.left - surface.left, surface.bottom - part.bottom, part.width, part.height);
        shared(programs.lens).set("uShade", steer(0.1, look.shade) * lifted).draw();
        gl.disable(gl.SCISSOR_TEST);
      }
    }

    frame.target(surface.width, surface.height);
    shared(programs.tabs)
      .sample("uRow", 2, this.labels.texture)
      .sample("uView", 4, targets.texture(lifted > 0 ? 1 : 0))
      .set("uWindow", ...(fold > 0 ? ([box.left, box.top, box.right, box.bottom] as const) : ([0, 0, 0, 0] as const)))
      .set("uInk", strong[0], strong[1], strong[2], RESTING_INK)
      .set("uHoverInk", ...strong)
      .set("uHover", this.hovered, hover.value)
      .set("uFringe", (height / 19) * lifted * look.fringe)
      .draw();
  }
}
