/** Folds a tab bar down to its current tab, and takes what lies above it down beside that. */

import type { SpringFeel } from "../core/look.ts";
import { clamp01, lerp, ramp } from "../core/math.ts";
import { AnalyticalSpring, AnalyticalSpringSpec } from "../core/spring.ts";
import { foldAt } from "../core/tabFold.ts";
import { isReducedMotion } from "../engine/capabilities.ts";
import { Steps } from "../engine/steps.ts";

const FOLD = new AnalyticalSpringSpec(1, 0.42);
/** CSS px from the edge of the bar to its tabs, and between the bar and what lies above or beside it. */
const INSET = 4;
export const BESIDE = 8;
/** The bar is out of the way when this much of the movement is over, so that the two don't cross for long. */
const BAR_FIRST = 0.7;

export class TabBarFold {
  private readonly group: HTMLElement;
  private readonly spring = new AnalyticalSpring(0.0005, 0.005);
  /** The middle of the current tab, from the edge of the row that stays where it is. */
  private readonly center = new AnalyticalSpring(0.05, 0.5);
  private readonly steps: Steps;
  private readonly sizes: ResizeObserver;
  private readonly input = new AbortController();
  private selected = 0;
  /** The size of the row above, while everything is held in its place. */
  private own: number | null = null;
  feel: SpringFeel | null = null;

  /** `group` has the bar in it, with its row of tabs, and before it what goes along. */
  constructor(group: HTMLElement) {
    this.group = group;
    this.steps = new Steps((seconds) => {
      this.spring.advance(seconds);
      this.center.advance(seconds);
      this.draw();
      return !this.spring.isSettled || !this.center.isSettled;
    });
    this.sizes = new ResizeObserver(() => this.own !== null && this.draw());
    this.sizes.observe(group);
    // It may have more room than when it was measured.
    window.addEventListener("resize", () => {
      if (this.own === null) return;
      this.clear();
      this.draw();
    }, { passive: true, signal: this.input.signal });
  }

  leave(): void {
    this.steps.stop();
    this.sizes.disconnect();
    this.input.abort();
    this.clear();
  }

  turn(isFolded: boolean, selected: number): void {
    const wasOpen = this.spring.value === 0 && this.spring.isSettled;
    this.selected = selected;
    this.spring.target(isFolded ? 1 : 0, this.feel?.of(FOLD) ?? FOLD);
    this.center.target(this.middle(), FOLD);
    if (wasOpen) this.center.finish();
    if (isReducedMotion()) {
      this.spring.finish();
      this.center.finish();
    }
    this.steps.start();
  }

  private get bar(): HTMLElement {
    return this.group.lastElementChild as HTMLElement;
  }

  /** To a fraction of a px, which Firefox has. */
  private get width(): number {
    return parseFloat(getComputedStyle(this.group).width) || 0;
  }

  /** The bar as wide as its place is, and how many tabs share that. */
  private measure() {
    const { width } = this;
    const row = this.bar.lastElementChild as HTMLElement;
    const count = Math.max(row.childElementCount, 1);
    return { row, width, count, tab: (width - 2 * INSET) / count };
  }

  private middle(): number {
    return INSET + (this.selected + 0.5) * this.measure().tab;
  }

  /** What moves in the group is what it takes its size from, so that is written down first. */
  private hold(above: HTMLElement | null): number {
    if (this.own !== null) return this.own;
    const { width, group: { style } } = this;
    const own = above?.offsetHeight ?? 0;
    style.gridTemplateColumns = `${width}px`;
    if (above) style.gridTemplateRows = `${own}px auto`;
    return (this.own = own);
  }

  private draw(): void {
    const { group, bar, spring } = this;
    const share = clamp01(spring.value);
    if (share === 0 && spring.isSettled) return this.clear();
    const above = group.childElementCount > 1 ? (group.firstElementChild as HTMLElement) : null;
    const own = this.hold(above);
    const { row, width, tab } = this.measure();
    if (this.center.isSettled) this.center.reset(this.middle());
    const fold = foldAt({ width, tab, center: this.center.value, inset: INSET }, ramp(share, 0, BAR_FIRST));
    const ahead = getComputedStyle(group).direction === "rtl" ? -1 : 1;
    bar.style.width = `${fold.width.toFixed(2)}px`;
    Object.assign(row.style, { flex: "none", width: `${(width - 2 * INSET).toFixed(2)}px`, transform: `translateX(${(-ahead * fold.shift).toFixed(2)}px)` });

    if (!above) return;
    const from = foldAt({ width, tab, center: 0, inset: INSET }, 1).width + BESIDE;
    // As high as the bar that it is beside, and in its middle on the way.
    const height = bar.offsetHeight;
    Object.assign(above.style, {
      width: `${(width - share * from).toFixed(2)}px`,
      height: `${lerp(own, height, share).toFixed(2)}px`,
      transform: `translate(${(ahead * share * from).toFixed(2)}px, ${(share * (own + BESIDE)).toFixed(2)}px)`,
    });
  }

  /** The stylesheet has the bar as it is when nothing is folded. */
  private clear(): void {
    this.own = null;
    const { row } = this.measure();
    const above = this.group.childElementCount > 1 ? (this.group.firstElementChild as HTMLElement) : null;
    for (const property of ["grid-template-columns", "grid-template-rows"]) this.group.style.removeProperty(property);
    for (const element of [this.bar, row, above]) {
      for (const property of ["flex", "width", "height", "transform"]) element?.style.removeProperty(property);
    }
  }
}
