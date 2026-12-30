/** What a finger was doing when it let go: its speed, and where that would carry it. */

/** How far back a speed reading looks. A finger that rested this long has no speed left. */
const WINDOW_MS = 50;
/** Below this (px/s) a release is a careful one and stays where it is. */
const CAREFUL = 150;
/** `UIScrollView.DecelerationRate.fast`. */
const DECELERATION = 0.99;

/** Speed of a pointer along one axis, across unless it is told otherwise. */
export class PointerSpeed {
  private readonly samples: { readonly x: number; readonly at: number }[] = [];

  start(x: number, at: number): void {
    this.samples.length = 0;
    this.add(x, at);
  }

  add(x: number, at: number): void {
    this.samples.push({ x, at });
    while (this.samples.length > 2 && at - this.samples[1].at > WINDOW_MS) this.samples.shift();
  }

  /** A move event, with every position in it: a busy page may hear of a whole flick at once. */
  follow(e: PointerEvent, axis: "clientX" | "clientY" = "clientX"): void {
    const merged = e.getCoalescedEvents?.() ?? [];
    for (const event of merged.length > 0 ? merged : [e]) this.add(event[axis], event.timeStamp);
  }

  /** px/s at time `at` (ms, on the clock of the events). */
  read(at: number): number {
    const { samples } = this;
    const end = samples.length - 1;
    if (end < 1 || at - samples[end].at > WINDOW_MS) return 0;
    // Slow devices may leave a single sample in the window: then the one before it counts too.
    const from = Math.min(samples.findIndex((s) => at - s.at <= WINDOW_MS), end - 1);
    const [first, last] = [samples[from], samples[end]];
    return last.at > first.at ? ((last.x - first.x) / (last.at - first.at)) * 1000 : 0;
  }
}

/** px a flick at `speed` px/s coasts on: Apple's projection from "Designing Fluid Interfaces" (WWDC18). */
export function projectFlick(speed: number): number {
  const flick = Math.sign(speed) * Math.max(Math.abs(speed) - CAREFUL, 0);
  return ((flick / 1000) * DECELERATION) / (1 - DECELERATION);
}
