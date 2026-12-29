"use client";

/**
 * A panel that pours out of its button and back: what a menu and a popover have in common. It has the open
 * state, the place on the screen, focus, and the layer that draws the glass; what is on the panel, and how
 * the keyboard moves in there, is up to each.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type HTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import type { GlassMaterialProps } from "../core/presets.ts";
import { MenuLayer, prepareMenu, type MenuAlign } from "../engine/layers/menuLayer.ts";
import { inkLikePage } from "../engine/layers/shared.ts";
import { GlassButton, type GlassButtonProps } from "./GlassButton.tsx";
import type { GlassIconInput } from "./iconSlot.ts";
import { giveBackFocus, openedFrom, useOverlay } from "./overlays.ts";
import { followPage } from "./pageInk.ts";
import { UNDER_FILLS, UnderGlass } from "./underGlass.ts";
import { useGlass, useMaterialProps, usePrepared, useSharedRef } from "./useGlass.ts";

type PanelKind = "menu" | "popover" | "sidebar";

export interface PourContextValue {
  readonly kind: PanelKind;
  readonly open: boolean;
  readonly mounted: boolean;
  readonly setOpen: (next: boolean) => void;
  readonly align: MenuAlign;
  readonly glassTrigger: boolean;
  readonly panelId: string;
  readonly triggerId: string;
  readonly triggerRef: React.RefObject<HTMLElement | null>;
  readonly contentRef: React.RefObject<HTMLDivElement | null>;
  readonly layerRef: React.RefObject<MenuLayer | null>;
  /** What gets the focus back, if that isn't the button. */
  readonly backTo: React.RefObject<HTMLElement | null>;
  /** It was last opened with a mouse or a finger, not from the keyboard. */
  readonly byPointer: React.RefObject<boolean>;
  readonly materialProps: GlassMaterialProps;
  readonly cornerRadius: number;
  readonly jelly: number;
  readonly morphBlur: number;
  readonly onOutOfSight: () => void;
  readonly onCollapsed: () => void;
}

const PourContext = createContext<PourContextValue | null>(null);

/** `onClosed` waits no longer than this, twice what a panel takes to fold: on a slow phone, or with nothing drawn. */
const CLOSED_AT_LATEST_MS = 500;

/** The panel around a part of it, such as a row. `owner` is the component to name if there is none. */
export function usePour(owner: string): PourContextValue {
  const ctx = useContext(PourContext);
  if (!ctx) throw new Error(`${owner} subcomponents must be rendered inside <${owner}>`);
  return ctx;
}

/** Has the plate glide to `row`, or fade out. */
export function markRow({ contentRef, layerRef }: PourContextValue, row: Element | null): void {
  const panel = contentRef.current?.getBoundingClientRect();
  if (!panel) return;
  const { top, height } = row?.getBoundingClientRect() ?? panel;
  layerRef.current?.setActiveRow(row && { top: top - panel.top, height });
}

/** The id of the button, which may have been given one of its own. */
export function useTriggerId({ mounted, triggerId, triggerRef }: PourContextValue): string {
  const [id, setId] = useState(triggerId);
  useLayoutEffect(() => {
    if (mounted) setId(triggerRef.current?.id || triggerId);
  }, [mounted, triggerRef, triggerId]);
  return id;
}

export interface PourProps extends GlassMaterialProps {
  /** Controlled open state. Omit and use `defaultOpen` for uncontrolled state. */
  readonly open?: boolean;
  readonly defaultOpen?: boolean;
  readonly onOpenChange?: (open: boolean) => void;
  /**
   * Called when a closing panel is out of sight. Work that takes a while, such as changing page, belongs
   * here: in the click that closes it, it would hold up the frames in which the panel folds away.
   */
  readonly onClosed?: () => void;
  /** Horizontal alignment relative to trigger (default `"auto"`). */
  readonly align?: MenuAlign;
  /** Whether the button is glass too, and the panel a drop of it (default true). */
  readonly glassTrigger?: boolean;
  /** Panel corner radius in px (default 28). */
  readonly cornerRadius?: number;
  /** Interactive drag deformation intensity (0..1, default 1). */
  readonly jelly?: number;
  /** Portal cross-blur intensity during morph (0..1, default 1). */
  readonly morphBlur?: number;
  readonly children: ReactNode;
}

export function PourRoot({ kind, ...props }: PourProps & { readonly kind: PanelKind }) {
  const [materialProps, rest] = useMaterialProps(props);
  const {
    open: controlledOpen,
    defaultOpen = false,
    onOpenChange,
    onClosed,
    align = "auto",
    glassTrigger: wantsGlassTrigger = true,
    cornerRadius = 28,
    jelly = 1,
    morphBlur = 1,
    children,
  } = rest;
  // On a panel the button is no glass, so there is nothing for the panel to be a drop of.
  const glassTrigger = useContext(UnderGlass) === "panel" ? false : wantsGlassTrigger;
  const isControlled = controlledOpen !== undefined;
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const open = isControlled ? controlledOpen : uncontrolledOpen;
  // The panel stays until it is all back in its button.
  const [mounted, setMounted] = useState(open);

  const uid = useId();
  const triggerRef = useRef<HTMLElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const layerRef = useRef<MenuLayer | null>(null);
  const backTo = useRef<HTMLElement | null>(null);
  const byPointer = useRef(false);

  const closedRef = useRef(onClosed);
  useLayoutEffect(() => {
    closedRef.current = onClosed;
  });
  /** It has been opened, and `onClosed` has yet to be called for that. */
  const owesClosed = useRef(false);
  const onOutOfSight = useCallback(() => {
    if (!owesClosed.current) return;
    owesClosed.current = false;
    // Not in the engine's frame, which would swallow what it throws.
    queueMicrotask(() => closedRef.current?.());
  }, []);

  useEffect(() => {
    if (open) {
      owesClosed.current = true;
      setMounted(true);
      return;
    }
    const late = window.setTimeout(onOutOfSight, CLOSED_AT_LATEST_MS);
    return () => window.clearTimeout(late);
  }, [open, onOutOfSight]);

  const setOpen = useCallback(
    (next: boolean) => {
      if (next) setMounted(true);
      if (!isControlled) setUncontrolledOpen(next);
      onOpenChange?.(next);
      // Focus goes back to the button, unless the click that closed the panel gave it to something else.
      if (!next) giveBackFocus(contentRef.current, backTo.current ?? triggerRef.current);
    },
    [isControlled, onOpenChange],
  );

  const onCollapsed = useCallback(() => {
    onOutOfSight();
    setMounted(false);
  }, [onOutOfSight]);

  const ctx = useMemo<PourContextValue>(
    () => ({
      kind,
      open,
      mounted,
      setOpen,
      align,
      glassTrigger,
      panelId: `${uid}-${kind}`,
      triggerId: `${uid}-trigger`,
      triggerRef,
      contentRef,
      layerRef,
      backTo,
      byPointer,
      materialProps,
      cornerRadius,
      jelly,
      morphBlur,
      onOutOfSight,
      onCollapsed,
    }),
    [
      kind,
      open,
      mounted,
      setOpen,
      align,
      glassTrigger,
      uid,
      materialProps,
      cornerRadius,
      jelly,
      morphBlur,
      onOutOfSight,
      onCollapsed,
    ],
  );

  return (
    <PourContext.Provider value={ctx}>
      <div className={`sklo-${kind}`}>{children}</div>
    </PourContext.Provider>
  );
}

export interface PourTriggerProps
  extends Omit<GlassButtonProps, keyof GlassMaterialProps | "leadingIcon" | "href" | "target" | "rel"> {
  /** Icon before the label. */
  readonly icon?: GlassIconInput;
  /** A round button with nothing but the icon. Give it an `aria-label`. */
  readonly iconOnly?: boolean;
}

/** The `GlassButton` that the panel pours out of. */
export function PourTrigger({
  owner,
  icon,
  iconOnly,
  className,
  onClick,
  onKeyDown,
  ref,
  ...rest
}: PourTriggerProps & { readonly owner: string }) {
  const { kind, open, mounted, setOpen, panelId, triggerId, triggerRef, byPointer, materialProps, glassTrigger } =
    usePour(owner);
  const [button, setButton] = useSharedRef(ref);
  useLayoutEffect(() => {
    triggerRef.current = button.current;
  });
  return (
    <GlassButton
      id={triggerId}
      aria-haspopup={kind === "menu" ? "menu" : "dialog"}
      aria-expanded={open}
      aria-controls={mounted ? panelId : undefined}
      onClick={(event) => {
        // The keyboard clicks without a press, so without a count of them.
        byPointer.current = event.detail > 0;
        setOpen(!open);
        onClick?.(event);
      }}
      onKeyDown={(event) => {
        if (kind === "menu" && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
          event.preventDefault();
          byPointer.current = false;
          if (!open) setOpen(true);
        }
        onKeyDown?.(event);
      }}
      {...rest}
      {...materialProps}
      engine={glassTrigger ? materialProps.engine : "frost"}
      iconOnly={iconOnly as false}
      ref={setButton}
      className={`sklo-${kind}__trigger${className ? ` ${className}` : ""}`}
      leadingIcon={icon}
    />
  );
}

export interface PourContentProps extends HTMLAttributes<HTMLDivElement> {
  readonly children?: ReactNode;
  readonly sideOffset?: number;
}

export interface PourPanelProps extends PourContentProps {
  readonly owner: string;
  /** What gets the focus when it was opened from the keyboard. */
  readonly firstStop: (panel: HTMLElement) => HTMLElement | null | undefined;
  readonly onPanelKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
  /** It is no narrower than its button. */
  readonly isWide?: boolean;
  /** The contrast that a list asks of its glass, if that is more than usual. */
  readonly contrast?: number;
}

/** CSS px between a panel and the edge of the window. */
const MARGIN = 12;
/** Between one that is as tall as the window and its end. */
const END = "max(16px, env(safe-area-inset-bottom, 0px))";

/** A button that is this near to the edge has a sidebar line up with it. */
const PAGE_MARGIN = 48;

/** The share of the window that it wants to have. */
const ENOUGH = 0.6;

interface Place {
  readonly left: number;
  readonly top: number;
  /** Of one that takes all the room there is. */
  readonly height?: string;
}

export function PourPanel({
  owner,
  firstStop,
  onPanelKeyDown,
  isWide = false,
  contrast: asked,
  children,
  sideOffset = 8,
  className,
  style,
  ...rest
}: PourPanelProps) {
  const ctx = usePour(owner);
  const { kind } = ctx;
  const glass = useGlass(ctx.materialProps);
  const { options, drawn } = glass;
  usePrepared(prepareMenu, glass);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const veilRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<Place | null>(null);
  /** The page can't be used under it. */
  const isModal = kind === "sidebar";
  /** It is more than a list of commands: there may be controls on it, and text to read. */
  const isPlace = kind !== "menu";

  // Position panel relative to trigger with automatic viewport flip & edge clamp
  const updatePosition = useCallback(() => {
    const tr = ctx.triggerRef.current?.getBoundingClientRect();
    const content = ctx.contentRef.current;
    if (!tr || !content) return;
    // Not as wide as it looks: it gives way while it is pressed.
    if (isWide) content.style.minWidth = `${ctx.triggerRef.current?.offsetWidth ?? 0}px`;
    const cr = content.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = cr.width || 220;
    const h = cr.height || 160;

    let align = ctx.align;
    if (align === "auto") {
      const offCenter = tr.left + tr.width * 0.5 - vw * 0.5;
      align = Math.abs(offCenter) < vw * 0.05 ? "center" : offCenter > 0 ? "end" : "start";
    }
    const rawLeft =
      align === "center"
        ? tr.left + tr.width * 0.5 - w * 0.5
        : align === "end"
          ? tr.right - w
          : tr.left;
    let left = Math.round(Math.min(Math.max(rawLeft, MARGIN), Math.max(MARGIN, vw - w - MARGIN)));
    const roomBelow = vh - tr.bottom - sideOffset - MARGIN;
    const roomAbove = tr.top - sideOffset - MARGIN;
    if (isModal) {
      // At an edge: the one its button is nearer to, or where reading starts. A scroll bar is no part of the window.
      const end = document.documentElement.clientWidth;
      const isOnRight = align === "center" ? getComputedStyle(content).direction === "rtl" : align === "end";
      const away = isOnRight ? end - tr.right : tr.left;
      const inset = away <= PAGE_MARGIN ? Math.max(away, MARGIN) : MARGIN;
      left = Math.round(isOnRight ? Math.max(end - inset - w, MARGIN) : inset);
      // Below its button or above it. A button in the middle of the window leaves half of it, so there it covers the button.
      const isAbove = roomAbove >= vh * ENOUGH && roomAbove > roomBelow;
      const top = roomBelow >= vh * ENOUGH ? Math.max(MARGIN, Math.round(tr.bottom + sideOffset)) : MARGIN;
      const place = { left, top, height: isAbove ? `${Math.round(roomAbove)}px` : `calc(100dvh - ${top}px - ${END})` };
      setCoords((now) => (now?.left === left && now.top === place.top && now.height === place.height ? now : place));
      return;
    }
    const openAbove = roomBelow < h && roomAbove > roomBelow;
    const rawTop = openAbove ? tr.top - sideOffset - h : tr.bottom + sideOffset;
    const top = Math.round(Math.min(Math.max(rawTop, MARGIN), Math.max(MARGIN, vh - h - MARGIN)));
    setCoords((now) => (now?.left === left && now.top === top ? now : { left, top }));
  }, [ctx.align, ctx.triggerRef, ctx.contentRef, sideOffset, isModal, isWide]);

  useLayoutEffect(() => {
    if (!ctx.mounted) return;
    updatePosition();
  }, [ctx.mounted, ctx.open, updatePosition]);

  // A panel that folds away takes no more clicks or focus. Set here because React 18 has no `inert` prop.
  useLayoutEffect(() => {
    if (ctx.contentRef.current) ctx.contentRef.current.inert = !ctx.open;
    if (isModal && overlayRef.current) overlayRef.current.inert = !ctx.open;
  }, [ctx.mounted, ctx.open, ctx.contentRef, isModal]);

  useLayoutEffect(() => {
    const panel = ctx.contentRef.current;
    if (panel) openedFrom.set(panel, ctx.backTo.current ?? ctx.triggerRef.current);
  }, [ctx.mounted, ctx.contentRef, ctx.backTo, ctx.triggerRef]);

  // Dismiss on Escape or pointerdown outside trigger & panel
  useOverlay(ctx.open, {
    // The button of a modal one is as far out of reach as the rest of the page.
    holds: (node) => (!isModal && !!ctx.triggerRef.current?.contains(node)) || !!ctx.contentRef.current?.contains(node),
    dismiss: () => ctx.setOpen(false),
    modal: isModal,
    get root() {
      return isPlace ? ctx.contentRef.current?.parentElement : null;
    },
  });

  useEffect(() => {
    if (!ctx.open) return;
    window.addEventListener("resize", updatePosition, { passive: true });
    // Any scroller around the button takes it along.
    window.addEventListener("scroll", updatePosition, { passive: true, capture: true });
    // What is on it may grow, and then it needs more room.
    const sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(updatePosition);
    if (ctx.contentRef.current) sizes?.observe(ctx.contentRef.current);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
      sizes?.disconnect();
    };
  }, [ctx.open, ctx.contentRef, updatePosition]);

  // Opened from the keyboard it starts on its first stop; opened with a finger, on none.
  const firstRef = useRef(firstStop);
  useLayoutEffect(() => {
    firstRef.current = firstStop;
  });
  useEffect(() => {
    if (!ctx.open) return;
    const raf = requestAnimationFrame(() => {
      const panel = ctx.contentRef.current;
      if (!panel) return;
      (ctx.byPointer.current ? panel : (firstRef.current(panel) ?? panel)).focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(raf);
  }, [ctx.open, ctx.contentRef, ctx.byPointer]);

  // Frost has nothing to fold away.
  useEffect(() => {
    if (!ctx.open && !drawn) ctx.onCollapsed();
  }, [ctx, drawn]);

  // Buttons on a popover are filled.
  const contrast = isPlace ? UNDER_FILLS : asked;
  const layerOptions = useMemo(
    () => ({
      ...options,
      contrast,
      open: ctx.open,
      glassTrigger: ctx.glassTrigger,
      cornerRadius: ctx.cornerRadius,
      jelly: ctx.jelly,
      morphBlur: ctx.morphBlur,
      holds: isPlace,
      fillsWindow: isModal,
      onOutOfSight: ctx.onOutOfSight,
      onCollapsed: ctx.onCollapsed,
    }),
    [options, contrast, isPlace, isModal, ctx.open, ctx.glassTrigger, ctx.cornerRadius, ctx.jelly, ctx.morphBlur, ctx.onOutOfSight, ctx.onCollapsed],
  );

  // There is a layer for as long as there is a panel, or else the panel is frost.
  useEffect(() => {
    if (!ctx.mounted) return;
    const button = ctx.triggerRef.current;
    const cont = ctx.contentRef.current;
    const canvas = canvasRef.current;
    if (!button || !cont || !canvas) return;
    const veil = veilRef.current;
    if (contrast) inkLikePage(cont);
    // As dark as it is under a sheet, unless the page says otherwise.
    if (veil) veil.dataset.fg = cont.dataset.fg;
    if (!drawn) {
      cont.dataset.glassMode = "frost";
      if (veil) veil.style.opacity = "1";
      const stops = options.foreground ? [] : [cont, veil].map((element) => element && followPage(element));
      return () => {
        for (const stop of stops) stop?.();
        delete cont.dataset.glassMode;
      };
    }
    const layer = new MenuLayer(button, cont, canvas, { ...layerOptions, veil });
    ctx.layerRef.current = layer;
    layer.attach();
    return () => {
      layer.destroy();
      if (ctx.layerRef.current === layer) ctx.layerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx.mounted, drawn, kind]);

  useEffect(() => {
    ctx.layerRef.current?.setOptions({ ...layerOptions, veil: veilRef.current });
  }, [ctx.layerRef, layerOptions]);

  const buttonId = useTriggerId(ctx);

  if (!ctx.mounted) return null;

  const panelStyle: CSSProperties = {
    position: "fixed",
    left: coords ? `${coords.left}px` : "-9999px",
    top: coords ? `${coords.top}px` : "-9999px",
    height: coords?.height,
    borderRadius: `${ctx.cornerRadius}px`,
    ...style,
  };

  const overlay = (
    <>
      <canvas
        ref={canvasRef}
        className={`sklo-gl-canvas sklo-${kind}__canvas`}
        aria-hidden="true"
      />
      <div
        ref={ctx.contentRef}
        id={ctx.panelId}
        role={isPlace ? "dialog" : "menu"}
        aria-modal={isModal || undefined}
        tabIndex={-1}
        aria-labelledby={isPlace && rest["aria-label"] ? undefined : buttonId}
        data-fg={options.foreground}
        className={`sklo-glass-surface sklo-${kind}__content${className ? ` ${className}` : ""}`}
        style={panelStyle}
        onKeyDown={onPanelKeyDown}
        {...rest}
      >
        <UnderGlass.Provider value={isPlace ? "panel" : null}>{children}</UnderGlass.Provider>
      </div>
    </>
  );
  // A menu can be opened from a popover, and then lies above it: it is the later one in the page.
  const placed = isPlace ? (
    <div ref={overlayRef} className={`sklo-overlay${isModal ? " sklo-overlay--modal" : ""}`} data-sklo-ignore="">
      {isModal && <div ref={veilRef} className="sklo-sidebar__veil" />}
      {overlay}
    </div>
  ) : (
    overlay
  );

  // Portal to document.body so position: fixed never shifts under transformed ancestors.
  return typeof document !== "undefined" ? createPortal(placed, document.body) : placed;
}
