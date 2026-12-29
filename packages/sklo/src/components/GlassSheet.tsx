"use client";

import {
  useCallback,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type HTMLAttributes,
  type ReactNode,
  type RefObject,
} from "react";
import { PointerSpeed } from "../core/gesture.ts";
import type { GlassMaterialProps } from "../core/presets.ts";
import { SheetMotion } from "../core/sheet.ts";
import { isReducedMotion } from "../engine/capabilities.ts";
import { PanelLayer, preparePanel, type Veil } from "../engine/layers/panelLayer.ts";
import { isDarkAround, type LayerOptions } from "../engine/layers/shared.ts";
import { GlassButton } from "./GlassButton.tsx";
import { CrossMark } from "./marks.tsx";
import { OWN_GESTURE, pageDim, PANEL_FROST, scrolls, SLOP, TYPED_IN, useModal, type ModalMotion } from "./modal.tsx";
import { UNDER_FILLS, UnderGlass } from "./underGlass.ts";
import { useGlass, useLayer, useMaterialProps, usePrepared } from "./useGlass.ts";

/** Half the window, all of it, as tall as what is on it, or a share of the window from 0 to 1. */
export type GlassSheetDetent = "medium" | "large" | "content" | number;

const DETENTS: readonly GlassSheetDetent[] = ["medium", "large"];

export interface GlassSheetProps
  extends GlassMaterialProps,
    Omit<HTMLAttributes<HTMLDivElement>, "title" | "role"> {
  readonly open: boolean;
  /**
   * Told that it wants to close: by its button, a swipe down, a press beside it, or Escape. Where something
   * would be lost by that, leave it open and ask first: it goes back to its place.
   */
  readonly onOpenChange: (open: boolean) => void;
  /** Called when it is out of sight. */
  readonly onClosed?: () => void;
  readonly title: ReactNode;
  /** A button at the end of the title's line, such as Done. */
  readonly action?: ReactNode;
  /** The heights that it rests at in a narrow window (default `["medium", "large"]`). In a wide one it is a card. */
  readonly detents?: readonly GlassSheetDetent[];
  /** The one it is at. Without it, it opens at `defaultDetent` each time, or at the first. */
  readonly detent?: GlassSheetDetent;
  readonly defaultDetent?: GlassSheetDetent;
  readonly onDetentChange?: (detent: GlassSheetDetent) => void;
  /** What a screen reader calls the button that closes it (default "Close"). */
  readonly closeLabel?: string;
  /** What it calls the handle that changes its height (default "Full height"). */
  readonly handleLabel?: string;
  readonly children?: ReactNode;
}

/** From this width on it is a card in the middle of the window, this wide at most and this far from the edges. */
const WIDE = 640;
const CARD = 560;
const AROUND = 48;
/** A window lower than this has room for the tallest height only. */
const LOW = 480;

interface Pull {
  /** Whether a finger that sets out from `from`, `dy` px of a scroll, pulls at the sheet. */
  begins(from: Element, dy: number, isMouse: boolean): boolean;
  /** Whether it is on its way, and stops as soon as it is touched. */
  isMoving(): boolean;
  grab(): void;
  drag(up: number): void;
  release(speed: number): void;
  /** Goes on where it was going: the finger only pressed something on it. */
  letGo(): void;
}

/** Has a finger pull the sheet up and down. What was pressed as it set out is not clicked. */
function followPull(panel: HTMLElement, pull: Pull, signal: AbortSignal): void {
  let press: { readonly id: number; readonly x: number; readonly y: number; readonly on: Element } | null = null;
  /** Where the finger took hold of it. */
  let from: number | null = null;
  let pulled = false;
  const speed = new PointerSpeed();
  const end = (event: PointerEvent) => {
    if (!press || event.pointerId !== press.id) return;
    if (pulled) pull.release(event.type === "pointerup" ? -speed.read(event.timeStamp) : 0);
    else if (from !== null) pull.letGo();
    press = from = null;
  };
  const move = (event: PointerEvent) => {
    if (!press || event.pointerId !== press.id) return;
    // The button was let go where the page couldn't hear of it.
    if (event.buttons === 0) return end(event);
    speed.follow(event, "clientY");
    const [dx, dy] = [event.clientX - press.x, press.y - event.clientY];
    if (!pulled && Math.max(Math.abs(dx), Math.abs(dy)) >= SLOP) {
      if (from === null) {
        if (Math.abs(dx) > Math.abs(dy) || !pull.begins(press.on, dy, event.pointerType === "mouse")) {
          press = null;
          return;
        }
        pull.grab();
        from = press.y - Math.sign(dy) * SLOP;
      }
      pulled = true;
      panel.setPointerCapture?.(press.id);
    }
    // One that was caught on its way follows from the first px.
    if (from !== null) pull.drag(from - event.clientY);
  };
  panel.addEventListener(
    "pointerdown",
    (event) => {
      const on = event.target as Element;
      if (press || event.button !== 0 || !event.isPrimary) return;
      pulled = false;
      // A mouse selects what is in a field.
      if (on.closest(event.pointerType === "mouse" ? `${OWN_GESTURE}, ${TYPED_IN}` : OWN_GESTURE)) return;
      press = { id: event.pointerId, x: event.clientX, y: event.clientY, on };
      speed.start(event.clientY, event.timeStamp);
      if (!pull.isMoving()) return;
      from = event.clientY;
      pull.grab();
    },
    { signal },
  );
  window.addEventListener("pointermove", move, { signal });
  window.addEventListener("pointerup", end, { signal });
  window.addEventListener("pointercancel", end, { signal });
  panel.addEventListener(
    "click",
    (event) => {
      // The keyboard clicks without a press, so without a count of them.
      if (!pulled || event.detail === 0) return;
      event.preventDefault();
      event.stopPropagation();
    },
    { capture: true, signal },
  );
}

/** Where a sheet can be in the window as it is now, in CSS px. */
interface Room {
  readonly left: number;
  readonly width: number;
  /** Where its bottom edge is. */
  readonly floor: number;
  readonly windowWidth: number;
  readonly windowHeight: number;
  readonly radius: number;
  /** The heights it rests at, the lowest first, and what they are called. */
  readonly rests: readonly { readonly height: number; readonly detent: GlassSheetDetent }[];
}

/**
 * A page of its own on glass that comes up from below, for a short task: at part of the height it lies inside
 * the edges of the window, at full height it fills it. A finger pulls it from one to the other, and away.
 */
export function GlassSheet(props: GlassSheetProps) {
  const [given, rest] = useMaterialProps(props);
  const {
    open,
    onOpenChange,
    onClosed,
    title,
    action,
    detents = DETENTS,
    detent,
    defaultDetent = detents[0],
    onDetentChange,
    closeLabel = "Close",
    handleLabel = "Full height",
    children,
    ...attributes
  } = rest;
  const material = useMemo<GlassMaterialProps>(() => ({ ...given, frost: given.frost ?? PANEL_FROST }), [given]);
  const glass = useGlass(material);
  const { config, options, drawn } = glass;
  const id = useId();
  const [ownDetent, setOwnDetent] = useState(defaultDetent);
  const current = detent ?? ownDetent;

  const panel = useRef<HTMLDivElement>(null);
  const space = useRef<HTMLDivElement>(null);
  const dimmer = useRef<HTMLDivElement>(null);
  const solid = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const handle = useRef<HTMLButtonElement>(null);
  const page = useRef<HTMLDivElement>(null);

  const [veil] = useState<Veil>(() => ({ now: 0, atRest: 0, coat: { now: 0, atRest: 0, isDark: false } }));
  usePrepared(preparePanel, glass);

  const latest = useRef({ open, onOpenChange, onDetentChange, detents, current });
  useLayoutEffect(() => {
    latest.current = { open, onOpenChange, onDetentChange, detents, current };
  });

  const room = useRef<Room | null>(null);
  const sheet = useRef<{ readonly motion: SheetMotion; readonly show: () => void } | null>(null);

  /** The place of the detent it is to be at among its heights. */
  const wanted = () => {
    const at = room.current?.rests.findIndex((rest) => rest.detent === latest.current.current) ?? 0;
    return Math.max(at, 0);
  };

  const measure = () => {
    if (!space.current || !body.current || !top.current || !page.current || !panel.current) return;
    const around = space.current.parentElement as HTMLElement;
    const [windowWidth, windowHeight] = [around.clientWidth, around.clientHeight];
    const full = space.current.getBoundingClientRect();
    const isCard = windowWidth >= WIDE && windowHeight >= LOW;
    const width = isCard ? Math.min(CARD, windowWidth - 2 * AROUND) : full.width;
    body.current.style.width = `${width}px`;
    const natural = Math.ceil(top.current.offsetHeight + page.current.offsetHeight);
    const height = (of: GlassSheetDetent) => {
      if (of === "content") return Math.min(natural, full.height);
      if (of === "medium") return Math.min(windowHeight / 2, full.height);
      return full.height * (of === "large" ? 1 : Math.min(Math.max(of, 0.1), 1));
    };
    let rests: Room["rests"] = [{ height: Math.min(natural, windowHeight - 2 * AROUND), detent: "content" }];
    if (!isCard) {
      const all = latest.current.detents.map((of) => ({ height: Math.round(height(of)), detent: of }));
      all.sort((a, b) => a.height - b.height);
      rests = windowHeight < LOW ? all.slice(-1) : all.filter(({ height: h }, i) => i === 0 || h > all[i - 1].height);
    }
    const lowest = rests[0].height;
    const floor = isCard ? Math.round((windowHeight + lowest) / 2) : full.bottom;
    const radius = Number.parseFloat(getComputedStyle(panel.current).borderTopLeftRadius) || 0;
    const left = isCard ? Math.round((windowWidth - width) / 2) : full.left;
    room.current = { left, width, floor, windowWidth, windowHeight, radius, rests };
    if (handle.current) handle.current.hidden = rests.length < 2;
    sheet.current?.motion.setStage({
      rests: rests.map((rest) => rest.height),
      away: floor - windowHeight,
      fills: !isCard && rests[rests.length - 1].height >= Math.floor(full.height),
    });
  };

  const motion = (): ModalMotion => {
    const moves = new SheetMotion();
    if (options.feel) moves.feel = options.feel;
    const isDark = !!panel.current && isDarkAround(panel.current);
    const dim = pageDim(isDark);
    const show = () => {
      if (!room.current || !panel.current || !body.current || !dimmer.current || !solid.current) return;
      const { left, width, floor, windowWidth, windowHeight, radius, rests } = room.current;
      const { fullness, height, drop, share, opacity, isSettled } = moves;
      // Towards full height its sides reach the edges of the window, and its lower corners go beyond them.
      const x = left * (1 - fullness);
      const right = windowWidth - (windowWidth - left - width) * (1 - fullness);
      const below = (windowHeight - floor) * fullness;
      const { style } = panel.current;
      style.width = `${right - x}px`;
      style.height = `${height + below + radius * fullness}px`;
      style.transform = `translate(${x}px, ${floor - height + drop}px)`;
      style.opacity = opacity === 1 ? "" : opacity.toFixed(4);
      style.willChange = isSettled ? "" : "transform, opacity";
      body.current.style.left = `${left - x}px`;
      body.current.style.height = `${height + below}px`;
      const corner = radius * (1 - fullness);
      body.current.style.borderRadius = `${radius}px ${radius}px ${corner}px ${corner}px`;
      solid.current.style.opacity = fullness.toFixed(4);
      dimmer.current.style.opacity = (dim * share).toFixed(4);
      dimmer.current.style.willChange = isSettled ? "" : "opacity";
      // Its ink is chosen for where it is going, and not on the way there.
      const isComing = !isSettled && !moves.isHeld && moves.at >= 0;
      if (!isComing) veil.goal = null;
      else {
        const rise = rests[moves.at].height;
        if (veil.goal?.height !== rise) veil.goal = new DOMRect(left, floor - rise, width, rise);
      }
      Object.assign(veil, { now: dim * share, atRest: dim, coat: { now: fullness, atRest: Number(moves.isFull), isDark } });
      handle.current?.setAttribute("aria-expanded", String(moves.at === rests.length - 1));
    };
    sheet.current = { motion: moves, show };
    measure();
    return {
      get isGone() {
        return moves.isGone;
      },
      turn: (to) => {
        moves.isReduced = isReducedMotion();
        moves.go(to ? wanted() : -1);
        show();
      },
      step: (seconds) => {
        moves.advance(seconds);
        show();
        return !moves.isSettled;
      },
    };
  };

  const modal = useModal({
    open,
    panel,
    onClosed: () => {
      setOwnDetent(defaultDetent);
      onClosed?.();
    },
    motion,
    // Something on it may have asked for the focus. Otherwise it is read from its title on.
    firstStop: (surface) => (surface.contains(document.activeElement) ? (document.activeElement as HTMLElement) : surface),
    dismiss: () => onOpenChange(false),
    pulls: (from, dy) => {
      const moves = sheet.current?.motion;
      return moves?.isHeld === true || (dy > 0 && canGrow() && !!body.current?.contains(from as Node));
    },
  });
  const { mounted, move } = modal;

  const canGrow = () => (sheet.current?.motion.at ?? 0) < (room.current?.rests.length ?? 1) - 1;

  /** Sees to it that the sheet is where its owner has it, who may have refused what a finger asked for. */
  const comply = useCallback(() => {
    requestAnimationFrame(() => {
      const moves = sheet.current?.motion;
      if (!moves || moves.isHeld || !latest.current.open || moves.at === wanted()) return;
      moves.go(wanted());
      move();
    });
  }, [move]);

  const choose = useCallback(
    (next: GlassSheetDetent) => {
      if (next !== latest.current.current) {
        setOwnDetent(next);
        latest.current.onDetentChange?.(next);
      }
      comply();
    },
    [comply],
  );

  useLayoutEffect(() => {
    if (mounted) comply();
  }, [mounted, current, comply]);

  useLayoutEffect(() => {
    if (!mounted || !panel.current) return;
    const off = new AbortController();
    followPull(
      panel.current,
      {
        begins: (from, dy, isMouse) => {
          if (top.current?.contains(from)) return true;
          // A mouse has a wheel to scroll with, and selects the text.
          if (isMouse) return false;
          return (dy > 0 && canGrow()) || !scrolls(from, panel.current as HTMLElement, dy);
        },
        isMoving: () => sheet.current?.motion.isSettled === false,
        grab: () => {
          sheet.current?.motion.grab();
          move();
        },
        letGo: () => {
          sheet.current?.motion.go(sheet.current.motion.at);
          move();
        },
        drag: (up) => sheet.current?.motion.drag(up),
        release: (speed) => {
          const to = sheet.current?.motion.release(speed) ?? 0;
          move();
          if (to >= 0) choose(room.current?.rests[to].detent ?? latest.current.current);
          else {
            latest.current.onOpenChange(false);
            comply();
          }
        },
      },
      off.signal,
    );
    const remeasure = () => {
      measure();
      sheet.current?.show();
    };
    window.addEventListener("resize", remeasure, { signal: off.signal });
    const sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(remeasure);
    if (page.current) sizes?.observe(page.current);
    if (top.current) sizes?.observe(top.current);
    return () => {
      off.abort();
      sizes?.disconnect();
    };
  }, [mounted, move, choose, comply]);

  /** The next height up or down, or with 0 the next one of all, from the top back to the bottom. */
  const step = (by: -1 | 0 | 1) => {
    const { rests } = room.current ?? { rests: [] };
    const at = sheet.current?.motion.at ?? 0;
    const next = by ? rests[at + by] : rests[(at + 1) % rests.length];
    if (next) choose(next.detent);
  };

  /** A phone's keyboard takes half the window, and the lower half of the sheet with it. */
  const onFocusCapture = ({ target }: { readonly target: EventTarget }) => {
    const { rests } = room.current ?? { rests: [] };
    if (!canGrow() || !(target as Element).matches(TYPED_IN) || !window.matchMedia("(pointer: coarse)").matches) return;
    choose(rests[rests.length - 1].detent);
  };

  return modal.show(
    <>
      <div ref={dimmer} className="sklo-overlay__dimmer" />
      <div ref={space} className="sklo-sheet__space" />
      <SheetPanel
        {...attributes}
        panel={panel}
        veil={veil}
        drawn={drawn}
        options={options}
        interactive={config.interactive}
        labelledBy={`${id}-title`}
      >
        <div ref={solid} className="sklo-sheet__solid" />
        <div ref={body} className="sklo-sheet__body" onFocusCapture={onFocusCapture}>
          <div ref={top} className="sklo-sheet__top">
            <button
              ref={handle}
              type="button"
              className="sklo-sheet__handle"
              aria-label={handleLabel}
              onClick={() => step(0)}
              onKeyDown={(event) => {
                if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
                event.preventDefault();
                step(event.key === "ArrowUp" ? 1 : -1);
              }}
            />
            <GlassButton iconOnly aria-label={closeLabel} leadingIcon={<CrossMark />} onClick={() => onOpenChange(false)} />
            <h2 id={`${id}-title`} className="sklo-sheet__title">
              {title}
            </h2>
            <div className="sklo-sheet__action">{action}</div>
          </div>
          <div className="sklo-sheet__content">
            <div ref={page} className="sklo-sheet__page">
              {children}
            </div>
          </div>
        </div>
      </SheetPanel>
    </>,
  );
}

interface SheetPanelProps extends HTMLAttributes<HTMLDivElement> {
  readonly panel: RefObject<HTMLDivElement | null>;
  readonly veil: Veil;
  readonly drawn: boolean;
  readonly options: LayerOptions;
  readonly interactive: boolean;
  readonly labelledBy: string;
}

/** Only in the page while the sheet is, and its layer with it. */
function SheetPanel({ panel, veil, drawn, options, interactive, labelledBy, className, children, ...rest }: SheetPanelProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const layerOptions = useMemo(
    () => ({ ...options, contrast: UNDER_FILLS, interactive, veil }),
    [options, interactive, veil],
  );
  useLayer(PanelLayer, panel, canvas, drawn, layerOptions, true);
  return (
    <div
      role="dialog"
      aria-modal="true"
      tabIndex={-1}
      aria-labelledby={rest["aria-label"] ? undefined : labelledBy}
      data-fg={options.foreground}
      {...rest}
      ref={panel}
      className={`sklo-glass-surface sklo-sheet${className ? ` ${className}` : ""}`}
    >
      <canvas ref={canvas} className="sklo-gl-canvas" aria-hidden="true" />
      <UnderGlass.Provider value="panel">{children}</UnderGlass.Provider>
    </div>
  );
}
