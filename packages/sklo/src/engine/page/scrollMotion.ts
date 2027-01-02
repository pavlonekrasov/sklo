/**
 * Scroll-driven animations run for as long as they exist, but only go anywhere with a scroll. So they
 * are not waited for: the page is read again once one that glass sees is not where it was last read.
 */

interface Seen {
  readonly progress: number | null;
  /** Glass saw it then, and still shows it there once it has left. */
  readonly near: boolean;
}

/** What these change stays within the element, wherever that is. */
const OWN_BOX = /^(color|fill|stroke|opacity|visibility|box-shadow|background-color|border-.*color|outline-color|text-decoration-color|transform|translate|scale|rotate|clip-path|filter)$/;
const NOT_PROPERTIES = new Set(["offset", "computedOffset", "easing", "composite"]);

export function isScrollDriven({ timeline }: Animation): boolean {
  const { ScrollTimeline } = globalThis as { ScrollTimeline?: new () => AnimationTimeline };
  return !!ScrollTimeline && timeline instanceof ScrollTimeline;
}

/** Whether all it changes shows where its target is, and nowhere else. */
function staysInBox(effect: KeyframeEffect): boolean {
  if (effect.pseudoElement) return false;
  return effect
    .getKeyframes()
    .flatMap((frame) => Object.keys(frame))
    .every((key) => NOT_PROPERTIES.has(key) || OWN_BOX.test(key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)));
}

export class ScrollMotion {
  private seen = new Map<Animation, Seen>();
  private readonly boxed = new WeakMap<AnimationEffect, boolean>();

  private readonly isGlass: (element: Element) => boolean;
  private readonly isAside: (element: Element) => boolean;

  /** `isAside` says whether an element is away from all glass. */
  constructor(isGlass: (element: Element) => boolean, isAside: (element: Element) => boolean) {
    this.isGlass = isGlass;
    this.isAside = isAside;
  }

  /** Keeps how far each one is, as the page is about to be read. */
  record(animations: readonly Animation[]): void {
    this.seen = new Map();
    for (const animation of animations) {
      const { effect } = animation;
      if (!(effect instanceof KeyframeEffect) || !effect.target || !isScrollDriven(animation) || this.isGlass(effect.target)) continue;
      this.seen.set(animation, { progress: progressOf(effect), near: this.isNear(effect) });
    }
  }

  has(animation: Animation): boolean {
    return this.seen.has(animation);
  }

  /** Whether glass shows one of them where it no longer is. */
  get moved(): boolean {
    for (const [{ effect }, { progress, near }] of this.seen) {
      if (!(effect instanceof KeyframeEffect) || progressOf(effect) === progress) continue;
      if (near || this.isNear(effect)) return true;
    }
    return false;
  }

  private isNear(effect: KeyframeEffect): boolean {
    let boxed = this.boxed.get(effect);
    if (boxed === undefined) this.boxed.set(effect, (boxed = staysInBox(effect)));
    return !boxed || !effect.target || !this.isAside(effect.target);
  }
}

const progressOf = (effect: AnimationEffect): number | null => effect.getComputedTiming().progress ?? null;
