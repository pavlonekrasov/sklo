/**
 * Sliders and switches: a thumb that lifts into a glass droplet under a finger and refracts the track
 * it travels on.
 */

import { PointerSpeed, projectFlick } from "../../core/gesture.ts";
import { NEUTRAL_LOOK, steer, type GlassLook } from "../../core/look.ts";
import { clamp, clamp01, lerp } from "../../core/math.ts";
import {
  AnalyticalSpring,
  AnalyticalSpringSpec,
  allSettled,
  appleRubberBand,
  sliderEndSymbolScale,
} from "../../core/spring.ts";
import type { RgbaTuple } from "../../core/squircle.ts";
import { FRAG_SLIDER_SWITCH } from "../../shaders/sliderSwitch.ts";
import { isReducedMotion } from "../capabilities.ts";
import { rasterizeElementTexture } from "../chromeTexture.ts";
import type { GlassLayerFrame } from "../glassEngine.ts";
import { bindPage } from "../page/backdrop.ts";
import { Box, GlProgram, LayerTexture, StyledPrograms } from "../primitives.ts";
import {
  ANSWER_SEC,
  ControlLayer,
  HeldLift,
  Proposal,
  bindLook,
  boxUniform,
  followPress,
  isDarkAround,
  isOffscreen,
  MAX_DENSITY,
  startPass,
  type LayerOptions,
} from "./shared.ts";

const thumbPrograms = new StyledPrograms(
  (gl, vertex, variant) => new GlProgram(gl, vertex, variant(FRAG_SLIDER_SWITCH)),
);

/** A spring as Core Animation describes it, for a mass of 1. */
const stiff = (dampingRatio: number, stiffness: number) =>
  new AnalyticalSpringSpec(dampingRatio, (2 * Math.PI) / Math.sqrt(stiffness));

const LIFT = stiff(0.625, 541.54208);
const DROP = stiff(0.7, 157.91367);
const SETTLE = stiff(1, 246.7401);
const CATCH_UP = new AnalyticalSpringSpec(1, 0.14);
const FLIP = stiff(0.75, 438.64908);
const SPEED = stiff(0.5, 300);
/** With reduced motion a spring is where it is going after one frame. */
const AT_ONCE_SEC = 10;

const WHITE: RgbaTuple = [1, 1, 1, 1];
const THUMB_W = 37;
const THUMB_H = 24;

const mixed = (a: RgbaTuple, b: RgbaTuple, t: number): RgbaTuple => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t),
  lerp(a[3], b[3], t),
];

// ---------------------------------------------------------------------------
// What sliders and switches share
// ---------------------------------------------------------------------------

interface ThumbLayerOptions extends LayerOptions {
  readonly disabled?: boolean;
}

/** What is there to draw on one frame, in CSS px of the viewport. */
interface ThumbScene {
  readonly track: Box;
  readonly trackColor: RgbaTuple;
  /** The filled part of the track, up to `end`. */
  readonly fill?: { readonly end: number; readonly color: RgbaTuple };
  /** At the low and the high end of the track. */
  readonly symbols?: readonly ({ readonly texture: WebGLTexture; readonly box: Box } | null)[];
  readonly thumb: Box;
  readonly thumbColor: RgbaTuple;
  /** Shadow of the thumb at rest. */
  readonly shadow: number;
  /** How far the track is drawn in under the thumb. */
  readonly underPull: number;
}

abstract class ThumbLayer<Options extends ThumbLayerOptions> extends ControlLayer<Options> {
  protected readonly lift = new HeldLift();
  /** Speed of the thumb, in switch travels a second: it stretches the glass along its way. */
  protected readonly speed = new AnalyticalSpring(0.01, 0.05);
  protected abstract readonly marginX: number;
  protected abstract readonly marginY: number;
  protected abstract readonly disabledOpacity: number;

  /** Moves the springs on; returns whether anything still runs. */
  protected abstract advance(now: number): boolean;
  /** `lift` is 0 at rest and 1 lifted, and may overshoot. */
  protected abstract scene(rect: DOMRect, lift: number, dark: boolean, look: GlassLook): ThumbScene;
  /** Brings textures up to date. */
  protected prepare(_gl: WebGL2RenderingContext, _density: number): void {}

  /** Follows a thumb that moved `travels` since the last frame. */
  protected follow(travels: number, dt: number, step: number): void {
    const speed = isReducedMotion() || dt <= 0 ? 0 : travels / Math.min(dt, 0.1);
    this.speed.target(speed, this.feel.of(SPEED));
    this.speed.advance(step);
  }

  /** Width and height factors of a thumb at that speed. */
  protected stretch(): readonly [number, number] {
    const v = (Math.abs(this.speed.value) / 50) * this.feel.elasticity;
    return [1 / (1 - clamp(v * 0.75, -0.2, 0.2)), 1 - clamp(v * 0.25, -0.2, 0.2)];
  }

  protected get stretching(): boolean {
    return !this.speed.isSettled || Math.abs(this.speed.value) > 0.001;
  }

  protected press(): void {
    if (isReducedMotion()) return;
    this.lift.press(this.feel.of(LIFT));
    this.wake();
  }

  protected release(): void {
    this.lift.release();
    this.wake();
  }

  protected dropPrograms(gl: WebGL2RenderingContext): void {
    thumbPrograms.drop(gl);
  }

  render(frame: GlassLayerFrame): boolean {
    const { element, ctx, options, marginX, marginY } = this;
    const { gl } = frame;
    const d = Math.min(frame.dpr, MAX_DENSITY);
    this.adopt(gl);
    const moving = this.advance(frame.now);
    const rect = element.getBoundingClientRect();
    if (!ctx || rect.width < 1 || isOffscreen(rect, marginX, marginY)) return moving;
    // Before the page is there, so that the compiler runs while that is being read.
    const look = options.look ?? NEUTRAL_LOOK;
    const picked = thumbPrograms.pick(gl, frame.vertexShader, look.styled);
    const page = this.pageBehind(frame, rect);
    if (!page) return moving;
    if (!picked) return true;
    const running = moving || !picked.settled;
    this.prepare(gl, d);

    const dark = options.foreground ? options.foreground === "light" : isDarkAround(element);
    const place = [rect.left, rect.top, rect.width].map((px) => px.toFixed(1));
    const key = [...place, page.version, this.version, dark, d].join();
    if (!running && key === this.drawnKey) return running;
    this.drawnKey = running ? "" : key;

    const surface = this.fitCanvas(rect, marginX, marginY, d);
    frame.target(surface.width, surface.height);
    const program = startPass(picked.programs, surface, d);
    bindPage(program, 0, page, d);
    bindLook(program, look);

    const lift = Math.max(this.lift.spring.value, 0);
    const lifted = Math.min(lift, 1);
    const scene = this.scene(rect, lift, dark, look);
    this.place(program, scene, d, frame.blank);
    program
      .set("uLift", lift)
      .set("uShade", steer(dark ? 0.4 : 0.15, look.shade) * lifted)
      .set("uFringe", options.glass?.dispersion ?? 0.25)
      .set("uShadow", scene.shadow, steer(dark ? 0.2 : 0.12, look.shadow) * lifted)
      .set("uOpacity", options.disabled ? this.disabledOpacity : 1)
      .draw();

    frame.present(ctx, surface.width, surface.height);
    this.showAs("gl");
    return running;
  }

  private place(program: GlProgram, scene: ThumbScene, density: number, blank: WebGLTexture): void {
    const { track, fill, thumb, symbols } = scene;
    const px = (box: Box) => boxUniform(box).map((v) => v * density);
    const color = (name: string, [r, g, b, a]: RgbaTuple) => program.set(name, r * a, g * a, b * a, a);
    program.set("uTrack", track.left * density, track.top * density, track.right * density, track.bottom * density);
    color("uTrackColor", scene.trackColor);
    program.set("uFillEnd", (fill?.end ?? track.left) * density);
    color("uFillColor", fill?.color ?? WHITE);
    ["Low", "High"].forEach((end, i) => {
      const symbol = symbols?.[i];
      program.sample(`u${end}Symbol`, 1 + i, symbol?.texture ?? blank);
      program.set(`u${end}Box`, ...(symbol ? px(symbol.box) : [0, 0, 0, 0]));
    });
    program.set("uThumb", ...px(thumb));
    color("uThumbColor", scene.thumbColor);
    program.set("uUnderPull", scene.underPull * density);
  }
}

// ---------------------------------------------------------------------------
// Slider
// ---------------------------------------------------------------------------

export interface SliderLayerOptions extends ThumbLayerOptions {
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step?: number;
  readonly fill?: RgbaTuple;
  readonly track?: RgbaTuple;
  readonly thumb?: RgbaTuple;
  readonly minimumSymbol?: () => HTMLElement | null;
  readonly maximumSymbol?: () => HTMLElement | null;
  /** Marks along the track, instead of a symbol at its low end. */
  readonly ticks?: () => HTMLElement | null;
  readonly onValueChange: (value: number) => void;
  readonly onValueCommit?: (value: number) => void;
}

const SLIDER_TRACK_H = 6;
/** Pulled past an end, the track moves and lengthens by up to this many px and gets this thin. */
const SLIDER_GIVE = 50;
const SLIDER_THIN_H = 2;
/** The lifted thumb is this much larger, and overhangs the end of the track. */
const SLIDER_GROWTH = 0.55;
const SLIDER_OVERHANG = 0.72;
/** From the end of the track to the centre of a lifted thumb. */
const SLIDER_LIFTED_INSET = 0.5 * THUMB_W * (1 + SLIDER_GROWTH) * SLIDER_OVERHANG;
/** A slider is dragged faster than a switch is flipped, so its thumb stretches less for the same speed. */
const SLIDER_FLEX = 1 / 3;
/** How long a parent has to confirm a value after the release. */
const SLIDER_ANSWER_SEC = 0.15;
/** How long an end symbol bounces when the value arrives there. */
const BOUNCE_SEC = 0.7;

interface SliderPose {
  /** Centre of the thumb. */
  readonly x: number;
  readonly thumbWidth: number;
  readonly thumbHeight: number;
  /** 0..1 along the track. */
  readonly progress: number;
  readonly trackLeft: number;
  readonly trackWidth: number;
  readonly trackHeight: number;
  /** How far past an end the track is pulled, and how far that moves it. */
  readonly reach: number;
  readonly shift: number;
}

interface SliderDrag {
  /** From the centre of the thumb to the finger that holds it. */
  readonly grip: number;
  /** The value before it. */
  readonly original: number;
  /** Where the finger wants the thumb. */
  progress: number;
}

function thumbCenterAt(progress: number, width: number, halfThumb: number, lift: number): number {
  const inset = lerp(halfThumb, Math.max(halfThumb * SLIDER_OVERHANG, 10), clamp01(lift));
  return inset + clamp01(progress) * Math.max(width - inset * 2, 0);
}

/** One end of the slider: its symbol, and the bounce it makes when the value gets there. */
class SliderEnd {
  readonly texture = new LayerTexture();
  /** Seconds since the value got there. */
  private age = Infinity;

  bounce(): void {
    this.age = 0;
  }

  advance(seconds: number): void {
    this.age += seconds;
  }

  get bouncing(): boolean {
    return this.age < BOUNCE_SEC;
  }

  get scale(): number {
    return sliderEndSymbolScale(this.age);
  }
}

export class SliderLayer extends ThumbLayer<SliderLayerOptions> {
  protected readonly marginX = 96;
  protected readonly marginY = 40;
  protected readonly disabledOpacity = 0.45;

  private readonly position = new AnalyticalSpring(0.0005, 0.005);
  /** How far the track is pulled past an end (-1..1). */
  private readonly pull = new AnalyticalSpring(0.0005, 0.005);
  /** How far the thumb still trails a finger that came down beside it. */
  private readonly trail = new AnalyticalSpring(0.0005, 0.005);
  private readonly finger = new PointerSpeed();
  private readonly proposal = new Proposal();
  private readonly low = new SliderEnd();
  private readonly high = new SliderEnd();
  private readonly scratch = document.createElement("canvas");
  private symbolsKey = "";
  private symbolsVersion = 0;
  private previous: number;
  private reported: number;
  private drag: SliderDrag | null = null;

  constructor(element: HTMLElement, canvas: HTMLCanvasElement, options: SliderLayerOptions) {
    super(element, canvas, options);
    this.reported = options.value;
    this.previous = this.progressOf(options.value);
    this.position.reset(this.previous);
  }

  setOptions(next: SliderLayerOptions): void {
    this.options = next;
    this.version += 1;
    if (!this.drag && next.value !== this.reported) this.goTo(next.value);
    if (next.disabled) this.cancel();
    this.wake();
  }

  protected releaseGl(gl: WebGL2RenderingContext): void {
    this.symbolsKey = "";
    this.low.texture.release(gl);
    this.high.texture.release(gl);
  }

  private progressOf(value: number): number {
    const { min, max } = this.options;
    return max > min ? clamp01((value - min) / (max - min)) : 0;
  }

  private valueAt(progress: number): number {
    const { min, max, step = 0 } = this.options;
    const value = lerp(min, max, clamp01(progress));
    return clamp(step > 0 ? min + Math.round((value - min) / step) * step : value, min, max);
  }

  private goTo(value: number): void {
    this.reported = value;
    this.position.target(this.progressOf(value), SETTLE);
  }

  /** Thumb travel of a lifted thumb, which is the one a finger holds. */
  private travel(): { readonly inset: number; readonly length: number } {
    const inset = isReducedMotion() ? THUMB_W / 2 : SLIDER_LIFTED_INSET;
    return { inset, length: Math.max(this.element.getBoundingClientRect().width - inset * 2, 1) };
  }

  private report(value: number): void {
    if (value === this.reported) return;
    if (value <= this.options.min) this.low.bounce();
    else if (value >= this.options.max) this.high.bounce();
    this.reported = value;
    this.options.onValueChange(value);
  }

  /** Lets the thumb go, on its way to `value`. */
  private settle(value: number): void {
    this.drag = null;
    this.goTo(value);
    this.pull.target(0, this.feel.of(DROP));
    this.release();
  }

  private cancel(): void {
    if (!this.drag) return;
    const { original } = this.drag;
    const changed = this.reported !== original;
    this.settle(original);
    if (changed) this.options.onValueChange(original);
  }

  /** Takes the thumb to a finger `x` px from the left of the control. */
  private moveTo(drag: SliderDrag, x: number): void {
    const { inset, length } = this.travel();
    const wanted = (x - drag.grip - inset) / length;
    drag.progress = clamp01(wanted);
    const past = (wanted - drag.progress) * length * this.feel.elasticity;
    this.pull.reset(appleRubberBand(past, SLIDER_GIVE) / SLIDER_GIVE);
    this.report(this.valueAt(drag.progress));
  }

  /** Whether a press lands on the thumb at rest, a capsule `offX`, `offY` px away. */
  private static onThumb(offX: number, offY: number): boolean {
    const straight = (THUMB_W - THUMB_H) / 2;
    return Math.hypot(Math.max(Math.abs(offX) - straight, 0), offY) <= THUMB_H / 2;
  }

  protected listen(signal: AbortSignal): void {
    const { element } = this;
    followPress(element, signal, {
      down: (event) => {
        if (this.options.disabled) return false;
        const rect = element.getBoundingClientRect();
        const x = event.clientX - rect.left;
        const y = event.clientY - rect.top - element.offsetHeight / 2;
        const progress = clamp01(this.position.value);
        const held = SliderLayer.onThumb(x - thumbCenterAt(progress, rect.width, THUMB_W / 2, 0), y);
        const { inset, length } = this.travel();
        const drag = { grip: held ? x - (inset + progress * length) : 0, original: this.reported, progress };
        this.drag = drag;
        this.finger.start(event.clientX, event.timeStamp);
        this.trail.reset(0);
        this.press();
        if (!held) {
          this.moveTo(drag, x);
          this.trail.reset(progress - drag.progress);
          this.trail.velocity = this.position.velocity;
          this.trail.target(0, CATCH_UP);
        }
        this.wake();
        return true;
      },
      move: (event) => {
        if (!this.drag) return;
        this.finger.follow(event);
        this.moveTo(this.drag, event.clientX - element.getBoundingClientRect().left);
        this.wake();
      },
      up: (event, cancelled) => {
        if (cancelled) this.cancel();
        else if (this.drag) this.finish(this.drag, event.timeStamp);
      },
    });
  }

  /** A finger that lets go in a flick sends the thumb on. */
  private finish(drag: SliderDrag, now: number): void {
    const { length } = this.travel();
    const speed = isReducedMotion() ? 0 : this.finger.read(now);
    this.drag = null;
    this.report(this.valueAt(drag.progress + projectFlick(speed) / length));
    this.position.velocity = speed / length;
    this.settle(this.reported);
    this.proposal.make(SLIDER_ANSWER_SEC);
    this.options.onValueCommit?.(this.reported);
  }

  protected advance(now: number): boolean {
    const dt = this.tick(now);
    const step = isReducedMotion() ? AT_ONCE_SEC : dt;
    if (this.drag) {
      this.trail.advance(step);
      this.position.reset(this.drag.progress + this.trail.value);
    } else {
      this.position.advance(step);
      if (this.proposal.expire(dt) && this.options.value !== this.reported) this.goTo(this.options.value);
    }
    const moved = (this.position.value - this.previous) * this.travel().length;
    this.previous = this.position.value;
    this.follow((moved / SWITCH_TRAVEL) * SLIDER_FLEX * clamp01(this.lift.spring.value), dt, step);
    this.pull.advance(step);
    this.lift.hold(dt, this.feel.of(DROP));
    this.lift.spring.advance(step);
    this.low.advance(dt);
    this.high.advance(dt);

    const waiting = this.proposal.open && this.options.value !== this.reported;
    const held = this.drag !== null || this.lift.releasing;
    const bouncing = this.low.bouncing || this.high.bouncing;
    const still = allSettled([this.position, this.pull, this.lift.spring]) && !this.stretching;
    const running = held || waiting || bouncing || !still;
    if (!running) this.lastNow = 0;
    return running;
  }

  /** Paints the end symbols again when they or the density have changed. */
  protected prepare(gl: WebGL2RenderingContext, density: number): void {
    const { minimumSymbol, maximumSymbol, ticks } = this.options;
    const marks = ticks?.() ?? null;
    const symbols = [marks ?? minimumSymbol?.() ?? null, maximumSymbol?.() ?? null];
    // They have the colour of the text around the slider, and as many as there are now.
    const look = marks && [getComputedStyle(marks).color, marks.innerHTML].join();
    const key = [this.symbolsVersion, density, look, ...symbols.map((symbol) => symbol?.offsetWidth)].join();
    if (key === this.symbolsKey) return;
    this.symbolsKey = key;
    const again = () => {
      this.symbolsVersion += 1;
      this.wake();
    };
    [this.low, this.high].forEach(({ texture }, i) => {
      const symbol = symbols[i];
      if (symbol) rasterizeElementTexture(gl, this.scratch, texture, symbol, density, true, again);
    });
  }

  /** Where the thumb and track are right now, in CSS px. */
  pose(rect: DOMRect): SliderPose {
    const lift = Math.max(this.lift.spring.value, 0);
    // A coasting thumb that runs past the end pulls the track along.
    const progress = clamp01(this.position.value);
    const past = (this.position.value - progress) * this.travel().length * this.feel.elasticity;
    const pulled = this.pull.value + appleRubberBand(past, SLIDER_GIVE) / SLIDER_GIVE;
    const reach = Math.abs(pulled) * SLIDER_GIVE;
    const shift = 0.77 * pulled * SLIDER_GIVE;
    const trackWidth = rect.width + 0.73 * reach;
    const trackLeft = rect.left + shift - (trackWidth - rect.width) / 2;
    const grown = 1 + SLIDER_GROWTH * lift;
    const [stretchX, stretchY] = this.stretch();
    return {
      x: trackLeft + thumbCenterAt(progress, trackWidth, (THUMB_W / 2) * grown, lift),
      thumbWidth: THUMB_W * grown * stretchX,
      thumbHeight: THUMB_H * grown * stretchY,
      progress,
      trackLeft,
      trackWidth,
      trackHeight: lerp(SLIDER_TRACK_H, SLIDER_THIN_H, Math.min(Math.abs(pulled), 1)),
      reach,
      shift,
    };
  }

  protected scene(rect: DOMRect, lift: number, dark: boolean, look: GlassLook): ThumbScene {
    const { options } = this;
    const pose = this.pose(rect);
    const y = rect.top + rect.height / 2;
    const symbolAt = (end: SliderEnd, element: HTMLElement | null | undefined, outwards: number) => {
      const at = element?.getBoundingClientRect();
      if (!end.texture.texture || !at?.width) return null;
      const x = at.left + at.width / 2 + pose.shift + 0.365 * outwards * pose.reach;
      const box = new Box(x, at.top + at.height / 2, at.width * end.scale, at.height * end.scale);
      return { texture: end.texture.texture, box };
    };
    /** Along the track, wherever that is pulled. */
    const ticksAt = (marks: HTMLElement | null) => {
      const at = marks?.getBoundingClientRect();
      if (!this.low.texture.texture || !at?.width) return null;
      const longer = pose.trackWidth / rect.width;
      const box = new Box(rect.left + rect.width / 2 + pose.shift, at.top + at.height / 2, at.width * longer, at.height);
      return { texture: this.low.texture.texture, box };
    };
    return {
      track: new Box(pose.trackLeft + pose.trackWidth / 2, y, pose.trackWidth, pose.trackHeight),
      trackColor: options.track ?? (dark ? [0.47, 0.47, 0.5, 0.36] : [0.47, 0.47, 0.47, 0.2]),
      fill: {
        end: pose.trackLeft + pose.trackWidth * pose.progress,
        color: options.fill ?? (dark ? [0.039, 0.518, 1, 1] : [0, 0.478, 1, 1]),
      },
      symbols: [
        options.ticks ? ticksAt(options.ticks()) : symbolAt(this.low, options.minimumSymbol?.(), -1),
        symbolAt(this.high, options.maximumSymbol?.(), 1),
      ],
      thumb: new Box(pose.x, y, pose.thumbWidth, pose.thumbHeight),
      thumbColor: options.thumb ?? WHITE,
      shadow: steer(0.14, look.shadow) * clamp01(1 - lift),
      underPull: 0,
    };
  }
}

// ---------------------------------------------------------------------------
// Switch
// ---------------------------------------------------------------------------

export interface SwitchLayerOptions extends ThumbLayerOptions {
  readonly checked: boolean;
  readonly onColor?: RgbaTuple;
  readonly offColor?: RgbaTuple;
  readonly thumbColor?: RgbaTuple;
  readonly onCheckedChange: (checked: boolean) => void;
}

const SWITCH_W = 63;
const SWITCH_H = 28;
const SWITCH_PAD = 2;
const SWITCH_TRAVEL = 22;
const SWITCH_LIFTED_W = 58;
const SWITCH_LIFTED_H = 38.333333;
/** How far the track is drawn in under a thumb that starts to lift, and under a lifted one. */
const SWITCH_UNDER_PULL = [50, 9] as const;
/** The track changes colour in this time. */
const SWITCH_COLOR_SEC = 0.18;
/** A press that moves less is a tap. */
const TAP_SLOP = 3;
/** Longest a phone may hold back the click of a tap. */
const CLICK_AFTER_PRESS_MS = 500;

export class SwitchLayer extends ThumbLayer<SwitchLayerOptions> {
  protected readonly marginX = 36;
  protected readonly marginY = 36;
  protected readonly disabledOpacity = 0.5;

  private readonly value = new AnalyticalSpring(0.001, 0.01);
  private readonly finger = new PointerSpeed();
  private readonly proposal = new Proposal();
  /** Where the thumb is headed, 0 off to 1 on. */
  private fraction: number;
  private previous: number;
  private color: number;
  private drag: { readonly x: number; readonly fraction: number; moved: boolean } | null = null;

  constructor(element: HTMLElement, canvas: HTMLCanvasElement, options: SwitchLayerOptions) {
    super(element, canvas, options);
    this.fraction = this.previous = this.color = options.checked ? 1 : 0;
    this.value.reset(this.fraction);
  }

  setOptions(next: SwitchLayerOptions): void {
    this.options = next;
    this.version += 1;
    if (next.disabled) this.letGo(true, 0);
    if (!this.drag && this.fraction !== Number(next.checked)) this.show(Number(next.checked));
    this.wake();
  }

  private show(fraction: number): void {
    this.fraction = fraction;
    this.value.target(fraction, this.feel.of(FLIP));
  }

  private letGo(cancelled: boolean, now: number): void {
    const { drag } = this;
    const { checked, onCheckedChange } = this.options;
    if (!drag) return;
    this.drag = null;
    const landing = this.fraction + projectFlick(this.finger.read(now)) / SWITCH_TRAVEL;
    const on = cancelled ? checked : drag.moved ? landing >= 0.5 : !checked;
    this.show(Number(on));
    if (on !== checked) {
      this.proposal.make(ANSWER_SEC);
      onCheckedChange(on);
    }
    this.release();
  }

  protected listen(signal: AbortSignal): void {
    let pressEnd = -Infinity;
    followPress(this.element, signal, {
      down: (event) => {
        if (this.options.disabled) return false;
        this.drag = { x: event.clientX, fraction: this.fraction, moved: false };
        this.finger.start(event.clientX, event.timeStamp);
        this.press();
        return true;
      },
      move: (event) => {
        const { drag } = this;
        if (!drag) return;
        this.finger.follow(event);
        const dx = event.clientX - drag.x;
        drag.moved ||= Math.abs(dx) > TAP_SLOP;
        if (!drag.moved) return;
        this.show(clamp01(drag.fraction + dx / SWITCH_TRAVEL));
        this.wake();
      },
      up: (event, cancelled) => {
        if (this.drag) pressEnd = event.timeStamp;
        this.letGo(cancelled, event.timeStamp);
      },
    });
    // The click that follows a press has been answered; a <label> or a screen reader sends one on its own.
    this.element.addEventListener(
      "click",
      (event) => {
        const answered = event.timeStamp - pressEnd < CLICK_AFTER_PRESS_MS;
        pressEnd = -Infinity;
        if (!answered && !this.options.disabled) this.options.onCheckedChange(!this.options.checked);
      },
      { signal },
    );
  }

  protected advance(now: number): boolean {
    const dt = this.tick(now);
    const reduced = isReducedMotion();
    const step = reduced ? AT_ONCE_SEC : dt;
    const wanted = Number(this.options.checked);
    const waiting = !this.drag && this.fraction !== wanted;
    if (this.proposal.expire(dt) && waiting) this.show(wanted);
    this.value.advance(step);
    this.follow(this.value.value - this.previous, dt, step);
    this.previous = this.value.value;
    this.lift.hold(dt, this.feel.of(DROP));
    this.lift.spring.advance(step);

    // A dragged thumb takes the colour along; a tap fades it.
    const dragged = this.drag?.moved === true;
    const color = dragged ? this.fraction : Math.round(this.fraction);
    const most = dragged || reduced ? 1 : dt / SWITCH_COLOR_SEC;
    this.color += clamp(color - this.color, -most, most);

    const held = this.drag !== null || this.lift.releasing || (this.proposal.open && waiting);
    const still = allSettled([this.value, this.lift.spring]) && !this.stretching && this.color === color;
    if (!held && still) this.lastNow = 0;
    return held || !still;
  }

  protected scene(rect: DOMRect, lift: number, dark: boolean): ThumbScene {
    const { onColor, offColor, thumbColor } = this.options;
    const scale = rect.width / SWITCH_W;
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const [stretchX, stretchY] = this.stretch();
    const on: RgbaTuple = onColor ?? (dark ? [0.188, 0.82, 0.345, 1] : [0.204, 0.78, 0.349, 1]);
    const off: RgbaTuple = offColor ?? (dark ? [0.349, 0.349, 0.369, 1] : [0.773, 0.773, 0.78, 1]);
    return {
      // The button is taller than its track, to leave a 44px tap area.
      track: new Box(x, y, rect.width, SWITCH_H * scale),
      trackColor: mixed(off, on, clamp01(this.color)),
      thumb: new Box(
        rect.left + (SWITCH_PAD + THUMB_W / 2 + SWITCH_TRAVEL * this.value.value) * scale,
        y,
        lerp(THUMB_W, SWITCH_LIFTED_W, lift) * stretchX * scale,
        lerp(THUMB_H, SWITCH_LIFTED_H, lift) * stretchY * scale,
      ),
      thumbColor: thumbColor ?? WHITE,
      shadow: 0,
      underPull: lerp(...SWITCH_UNDER_PULL, lift),
    };
  }
}
