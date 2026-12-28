"use client";

/**
 * The plates that mark a row under the mouse and the chosen one of a row of tabs. They never go out in one
 * place to come up in another: they glide there and stretch on the way, as the mark in the glass menus does.
 */

import { useEffect, useLayoutEffect, useRef } from "react";
import { RowMark } from "@pavlonekrasov/liquid-glass-web/core";

/** Seconds. After a longer gap than this the page was away. */
const LONGEST_FRAME = 0.1;
const FIRST_FRAME = 1 / 120;
/** CSS px each side of a plate gives way while it is long. Tabs are only 30 px high. */
const ROW_PINCH = 7;
const TAB_PINCH = 2;

class Glide {
  private readonly mark: RowMark;
  private frame = 0;
  private last = 0;
  /** Its place across the way it goes, and how far that way is: a list must not begin to scroll for it. */
  private side = { start: 0, size: 0 };
  private end = 0;
  private width = 0;

  constructor(
    private readonly plate: HTMLElement,
    private readonly list: HTMLElement,
    private readonly down: boolean,
    private readonly onRest?: () => void,
  ) {
    this.mark = new RowMark(0, down ? ROW_PINCH : TAB_PINCH);
  }

  get isMoving(): boolean {
    return this.frame !== 0;
  }

  /** Shows it at `row` right away. */
  place(row: HTMLElement): void {
    this.mark.goTo(this.measure(row));
    this.mark.advance(2);
    this.draw();
  }

  /** Glides to `row`, or fades out where it is. */
  goTo(row: HTMLElement | null): void {
    const stiff = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.mark.goTo(row && this.measure(row), stiff);
    this.frame ||= requestAnimationFrame(this.tick);
  }

  stop(): void {
    cancelAnimationFrame(this.frame);
    this.frame = this.last = 0;
  }

  private readonly tick = (now: number): void => {
    this.mark.advance(this.last ? Math.min((now - this.last) / 1000, LONGEST_FRAME) : FIRST_FRAME);
    this.last = now;
    this.draw();
    if (!this.mark.isSettled) {
      this.frame = requestAnimationFrame(this.tick);
      return;
    }
    this.stop();
    this.onRest?.();
  };

  private measure(row: HTMLElement): { top: number; height: number } {
    const { list, down } = this;
    const from = list.getBoundingClientRect();
    const box = row.getBoundingClientRect();
    // A tab that is pressed is a little smaller for a moment, around the same middle.
    const { width, height } = getComputedStyle(row);
    const [w, h] = [Number.parseFloat(width), Number.parseFloat(height)];
    const left = box.left + (box.width - w) / 2 - from.left - list.clientLeft + list.scrollLeft;
    const top = box.top + (box.height - h) / 2 - from.top - list.clientTop + list.scrollTop;
    this.side = down ? { start: left, size: w } : { start: top, size: h };
    this.width = from.width;
    this.end = down ? from.height : Math.max(list.scrollWidth, left + w);
    return down ? { top, height: h } : { top: left, height: w };
  }

  private draw(): void {
    const { plate, mark, side, down } = this;
    const { top, bottom, inset } = mark.shape;
    const [start, end] = [Math.max(0, top), Math.min(this.end, bottom)];
    plate.hidden = false;
    if (down) {
      // It covers the list and shows a piece of itself: in what scrolls, WebKit takes 5 times as long to move a box.
      const right = this.width - side.start - side.size + inset;
      const clip = `inset(${start}px ${right}px ${this.end - end}px ${side.start + inset}px round 999px)`;
      plate.style.cssText = `inset:0;clip-path:${clip};opacity:${mark.opacity}`;
    } else {
      const [y, height] = [side.start + inset, side.size - 2 * inset];
      plate.style.cssText = `left:${start}px;top:${y}px;width:${end - start}px;height:${height}px;opacity:${mark.opacity}`;
    }
  }
}

/** Under the row the mouse is on, of the list it is put in. `rows` says which elements in there are rows. */
export function HoverPlate({ rows }: { rows: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const plate = ref.current;
    const list = plate?.parentElement;
    if (!plate || !list) return;
    const glide = new Glide(plate, list, true);
    let under = list.querySelector<HTMLElement>(`:is(${rows}):hover`);
    if (under) glide.place(under);
    // From here on the rows leave it to the plate.
    list.dataset.gliding = "";
    const go = (row: HTMLElement | null) => {
      if (row === under) return;
      under = row;
      glide.goTo(row);
    };
    const onOver = ({ target, pointerType }: PointerEvent) => {
      if (pointerType !== "touch") go((target as Element).closest<HTMLElement>(rows));
    };
    const onLeave = () => go(null);
    list.addEventListener("pointerover", onOver);
    list.addEventListener("pointerleave", onLeave);
    return () => {
      list.removeEventListener("pointerover", onOver);
      list.removeEventListener("pointerleave", onLeave);
      delete list.dataset.gliding;
      glide.stop();
    };
  }, [rows]);
  return <span ref={ref} className="gliding-plate" aria-hidden="true" hidden />;
}

/**
 * On its way from one chosen tab to the next, of the row of tabs it is put in; at rest the tab has a plate of
 * its own. `chosen` is what tells the tabs apart, and `.is-active` the one that is chosen.
 */
export function ChosenPlate({ chosen }: { chosen: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const glide = useRef<Glide>(null);
  const tab = useRef<HTMLElement>(null);

  useEffect(() => () => glide.current?.stop(), []);

  useLayoutEffect(() => {
    const plate = ref.current;
    const list = plate?.parentElement;
    if (!plate || !list) return;
    const last = tab.current;
    const next = list.querySelector<HTMLElement>(":scope > .is-active");
    tab.current = next;
    // What changes by itself, as with the theme, changes at once.
    if (!last?.isConnected || !next || last === next || !list.matches(":hover, :focus-within")) return;
    glide.current ??= new Glide(plate, list, false, () => {
      plate.hidden = true;
      delete list.dataset.gliding;
    });
    if (!glide.current.isMoving) glide.current.place(last);
    list.dataset.gliding = "";
    glide.current.goTo(next);
  }, [chosen]);

  return <span ref={ref} className="gliding-plate" aria-hidden="true" hidden />;
}
