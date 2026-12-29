/** Moves the dots of a page control, and the one that marks the page. */

import type { SpringFeel } from "../core/look.ts";
import { RowMark } from "../core/mark.ts";
import { dotSize, firstShown } from "../core/pages.ts";
import { AnalyticalSpring, AnalyticalSpringSpec } from "../core/spring.ts";
import { isReducedMotion } from "../engine/capabilities.ts";
import { Steps } from "../engine/steps.ts";

/** CSS px from one dot to the next, and across one. The stylesheet has the same. */
export const PITCH = 16;
const DOT = 8;
const SCROLL = new AnalyticalSpringSpec(1, 0.3);

export class PageDots {
  private readonly track: HTMLElement;
  private readonly mark = new RowMark(0, 1);
  /** The first dot in sight, on its way. */
  private readonly scroll = new AnalyticalSpring(0.005, 0.05);
  private readonly steps: Steps;
  private count = 0;
  /** The first dot in sight once everything has come to rest. */
  first = 0;

  /** `track` has the mark in it, and then the dots. */
  constructor(track: HTMLElement) {
    this.track = track;
    this.steps = new Steps((seconds) => {
      this.mark.advance(seconds);
      this.scroll.advance(seconds);
      this.draw();
      return !this.mark.isSettled || !this.scroll.isSettled;
    });
  }

  set feel(feel: SpringFeel) {
    this.mark.feel = feel;
  }

  leave(): void {
    this.steps.stop();
  }

  goTo(page: number, count: number): void {
    const isNew = this.count === 0;
    const isStill = isNew || isReducedMotion();
    this.count = count;
    // Dots look the same from both sides. The stylesheet can only guess the direction of the page.
    const row = this.track.parentElement;
    if (row) row.style.transform = getComputedStyle(row).direction === "rtl" ? "scaleX(-1)" : "none";
    this.first = firstShown(count, page, this.first);
    this.scroll.target(this.first, SCROLL);
    this.mark.goTo({ top: page * PITCH + (PITCH - DOT) / 2, height: DOT }, isStill);
    if (isStill) this.scroll.finish();
    if (isNew) this.mark.advance(1);
    this.draw();
    this.steps.start();
  }

  private draw(): void {
    const { track, mark, scroll, count } = this;
    const [plate, ...dots] = Array.from(track.children) as HTMLElement[];
    const first = scroll.value;
    track.style.transform = `translateX(${(-first * PITCH).toFixed(2)}px)`;
    dots.forEach((dot, i) => void (dot.style.transform = `scale(${dotSize(i, first, count).toFixed(3)})`));
    const { top, bottom, inset } = mark.shape;
    plate.style.left = `${top.toFixed(2)}px`;
    plate.style.width = `${(bottom - top).toFixed(2)}px`;
    plate.style.height = `${(DOT - 2 * inset).toFixed(2)}px`;
  }
}
