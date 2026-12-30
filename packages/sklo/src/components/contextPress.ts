/** Tells when something is asked for its menu: a right click, a long press, or the key for it. */

export interface PressedAt {
  /** In the window, CSS px. */
  readonly x: number;
  readonly y: number;
  /** How much room to leave around that point: a finger covers what is under it. */
  readonly reach: number;
  readonly press: "mouse" | "touch" | "key";
  /** Of the finger, or button, that is still down. */
  readonly pointerId: number | null;
  readonly align: "start" | "end";
  /** What had the focus. */
  readonly from: HTMLElement | null;
}

/** ms that a finger has to stay, as on iOS. Safari on iOS doesn't tell of a long press, and Chrome's may come later. */
const LONG = 500;
/** CSS px that it can move in that time. */
const SLOP = 10;
const REACH = { mouse: 1, touch: 22, key: 1 } as const;
/** CSS px that a menu needs beside the point. */
const ROOM = 230;

/** Text can be selected and pasted there, which is what the browser's own menu is for. */
const KEEPS_ITS_OWN = 'input:not([type="button"], [type="checkbox"], [type="radio"], [type="range"]), textarea, select, [contenteditable=""], [contenteditable="true"]';

export class ContextPress {
  private readonly area: HTMLElement;
  private readonly show: (at: PressedAt) => void;
  private readonly input = new AbortController();
  private timer = 0;
  /** The finger that is on it. */
  private finger: { readonly id: number; readonly x: number; readonly y: number; readonly target: Element } | null = null;
  /** That finger has opened a menu. */
  private isHeld = false;
  private isKey = false;

  constructor(area: HTMLElement, show: (at: PressedAt) => void) {
    this.area = area;
    this.show = show;
    const { signal } = this.input;
    const listen = <K extends keyof HTMLElementEventMap>(type: K, on: (event: HTMLElementEventMap[K]) => void, options?: AddEventListenerOptions) =>
      area.addEventListener(type, on, { ...options, signal });
    listen("pointerdown", (event) => this.down(event));
    listen("pointermove", (event) => this.move(event));
    for (const type of ["pointerup", "pointercancel"] as const) listen(type, () => this.lift());
    listen("contextmenu", (event) => this.ask(event));
    listen("keydown", ({ key, shiftKey }) => void (this.isKey = key === "ContextMenu" || (key === "F10" && shiftKey)));
    // The page doesn't scroll under the finger that slides to a row, and nothing is clicked when that is lifted.
    listen("touchmove", (event) => this.isHeld && event.preventDefault(), { passive: false });
    listen("touchend", (event) => {
      if (this.isHeld && event.cancelable) event.preventDefault();
      this.isHeld = false;
    }, { passive: false });
    listen("dragstart", (event) => this.finger && event.preventDefault());
  }

  leave(): void {
    this.lift();
    this.input.abort();
  }

  private down({ pointerId: id, pointerType, isPrimary, clientX: x, clientY: y, target }: PointerEvent): void {
    this.isKey = false;
    this.lift();
    this.isHeld = false;
    if (pointerType !== "touch" || !isPrimary || (target as Element).closest(KEEPS_ITS_OWN)) return;
    this.finger = { id, x, y, target: target as Element };
    this.timer = window.setTimeout(() => this.hold(), LONG);
  }

  private move({ pointerId, clientX, clientY }: PointerEvent): void {
    const { finger } = this;
    if (finger?.id === pointerId && Math.hypot(clientX - finger.x, clientY - finger.y) > SLOP) this.lift();
  }

  private lift(): void {
    window.clearTimeout(this.timer);
    this.finger = null;
  }

  private hold(): void {
    const { finger } = this;
    if (!finger) return;
    this.isHeld = true;
    this.lift();
    this.open("touch", finger.x, finger.y, finger.id);
  }

  private ask(event: MouseEvent): void {
    const target = event.target as Element;
    // Of a menu that lies above the page, but not in it.
    if (event.defaultPrevented || !this.area.contains(target) || target.closest(KEEPS_ITS_OWN)) return;
    event.preventDefault();
    if (this.isHeld) return;
    if (this.finger) return this.hold();
    if (this.isKey) {
      this.isKey = false;
      const { left, right, bottom } = target.getBoundingClientRect();
      this.open("key", this.isRtl ? right : left, Math.min(bottom, window.innerHeight), null);
      return;
    }
    // On a Mac it opens as the button goes down, and that can be let go over a row.
    const isDown = (event.buttons & 2) !== 0;
    this.open("mouse", event.clientX, event.clientY, isDown ? ((event as PointerEvent).pointerId ?? null) : null);
  }

  private get isRtl(): boolean {
    return getComputedStyle(this.area).direction === "rtl";
  }

  private open(press: PressedAt["press"], x: number, y: number, pointerId: number | null): void {
    const { isRtl } = this;
    const at = document.activeElement as HTMLElement | null;
    const align = isRtl ? (x < ROOM ? "start" : "end") : x > window.innerWidth - ROOM ? "end" : "start";
    this.show({ x, y, reach: REACH[press], press, pointerId, align, from: at === document.body ? null : at });
  }
}
