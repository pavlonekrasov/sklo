/** Which of its dots a page control shows, and how large each is. */

import { clamp, clamp01, lerp } from "./math.ts";

/** More than this are too many to count at a glance, and too wide for a phone. */
export const MOST_DOTS = 11;
/** The sizes of the last dots towards more pages. The one of the page itself is never that far out. */
const SMALLER = [0, 0.4, 0.7, 1] as const;
const FULL_FROM = SMALLER.length - 2;

/** The first dot in sight, if it was `before` until now. It stays unless `page` would be one of the smaller ones. */
export function firstShown(count: number, page: number, before: number): number {
  const wanted = clamp(before, page - (MOST_DOTS - 1 - FULL_FROM), page - FULL_FROM);
  return clamp(wanted, 0, Math.max(0, count - MOST_DOTS));
}

/** `beyond` is how many pages there are past this end, and `inside` how many dots there are up to it. */
function sizeAt(inside: number, beyond: number): number {
  const at = clamp(inside + 1, 0, SMALLER.length - 1);
  const low = Math.min(Math.floor(at), SMALLER.length - 2);
  return lerp(1, lerp(SMALLER[low], SMALLER[low + 1], at - low), clamp01(beyond));
}

/** The share of its full size that `dot` has while `first`, which may be on its way, is the first in sight. */
export function dotSize(dot: number, first: number, count: number): number {
  const inside = dot - first;
  return Math.min(sizeAt(inside, first), sizeAt(MOST_DOTS - 1 - inside, count - MOST_DOTS - first));
}
