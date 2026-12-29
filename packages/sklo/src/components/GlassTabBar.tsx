"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { GlassIconDescriptor } from "../core/icon.ts";
import type { GlassActivePillStyle, GlassMaterialProps } from "../core/presets.ts";
import { ScrollSense } from "../core/tabFold.ts";
import { GlassToolbarGroup } from "./GlassToolbar.tsx";
import { scrollerUnder } from "./scroller.ts";
import { SelectionBar, TABS, type SelectionBarProps } from "./SelectionBar.tsx";
import { TabBarFold } from "./tabBarFold.ts";
import { useGlass, useMaterialProps } from "./useGlass.ts";

export interface GlassTabItem {
  readonly id: string;
  readonly label: string;
  /**
   * A React node, a framework-neutral `GlassIconDescriptor`, or a function of whether the tab is
   * selected that returns either.
   */
  readonly icon?:
    | ReactNode
    | GlassIconDescriptor
    | ((active: boolean) => ReactNode | GlassIconDescriptor);
  /** Shown in place of `icon` while the tab is selected (e.g. a filled glyph). */
  readonly activeIcon?: ReactNode | GlassIconDescriptor;
  readonly ariaLabel?: string;
}

export type GlassTabBarSize = "compact" | "icons" | "text";

export interface GlassTabBarProps extends GlassMaterialProps {
  readonly items: readonly GlassTabItem[];
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly size?: GlassTabBarSize;
  readonly activePill?: GlassActivePillStyle;
  /** Holds the droplet between the first two tabs, to look at it. */
  readonly parkedLoupe?: boolean;
  /**
   * Folds the bar down to the selected tab while people scroll down the page, and unfolds it when they
   * scroll up, tap it or come to it with the keyboard (default false).
   */
  readonly minimizeOnScroll?: boolean;
  /**
   * What goes with every tab, such as the song that is playing. It lies on glass of its own above the bar, and
   * beside it while that is folded. With this or `minimizeOnScroll`, `className` and `style` go on the
   * element around both.
   */
  readonly accessory?: ReactNode;
  readonly "aria-label"?: string;
  readonly className?: string;
  readonly style?: CSSProperties;
}

/**
 * Glass tab bar (`role="tablist"`). The selected tab lies under a pill that lifts off the bar as a
 * droplet of glass when it is pressed or dragged, and pours over to another tab.
 */
export function GlassTabBar(props: GlassTabBarProps) {
  const [given, { size = "compact", activePill, "aria-label": label = "Navigation tabs", minimizeOnScroll = false, accessory, ...rest }] =
    useMaterialProps(props);
  const material = useMemo<GlassMaterialProps>(
    () => (activePill ? { ...given, optics: { ...given.optics, activePill } } : given),
    [given, activePill],
  );
  const bar = { ...rest, material, parts: TABS, size, label };
  const hasAccessory = accessory !== undefined && accessory !== null && accessory !== false;
  if (!minimizeOnScroll && !hasAccessory) return <SelectionBar {...bar} />;
  return <FoldingBar {...bar} minimizes={minimizeOnScroll} accessory={hasAccessory ? accessory : null} />;
}

interface FoldingBarProps extends SelectionBarProps {
  readonly minimizes: boolean;
  readonly accessory: ReactNode;
}

function FoldingBar({ minimizes, accessory, className, style, ...bar }: FoldingBarProps) {
  const group = useRef<HTMLDivElement>(null);
  const fold = useRef<TabBarFold | null>(null);
  const [asked, setFolded] = useState(false);
  const isFolded = asked && minimizes;
  const { options } = useGlass(bar.material);
  const selected = Math.max(0, bar.items.findIndex((item) => item.id === bar.value));

  useLayoutEffect(() => {
    if (!group.current) return;
    const folding = (fold.current = new TabBarFold(group.current));
    return () => folding.leave();
  }, []);
  const hasMoved = useRef(false);
  useLayoutEffect(() => {
    hasMoved.current ||= isFolded;
    if (!fold.current || !hasMoved.current) return;
    fold.current.feel = options.feel ?? null;
    fold.current.turn(isFolded, selected);
  }, [isFolded, selected, options.feel]);

  const sense = useRef<{ readonly of: Element; readonly scroll: ScrollSense } | null>(null);
  useEffect(() => {
    const element = group.current;
    if (!minimizes || !element) return;
    const under = scrollerUnder(element);
    sense.current = { of: under, scroll: new ScrollSense(under.scrollTop) };
    const follow = ({ target }: Event) => {
      const scrolled = target === document ? document.scrollingElement : (target as Element);
      if (!scrolled || !sense.current) return;
      if (sense.current.of !== scrolled) {
        if (scrollerUnder(element) !== scrolled) return;
        sense.current = { of: scrolled, scroll: new ScrollSense(scrolled.scrollTop) };
      }
      const { scrollTop, scrollHeight, clientHeight } = scrolled;
      const next = sense.current.scroll.follow(scrollTop, scrollHeight - clientHeight);
      // Whoever is on it with the keyboard keeps all of it.
      if (next !== null) setFolded(next && !element.querySelector(":focus-visible"));
    };
    const passive = { passive: true, capture: true };
    window.addEventListener("scroll", follow, passive);
    return () => window.removeEventListener("scroll", follow, passive);
  }, [minimizes]);

  const unfold = () => {
    setFolded(false);
    if (sense.current) sense.current.scroll.turn(false, sense.current.of.scrollTop);
  };

  return (
    <div
      ref={group}
      className={`sklo-tabbar-group${className ? ` ${className}` : ""}`}
      style={style}
      data-minimized={isFolded || undefined}
      onFocus={(event) => {
        if (isFolded && event.target.closest('[role="tab"]') && event.target.matches(":focus-visible")) unfold();
      }}
      onClickCapture={(event) => {
        const { target } = event;
        if (!isFolded || !(target instanceof Element) || !target.closest(".sklo-tabbar")) return;
        // Folded it is one button, whichever of its tabs is hit.
        event.preventDefault();
        event.stopPropagation();
        unfold();
      }}
    >
      {accessory !== null && (
        <GlassToolbarGroup {...bar.material} role="group" className="sklo-tabbar-group__accessory">
          {accessory}
        </GlassToolbarGroup>
      )}
      <SelectionBar {...bar} folded={isFolded} />
    </div>
  );
}
