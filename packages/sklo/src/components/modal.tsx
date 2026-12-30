"use client";

/**
 * What an alert and a sheet have in common: a page that dims and can't be used under them, focus that stays
 * on them and goes back where it was, and a life that ends when the last frame of their leaving has gone.
 */

import { useCallback, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { inkLikePage, PATIENCE } from "../engine/layers/shared.ts";
import { Steps } from "../engine/steps.ts";
import { focusedNow, giveBackFocus, loopTab, tabStops, useOverlay } from "./overlays.ts";

/** How dark the page gets under a panel, on a light and on a dark one. */
const DIM = { light: 0.2, dark: 0.48 } as const;
export const pageDim = (isDark: boolean): number => DIM[isDark ? "dark" : "light"];

/** Text is read on such a panel, so what is behind it is only light and colour. */
export const PANEL_FROST = 14;

/** Keys that scroll the page, unless what has the focus needs them. */
const SCROLL_KEYS = /* @__PURE__ */ new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);
const TAKES_KEYS = 'input, select, textarea, button, a, summary, [contenteditable], [role="slider"], [role^="menu"]';

/** px a finger goes before it is known to pull. */
export const SLOP = 8;
/** What does something of its own with a finger that moves on it. */
export const OWN_GESTURE = 'input[type="range"], [role="slider"], [role="switch"], [role="radiogroup"], [role="tablist"]';
export const TYPED_IN =
  'input:not([type="checkbox"], [type="radio"], [type="range"], [type="button"], [type="submit"]), textarea, [contenteditable]';

/** Whether something from `from` up to `root` can still scroll by `dy`. */
export function scrolls(from: EventTarget | null, root: HTMLElement, dy: number): boolean {
  for (let at = from as HTMLElement | null; at && at !== root; at = at.parentElement) {
    const { scrollTop, scrollHeight, clientHeight } = at;
    if (scrollHeight <= clientHeight + 1 || !/auto|scroll/.test(getComputedStyle(at).overflowY)) continue;
    if (dy < 0 ? scrollTop > 0 : scrollTop + clientHeight < scrollHeight - 1) return true;
  }
  return false;
}

/** Whether what a finger does from `from` on, `dy` px of a scroll, is for the panel itself. */
export type Pulls = (from: EventTarget | null, dy: number) => boolean;

/** The page under `root` stays where it is. Hiding its scroll bar for that would shift it. */
export function holdPage(root: HTMLElement, signal: AbortSignal, pulls: Pulls = () => false): void {
  let last = 0;
  const wheel = (event: WheelEvent) => {
    // With Ctrl it zooms.
    if (!event.ctrlKey && !scrolls(event.target, root, event.deltaY)) event.preventDefault();
  };
  const touch = (event: TouchEvent) => {
    if (event.type === "touchstart") last = event.touches[0].clientY;
    else if (event.touches.length === 1 && event.cancelable) {
      const dy = last - event.touches[0].clientY;
      if (pulls(event.target, dy) || !scrolls(event.target, root, dy)) event.preventDefault();
    }
  };
  const key = (event: KeyboardEvent) => {
    const { target, defaultPrevented } = event;
    if (defaultPrevented || !SCROLL_KEYS.has(event.key)) return;
    if (target instanceof Element && target !== document.body) {
      if (event.key === " " ? target.matches(TAKES_KEYS) : target.matches(TAKES_KEYS.replace("button, a, summary, ", ""))) return;
      const down = !["ArrowUp", "PageUp", "Home"].includes(event.key);
      if (scrolls(target, root, down ? 1 : -1)) return;
    }
    event.preventDefault();
  };
  root.addEventListener("wheel", wheel, { passive: false, signal });
  root.addEventListener("touchstart", touch, { passive: true, signal });
  root.addEventListener("touchmove", touch, { passive: false, signal });
  window.addEventListener("keydown", key, { signal });
}

export interface ModalMotion {
  /** Sets out for open or closed from wherever it is. */
  turn(open: boolean): void;
  /** Moves on and shows it; returns whether it goes on. */
  step(seconds: number): boolean;
  /** Whether nothing of it can be seen any more. */
  readonly isGone: boolean;
}

interface ModalOptions {
  readonly open: boolean;
  /** Escape, or a press beside it. */
  readonly dismiss: () => void;
  readonly onClosed?: () => void;
  readonly panel: RefObject<HTMLElement | null>;
  /** What gets the focus: the first thing that can have it, or the panel. */
  readonly firstStop?: (panel: HTMLElement) => HTMLElement | null | undefined;
  /** Called as it comes into the page. */
  readonly motion: () => ModalMotion;
  /** By default nothing pulls at the panel. */
  readonly pulls?: Pulls;
}

export interface Modal {
  readonly mounted: boolean;
  /** What shows the panel, on top of the page. */
  readonly show: (content: ReactNode) => ReactNode;
  /** Has it take another step, as when something has pulled at it. */
  readonly move: () => void;
}

export function useModal({ open, dismiss, onClosed, panel, firstStop, motion, pulls }: ModalOptions): Modal {
  const [mounted, setMounted] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const moving = useRef<{ readonly motion: ModalMotion; readonly steps: Steps } | null>(null);
  const latest = useRef({ open, motion, onClosed, firstStop, pulls });
  useLayoutEffect(() => {
    latest.current = { open, motion, onClosed, firstStop, pulls };
  });

  // Before the page is out of reach, and before anything on the panel takes the focus.
  const opener = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    opener.current = focusedNow();
    setMounted(true);
  }, [open]);

  useLayoutEffect(() => {
    if (!mounted) return;
    const made = latest.current.motion();
    const surface = panel.current;
    if (surface) inkLikePage(surface);
    let waited = 0;
    const steps = new Steps((seconds) => {
      // It sets out as glass, which takes a frame or two. Only with much to compile first it comes as frost.
      if (surface && !surface.dataset.glassMode && latest.current.open) {
        waited += seconds;
        if (waited < PATIENCE) return true;
        surface.dataset.glassMode = "frost";
      }
      const goesOn = made.step(seconds);
      if (!made.isGone || latest.current.open) return goesOn;
      setMounted(false);
      latest.current.onClosed?.();
      return false;
    });
    moving.current = { motion: made, steps };
    return () => {
      steps.stop();
      moving.current = null;
    };
  }, [mounted, panel]);

  useLayoutEffect(() => {
    if (!moving.current) return;
    moving.current.motion.turn(open);
    moving.current.steps.start();
    // The page can be used again as soon as it begins to leave.
    if (root.current) root.current.inert = !open;
  }, [mounted, open]);

  const active = mounted && open;

  useOverlay(active, {
    modal: true,
    get root() {
      return root.current;
    },
    holds: (node) => !!panel.current?.contains(node),
    dismiss,
  });

  useLayoutEffect(() => {
    if (!active || !root.current) return;
    const hold = new AbortController();
    holdPage(root.current, hold.signal, (from, dy) => latest.current.pulls?.(from, dy) ?? false);
    return () => hold.abort();
  }, [active]);

  useLayoutEffect(() => {
    if (!active) return;
    const surface = panel.current;
    if (surface) (latest.current.firstStop?.(surface) ?? tabStops(surface)[0] ?? surface).focus({ preventScroll: true });
    return () => giveBackFocus(surface, opener.current);
  }, [active, panel]);

  const show = (content: ReactNode) =>
    mounted
      ? createPortal(
          <div
            ref={root}
            className="sklo-overlay sklo-overlay--modal"
            data-sklo-ignore=""
            onKeyDown={(event) => {
              // What has been opened from here is above it, and keeps Tab for itself.
              if (panel.current?.contains(event.target as Node)) loopTab(event, panel.current);
            }}
          >
            {content}
          </div>,
          document.body,
        )
      : null;

  return { mounted, show, move: useCallback(() => moving.current?.steps.start(), []) };
}
