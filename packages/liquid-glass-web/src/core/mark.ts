/**
 * The plate behind one of several rows, such as the row of a menu under the mouse. On its way to another
 * row the edge in front hurries ahead and the other one trails after it, so it stretches, and springs back
 * into shape. Tabs that lie side by side are rows too, with `top` for the left.
 */

import { NEUTRAL_FEEL } from "./look.ts";
import { clamp01, lerp } from "./math.ts";
import { AnalyticalSpring, AnalyticalSpringSpec, advanceAll, allSettled, softClamp } from "./spring.ts";

const spec = (dampingRatio: number, response: number) => new AnalyticalSpringSpec(dampingRatio, response);

const FRONT = { damping: 0.85, response: 0.13 };
const BACK = { damping: 0.62, response: 0.27 };
/** On a way longer than this, in CSS px, the back keeps up better, or the mark would cover many rows. */
const FREE_WAY = 44;
const FADE = spec(1, 0.14);
/** One that is fainter than this comes up in its new place; any other goes on from where it shows. */
const GONE = 0.3;
/** Past these shares of its height it hardly gives: its edges could pass each other when it turns around. */
const HEIGHT = { least: 0.85, most: 1.5 };
/** The stretch, in CSS px, that slims it by two thirds of its pinch. */
const PINCHED_AT = 16;

/** A row, CSS px from the top of what it is in. */
export interface MarkedRow {
  readonly top: number;
  readonly height: number;
}

export class RowMark {
  feel = NEUTRAL_FEEL;
  private readonly top = new AnalyticalSpring(0.1, 3);
  private readonly bottom = new AnalyticalSpring(0.1, 3);
  /** The height it would have at rest, which is on its way too where the rows differ. */
  private readonly rest = new AnalyticalSpring(0.1, 3);
  private readonly alpha = new AnalyticalSpring(0.004, 0.05);
  private readonly springs = [this.top, this.bottom, this.rest, this.alpha];
  private readonly inset: number;
  private readonly pinch: number;

  /** `inset` is what it leaves free on both sides, and `pinch` how much more that is on a long stretch. */
  constructor(inset = 0, pinch = 0) {
    this.inset = inset;
    this.pinch = pinch;
  }

  get isSettled(): boolean {
    return allSettled(this.springs);
  }

  get opacity(): number {
    return clamp01(this.alpha.value);
  }

  get shape(): { readonly top: number; readonly bottom: number; readonly inset: number } {
    const [top, bottom, rest] = [this.top.value, this.bottom.value, this.rest.value];
    const height = softClamp(bottom - top, HEIGHT.least * rest, HEIGHT.most * rest);
    const middle = (top + bottom) / 2;
    const inset = this.inset + this.pinch * Math.tanh((height - rest) / PINCHED_AT);
    return { top: middle - height / 2, bottom: middle + height / 2, inset };
  }

  /** Goes to `row`, or fades out. A `stiff` one keeps its shape on the way. */
  goTo(row: MarkedRow | null, stiff = false): void {
    const { top, bottom, rest, alpha, feel } = this;
    if (row) {
      const end = row.top + row.height;
      const way = row.top + end - top.value - bottom.value;
      const [front, back] = way > 0 ? [bottom, top] : [top, bottom];
      const loose = stiff ? 0 : Math.min(feel.elasticity, 1) * Math.min(1, FREE_WAY / Math.max(Math.abs(way) / 2, 1));
      const trails = spec(lerp(FRONT.damping, BACK.damping, loose), lerp(FRONT.response, BACK.response, loose));
      const leads = feel.of(spec(FRONT.damping, FRONT.response));
      front.target(front === top ? row.top : end, leads);
      back.target(back === top ? row.top : end, feel.of(trails));
      rest.target(row.height, leads);
      if (alpha.value < GONE) for (const spring of [top, bottom, rest]) spring.finish();
    }
    alpha.target(row ? 1 : 0, FADE);
  }

  advance(seconds: number): void {
    advanceAll(this.springs, seconds);
  }
}
