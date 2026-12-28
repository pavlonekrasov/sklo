/**
 * Springs, solved exactly so that they move alike at 60, 120 and 240 Hz, and what they do to glass:
 * a drop that flexes as it speeds up, and a control that gives under the finger.
 */

import { clamp, lerp, ramp } from "./math.ts";

/** How a spring moves, in SwiftUI's terms: 1 doesn't bounce, and `response` is its pace in seconds. */
export class AnalyticalSpringSpec {
  readonly dampingRatio: number;
  readonly response: number;
  /** Of the equation of motion, x'' = -stiffness * x - 2 * decay * x'. */
  readonly stiffness: number;
  readonly decay: number;
  /** Radians a second it swings at; 0 if it doesn't. */
  readonly swing: number;

  constructor(dampingRatio: number, response: number) {
    this.dampingRatio = Number.isFinite(dampingRatio) ? clamp(dampingRatio, 0.05, 1) : 1;
    this.response = Number.isFinite(response) ? Math.max(0.02, response) : 0.35;
    const omega = (2 * Math.PI) / this.response;
    this.stiffness = omega * omega;
    this.decay = this.dampingRatio * omega;
    this.swing = this.dampingRatio > 0.9999 ? 0 : Math.sqrt(this.stiffness - this.decay * this.decay);
  }
}

const DEFAULT_SPEC = new AnalyticalSpringSpec(1, 0.35);

/**
 * A spring that knows where it will be at any time from now, so that its way doesn't depend on the
 * frame rate. A new target keeps its speed.
 */
export class AnalyticalSpring {
  value = 0;
  velocity = 0;
  private destination = 0;
  private spec = DEFAULT_SPEC;
  private readonly valueTolerance: number;
  private readonly velocityTolerance: number;

  constructor(valueTolerance = 0.2, velocityTolerance = 3) {
    this.valueTolerance = valueTolerance;
    this.velocityTolerance = velocityTolerance;
  }

  get targetValue(): number {
    return this.destination;
  }

  get isSettled(): boolean {
    const near = Math.abs(this.value - this.destination) < this.valueTolerance;
    return near && Math.abs(this.velocity) < this.velocityTolerance;
  }

  target(next: number, spec: AnalyticalSpringSpec): void {
    this.destination = next;
    this.spec = spec;
  }

  reset(next: number): void {
    this.destination = next;
    this.finish();
  }

  finish(): void {
    this.value = this.destination;
    this.velocity = 0;
  }

  /** The same motion in other coordinates: every length becomes `x * scale + offset`. */
  remap(scale: number, offset: number): void {
    this.value = this.value * scale + offset;
    this.destination = this.destination * scale + offset;
    this.velocity *= scale;
  }

  advance(seconds: number): void {
    if (!(seconds > 0) || !Number.isFinite(seconds)) return;
    const { stiffness, decay, swing } = this.spec;
    const { velocity } = this;
    const from = this.value - this.destination;
    const fade = Math.exp(-decay * seconds);
    const cos = Math.cos(swing * seconds);
    // sin(swing * t) / swing, which is t for a spring that doesn't swing.
    const sin = swing > 0 ? Math.sin(swing * seconds) / swing : seconds;
    this.value = this.destination + fade * (from * cos + (velocity + decay * from) * sin);
    this.velocity = fade * (velocity * cos - (decay * velocity + stiffness * from) * sin);
    if (this.isSettled) this.finish();
  }
}

export function advanceAll(springs: Iterable<AnalyticalSpring>, seconds: number): void {
  for (const spring of springs) spring.advance(seconds);
}

export const allSettled = (springs: readonly AnalyticalSpring[]): boolean =>
  springs.every((spring) => spring.isSettled);

const REFERENCE_FRAME_SEC = 1 / 60;
/** Springs catch up on frames this slow. A longer gap means the page was away. */
const MAX_FRAME_SEC = 0.1;
/** The first frame after a rest has no frame before it to measure from. */
const FIRST_FRAME_SEC = 1 / 120;

/** Seconds between two frame times in ms; `last` is 0 on the first frame after a rest. */
export const frameSeconds = (now: number, last: number): number =>
  last > 0 ? clamp((now - last) / 1000, 0, MAX_FRAME_SEC) : FIRST_FRAME_SEC;

/** Frame-rate independent low-pass smoothing coefficient. */
export function lowPassAlpha(alphaPerFrame: number, seconds: number): number {
  const frames = clamp(seconds, 0, MAX_FRAME_SEC) / REFERENCE_FRAME_SEC;
  return 1 - Math.pow(1 - alphaPerFrame, frames);
}

const SOFT_CLAMP_SLOPE = 0.55;

/** `value`, slowed down past `lower` and `upper` and stopped a third of the range beyond them. */
export function softClamp(value: number, lower: number, upper: number): number {
  const inside = clamp(value, lower, upper);
  const room = (upper - lower) / 3;
  return room > 0 ? inside + room * Math.tanh((SOFT_CLAMP_SLOPE * (value - inside)) / room) : inside;
}

export interface LiquidFlexSpec {
  /** A side may shrink and grow to these shares of itself, and by no more than `scalePoints` px. */
  readonly minScale: number;
  readonly maxScale: number;
  readonly scalePoints: number;
  /** The acceleration that takes it there, in px per second squared. */
  readonly normalization: number;
}

/**
 * What acceleration does to a drop: speeding up makes it longer and flatter, braking shorter and
 * taller. `driftPx` moves its centre back by what it grew, so that its front stays where it was.
 */
export function computeLiquidFlex(
  acceleration: number,
  velocity: number,
  width: number,
  height: number,
  spec: LiquidFlexSpec,
): { readonly scaleX: number; readonly scaleY: number; readonly driftPx: number } {
  if (width <= 0 || height <= 0) return { scaleX: 1, scaleY: 1, driftPx: 0 };
  const push = acceleration / spec.normalization;
  const range = (side: number) => ({
    least: Math.max(spec.minScale, 1 - spec.scalePoints / side),
    most: Math.min(spec.maxScale, 1 + spec.scalePoints / side),
  });
  const long = range(width);
  const flat = range(height);
  const scaleX = softClamp(lerp(1, long.most, push), long.least, long.most);
  const scaleY = softClamp(lerp(1, flat.least, push), flat.least, flat.most);
  return { scaleX, scaleY, driftPx: (Math.sign(velocity) * (width - width * scaleX)) / 2 };
}

/** CSS px a press adds to the longer side: of a button, and of a card. */
const SWELL = { button: 16, card: 4 };
/** A pull lengthens the glass at this rate, and by this share at most. */
const STRETCH = 0.0012;
const MAX_STRETCH = 0.14;
/** Its centre goes along by this much of the stretch, and more on glass that swells more. */
const LEAN = 0.9;
const LEAN_PER_SWELL = 3;

/** How much a press makes glass of this size grow, as a share of it. */
export const tactileSwellRatio = (width: number, height: number): number =>
  lerp(SWELL.button, SWELL.card, ramp(Math.min(width, height), 80, 140)) / Math.max(width, height, 1);

/**
 * Glass under a finger that presses it (`press` from 0 to 1) and has moved by `dx`, `dy` CSS px: it
 * swells, stretches along the pull as much as it narrows across it, and leans after the finger.
 */
export function computeTactilePress(
  dx: number,
  dy: number,
  press: number,
  width: number,
  height: number,
  elasticity = 1,
): { readonly scaleX: number; readonly scaleY: number; readonly shiftX: number; readonly shiftY: number } {
  const give = Number.isFinite(elasticity) ? clamp(elasticity, 0, 1.5) : 1;
  const swell = give * tactileSwellRatio(width, height);
  const size = 1 + swell * press;
  const pull = Math.hypot(dx, dy);
  if (give === 0 || pull <= 0.01) return { scaleX: size, scaleY: size, shiftX: 0, shiftY: 0 };

  const [x, y] = [dx / pull, dy / pull];
  // From the centre to the edge, more or less, in the direction of the pull.
  const reach = (Math.abs(x) * width + Math.abs(y) * height) / 2;
  const limit = MAX_STRETCH * Math.min(give, 1.3);
  const stretch = limit * Math.tanh((STRETCH * swell * pull * pull) / (limit * Math.max(pull + reach, 1)));
  // All of it when pulled along an axis, none when pulled along the diagonal.
  const longer = stretch * (x * x - y * y);
  const lean = stretch * (1 + swell) * (LEAN + LEAN_PER_SWELL * swell);
  return {
    scaleX: size * (1 + longer),
    scaleY: size * (1 - longer),
    shiftX: lean * x * width,
    shiftY: lean * y * height,
  };
}

const RUBBER = 0.55;

/** How far something gives when pulled `px` past its end: ever less, and never as far as `most`. */
export function appleRubberBand(px: number, most: number): number {
  if (most <= 0) return 0;
  const pull = (RUBBER * px) / most;
  return (most * pull) / (1 + Math.abs(pull));
}

/** The size of the symbol at a slider's end, `seconds` after the thumb hit it: two small bounces. */
export function sliderEndSymbolScale(seconds: number): number {
  if (!(seconds >= 0 && seconds < 0.7)) return 1;
  return 1 + 0.22 * Math.exp(-7.5 * seconds) * Math.sin(3.8 * Math.PI * seconds);
}
