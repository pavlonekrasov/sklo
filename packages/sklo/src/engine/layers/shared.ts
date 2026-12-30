/**
 * What every glass layer needs: its place on the engine, its canvas, the start of a drawing pass, ink
 * that stays legible, and the lift a pressed control holds.
 */

import { relativeLuminance } from "../../core/color.ts";
import { parseCssColor, resolveCssColor } from "../../core/cssColor.ts";
import type { LegibilityPolarity } from "../../core/legibility.ts";
import { NEUTRAL_FEEL, NEUTRAL_LOOK, type GlassLook, type GlassTone, type SpringFeel } from "../../core/look.ts";
import type { GlassVariant } from "../../core/presets.ts";
import { clamp, clamp01 } from "../../core/math.ts";
import { AnalyticalSpring, AnalyticalSpringSpec, frameSeconds } from "../../core/spring.ts";
import type { RgbaTuple } from "../../core/squircle.ts";
import type { PageTexture } from "../page/backdrop.ts";
import { GlassEngine, type GlassLayer, type GlassLayerFrame } from "../glassEngine.ts";
import { pageUnder, standOnGround } from "../ground.ts";
import { createLegibilityTracker } from "../legibilityMeter.ts";
import { Box, type GlProgram } from "../primitives.ts";

export type GlassTint = string | RgbaTuple | null | undefined;

/** A CSS color or an RGBA tuple as 0..1 RGBA, or null when there is no usable tint. */
export function resolveTint(tint: GlassTint): RgbaTuple | null {
  if (typeof tint !== "string") return tint?.length === 4 ? tint : null;
  const parsed = tint.trim() ? resolveCssColor(tint) : null;
  return parsed ? [parsed.r / 255, parsed.g / 255, parsed.b / 255, parsed.alpha] : null;
}

/** What the material props say about the glass itself. */
export interface GlassMaterial {
  readonly variant?: GlassVariant;
  /** Blur of the page behind it, CSS px. */
  readonly blur?: number;
  readonly refraction?: number;
  /** How far its rim splits colours, 0..1. */
  readonly dispersion?: number;
  readonly tint?: GlassTint;
}

/** What every control passes on from its props. */
export interface LayerOptions {
  readonly glass?: GlassMaterial;
  /** `optics` and `shapeProfile`, from `resolveLook()`. */
  readonly look?: GlassLook;
  /** `motion`, from `springFeel()`. */
  readonly feel?: SpringFeel;
  /** Whether the text on it is light or dark. Without this it follows what is behind. */
  readonly foreground?: LegibilityPolarity;
  /** The contrast that text on it needs, if that is more than usual. */
  readonly contrast?: number;
}

// ---------------------------------------------------------------------------
// Canvas and drawing
// ---------------------------------------------------------------------------

/** No canvas is finer than this. */
export const MAX_DENSITY = 3;
/** A canvas grows and shrinks in steps of this many device px, so that glass that swells leaves it alone. */
const CANVAS_STEP = 16;

const placements = new WeakMap<HTMLCanvasElement, string>();

/** Sizes a layer canvas (device px) and places it in its host (CSS px), writing only changes. */
export function placeCanvas(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  css: { readonly left: number; readonly top: number; readonly width: number; readonly height: number },
): void {
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const [left, top, w, h] = [css.left, css.top, css.width, css.height].map((v) => `${+v.toFixed(3)}px`);
  const key = [left, top, w, h].join();
  if (placements.get(canvas) === key) return;
  placements.set(canvas, key);
  Object.assign(canvas.style, { left, top, width: w, height: h });
}

/**
 * `left`..`right` (CSS px) without what lies beside the window. Nothing there can be seen, but a
 * canvas that reached it would let the page scroll sideways. Cuts whole device px, so that the rest of
 * the canvas stays on the pixel grid it was on.
 */
export function insideWindow(left: number, right: number, density: number): readonly [left: number, right: number] {
  const cut = (by: number) => Math.max(0, Math.ceil(by * density - 0.02)) / density; // rects aren't exact
  return [left + cut(-left), right - cut(right - document.documentElement.clientWidth)];
}

/** Starts a pass over a canvas that covers `surface` of the viewport, device px. */
export function startPass(program: GlProgram, surface: Box, density: number): GlProgram {
  return program
    .use()
    .set("uSurface", surface.left, surface.top, surface.width, surface.height)
    .set("uDensity", density);
}

/** The options. Only the styled build of a shader has the first of these uniforms. */
export function bindLook(program: GlProgram, look: GlassLook): void {
  program.fill("uStyle", 16, look.style).set("uLoupe", look.loupe.bezel, look.loupe.pull);
}

/** A box as shaders take it: centre and half size. */
export const boxUniform = (box: Box): [x: number, y: number, halfWidth: number, halfHeight: number] => [
  box.x,
  box.y,
  box.width / 2,
  box.height / 2,
];

/** Numbers that tell whether a layer would draw something else than last time. */
export const keyOf = (digits: number, ...values: number[]): string =>
  values.map((value) => value.toFixed(digits)).join();

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

/** What a control does with a press. */
export interface PressHandlers {
  /** Returns false to leave the press alone. */
  down(event: PointerEvent): boolean;
  move(event: PointerEvent): void;
  /** `cancelled` when the browser took the pointer away. */
  up(event: PointerEvent, cancelled: boolean): void;
}

/** Follows one finger, or the main mouse button, from where it goes down on `element` until it is gone. */
export function followPress(element: HTMLElement, signal: AbortSignal, press: PressHandlers): void {
  let held: number | null = null;
  element.addEventListener(
    "pointerdown",
    (event) => {
      if (held !== null || (event.pointerType === "mouse" && event.button !== 0) || !press.down(event)) return;
      held = event.pointerId;
      try {
        element.setPointerCapture(held);
      } catch {
        // Synthetic events have no active pointer to capture.
      }
    },
    { signal },
  );
  element.addEventListener(
    "pointermove",
    (event) => {
      if (event.pointerId === held) press.move(event);
    },
    { passive: true, signal },
  );
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const) {
    element.addEventListener(
      type,
      (event) => {
        if (event.pointerId !== held) return;
        held = null;
        press.up(event, type === "pointercancel");
      },
      { signal },
    );
  }
}

// ---------------------------------------------------------------------------
// Light and dark
// ---------------------------------------------------------------------------

/** Whether the page around `element` is dark, going by the text on it. */
export function isDarkAround(element: HTMLElement): boolean {
  const color = parseCssColor(getComputedStyle(element.parentElement ?? element).color);
  return !!color && relativeLuminance([color.r, color.g, color.b]) > 0.4;
}

/** The ink of a panel for as long as no engine says otherwise: that of the page. */
export function inkLikePage(panel: HTMLElement): void {
  panel.dataset.fg ??= isDarkAround(panel) ? "light" : "dark";
}

/** One colour laid over another. */
export function over([r, g, b, a]: RgbaTuple, base: RgbaTuple): RgbaTuple {
  const alpha = a + base[3] * (1 - a);
  if (alpha <= 0) return NO_SCRIM;
  const share = a / alpha;
  const mixed = (c: number, under: number) => c * share + under * (1 - share);
  return [mixed(r, base[0]), mixed(g, base[1]), mixed(b, base[2]), alpha];
}

const INK_SPEC = new AnalyticalSpringSpec(1, 0.28);
/** Tint the glass already lays over the page, for reading text on it. */
const OWN_TINT = { regular: 0.24, clear: 0.08 } as const;
/** Scrim the glass itself already provides; only the rest is drawn, up to a limit. */
const BUILT_IN_SCRIM = 0.06;
const MAX_SCRIM = 0.42;
/** The limit where fills or faint text ask for more contrast than usual. */
const MAX_SCRIM_UNDER_FILLS = 0.56;
const NO_SCRIM: RgbaTuple = [0, 0, 0, 0];

const dimmed = ([saturate, brightness, contrast]: GlassTone, by: number): GlassTone => [
  saturate,
  brightness * (1 - by),
  contrast,
];

/** The text on a piece of glass: light or dark, whichever can be read over the page behind. */
export class AdaptiveInk {
  /** 1 under light text, 0 under dark text. */
  readonly dark = new AnalyticalSpring(0.004, 0.02);
  polarity: LegibilityPolarity | null = null;
  /** For glass that comes up out of nothing: it does so in the ink it needs, and not in the one it was expected to. */
  isNew = false;
  private readonly tracker = createLegibilityTracker();
  private readonly element: HTMLElement;
  private told = false;
  /** Where the glass is on its way to. */
  private goal: DOMRect | null = null;
  /** The last scrims under dark and under light text. */
  private readonly scrims: Record<LegibilityPolarity, RgbaTuple> = { dark: NO_SCRIM, light: NO_SCRIM };

  constructor(element: HTMLElement, foreground: LegibilityPolarity | undefined) {
    this.element = element;
    this.dark.reset((foreground ? foreground === "light" : isDarkAround(element)) ? 1 : 0);
  }

  /** The glass is on its way to `goal`, or is there. So its ink turns as it leaves, and not once it has landed. */
  headFor(goal: DOMRect | null): void {
    this.goal = goal;
    // What it was about to hear is about another place.
    this.tracker.question?.forget();
    this.tracker.lastSampleAt = -Infinity;
  }

  /** Whether it has yet to see the page as it is now. */
  get waiting(): boolean {
    return this.tracker.waiting;
  }

  /**
   * Looks at the page under `rect` from time to time, and returns the scrim the text needs on it: null
   * until it has seen the page once, unless that has to be `atOnce`. `dim` is how much darker the page is
   * there than it says.
   */
  read(
    frame: GlassLayerFrame,
    page: PageTexture,
    rect: DOMRect,
    options: LayerOptions,
    atOnce = false,
    dim = 0,
  ): RgbaTuple | null {
    const { goal } = this;
    const { foreground, glass, look = NEUTRAL_LOOK, contrast } = options;
    if (foreground) {
      this.turn(foreground);
      return NO_SCRIM;
    }
    const kind = glass?.variant === "clear" ? "clear" : "regular";
    const reading = frame.legibility.sample(this.tracker, page, goal ?? rect, frame.now, {
      baseTintAlpha: OWN_TINT[kind],
      glass: contrast ? kind : undefined,
      dim,
      tone: dim > 0 ? dimmed(look.tone, dim) : look.styled ? look.tone : undefined,
      contrast,
      isAhead: goal !== null,
      atOnce,
    });
    if (!reading) return this.waiting ? null : NO_SCRIM;
    this.turn(reading.polarity, this.tracker.cut);
    this.tell(reading.polarity);
    const alpha = reading.scrimAlpha - (contrast && reading.polarity === "light" ? 0 : BUILT_IN_SCRIM);
    const [r, g, b] = reading.scrimRgb;
    const most = contrast ? MAX_SCRIM_UNDER_FILLS : MAX_SCRIM;
    const scrim: RgbaTuple = alpha <= 0.005 ? NO_SCRIM : [r / 255, g / 255, b / 255, Math.min(most, alpha)];
    return contrast ? this.turnScrim(reading.polarity, scrim) : scrim;
  }

  /** One that is strong enough for fills would be seen to change if it didn't turn along with the ink. */
  private turnScrim(polarity: LegibilityPolarity, scrim: RgbaTuple): RgbaTuple {
    const { scrims, dark } = this;
    scrims[polarity] = scrim;
    if (dark.isSettled) return scrim;
    const light = clamp01(dark.value);
    const under = scrims.light[3] * light;
    const over = scrims.dark[3] * (1 - light);
    const alpha = under + over;
    if (alpha <= 0.005) return NO_SCRIM;
    const mixed = (c: 0 | 1 | 2) => (scrims.light[c] * under + scrims.dark[c] * over) / alpha;
    return [mixed(0), mixed(1), mixed(2), alpha];
  }

  /** Turns to the ink that something else has settled on, and returns the scrim that it had. */
  follow(polarity: LegibilityPolarity): RgbaTuple {
    this.turn(polarity);
    this.tell(polarity);
    return this.turnScrim(polarity, this.scrims[polarity]);
  }

  /** Takes back what it told the stylesheet. */
  leave(): void {
    this.tracker.question?.forget();
    if (this.told) delete this.element.dataset.fg;
    this.told = false;
  }

  /** On a `cut` to another page, the glass doesn't fade. */
  private turn(polarity: LegibilityPolarity, cut = false): void {
    if (this.polarity === polarity) return;
    this.polarity = polarity;
    const dark = polarity === "light" ? 1 : 0;
    if (cut || this.isNew) this.dark.reset(dark);
    else this.dark.target(dark, INK_SPEC);
    this.isNew = false;
  }

  /** Tells the stylesheet. Text that is always light or dark was marked by whoever decided that. */
  private tell(polarity: LegibilityPolarity): void {
    this.told = true;
    if (this.element.dataset.fg !== polarity) this.element.dataset.fg = polarity;
  }
}

// ---------------------------------------------------------------------------
// Lift
// ---------------------------------------------------------------------------

/** A quick tap still shows the lens this long. */
const MIN_LIFT_SEC = 0.22;

/** The 0..1 lift of a pressed control. */
export class HeldLift {
  readonly spring = new AnalyticalSpring(0.001, 0.015);
  /** Let go, but still inside the minimum hold. */
  releasing = false;
  private held = false;
  private heldFor = 0;

  press(spec: AnalyticalSpringSpec): void {
    this.releasing = false;
    if (!this.held) this.heldFor = 0;
    this.held = true;
    this.spring.target(1, spec);
  }

  release(): void {
    if (this.held) this.releasing = true;
  }

  /** Drops the lift once it has been held long enough and `ready` allows it. */
  hold(dt: number, spec: AnalyticalSpringSpec, ready = true): void {
    if (this.held) this.heldFor = Math.min(this.heldFor + dt, MIN_LIFT_SEC);
    if (!this.releasing || this.heldFor < MIN_LIFT_SEC || !ready) return;
    this.releasing = false;
    this.held = false;
    this.spring.target(0, spec);
  }
}

/** Seconds that a panel waits for its glass before it shows without. */
export const PATIENCE = 0.12;

/** How long a parent has to confirm a choice: a tab may load a page first. */
export const ANSWER_SEC = 1;

/** A choice shown before the parent has confirmed it. A parent that sticks to its own gets it back. */
export class Proposal {
  private left = 0;

  /** Gives the parent `seconds` to answer. */
  make(seconds: number): void {
    this.left = seconds;
  }

  get open(): boolean {
    return this.left > 0;
  }

  /** Whether the wait ran out on this frame. */
  expire(dt: number): boolean {
    if (!this.open) return false;
    this.left -= dt;
    return !this.open;
  }
}

// ---------------------------------------------------------------------------
// Layer base
// ---------------------------------------------------------------------------

/** A control with its own canvas: joins the engine, listens for input and cleans up after itself. */
export abstract class ControlLayer<Options extends LayerOptions = LayerOptions> implements GlassLayer {
  protected readonly element: HTMLElement;
  protected readonly canvas: HTMLCanvasElement;
  protected readonly ctx: CanvasRenderingContext2D | null;
  protected options: Options;
  protected gl: WebGL2RenderingContext | null = null;
  protected version = 0;
  protected drawnKey = "";
  protected lastNow = 0;
  /** Computed, and always up to date. */
  protected readonly style: CSSStyleDeclaration;
  private readonly engine: GlassEngine | null = GlassEngine.get();
  private detach: (() => void) | null = null;
  /** Whether it lies above the page, and all the panels on it. */
  protected readonly isAbove: boolean = false;

  constructor(element: HTMLElement, canvas: HTMLCanvasElement, options: Options) {
    this.element = element;
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.options = options;
    this.style = getComputedStyle(element);
  }

  abstract setOptions(next: Options): void;
  abstract render(frame: GlassLayerFrame): boolean;

  attach(): boolean {
    if (!this.engine) return false;
    this.canvas.classList.add("sklo-gl-canvas");
    const input = new AbortController();
    this.listen(input.signal);
    const leave = this.engine.addLayer(this);
    const stepOff = this.enter();
    this.detach = () => {
      leave();
      stepOff();
      input.abort();
    };
    return true;
  }

  destroy(): void {
    this.detach?.();
    this.detach = null;
    if (this.gl) this.releaseGl(this.gl);
    this.ctx?.clearRect(0, 0, this.canvas.width, this.canvas.height);
    delete this.element.dataset.glassMode;
  }

  redraw(): void {
    this.drawnKey = "";
  }

  /** The GL context changed or was lost: rebuild everything on the next frame. */
  reset(): void {
    if (this.gl) {
      this.dropPrograms(this.gl);
      this.releaseGl(this.gl);
    }
    this.gl = null;
    this.redraw();
  }

  /** Rebuilds the layer's GPU state when the engine has moved to another context. */
  protected adopt(gl: WebGL2RenderingContext): void {
    if (this.gl === gl) return;
    this.reset();
    this.gl = gl;
  }

  protected wake(): void {
    this.engine?.wake();
  }

  /** Adds input listeners, until `signal` aborts. */
  protected listen(_signal: AbortSignal): void {}

  /** Forgets the layer's programs on `gl`, which other layers may share. */
  protected abstract dropPrograms(gl: WebGL2RenderingContext): void;

  /** Frees the layer's own textures. */
  protected releaseGl(_gl: WebGL2RenderingContext): void {}

  protected get feel(): SpringFeel {
    return this.options.feel ?? NEUTRAL_FEEL;
  }

  /** Seconds since the last frame, at the pace `motion.response` sets. */
  protected tick(now: number): number {
    const dt = frameSeconds(now, this.lastNow);
    this.lastNow = now;
    return dt / this.feel.pace;
  }

  /** Finds its place among the panels on the page; returns how to give it up. */
  protected enter(): () => void {
    return standOnGround(this.element, this.isAbove);
  }

  /** The page behind `rect`. Glass over what can't be read is frost, and so is all of it at first. */
  protected pageBehind(frame: GlassLayerFrame, rect: DOMRect): PageTexture | null {
    const page = pageUnder(this.element, this.isAbove, frame);
    if (!page?.isBlind(rect)) return page;
    this.showAs("frost");
    this.drawnKey = "";
    return null;
  }

  /** Tells the stylesheet what draws this control. */
  protected showAs(mode: "gl" | "gl-morph" | "frost"): void {
    const { dataset } = this.element;
    if (dataset.glassMode !== mode) dataset.glassMode = mode;
  }

  /**
   * Puts the canvas around `rect`, a margin on each side; returns what it covers, in device px. It is
   * placed from the inside of its element's border, and in an element that is scaled, by a press or by
   * the page, it is scaled back: its px stay those of the screen. It can reach further to the sides, from
   * `left` to `right`.
   */
  protected fitCanvas(
    rect: DOMRect,
    marginX: number,
    marginY: number,
    density: number,
    { left: begin, right: end }: { readonly left: number; readonly right: number } = rect,
  ): Box {
    const { clientLeft, clientTop } = this.element;
    const [layoutWidth, layoutHeight] = this.layoutSize();
    const scaleX = rect.width / layoutWidth || 1;
    const scaleY = rect.height / layoutHeight || 1;
    const stepped = (px: number) => (Math.ceil((px * density) / CANVAS_STEP) * CANVAS_STEP) / density;
    const start = begin - marginX;
    const [from, to] = insideWindow(start, start + stepped(end - begin + 2 * marginX), density);
    const width = to - from;
    const height = stepped(rect.height + 2 * marginY);
    const w = Math.max(1, Math.round(width * density));
    const h = Math.max(1, Math.round(height * density));
    placeCanvas(this.canvas, w, h, {
      left: (from - rect.left) / scaleX - clientLeft,
      top: -marginY / scaleY - clientTop,
      width: width / scaleX,
      height: height / scaleY,
    });
    const left = from * density;
    const top = (rect.top - marginY) * density;
    return Box.ofEdges(left, top, left + w, top + h);
  }

  /** The size of the element before any transform, CSS px. */
  protected layoutSize(): readonly [width: number, height: number] {
    return layoutSizeOf(this.style);
  }
}

/** The size of an element before any transform, CSS px, from its computed style. (`offsetWidth` is that, but rounded.) */
function layoutSizeOf(style: CSSStyleDeclaration): readonly [width: number, height: number] {
  const sum = (...lengths: string[]) => lengths.reduce((total, css) => total + (Number.parseFloat(css) || 0), 0);
  if (style.boxSizing === "border-box") return [sum(style.width), sum(style.height)];
  return [
    sum(style.width, style.paddingLeft, style.paddingRight, style.borderLeftWidth, style.borderRightWidth),
    sum(style.height, style.paddingTop, style.paddingBottom, style.borderTopWidth, style.borderBottomWidth),
  ];
}

/** The corners of an element as CSS rounds them, stretched along with it, in device px. */
export function cornersOf(style: CSSStyleDeclaration, rect: DOMRect, density: number): readonly [x: number, y: number] {
  const [width, height] = layoutSizeOf(style);
  const short = Math.min(width, height);
  const css = style.borderTopLeftRadius || "0px";
  const given = Number.parseFloat(css) || 0;
  const radius = clamp(/^[^ ]+%/.test(css) ? (given / 100) * short : given, 0, short / 2);
  return [(radius * rect.width * density) / width, (radius * rect.height * density) / height];
}

/** Whether `rect`, grown by the margins, lies outside the viewport. */
export function isOffscreen(rect: DOMRect | Box, marginX: number, marginY: number): boolean {
  return (
    rect.bottom + marginY < 0 ||
    rect.top - marginY > window.innerHeight ||
    rect.right + marginX < 0 ||
    rect.left - marginX > window.innerWidth
  );
}
