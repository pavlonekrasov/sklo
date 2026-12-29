"use client";

import { useEffect, useRef, useState, type HTMLAttributes, type KeyboardEvent, type MouseEvent, type PointerEvent, type Ref } from "react";
import type { GlassMaterialProps } from "../core/presets.ts";
import { Repeat, stepBy } from "../core/stepper.ts";
import { GlassButton } from "./GlassButton.tsx";
import { GlassToolbarGroup } from "./GlassToolbar.tsx";
import { MinusMark, PlusMark } from "./marks.tsx";
import { useSharedRef } from "./useGlass.ts";
import { useFormReset, useOwned } from "./useOwned.ts";

export interface GlassStepperProps
  extends GlassMaterialProps,
    Omit<HTMLAttributes<HTMLDivElement>, "children" | "defaultValue" | "onChange"> {
  /** The number. Omit and use `defaultValue` for a control that keeps it itself. */
  readonly value?: number;
  readonly defaultValue?: number;
  readonly onValueChange?: (value: number) => void;
  readonly min?: number;
  readonly max?: number;
  /** How far one press goes (default 1). With Shift it is ten times as far. */
  readonly step?: number;
  readonly disabled?: boolean;
  /** Form field name. */
  readonly name?: string;
  readonly decrementLabel?: string;
  readonly incrementLabel?: string;
  readonly ref?: Ref<HTMLDivElement>;
}

/** What Shift and the page keys do. */
const FAR = 10;

/**
 * Two buttons on one piece of glass that make a number smaller or larger, again and again while they are held
 * down. It doesn't show the number, so put that next to it.
 */
export function GlassStepper(props: GlassStepperProps) {
  const {
    value: given,
    defaultValue = 0,
    onValueChange,
    min,
    max,
    step,
    disabled = false,
    name,
    decrementLabel = "Decrease",
    incrementLabel = "Increase",
    "aria-label": label = "Amount",
    className,
    ref,
    onKeyDown,
    onFocus,
    ...rest
  } = props;
  const [value, choose] = useOwned(given, defaultValue, onValueChange);
  const [root, setRoot] = useSharedRef(ref);
  useFormReset(root, given === undefined ? () => choose(defaultValue) : undefined);

  const latest = useRef({ value, choose, range: { min, max, step }, disabled });
  latest.current = { value, choose, range: { min, max, step }, disabled };
  /** Goes so many steps on. Returns whether it can go on like that. */
  const go = useRef((steps: number) => {
    const now = latest.current;
    const next = stepBy(now.value, steps, now.range);
    if (now.disabled || next === now.value) return false;
    now.choose(next);
    return true;
  }).current;

  const held = useRef(0);
  const [again] = useState(() => new Repeat(() => go(held.current)));
  useEffect(() => {
    const input = new AbortController();
    const stop = () => again.stop();
    // The button may be off by the time it is let go, and then doesn't hear of it.
    for (const type of ["pointerup", "pointercancel", "blur"]) window.addEventListener(type, stop, { signal: input.signal });
    document.addEventListener("visibilitychange", stop, { signal: input.signal });
    return () => {
      stop();
      input.abort();
    };
  }, [again]);

  const button = (by: 1 | -1) => ({
    tabIndex: -1,
    disabled: disabled || stepBy(value, by, { min, max, step }) === value,
    "aria-label": by < 0 ? decrementLabel : incrementLabel,
    onPointerDown: (event: PointerEvent) => {
      if (event.button !== 0) return;
      held.current = event.shiftKey ? by * FAR : by;
      again.start();
    },
    onPointerLeave: () => again.stop(),
    onClick: (event: MouseEvent) => {
      // One that was held down has done it already.
      const repeats = event.detail > 0 ? again.count : 0;
      again.count = 0;
      if (repeats === 0) go(event.shiftKey ? by * FAR : by);
    },
    // A long press is for more, and not for a menu.
    onContextMenu: (event: MouseEvent) => event.preventDefault(),
  });

  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(event);
    if (event.defaultPrevented || disabled) return;
    const { key } = event;
    const [less, more] = getComputedStyle(event.currentTarget).direction === "rtl" ? ["ArrowRight", "ArrowLeft"] : ["ArrowLeft", "ArrowRight"];
    const far = event.shiftKey ? FAR : 1;
    // These two go along a toolbar that it is in.
    if ((key === less || key === more) && event.currentTarget.closest('[role="toolbar"]')) return;
    if (key === "ArrowUp" || key === more) go(far);
    else if (key === "ArrowDown" || key === less) go(-far);
    else if (key === "PageUp") go(FAR);
    else if (key === "PageDown") go(-FAR);
    else if (key === "Home") go(-Infinity);
    else if (key === "End") go(Infinity);
    else return;
    event.preventDefault();
  };

  const isNumber = (n: number | undefined) => (Number.isFinite(n) ? n : undefined);
  return (
    <>
      <GlassToolbarGroup
        role="spinbutton"
        tabIndex={disabled ? -1 : 0}
        aria-valuenow={value}
        aria-valuemin={isNumber(min)}
        aria-valuemax={isNumber(max)}
        aria-disabled={disabled || undefined}
        {...rest}
        aria-label={rest["aria-labelledby"] ? undefined : label}
        ref={setRoot}
        className={`sklo-stepper${className ? ` ${className}` : ""}`}
        onKeyDown={onKey}
        // The focus is on the number, and not on the button that was clicked.
        onFocus={(event) => {
          onFocus?.(event);
          if (event.target !== event.currentTarget) event.currentTarget.focus({ preventScroll: true });
        }}
      >
        <GlassButton iconOnly leadingIcon={<MinusMark />} {...button(-1)} />
        <span className="sklo-stepper__line" aria-hidden="true" />
        <GlassButton iconOnly leadingIcon={<PlusMark />} {...button(1)} />
      </GlassToolbarGroup>
      {name !== undefined && !disabled && <input type="hidden" name={name} value={value} />}
    </>
  );
}
