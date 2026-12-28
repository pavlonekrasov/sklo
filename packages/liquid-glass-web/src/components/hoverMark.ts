/** The plate under what the mouse is on, in a row of buttons on one piece of glass. It glides from one to the next. */

import { RowMark, type MarkedRow } from "../core/mark.ts";
import type { SpringFeel } from "../core/look.ts";
import { isReducedMotion } from "../engine/capabilities.ts";
import { Steps } from "../engine/steps.ts";

/** CSS px that a plate gives way on both sides while it is long. */
const PINCH = 2;

export class HoverMark {
  private readonly mark: RowMark;
  private readonly plate: HTMLElement;
  private readonly row: HTMLElement;
  private readonly inset: number;
  private readonly steps: Steps;
  private under: HTMLElement | null = null;

  /** `plate` is a child of `row`; `inset` is what is free around it. */
  constructor(plate: HTMLElement, row: HTMLElement, inset: number) {
    this.plate = plate;
    this.row = row;
    this.inset = inset;
    this.mark = new RowMark(0, PINCH);
    this.steps = new Steps((seconds) => {
      this.mark.advance(seconds);
      this.draw();
      return !this.mark.isSettled;
    });
  }

  set feel(feel: SpringFeel) {
    this.mark.feel = feel;
  }

  /** Follows the mouse over the elements that match `items`, until `signal` aborts. */
  follow(items: string, signal: AbortSignal): void {
    const { row } = this;
    const over = ({ target, pointerType }: PointerEvent) => {
      if (pointerType === "touch") return;
      const item = (target as Element).closest<HTMLElement>(items);
      this.goTo(item && row.contains(item) ? item : null);
    };
    row.addEventListener("pointerover", over, { signal });
    row.addEventListener("pointerleave", () => this.goTo(null), { signal });
    signal.addEventListener("abort", () => this.steps.stop());
  }

  goTo(item: HTMLElement | null): void {
    if (item === this.under) return;
    this.under = item;
    this.mark.goTo(item && this.measure(item), isReducedMotion());
    this.steps.start();
  }

  /** From the inside of the row's border, and as large as it is when nothing presses it. */
  private measure(item: HTMLElement): MarkedRow {
    const { row, inset } = this;
    const from = row.getBoundingClientRect();
    const box = item.getBoundingClientRect();
    const scale = from.width / row.offsetWidth || 1;
    return {
      top: (box.left - from.left) / scale - row.clientLeft + inset,
      height: box.width / scale - 2 * inset,
    };
  }

  private draw(): void {
    const { plate, mark, inset } = this;
    const { top, bottom, inset: slim } = mark.shape;
    const { style } = plate;
    plate.hidden = mark.opacity === 0 && mark.isSettled;
    style.left = `${top.toFixed(2)}px`;
    style.width = `${(bottom - top).toFixed(2)}px`;
    style.top = style.bottom = `${(inset + slim).toFixed(2)}px`;
    style.opacity = mark.opacity.toFixed(3);
  }
}
