/** How a panel comes up in the middle of the page, out of nothing, and goes again: a little small and faint. */

import { NEUTRAL_FEEL } from "./look.ts";
import { clamp01 } from "./math.ts";
import { AnalyticalSpring, AnalyticalSpringSpec, advanceAll, allSettled } from "./spring.ts";

const spec = (dampingRatio: number, response: number) => new AnalyticalSpringSpec(dampingRatio, response);

const GROW = /* @__PURE__ */ spec(0.76, 0.36);
const SHRINK = /* @__PURE__ */ spec(1, 0.3);
const APPEAR = /* @__PURE__ */ spec(1, 0.2);
const VANISH = /* @__PURE__ */ spec(1, 0.17);
/** Its size when it begins to come up, and where it is bound for when it goes. */
const SMALL = 0.86;
const LEAVING = 0.94;
/** Fainter than this, nobody sees it begin again at its small size. */
const FAINT = 0.05;

export class Presence {
  feel = NEUTRAL_FEEL;
  private readonly shown = new AnalyticalSpring(0.002, 0.02);
  private readonly size = new AnalyticalSpring(0.0005, 0.01);
  private readonly springs = [this.shown, this.size];

  constructor() {
    this.size.reset(1);
  }

  get opacity(): number {
    return clamp01(this.shown.value);
  }

  get scale(): number {
    return this.size.value;
  }

  get isSettled(): boolean {
    return allSettled(this.springs);
  }

  /** Whether there is nothing left to see, and nothing on its way. */
  get isGone(): boolean {
    return this.shown.targetValue === 0 && this.shown.isSettled;
  }

  turn(open: boolean, reducedMotion = false): void {
    const { shown, size, feel } = this;
    if (reducedMotion) size.reset(1);
    else if (open) {
      if (shown.value < FAINT) size.reset(SMALL);
      size.target(1, feel.of(GROW));
    } else size.target(LEAVING, SHRINK);
    shown.target(open ? 1 : 0, open ? APPEAR : VANISH);
  }

  advance(seconds: number): void {
    advanceAll(this.springs, seconds);
  }
}
