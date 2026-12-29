"use client";

import { useContext, useEffect, useId, useMemo, useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import type { GlassIconDescriptor } from "../core/icon.ts";
import type { GlassMaterialProps } from "../core/presets.ts";
import { TabBarLayer } from "../engine/layers/tabBarLayer.ts";
import { hasIcon, iconSlotContent } from "./iconSlot.ts";
import { UnderGlass } from "./underGlass.ts";
import { useGlass, useLayer } from "./useGlass.ts";

type Icon = ReactNode | GlassIconDescriptor;

export interface SelectionItem {
  readonly id: string;
  readonly label: string;
  readonly icon?: Icon | ((active: boolean) => Icon);
  readonly activeIcon?: Icon;
  readonly ariaLabel?: string;
}

export interface SelectionBarProps {
  readonly material: GlassMaterialProps;
  readonly parts: typeof TABS | typeof SEGMENTS;
  readonly items: readonly SelectionItem[];
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly size: string;
  readonly label: string;
  readonly parkedLoupe?: boolean;
  /** Whether only the selected tab is left. Leave it out for a bar that never does that. */
  readonly folded?: boolean;
  readonly className?: string;
  readonly style?: CSSProperties;
}

export const TABS = { bar: "sklo-tabbar", item: "sklo-tab", role: "tablist", itemRole: "tab", state: "aria-selected" } as const;
export const SEGMENTS = {
  bar: "sklo-segmented",
  item: "sklo-segment",
  role: "radiogroup",
  itemRole: "radio",
  state: "aria-checked",
} as const;

/** A tab's icon in both looks. The stylesheet shows one of them; the engine paints both. */
function iconsOf({ icon, activeIcon }: SelectionItem): readonly (readonly [look: string, icon: Icon])[] {
  const [idle, active] =
    typeof icon === "function" ? [icon(false), activeIcon ?? icon(true)] : [icon, activeIcon ?? icon];
  if (idle === active) return hasIcon(idle) ? [["", idle]] : [];
  return ([["idle", idle], ["active", active]] as const).filter(([, look]) => hasIcon(look));
}

/** What a tab bar and a segmented control are: a row of glass with one item lying on it. */
export function SelectionBar(props: SelectionBarProps) {
  const { material, parts, items, value, onChange, size, label, parkedLoupe, folded, className, style } = props;
  const { config, options, drawn } = useGlass(material);
  const isFlat = useContext(UnderGlass) !== null;
  const barRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const slots = useRef<(HTMLButtonElement | null)[]>([]);
  const latest = useRef({ items, onChange });
  latest.current = { items, onChange };
  const id = useId();
  const selected = Math.max(0, items.findIndex((item) => item.id === value));

  const layerOptions = useMemo(
    () => ({
      ...options,
      count: items.length,
      selected,
      parkedLoupe,
      pill: config.activePill,
      interactive: config.interactive,
      pressCompression: config.pressCompression,
      isFlat,
      ...(folded !== undefined && { folded, row: () => rowRef.current }),
      slot: (index: number) => slots.current[index] ?? null,
      onSelect: (index: number) => {
        const item = latest.current.items[index];
        if (item) latest.current.onChange(item.id);
      },
    }),
    [options, config, items.length, selected, parkedLoupe, isFlat, folded],
  );
  const layerRef = useLayer(TabBarLayer, barRef, canvasRef, drawn, layerOptions);

  // The labels are painted from the page, which the size and the items change.
  const look = `${size}:${items.map((item) => `${item.id}|${item.label}`).join()}`;
  useEffect(() => {
    layerRef.current?.repaintRows();
  }, [layerRef, look]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const { key, currentTarget } = event;
    const [back, forward] =
      getComputedStyle(currentTarget).direction === "rtl" ? ["ArrowRight", "ArrowLeft"] : ["ArrowLeft", "ArrowRight"];
    const vertical = parts === SEGMENTS;
    const { length } = items;
    let next = -1;
    if (key === forward || (vertical && key === "ArrowDown")) next = (selected + 1) % length;
    else if (key === back || (vertical && key === "ArrowUp")) next = (selected - 1 + length) % length;
    else if (key === "Home") next = 0;
    else if (key === "End") next = length - 1;
    const item = items[next];
    if (!item) return;
    event.preventDefault();
    onChange(item.id);
    slots.current[next]?.focus();
  };

  const solid = config.activePill === "solid" ? ` ${parts.bar}--solid` : "";
  return (
    <div
      ref={barRef}
      role={parts.role}
      aria-label={label}
      data-fg={options.foreground}
      className={`${isFlat ? "sklo-on-glass" : "sklo-glass-surface"} ${parts.bar} ${parts.bar}--${size}${solid}${className ? ` ${className}` : ""}`}
      style={style}
    >
      <canvas ref={canvasRef} className="sklo-gl-canvas" aria-hidden="true" />
      <div ref={rowRef} className={`${parts.bar}__track`} role="presentation" onKeyDown={onKeyDown}>
        {items.map((item, index) => {
          const active = index === selected;
          return (
            <button
              key={item.id}
              ref={(button) => {
                slots.current[index] = button;
              }}
              type="button"
              role={parts.itemRole}
              tabIndex={active ? 0 : -1}
              {...{ [parts.state]: active }}
              aria-label={item.ariaLabel ?? item.label}
              className={active ? `${parts.item} is-active` : parts.item}
              onClick={() => {
                if (item.id !== value) onChange(item.id);
              }}
            >
              {size !== "text" &&
                iconsOf(item).map(([only, icon]) => (
                  <span
                    key={only}
                    className={only ? `${parts.item}__icon ${parts.item}__icon--${only}` : `${parts.item}__icon`}
                    aria-hidden="true"
                    {...iconSlotContent(icon, `${id}-${index}${only}`)}
                  />
                ))}
              {size !== "icons" && (
                <span className={`${parts.item}__label`} data-label={item.label}>
                  {item.label}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
