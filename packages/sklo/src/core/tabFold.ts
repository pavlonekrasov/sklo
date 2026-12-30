/** A tab bar that folds down to its current tab: when, and what is left of it on the way. */

import { clamp, lerp } from "./math.ts";

/** CSS px that the page goes one way before that counts. */
const ENOUGH = 12;

/** Tells from where a page has scrolled to whether people read on (true) or want to go elsewhere (false). */
export class ScrollSense {
  private isFolded = false;
  /** The farthest it has been in the direction that would not change anything. */
  private from: number;

  constructor(at: number) {
    this.from = at;
  }

  /** Returns what to do, or null if there is nothing to do. `end` is as far as the page can scroll. */
  follow(at: number, end: number): boolean | null {
    if (end <= 0) return null;
    // On iOS it bounces past either end.
    const place = clamp(at, 0, end);
    this.from = this.isFolded ? Math.max(this.from, place) : Math.min(this.from, place);
    const isDue = this.isFolded ? place === 0 || this.from - place > ENOUGH : place - this.from > ENOUGH;
    if (!isDue) return null;
    this.turn(!this.isFolded, place);
    return this.isFolded;
  }

  /** It has been folded, or unfolded, by something else. */
  turn(isFolded: boolean, at: number): void {
    this.isFolded = isFolded;
    this.from = at;
  }
}

export interface FoldingBar {
  /** Of the whole bar, CSS px. */
  readonly width: number;
  /** Width of a tab, and how far the middle of the current one is from the edge that stays where it is. */
  readonly tab: number;
  readonly center: number;
  /** Between the edge and the tabs. */
  readonly inset: number;
}

/** How wide the bar is when `share` of it (0..1) has folded away, and how far its tabs have moved to its edge. */
export function foldAt({ width, tab, center, inset }: FoldingBar, share: number): { readonly width: number; readonly shift: number } {
  const least = tab + 2 * inset;
  return { width: lerp(width, least, share), shift: share * (center - least / 2) };
}
