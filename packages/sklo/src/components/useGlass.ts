"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type Ref,
  type RefObject,
} from "react";
import { resolveLook, springFeel } from "../core/look.ts";
import { resolveGlassConfig, type GlassMaterialProps, type ResolvedGlassConfig } from "../core/presets.ts";
import {
  currentCapabilities,
  NO_CAPABILITIES,
  resolveEngineTier,
  watchCapabilities,
} from "../engine/capabilities.ts";
import type { GlassTint, LayerOptions } from "../engine/layers/shared.ts";
import { usePageInk } from "./pageInk.ts";

/** What the glass in a toolbar is made of, where it doesn't say so itself. */
export const MaterialAround = createContext<GlassMaterialProps | null>(null);

/** Splits the props about the glass from the rest. They keep their identity until one of them changes. */
export function useMaterialProps<P extends GlassMaterialProps>(
  props: P,
): [material: GlassMaterialProps, rest: Omit<P, keyof GlassMaterialProps>] {
  const {
    variant,
    shapeProfile,
    refraction,
    dispersion,
    frost,
    interactive,
    adaptiveContrast,
    engine,
    motion,
    optics,
    ...rest
  } = props;
  const own = useMemo<GlassMaterialProps>(
    () => ({
      variant,
      shapeProfile,
      refraction,
      dispersion,
      frost,
      interactive,
      adaptiveContrast,
      engine,
      motion,
      optics,
    }),
    [variant, shapeProfile, refraction, dispersion, frost, interactive, adaptiveContrast, engine, motion, optics],
  );
  const around = useContext(MaterialAround);
  const material = useMemo(
    () => (around ? { ...around, ...Object.fromEntries(Object.entries(own).filter(([, value]) => value !== undefined)) } : own),
    [own, around],
  );
  return [material, rest];
}

/** How far the lens on a slider or a switch splits colours, next to one on a tab bar. */
export const THUMB_FRINGE = 0.4;

/** Enough alpha to carry a colour through the shader, too little to see. */
const COLOR_ONLY = 0.0002;

function tintOf(config: ResolvedGlassConfig): GlassTint {
  const { tintColor, tintAlpha } = config;
  if (tintAlpha <= 0.001 && resolveLook(config).rimTint === 0) return null;
  return [tintColor.r / 255, tintColor.g / 255, tintColor.b / 255, Math.max(tintAlpha, COLOR_ONLY)];
}

export interface Glass {
  readonly config: ResolvedGlassConfig;
  /** What every engine layer takes. */
  readonly options: LayerOptions;
  /** Whether the engine draws it. Otherwise it is CSS frost, except on the server, which can't tell. */
  readonly drawn: boolean;
}

/** What the props from `useMaterialProps` come to on this device. */
export function useGlass(material: GlassMaterialProps): Glass {
  const capabilities = useSyncExternalStore(watchCapabilities, currentCapabilities, () => NO_CAPABILITIES);
  const config = useMemo(() => resolveGlassConfig(material), [material]);
  const options = useMemo<LayerOptions>(
    () => ({
      glass: {
        variant: config.variant,
        blur: config.blur,
        refraction: config.strength,
        dispersion: config.dispersion,
        tint: tintOf(config),
      },
      look: resolveLook(config),
      feel: springFeel(config.motion),
      foreground: config.adaptiveContrast ? undefined : config.foreground,
    }),
    [config],
  );
  return { config, options, drawn: resolveEngineTier(config.engine, capabilities) === "webgl2" };
}

/** Has a panel compile what it is drawn with while it is still closed. */
export function usePrepared(prepare: (styled: boolean) => (() => void) | undefined, { drawn, options }: Glass): void {
  const start = useRef(prepare);
  const styled = options.look?.styled === true;
  useEffect(() => (drawn ? start.current(styled) : undefined), [drawn, styled]);
}

interface MountedLayer<Options> {
  attach(): boolean;
  destroy(): void;
  setOptions(next: Options): void;
}

/**
 * Keeps an engine layer drawing `elementRef` into `canvasRef` for as long as it is `drawn`. If nothing
 * will draw it, the stylesheet hears that it has to be frost, and it gets the ink of the page. The text on it can
 * only be selected if it is `read`.
 */
export function useLayer<Options extends Pick<LayerOptions, "foreground">, Layer extends MountedLayer<Options>>(
  LayerClass: new (element: HTMLElement, canvas: HTMLCanvasElement, options: Options) => Layer,
  elementRef: RefObject<HTMLElement | null>,
  canvasRef: RefObject<HTMLCanvasElement | null>,
  drawn: boolean,
  options: Options,
  read = false,
): RefObject<Layer | null> {
  const layerRef = useRef<Layer | null>(null);

  useEffect(() => {
    const element = elementRef.current;
    const canvas = canvasRef.current;
    if (!element || !canvas) return;
    const layer = drawn ? new LayerClass(element, canvas, options) : null;
    if (!layer?.attach()) {
      element.dataset.glassMode = "frost";
      return () => void delete element.dataset.glassMode;
    }
    layerRef.current = layer;
    return () => {
      layer.destroy();
      layerRef.current = null;
    };
    // `options` is left out on purpose: changes go to the live layer below, keeping its springs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawn]);
  usePageInk(elementRef, drawn, options.foreground);

  useEffect(() => {
    layerRef.current?.setOptions(options);
  }, [options]);

  // WebKit starts selecting the text of the page from a dragged control, `user-select: none` or not.
  useEffect(() => {
    const element = elementRef.current;
    if (!element || read) return;
    const stop = (event: Event) => event.preventDefault();
    element.addEventListener("selectstart", stop);
    return () => element.removeEventListener("selectstart", stop);
  }, [elementRef, read]);

  return layerRef;
}

/** A ref of our own that also fills the caller's. */
export function useSharedRef<T>(theirs: Ref<T> | undefined): [RefObject<T | null>, (node: T | null) => void] {
  const ours = useRef<T | null>(null);
  const fill = useCallback(
    (node: T | null) => {
      ours.current = node;
      if (typeof theirs === "function") theirs(node);
      else if (theirs) (theirs as { current: T | null }).current = node;
    },
    [theirs],
  );
  return [ours, fill];
}
