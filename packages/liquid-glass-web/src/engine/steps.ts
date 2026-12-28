/**
 * What moves the page's own elements, such as a field that grows or a panel that comes up. It runs with
 * and without WebGL2, and in every frame before the glass is drawn, which so lies exactly on its element.
 */

import { frameSeconds } from "../core/spring.ts";

export class Steps {
  private static readonly running = new Set<Steps>();
  private static request = 0;
  /** The frame that has been taken care of. */
  private static done = -1;

  /** Moves everything on to the frame at `now`: whoever comes first in that frame does it for all. */
  static run(now: number): void {
    if (now === Steps.done) return;
    Steps.done = now;
    for (const steps of Steps.running) steps.take(now);
    if (Steps.running.size > 0) Steps.ask();
  }

  private static ask(): void {
    Steps.request ||= requestAnimationFrame((now) => {
      Steps.request = 0;
      Steps.run(now);
      if (Steps.running.size > 0) Steps.ask();
    });
  }

  private readonly step: (seconds: number) => boolean;
  private last = 0;

  /** `step` is told how long the frame took, and returns whether it wants another one. */
  constructor(step: (seconds: number) => boolean) {
    this.step = step;
  }

  start(): void {
    if (Steps.running.has(this)) return;
    this.last = 0;
    Steps.running.add(this);
    Steps.ask();
  }

  stop(): void {
    Steps.running.delete(this);
    if (Steps.running.size > 0) return;
    cancelAnimationFrame(Steps.request);
    Steps.request = 0;
  }

  private take(now: number): void {
    const seconds = frameSeconds(now, this.last);
    this.last = now;
    let goesOn = false;
    try {
      goesOn = this.step(seconds);
    } catch (error) {
      // The page hears of it, but the others and the glass still get their frame.
      queueMicrotask(() => {
        throw error;
      });
    }
    if (!goesOn) Steps.running.delete(this);
  }
}
