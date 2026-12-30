"use client";

import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type HTMLAttributes,
  type KeyboardEvent,
  type PointerEvent,
  type Ref,
} from "react";
import { clamp } from "../core/math.ts";
import { dotSize, firstShown, MOST_DOTS } from "../core/pages.ts";
import type { GlassMaterialProps } from "../core/presets.ts";
import { Repeat } from "../core/stepper.ts";
import { ButtonLayer } from "../engine/layers/buttonLayer.ts";
import { PageDots, PITCH } from "./pageDots.ts";
import { UnderGlass } from "./underGlass.ts";
import { useGlass, useLayer, useMaterialProps, useSharedRef } from "./useGlass.ts";
import { useOwned } from "./useOwned.ts";

export interface GlassPageControlProps
  extends GlassMaterialProps,
    Omit<HTMLAttributes<HTMLDivElement>, "children" | "defaultValue" | "onChange"> {
  /** How many pages there are. With fewer than two there is nothing to choose, and nothing to see. */
  readonly count: number;
  /** The page that shows, from 0. Omit and use `defaultPage` for a control that keeps it itself. */
  readonly page?: number;
  readonly defaultPage?: number;
  /** `scrubbing` is a finger on its way along the dots: show each page at once then, without an animation. */
  readonly onPageChange?: (page: number, how: { readonly scrubbing: boolean }) => void;
  /** When there is glass behind the dots: only while the control is used (default), or always. */
  readonly background?: "automatic" | "prominent";
  /** What a screen reader says for a page (default `"2 of 5"`). */
  readonly pageText?: (page: number, count: number) => string;
  readonly ref?: Ref<HTMLDivElement>;
}

/** CSS px that a finger goes before it scrubs. */
const SLOP = 6;

interface Press {
  readonly id: number;
  readonly x: number;
  scrubs: boolean;
}

/**
 * A row of dots, one for each page of a list. A tap beside the current one goes a page on or back, a mouse
 * goes to the dot it clicks, and a finger can be drawn along them all.
 */
export function GlassPageControl(props: GlassPageControlProps) {
  const [material, rest] = useMaterialProps(props);
  const {
    count: given,
    page: ownedPage,
    defaultPage = 0,
    onPageChange,
    background = "automatic",
    pageText = (page: number, count: number) => `${page + 1} of ${count}`,
    "aria-label": label = "Pages",
    className,
    style,
    ref,
    onKeyDown,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    ...others
  } = rest;
  const count = Math.max(0, Math.floor(given) || 0);
  const how = useRef({ scrubbing: false });
  const [asked, choose] = useOwned(ownedPage, defaultPage, (next: number) => onPageChange?.(next, { ...how.current }));
  const page = clamp(Math.round(asked) || 0, 0, Math.max(0, count - 1));

  const { config, options, drawn } = useGlass(material);
  const isFlat = useContext(UnderGlass) !== null;
  const [root, setRoot] = useSharedRef(ref);
  const canvas = useRef<HTMLCanvasElement>(null);
  const row = useRef<HTMLSpanElement>(null);
  const track = useRef<HTMLSpanElement>(null);
  const dots = useRef<PageDots | null>(null);
  const isShown = count > 1;
  const layerOptions = useMemo(
    () => ({ ...options, interactive: config.interactive, pressCompression: config.pressCompression }),
    [options, config],
  );
  useLayer(ButtonLayer, root, canvas, drawn && isShown && !isFlat, layerOptions);

  // As it was to begin with, and from then on `PageDots` moves it.
  const [start] = useState(() => ({ page, first: firstShown(count, page, 0) }));
  useLayoutEffect(() => {
    if (!isShown || !track.current) return;
    const moving = (dots.current = new PageDots(track.current));
    moving.first = start.first;
    return () => {
      moving.leave();
      dots.current = null;
    };
  }, [isShown, start]);
  useLayoutEffect(() => {
    if (!dots.current) return;
    dots.current.feel = options.feel ?? dots.current.feel;
    dots.current.goTo(page, count);
  }, [page, count, isShown, options.feel]);

  const latest = useRef({ page, count, choose });
  latest.current = { page, count, choose };
  /** Where the finger on it has gone to, which `page` may not say before several more of its moves. */
  const told = useRef<number | null>(null);
  /** Goes there, unless it is there. Returns whether there was anywhere to go. */
  const go = useRef((next: number, scrubbing = false) => {
    const now = latest.current;
    const to = clamp(next, 0, now.count - 1);
    if (to === (told.current ?? now.page)) return false;
    if (scrubbing) told.current = to;
    how.current.scrubbing = scrubbing;
    now.choose(to);
    return true;
  }).current;

  const press = useRef<Press | null>(null);
  /** Past an end of a long row it goes on by itself, to this side. */
  const beyond = useRef(0);
  const [onward] = useState(() => new Repeat(() => go((told.current ?? latest.current.page) + beyond.current, true)));
  useEffect(() => () => onward.stop(), [onward]);

  const isRtl = () => root.current !== null && getComputedStyle(root.current).direction === "rtl";

  /** The dot nearest to `x`, which can be one that would lie beyond the row. */
  const dotAt = (x: number): number => {
    const at = row.current?.getBoundingClientRect();
    if (!at) return page;
    const from = isRtl() ? at.right - x : x - at.left;
    return Math.floor((from * (Math.min(count, MOST_DOTS) * PITCH)) / at.width / PITCH) + (dots.current?.first ?? 0);
  };

  const scrub = (x: number) => {
    const first = dots.current?.first ?? 0;
    const last = first + Math.min(count, MOST_DOTS) - 1;
    const dot = dotAt(x);
    const side = dot < first ? -1 : dot > last ? 1 : 0;
    go(clamp(dot, first, last), true);
    const hasMore = side < 0 ? first > 0 : side > 0 && last < count - 1;
    if (!hasMore) onward.stop();
    else if (beyond.current !== side) onward.start();
    beyond.current = hasMore ? side : 0;
  };

  const lift = () => {
    press.current = told.current = null;
    beyond.current = 0;
    onward.stop();
    delete root.current?.dataset.active;
  };

  const down = (event: PointerEvent<HTMLDivElement>) => {
    onPointerDown?.(event);
    if (event.button !== 0 || !event.isPrimary) return;
    press.current = { id: event.pointerId, x: event.clientX, scrubs: false };
    event.currentTarget.dataset.active = "";
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // A made-up event has no pointer.
    }
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    onPointerMove?.(event);
    const held = press.current;
    if (held?.id !== event.pointerId) return;
    held.scrubs ||= Math.abs(event.clientX - held.x) > SLOP;
    if (held.scrubs) scrub(event.clientX);
  };
  const up = (event: PointerEvent<HTMLDivElement>) => {
    onPointerUp?.(event);
    const held = press.current;
    if (held?.id !== event.pointerId) return;
    lift();
    if (held.scrubs) return;
    const dot = dotAt(event.clientX);
    go(event.pointerType === "mouse" ? dot : page + Math.sign(dot - page));
  };

  const step = (event: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(event);
    if (event.defaultPrevented) return;
    const ahead = isRtl() ? "ArrowLeft" : "ArrowRight";
    const back = ahead === "ArrowLeft" ? "ArrowRight" : "ArrowLeft";
    const { key } = event;
    if (key === ahead || key === "ArrowUp" || key === "PageUp") go(page + 1);
    else if (key === back || key === "ArrowDown" || key === "PageDown") go(page - 1);
    else if (key === "Home") go(0);
    else if (key === "End") go(count - 1);
    else return;
    event.preventDefault();
  };

  if (!isShown) return null;
  const look = `${isFlat ? "sklo-on-glass" : "sklo-glass-surface"} sklo-pages sklo-pages--${background}`;
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-valuemin={1}
      aria-valuemax={count}
      aria-valuenow={page + 1}
      aria-valuetext={pageText(page, count)}
      data-fg={isFlat ? undefined : options.foreground}
      {...others}
      aria-label={others["aria-labelledby"] ? undefined : label}
      ref={setRoot}
      className={`${look}${className ? ` ${className}` : ""}`}
      style={style}
      onKeyDown={step}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={(event) => {
        onPointerCancel?.(event);
        lift();
      }}
    >
      <canvas ref={canvas} className="sklo-gl-canvas" aria-hidden="true" />
      <span ref={row} className="sklo-pages__row" style={{ width: Math.min(count, MOST_DOTS) * PITCH }} aria-hidden="true">
        <span ref={track} className="sklo-pages__track" style={{ transform: `translateX(${-start.first * PITCH}px)` }}>
          <span className="sklo-pages__mark" style={{ left: start.page * PITCH + 4 }} />
          {Array.from({ length: count }, (_, i) => (
            <span key={i} className="sklo-pages__dot" style={dotStyle(i, start.first, count)} />
          ))}
        </span>
      </span>
    </div>
  );
}

/** What a dot starts with. One that comes later gets its size before it is seen. */
const dotStyle = (dot: number, first: number, count: number): CSSProperties | undefined =>
  count > MOST_DOTS ? { transform: `scale(${dotSize(dot, first, count)})` } : undefined;
