"use client";

import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type FocusEvent,
  type HTMLAttributes,
  type KeyboardEvent,
  type Ref,
} from "react";
import type { GlassMaterialProps } from "../core/presets.ts";
import { ButtonLayer } from "../engine/layers/buttonLayer.ts";
import { HoverMark } from "./hoverMark.ts";
import { UNDER_A_PLATE, UnderGlass } from "./underGlass.ts";
import { MaterialAround, useGlass, useLayer, useMaterialProps, useSharedRef } from "./useGlass.ts";

/** The material is for all glass in it that has none of its own. */
export interface GlassToolbarProps extends GlassMaterialProps, HTMLAttributes<HTMLDivElement> {
  ref?: Ref<HTMLDivElement>;
}

const ITEMS = '[role="spinbutton"], :is(button, a[href], input, select, textarea, [tabindex]):not([role="spinbutton"] *)';
/** What needs the arrow keys itself. */
const TAKES_ARROWS = 'input, select, textarea, [contenteditable], [role="slider"], [role="tablist"] *';

const itemsOf = (toolbar: HTMLElement) =>
  Array.from(toolbar.querySelectorAll<HTMLElement>(ITEMS)).filter(
    (item) => !item.matches(":disabled, [inert], [inert] *") && item.getClientRects().length > 0,
  );

/** Tab stops once at a toolbar, at the item that had the focus last. */
function leaveOneStop(toolbar: HTMLElement, stop?: HTMLElement): void {
  const items = itemsOf(toolbar);
  const at = stop ?? items.find((item) => item.tabIndex === 0) ?? items[0];
  // One that is off now may be switched on later.
  for (const item of toolbar.querySelectorAll<HTMLElement>(ITEMS)) item.tabIndex = item === at ? 0 : -1;
}

/**
 * WebKit's Shift+Tab starts from what was clicked. If that lies in the item with the focus, the first stop on the way
 * back is the item itself, every time. So it is none while the browser looks for one.
 */
function leaveBackwards(toolbar: HTMLElement, item: HTMLElement, key: Event): void {
  // On the window, after everyone who may go somewhere else with this key, or counts the stops.
  const skip = (event: Event) => {
    if (event !== key || event.defaultPrevented) return;
    item.tabIndex = -1;
    const back = () => leaveOneStop(toolbar, itemsOf(toolbar).includes(item) ? item : undefined);
    // At once: the next Tab may come back here. The timer is for when there is nothing to go to.
    const timer = setTimeout(back);
    item.addEventListener("blur", () => (clearTimeout(timer), back()), { once: true });
  };
  window.addEventListener("keydown", skip, { once: true });
}

/** A row of groups of glass buttons and single ones, with gaps between them. The arrow keys move along it. */
function GlassToolbarRoot(props: GlassToolbarProps) {
  const [material, { className, children, onKeyDown, onFocus, ref, ...rest }] = useMaterialProps(props);
  const [toolbar, setToolbar] = useSharedRef(ref);

  // Buttons may have come or gone.
  useEffect(() => {
    if (toolbar.current) leaveOneStop(toolbar.current);
  });

  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(event);
    const { key, currentTarget } = event;
    const from = event.target as HTMLElement;
    // A menu that was opened from here is somewhere else in the page.
    if (event.defaultPrevented || !currentTarget.contains(from) || from.matches(TAKES_ARROWS)) return;
    if (key === "Tab" && event.shiftKey) return leaveBackwards(currentTarget, from, event.nativeEvent);
    const items = itemsOf(currentTarget);
    const at = items.indexOf(from);
    const ahead = getComputedStyle(currentTarget).direction === "rtl" ? "ArrowLeft" : "ArrowRight";
    let next: number;
    if (key === "Home") next = 0;
    else if (key === "End") next = items.length - 1;
    else if (key === "ArrowLeft" || key === "ArrowRight") next = at + (key === ahead ? 1 : -1);
    else return;
    event.preventDefault();
    items[(next + items.length) % items.length]?.focus();
  };

  const keepStop = (event: FocusEvent<HTMLDivElement>) => {
    onFocus?.(event);
    const { currentTarget, target } = event;
    if (currentTarget.contains(target)) leaveOneStop(currentTarget, target as HTMLElement);
  };

  return (
    <div
      role="toolbar"
      {...rest}
      ref={setToolbar}
      className={`sklo-toolbar${className ? ` ${className}` : ""}`}
      onKeyDown={move}
      onFocus={keepStop}
    >
      <MaterialAround.Provider value={material}>{children}</MaterialAround.Provider>
    </div>
  );
}

export interface GlassToolbarGroupProps extends GlassMaterialProps, HTMLAttributes<HTMLDivElement> {
  ref?: Ref<HTMLDivElement>;
}

/** CSS px around the plate under the mouse. */
const PLATE_INSET = 4;

/** Buttons that belong together, on one piece of glass. They have none of their own. */
export function GlassToolbarGroup(props: GlassToolbarGroupProps) {
  const [material, { children, className, ref, ...rest }] = useMaterialProps(props);
  const { config, options, drawn } = useGlass(material);
  // On a panel the glass is there already.
  const isFlat = useContext(UnderGlass) !== null;
  const [group, setGroup] = useSharedRef(ref);
  const canvas = useRef<HTMLCanvasElement>(null);
  const plate = useRef<HTMLSpanElement>(null);
  const layerOptions = useMemo(
    () => ({
      ...options,
      contrast: UNDER_A_PLATE,
      interactive: config.interactive,
      pressCompression: config.pressCompression,
      holds: true,
    }),
    [options, config],
  );
  useLayer(ButtonLayer, group, canvas, drawn && !isFlat, layerOptions);

  const mark = useRef<HoverMark | null>(null);
  useEffect(() => {
    if (!group.current || !plate.current) return;
    const input = new AbortController();
    mark.current = new HoverMark(plate.current, group.current, PLATE_INSET);
    mark.current.follow(".sklo-button:not(:disabled)", input.signal);
    return () => input.abort();
  }, [group]);
  useLayoutEffect(() => {
    if (mark.current && options.feel) mark.current.feel = options.feel;
  }, [options.feel]);

  return (
    <div
      role="group"
      data-fg={isFlat ? undefined : options.foreground}
      {...rest}
      ref={setGroup}
      className={`${isFlat ? "sklo-on-glass" : "sklo-glass-surface"} sklo-toolbar__group${className ? ` ${className}` : ""}`}
    >
      <canvas ref={canvas} className="sklo-gl-canvas" aria-hidden="true" />
      <span ref={plate} className="sklo-toolbar__plate" aria-hidden="true" hidden />
      <UnderGlass.Provider value="toolbar">{children}</UnderGlass.Provider>
    </div>
  );
}

/** Pushes what comes after it to the other end. */
function GlassToolbarSpacer({ className }: { readonly className?: string }) {
  return <span className={`sklo-toolbar__spacer${className ? ` ${className}` : ""}`} aria-hidden="true" />;
}

/**
 * Buttons and menus for what is on the page. Related ones share one piece of glass in a `Group`; a
 * `GlassButton` outside of a group has its own, such as the one that matters most.
 */
export const GlassToolbar = /* @__PURE__ */ Object.assign(GlassToolbarRoot, {
  Group: GlassToolbarGroup,
  Spacer: GlassToolbarSpacer,
});
