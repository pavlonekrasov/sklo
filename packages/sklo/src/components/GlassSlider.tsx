"use client";

import {
  useCallback,
  useId,
  useMemo,
  useRef,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { clamp01 } from "../core/math.ts";
import type { GlassMaterialProps } from "../core/presets.ts";
import { SliderLayer } from "../engine/layers/sliderSwitchLayer.ts";
import { hasIcon, iconSlotContent, type GlassIconInput } from "./iconSlot.ts";
import { THUMB_FRINGE, useGlass, useLayer, useMaterialProps } from "./useGlass.ts";

export interface GlassSliderProps extends GlassMaterialProps {
  /** Slider value in [min, max] (defaults to normalized [0, 1]). */
  readonly value: number;
  readonly onValueChange: (next: number) => void;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  /**
   * Marks under the track: at every `step` (true), or at the values in a list. For a few values that people
   * look for, and not for a hundred.
   */
  readonly ticks?: boolean | readonly number[];
  readonly "aria-label"?: string;
  readonly disabled?: boolean;
  readonly className?: string;
  readonly style?: CSSProperties;
  /**
   * Glyph before the track (e.g. quiet speaker, dim sun). Decorative unless `onMinIconClick` is
   * given. With either icon, `className` and `style` go on the row holding icons and slider.
   */
  readonly minIcon?: GlassIconInput;
  /** Glyph after the track. Decorative unless `onMaxIconClick` is given. */
  readonly maxIcon?: GlassIconInput;
  /** Makes the min icon a 44 px button that sets the value to `min`, then calls this. */
  readonly onMinIconClick?: () => void;
  /** Makes the max icon a 44 px button that sets the value to `max`, then calls this. */
  readonly onMaxIconClick?: () => void;
  /** Accessible name of the min icon button. Default: `Minimum ${aria-label}`. */
  readonly minIconLabel?: string;
  /** Accessible name of the max icon button. Default: `Maximum ${aria-label}`. */
  readonly maxIconLabel?: string;
}

/** The CSS fallback's thumb (`.sklo-slider__thumb`), px. */
const THUMB_WIDTH = 37;

const thumbAt = (share: number) => `calc(${THUMB_WIDTH / 2}px + ${share} * (100% - ${THUMB_WIDTH}px))`;

/** More marks than this are a line. */
const MOST_TICKS = 50;

/** Where the marks are, 0..1 along the track. */
function ticksOf(ticks: GlassSliderProps["ticks"], min: number, max: number, step = 0): number[] {
  if (!ticks || max <= min) return [];
  const steps = (max - min) / step;
  const every = step > 0 && steps <= MOST_TICKS ? Math.floor(steps + 1e-6) + 1 : 0;
  const values = ticks === true ? Array.from({ length: every }, (_, i) => min + i * step) : ticks;
  return [...new Set(values.filter((value) => value >= min && value <= max).map((value) => (value - min) / (max - min)))];
}

/**
 * Glass slider (`role="slider"`). Its thumb lifts off the track as a droplet of glass when it is
 * pressed, and pulls the track along past either end.
 */
export function GlassSlider(props: GlassSliderProps) {
  const [material, rest] = useMaterialProps(props);
  const {
    value,
    onValueChange,
    min = 0,
    max = 1,
    step,
    ticks,
    "aria-label": ariaLabel = "Slider",
    disabled = false,
    className,
    style,
    minIcon,
    maxIcon,
    onMinIconClick,
    onMaxIconClick,
    minIconLabel,
    maxIconLabel,
  } = rest;
  const wrapRef = useRef<HTMLDivElement>(null);
  const { config, options, drawn } = useGlass(material);
  const instanceId = useId();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onChangeRef = useRef(onValueChange);
  onChangeRef.current = onValueChange;

  const safeMin = Number.isFinite(min) ? min : 0;
  const safeMax = Number.isFinite(max) && max >= safeMin ? max : safeMin;
  const safeValue = Number.isFinite(value)
    ? Math.min(safeMax, Math.max(safeMin, value))
    : safeMin;
  const span = Math.max(1e-6, safeMax - safeMin);
  const normalized = safeMax > safeMin ? clamp01((safeValue - safeMin) / span) : 0;

  const marks = ticksOf(ticks, safeMin, safeMax, step);
  const hasTicks = marks.length > 0;
  const ticksRef = useRef<HTMLDivElement>(null);

  const emitNormalized = useCallback(
    (norm: number) => {
      let next = safeMin + clamp01(norm) * (safeMax - safeMin);
      if (step && Number.isFinite(step) && step > 0) {
        next = Math.round((next - safeMin) / step) * step + safeMin;
      }
      onChangeRef.current(Math.min(safeMax, Math.max(safeMin, Number(next.toFixed(6)))));
    },
    [safeMax, safeMin, step],
  );

  const layerOptions = useMemo(
    () => ({
      ...options,
      glass: { ...options.glass, dispersion: config.loupeDispersion * THUMB_FRINGE },
      value: safeValue,
      min: safeMin,
      max: safeMax,
      step,
      disabled,
      ticks: hasTicks ? () => ticksRef.current : undefined,
      onValueChange: (next: number) => onChangeRef.current(next),
    }),
    [options, config, safeValue, safeMin, safeMax, step, disabled, hasTicks],
  );

  useLayer(SliderLayer, wrapRef, canvasRef, drawn, layerOptions);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const baseStep = step ? step / span : 0.05;
    const delta = e.shiftKey ? baseStep * 2 : baseStep;
    let next: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") next = clamp01(normalized + delta);
    else if (e.key === "ArrowLeft" || e.key === "ArrowDown") next = clamp01(normalized - delta);
    else if (e.key === "PageUp") next = clamp01(normalized + 0.15);
    else if (e.key === "PageDown") next = clamp01(normalized - 0.15);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = 1;
    if (next === null) return;
    e.preventDefault();
    emitNormalized(next);
  };

  // The engine follows the pointer itself; frost needs this.
  const onFrostPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    if (drawn || disabled) return;
    if (e.type === "pointerdown") {
      if (e.button !== 0) return;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic events
      }
    } else if (e.buttons === 0) {
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    emitNormalized((e.clientX - rect.left - THUMB_WIDTH / 2) / Math.max(rect.width - THUMB_WIDTH, 1));
  };

  const pct = Math.round(normalized * 100);
  // Where the engine puts the thumb: 37 px wide and inside the track at both ends.
  const thumbX = thumbAt(normalized);
  const showMin = hasIcon(minIcon);
  const showMax = hasIcon(maxIcon);
  const withIcons = showMin || showMax;

  const slider = (
    <div
      ref={wrapRef}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={ariaLabel}
      aria-disabled={disabled || undefined}
      aria-valuemin={safeMin}
      aria-valuemax={safeMax}
      aria-valuenow={Number(safeValue.toFixed(3))}
      aria-valuetext={`${pct}%`}
      className={className && !withIcons ? `sklo-slider ${className}` : "sklo-slider"}
      style={withIcons ? undefined : style}
      onKeyDown={onKeyDown}
      onPointerDown={onFrostPointer}
      onPointerMove={onFrostPointer}
    >
      <canvas ref={canvasRef} className="sklo-gl-canvas" aria-hidden="true" />
      <div className="sklo-slider__track" aria-hidden="true">
        <div className="sklo-slider__fill" style={{ width: thumbX }} />
      </div>
      {hasTicks && (
        <div ref={ticksRef} className="sklo-slider__ticks" aria-hidden="true">
          {marks.map((at) => (
            <span key={at} className="sklo-slider__tick" style={{ left: thumbAt(at) }} />
          ))}
        </div>
      )}
      <div
        className="sklo-slider__thumb"
        style={{ left: thumbX }}
        aria-hidden="true"
      />
    </div>
  );

  if (!withIcons) return slider;

  const iconBox = (
    end: "min" | "max",
    icon: GlassIconInput,
    onClick: (() => void) | undefined,
    label: string | undefined,
  ) => {
    const content = iconSlotContent(icon, `${instanceId}-${end}`);
    const cls = `sklo-slider__icon sklo-slider__icon--${end}`;
    if (!onClick) return <span className={cls} aria-hidden="true" {...content} />;
    return (
      <button
        type="button"
        className={cls}
        aria-label={label ?? `${end === "min" ? "Minimum" : "Maximum"} ${ariaLabel}`}
        disabled={disabled}
        onClick={() => {
          onValueChange(end === "min" ? safeMin : safeMax);
          onClick();
        }}
      >
        <span className="sklo-slider__icon-glyph" aria-hidden="true" {...content} />
      </button>
    );
  };

  return (
    <div className={className ? `sklo-slider-control ${className}` : "sklo-slider-control"} style={style}>
      {showMin && iconBox("min", minIcon, onMinIconClick, minIconLabel)}
      {slider}
      {showMax && iconBox("max", maxIcon, onMaxIconClick, maxIconLabel)}
    </div>
  );
}
