"use client";

import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type MouseEvent,
  type Ref,
} from "react";
import type { GlassMaterialProps } from "../core/presets.ts";
import { SearchMotion, type SearchPose } from "../core/search.ts";
import { isReducedMotion } from "../engine/capabilities.ts";
import { SearchLayer } from "../engine/layers/searchLayer.ts";
import { Steps } from "../engine/steps.ts";
import { CrossMark, LINE } from "./marks.tsx";
import { usePageInk } from "./pageInk.ts";
import { UNDER_FILLS, UnderGlass } from "./underGlass.ts";
import { useGlass, useLayer, useMaterialProps, useSharedRef } from "./useGlass.ts";

export interface GlassSearchFieldProps
  extends GlassMaterialProps,
    Omit<
      InputHTMLAttributes<HTMLInputElement>,
      "type" | "size" | "value" | "defaultValue" | "onChange" | "className" | "style"
    > {
  /** The text in it. Omit and use `defaultValue` for one that keeps its own. */
  readonly value?: string;
  readonly defaultValue?: string;
  readonly onValueChange?: (value: string) => void;
  /** Return, or the search key of a phone's keyboard. */
  readonly onSearch?: (value: string) => void;
  /** The button beside the field, or Escape in an empty one. The text has gone by then. */
  readonly onCancel?: () => void;
  /** Whether it is in use, and so has grown. */
  readonly onActiveChange?: (active: boolean) => void;
  /** 44 px high, or 52 px for `"lg"`. `--sklo-search-height` says something else. */
  readonly size?: "md" | "lg";
  /** Where it is in the room it can grow into (default `"start"`). */
  readonly align?: "start" | "center" | "end";
  /** A round button until it is used, as beside a tab bar (default false). */
  readonly collapsible?: boolean;
  /** Names of the two buttons, for screen readers. */
  readonly clearLabel?: string;
  readonly cancelLabel?: string;
  /** Both are for the element around it, which is as wide as it can grow. */
  readonly className?: string;
  readonly style?: CSSProperties;
  /** The `<input>`. */
  readonly ref?: Ref<HTMLInputElement>;
}

/** A press on a button of the field leaves the text the focus, and a phone its keyboard. */
const keepFocus = (event: MouseEvent) => event.preventDefault();

/**
 * A field to search with. It grows into the room around it while it is used, and a button that cancels comes
 * away from its end.
 */
export function GlassSearchField(props: GlassSearchFieldProps) {
  const [material, rest] = useMaterialProps(props);
  const {
    value,
    defaultValue = "",
    onValueChange,
    onSearch,
    onCancel,
    onActiveChange,
    onFocus,
    onBlur,
    onKeyDown,
    size = "md",
    align = "start",
    collapsible = false,
    clearLabel = "Clear",
    cancelLabel = "Cancel",
    placeholder = "Search",
    className,
    style,
    ref,
    ...inputProps
  } = rest;
  const { config, options, drawn: canDraw } = useGlass(material);
  // On other glass it is only a fill.
  const isFlat = useContext(UnderGlass) !== null;
  const drawn = canDraw && !isFlat;
  const surface = isFlat ? "sklo-on-glass" : "sklo-glass-surface";
  const [ownText, setOwnText] = useState(defaultValue);
  const text = value ?? ownText;
  const [used, setUsed] = useState(false);
  // One that would be a round button shows the text it has been given.
  const active = used || (collapsible && text !== "");

  const [input, setInput] = useSharedRef(ref);
  const field = useRef<HTMLDivElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  const layerOptions = useMemo(
    () => ({ ...options, contrast: UNDER_FILLS, interactive: config.interactive, pressCompression: config.pressCompression }),
    [options, config],
  );
  const layer = useLayer(SearchLayer, field, canvas, drawn, layerOptions);

  const [motion] = useState(() => new SearchMotion());
  const show = useCallback((pose?: SearchPose) => {
    if (!field.current || !cancel.current) return;
    const height = field.current.offsetHeight;
    const { grow, room, neck, cross } = pose ?? motion.pose(height);
    const apart = room > 0.01;
    field.current.style.flexGrow = grow.toFixed(4);
    Object.assign(cancel.current.style, {
      marginInlineStart: `${(room - height).toFixed(2)}px`,
      opacity: cross.toFixed(3),
      // Tab can come to it before the first frame of its way out.
      visibility: apart || !cancel.current.inert ? "visible" : "hidden",
    });
    if (collapsible && input.current) input.current.style.opacity = grow.toFixed(3);
    layer.current?.setDrop(apart ? cancel.current : null, neck);
  }, [motion, layer, input, collapsible]);

  const steps = useRef<Steps | null>(null);
  useEffect(() => {
    steps.current = new Steps((seconds) => {
      motion.advance(seconds);
      show();
      if (motion.isSettled) layer.current?.headFor(null);
      return !motion.isSettled;
    });
    return () => steps.current?.stop();
  }, [motion, layer, show]);

  const was = useRef(active);
  useEffect(() => {
    if (options.feel) motion.feel = options.feel;
    // One that is in use from the start doesn't grow first.
    motion.turn(active, was.current === active || isReducedMotion());
    if (was.current !== active && field.current) {
      onActiveChange?.(active);
      // Its text is for the place it is on its way to.
      show(motion.end(field.current.offsetHeight));
      layer.current?.headFor(field.current.getBoundingClientRect());
    }
    was.current = active;
    show();
    steps.current?.start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  // The drop is made of what the field is made of. A layer that has just been made has yet to hear of it.
  useEffect(() => {
    const { dataset } = cancel.current as HTMLButtonElement;
    if (!drawn) dataset.glassMode = "frost";
    show();
    return () => void delete dataset.glassMode;
  }, [drawn, show]);
  usePageInk(cancel, drawn, options.foreground);

  useEffect(() => {
    if (layer.current) layer.current.isStill = active;
  }, [layer, drawn, active]);

  // React 18 has no `inert` prop.
  useLayoutEffect(() => {
    if (cancel.current) cancel.current.inert = !active;
  }, [active]);

  const write = (next: string) => {
    setOwnText(next);
    if (next !== text) onValueChange?.(next);
  };
  const clear = () => {
    write("");
    input.current?.focus();
  };
  const leave = () => {
    write("");
    setUsed(false);
    input.current?.blur();
    onCancel?.();
  };
  const escape = (event: KeyboardEvent<HTMLInputElement>) => {
    onKeyDown?.(event);
    if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing) return;
    // What the field is in stays open.
    event.preventDefault();
    if (text) clear();
    else leave();
  };

  return (
    <form
      role="search"
      className={`sklo-search sklo-search--${size} sklo-search--${align}${collapsible ? " sklo-search--collapsible" : ""}${className ? ` ${className}` : ""}`}
      style={style}
      onSubmit={(event) => {
        event.preventDefault();
        onSearch?.(text);
        // The keyboard of a phone covers what has been found.
        if (window.matchMedia("(pointer: coarse)").matches) input.current?.blur();
      }}
    >
      <div ref={field} data-fg={options.foreground} className={`${surface} sklo-search__field`}>
        <canvas ref={canvas} className="sklo-gl-canvas" aria-hidden="true" />
        <label className="sklo-search__line">
          <span className="sklo-search__icon" aria-hidden="true">
            <svg viewBox="0 0 20 20" width="20" height="20" {...LINE} strokeWidth={1.9}>
              <circle cx="8.75" cy="8.75" r="5.75" />
              <path d="M13.1 13.1 17 17" />
            </svg>
          </span>
          <input
            autoComplete="off"
            enterKeyHint="search"
            aria-label={inputProps["aria-labelledby"] ? undefined : placeholder}
            placeholder={placeholder}
            {...inputProps}
            ref={setInput}
            type="search"
            className="sklo-search__input"
            value={text}
            onChange={(event) => write(event.target.value)}
            onKeyDown={escape}
            onFocus={(event) => {
              setUsed(true);
              onFocus?.(event);
            }}
            onBlur={(event) => {
              if (!text && event.relatedTarget !== cancel.current) setUsed(false);
              onBlur?.(event);
            }}
          />
          <button
            type="button"
            className="sklo-search__clear"
            aria-label={clearLabel}
            hidden={!text}
            onMouseDown={keepFocus}
            onClick={clear}
          >
            <svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true">
              <circle cx="9" cy="9" r="9" fill="currentColor" opacity="0.22" />
              <path d="m6.2 6.2 5.6 5.6m0-5.6-5.6 5.6" {...LINE} strokeWidth={1.7} />
            </svg>
          </button>
        </label>
      </div>
      <button
        ref={cancel}
        type="button"
        className={`${surface} sklo-search__cancel`}
        data-fg={options.foreground}
        aria-label={cancelLabel}
        onMouseDown={keepFocus}
        onClick={leave}
      >
        <CrossMark />
      </button>
    </form>
  );
}
