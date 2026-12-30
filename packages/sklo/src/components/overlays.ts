/**
 * The panels that are open above the page, the topmost last. Escape and a press outside are for that one,
 * and a modal one keeps the rest of the page out of reach.
 */

import { useLayoutEffect, useRef } from "react";

export interface Overlay {
  /** Whether `node` is on the panel, or on what opened it. */
  holds(node: Node): boolean;
  /** Escape, or a press outside. */
  dismiss(): void;
  /** The page can't be used until this one has gone. */
  readonly modal?: boolean;
  /** What it is in, if that is a child of the body. */
  readonly root?: HTMLElement | null;
}

const open: Overlay[] = [];
/** What was last pressed while a panel was open. */
let pressed: Node | null = null;

function onKey(event: KeyboardEvent): void {
  if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
  event.preventDefault();
  open[open.length - 1].dismiss();
}

/**
 * Keeps the rest of `press` from the page. The page is in reach again before the finger is up, and the click
 * goes to whatever is there then: a link, or the button that would open the panel once more.
 */
function swallowRest(press: Event): void {
  const over = new AbortController();
  const swallow = (event: Event) => {
    const isClick = event.type === "click";
    // A key and a script click too, and are not this press.
    if (isClick && (event as MouseEvent).detail === 0) return;
    event.preventDefault();
    event.stopPropagation();
    if (isClick) over.abort();
  };
  const options = { capture: true, signal: over.signal };
  window.addEventListener("mousedown", swallow, options);
  window.addEventListener("click", swallow, options);
  const end = (event: Event) => event !== press && over.abort();
  for (const type of ["pointerdown", "pointercancel"]) window.addEventListener(type, end, options);
}

function onPress(press: Event): void {
  pressed = press.target as Node;
  // From the top down, until one of them has it: each may close, which changes the list.
  for (const overlay of [...open].reverse()) {
    if (overlay.holds(press.target as Node)) return;
    overlay.dismiss();
    if (overlay.modal) return swallowRest(press);
  }
}

/** What was out of reach before the first modal panel came, by the elements it is set on. */
const before = new Map<HTMLElement, boolean>();

/** Leaves nothing but the topmost modal panel, and what has been opened from it, within reach. */
function keepApart(): void {
  const top = open.map(({ modal }) => modal === true).lastIndexOf(true);
  if (top < 0) {
    for (const [element, inert] of before) element.inert = inert;
    before.clear();
    return;
  }
  const free = open.slice(top);
  for (const element of Array.from(document.body.children) as HTMLElement[]) {
    if (!before.has(element)) before.set(element, element.inert);
    const isFree = free.some((overlay) => overlay.root === element || overlay.holds(element));
    element.inert = isFree ? (before.get(element) as boolean) : true;
  }
}

/** Puts a panel on top; returns how to take it away again. */
export function openOverlay(overlay: Overlay): () => void {
  if (open.length === 0) {
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPress, true);
  }
  open.push(overlay);
  if (overlay.modal) keepApart();
  return () => {
    open.splice(open.indexOf(overlay), 1);
    if (overlay.modal) keepApart();
    if (open.length > 0) return;
    pressed = null;
    window.removeEventListener("keydown", onKey);
    window.removeEventListener("pointerdown", onPress, true);
  };
}

/** Has the panel on top for as long as it is `active`. */
export function useOverlay(active: boolean, overlay: Overlay): void {
  const latest = useRef(overlay);
  useLayoutEffect(() => {
    latest.current = overlay;
  });
  // Before the browser paints, or a second Escape could come in between.
  useLayoutEffect(() => {
    if (!active) return;
    return openOverlay({
      holds: (node) => latest.current.holds(node),
      dismiss: () => latest.current.dismiss(),
      modal: latest.current.modal,
      get root() {
        return latest.current.root;
      },
    });
  }, [active]);
}

const TABBABLE =
  'a[href], button, input, select, textarea, summary, [tabindex], [contenteditable=""], [contenteditable="true"]';

/** What Tab stops at in `panel`, in order. */
export function tabStops(panel: HTMLElement): HTMLElement[] {
  return Array.from(panel.querySelectorAll<HTMLElement>(TABBABLE)).filter(
    (element) => element.tabIndex >= 0 && !element.matches(":disabled, [inert], [inert] *") && element.getClientRects().length > 0,
  );
}

/** Keeps Tab within `panel`: after the last stop comes the first. */
export function loopTab(event: { key: string; shiftKey: boolean; preventDefault(): void }, panel: HTMLElement | null): void {
  if (event.key !== "Tab" || !panel) return;
  const stops = tabStops(panel);
  const at = document.activeElement;
  if (stops.length > 0 && !panel.contains(at)) return;
  // A press on text leaves the focus on the panel, and in WebKit one on a button does too: Tab goes on from there.
  const from = at === panel && panel.contains(pressed) ? pressed : at;
  const side = event.shiftKey ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
  const ahead = stops.filter((stop) => !stop.contains(from) && from && from.compareDocumentPosition(stop) & side);
  // The browser finds the next one, except back from a press in WebKit, where it would be the button that was pressed,
  // even if that has the focus.
  if (ahead.length > 0 && !(event.shiftKey && (at === panel || at?.contains(pressed)))) return;
  event.preventDefault();
  const last = (some: HTMLElement[]) => some[some.length - 1];
  ((event.shiftKey ? (last(ahead) ?? last(stops)) : stops[0]) ?? panel).focus();
}

/** What the focus is on its way back to, from a panel that has just closed. */
let returning: HTMLElement | null = null;

/** What gets the focus back from a panel that has poured out of something. */
export const openedFrom = /* @__PURE__ */ new WeakMap<Element, HTMLElement | null>();

/** What has the focus, or is about to: the button of a menu, for something that was chosen in there. */
export function focusedNow(): HTMLElement | null {
  const at = document.activeElement as HTMLElement | null;
  if (!at || at === document.body) return returning;
  const menu = at.closest(".sklo-menu__content");
  return menu ? (openedFrom.get(menu) ?? at) : at;
}

/** Gives focus back to `to`, unless what closed the panel gave it to something else. */
export function giveBackFocus(panel: HTMLElement | null, to: HTMLElement | null): void {
  returning = to;
  requestAnimationFrame(() => {
    if (returning === to) returning = null;
    const at = document.activeElement;
    const lost = !at || at === document.body || panel?.contains(at);
    if (lost) to?.focus({ preventScroll: true });
  });
}

