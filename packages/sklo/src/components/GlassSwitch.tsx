"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type Ref,
} from "react";
import type { GlassMaterialProps } from "../core/presets.ts";
import { SwitchLayer } from "../engine/layers/sliderSwitchLayer.ts";
import { hasIcon, iconSlotContent, type GlassIconInput } from "./iconSlot.ts";
import { THUMB_FRINGE, useGlass, useLayer, useMaterialProps, useSharedRef } from "./useGlass.ts";

export interface GlassSwitchProps extends GlassMaterialProps {
  /** Controlled state. Omit and use `defaultChecked` for uncontrolled state. */
  readonly checked?: boolean;
  /** Initial state when uncontrolled (default false). Restored on native `form.reset()`. */
  readonly defaultChecked?: boolean;
  readonly onCheckedChange?: (next: boolean) => void;
  /** Form field name. When set, emits a sibling hidden `<input>` when checked and enabled. */
  readonly name?: string;
  /** Form field value submitted when checked (default "on"). */
  readonly value?: string;
  readonly id?: string;
  readonly "aria-label"?: string;
  readonly "aria-labelledby"?: string;
  readonly "aria-describedby"?: string;
  readonly disabled?: boolean;
  readonly className?: string;
  readonly style?: CSSProperties;
  readonly ref?: Ref<HTMLButtonElement>;
  /** Glyph on the "on" side of the track (off by default, matching iOS On/Off Labels). */
  readonly onIcon?: GlassIconInput;
  /** Glyph on the "off" side of the track. */
  readonly offIcon?: GlassIconInput;
}

/**
 * Glass switch (`role="switch"`). Its thumb lifts off the track as a droplet of glass when it is
 * pressed or dragged. In a form it counts like a checkbox.
 */
export function GlassSwitch(props: GlassSwitchProps) {
  const [material, rest] = useMaterialProps(props);
  const {
    checked,
    defaultChecked = false,
    onCheckedChange,
    name,
    value = "on",
    id,
    "aria-label": ariaLabel,
    "aria-labelledby": ariaLabelledBy,
    "aria-describedby": ariaDescribedBy,
    disabled = false,
    className,
    style,
    ref,
    onIcon,
    offIcon,
  } = rest;
  const [buttonRef, setButton] = useSharedRef(ref);
  const { config, options, drawn } = useGlass(material);
  const isControlled = checked !== undefined;
  const [uncontrolledChecked, setUncontrolledChecked] = useState(defaultChecked);
  const currentChecked = isControlled ? checked : uncontrolledChecked;

  const instanceId = useId();
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const handleCheckedChange = useCallback(
    (next: boolean) => {
      if (!isControlled) setUncontrolledChecked(next);
      onCheckedChange?.(next);
    },
    [isControlled, onCheckedChange],
  );
  const onChangeRef = useRef(handleCheckedChange);
  onChangeRef.current = handleCheckedChange;

  // Restore uncontrolled defaultChecked on enclosing native <form> reset
  useEffect(() => {
    if (isControlled) return;
    const form = buttonRef.current?.closest("form");
    if (!form) return;
    const onReset = () => setUncontrolledChecked(defaultChecked);
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, [buttonRef, isControlled, defaultChecked]);

  const layerOptions = useMemo(
    () => ({
      ...options,
      glass: { ...options.glass, dispersion: config.loupeDispersion * THUMB_FRINGE },
      checked: currentChecked,
      disabled,
      onCheckedChange: (next: boolean) => onChangeRef.current(next),
    }),
    [options, config, currentChecked, disabled],
  );

  useLayer(SwitchLayer, buttonRef, canvasRef, drawn, layerOptions);

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      handleCheckedChange(!currentChecked);
    }
  };

  // A `<label>` names it too, and says more than we can.
  const [isLabelled, setLabelled] = useState(false);
  useEffect(() => setLabelled((buttonRef.current?.labels.length ?? 0) > 0), [buttonRef]);
  const resolvedAriaLabel = ariaLabel ?? (ariaLabelledBy || isLabelled ? undefined : "Toggle switch");

  const button = (
    <button
      ref={setButton}
      id={id}
      type="button"
      role="switch"
      aria-checked={currentChecked}
      aria-label={resolvedAriaLabel}
      aria-labelledby={ariaLabelledBy}
      aria-describedby={ariaDescribedBy}
      disabled={disabled}
      className={className ? `sklo-switch ${className}` : "sklo-switch"}
      style={style}
      onKeyDown={onKeyDown}
      onClick={() => {
        // SwitchLayer answers clicks as well as drags.
        if (!drawn && !disabled) handleCheckedChange(!currentChecked);
      }}
    >
      <canvas ref={canvasRef} className="sklo-gl-canvas" aria-hidden="true" />
      <span className="sklo-switch__track" aria-hidden="true">
        <span
          className="sklo-switch__track-fill"
          style={{ opacity: currentChecked ? 1 : 0 }}
        />
        <span className="sklo-switch__markers">
          {hasIcon(onIcon) ? (
            <span
              className="sklo-switch__glyph sklo-switch__glyph--on"
              {...iconSlotContent(onIcon, `${instanceId}-on`)}
            />
          ) : (
            <span className="sklo-switch__marker-on" />
          )}
          {hasIcon(offIcon) ? (
            <span
              className="sklo-switch__glyph sklo-switch__glyph--off"
              {...iconSlotContent(offIcon, `${instanceId}-off`)}
            />
          ) : (
            <span className="sklo-switch__marker-off" />
          )}
        </span>
      </span>
      <span
        className="sklo-switch__thumb"
        style={{ transform: `translate3d(${currentChecked ? 43 : 21}px, 0, 0)` }}
        aria-hidden="true"
      />
    </button>
  );

  if (name === undefined) return button;

  return (
    <>
      {button}
      {currentChecked && !disabled && <input type="hidden" name={name} value={value} />}
    </>
  );
}
