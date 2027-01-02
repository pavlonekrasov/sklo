import { resolveLook, springFeel } from "../core/look.ts";
import { resolveGlassConfig, type GlassMaterialProps, type ResolvedGlassConfig } from "../core/presets.ts";
import {
  currentCapabilities,
  resolveEngineTier,
  watchCapabilities,
  type ResolvedGlassTier,
} from "./capabilities.ts";
import { ButtonLayer, type ButtonLayerOptions } from "./layers/buttonLayer.ts";
import type { GlassTint, LayerOptions } from "./layers/shared.ts";
import { followPage } from "./pageInk.ts";

/** Enough alpha to carry a colour through the shader, too little to see. */
const COLOR_ONLY = 0.0002;

function tintOf(config: ResolvedGlassConfig): GlassTint {
  const { tintColor, tintAlpha } = config;
  if (tintAlpha <= 0.001 && resolveLook(config).rimTint === 0) return null;
  return [tintColor.r / 255, tintColor.g / 255, tintColor.b / 255, Math.max(tintAlpha, COLOR_ONLY)];
}

/** Maps a resolved glass config to the uniform/motion/ink options every engine layer consumes. */
export function resolveLayerOptions(config: ResolvedGlassConfig): LayerOptions {
  return {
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
  };
}

export interface GlassOptions extends GlassMaterialProps {
  /** Set true when interactive controls sit on top of this glass surface (panel mode). */
  readonly holds?: boolean;
  /** Allow text selection inside the element (default false; prevents WebKit drag-selection). */
  readonly selectable?: boolean;
}

export interface GlassAttachment {
  /** Update material, optics, motion, or engine options without tearing down live springs. */
  update(next?: GlassOptions): void;
  /** Detach the layer, remove all listeners and the created canvas, and restore element state. */
  destroy(): void;
  /** Currently active rendering tier ("webgl2" or "frost"). */
  readonly tier: ResolvedGlassTier;
}

/**
 * Turns any DOM element into a Liquid Glass surface without React.
 *
 * Uses the shared WebGL2 engine when available and automatically falls back to CSS frost (with
 * adaptive light/dark foreground ink) when WebGL2 is unavailable, `engine: "frost"` is requested,
 * or OS accessibility settings (`prefers-reduced-transparency`, `prefers-contrast: more`,
 * `forced-colors`) are enabled.
 */
export function glass(element: HTMLElement, options: GlassOptions = {}): GlassAttachment {
  if (typeof document === "undefined") {
    return {
      update() {},
      destroy() {},
      get tier(): ResolvedGlassTier {
        return "frost";
      },
    };
  }

  const hadSurfaceClass = element.classList.contains("sklo-glass-surface");
  const hadFg = "fg" in element.dataset;
  const initialFg = element.dataset.fg;
  if (!hadSurfaceClass) element.classList.add("sklo-glass-surface");

  const canvas = document.createElement("canvas");
  canvas.className = "sklo-gl-canvas";
  canvas.setAttribute("aria-hidden", "true");
  element.prepend(canvas);

  let destroyed = false;
  let current: GlassOptions = options;
  let activeTier: ResolvedGlassTier = "frost";
  let mountedHolds = false;
  let fixedFgApplied = false;
  let layer: ButtonLayer | null = null;
  let stopPageInk: (() => void) | null = null;
  let stopSelect: (() => void) | null = null;

  const buildButtonOptions = (opts: GlassOptions): {
    readonly config: ResolvedGlassConfig;
    readonly layerOptions: ButtonLayerOptions;
  } => {
    const config = resolveGlassConfig(opts);
    const base = resolveLayerOptions(config);
    return {
      config,
      layerOptions: {
        ...base,
        interactive: config.interactive,
        pressCompression: config.pressCompression,
        holds: opts.holds === true,
      },
    };
  };

  const syncSelectGuard = (selectable: boolean | undefined) => {
    if (selectable) {
      stopSelect?.();
      stopSelect = null;
      return;
    }
    if (stopSelect) return;
    const stop = (event: Event) => event.preventDefault();
    element.addEventListener("selectstart", stop);
    stopSelect = () => element.removeEventListener("selectstart", stop);
  };

  const syncForeground = (foreground: LayerOptions["foreground"], isFrost: boolean) => {
    stopPageInk?.();
    stopPageInk = null;
    if (foreground !== undefined) {
      element.dataset.fg = foreground;
      fixedFgApplied = true;
      return;
    }
    if (fixedFgApplied) {
      delete element.dataset.fg;
      fixedFgApplied = false;
    }
    if (isFrost) {
      stopPageInk = followPage(element);
    }
  };

  const unmountLayer = () => {
    if (layer) {
      layer.destroy();
      layer = null;
    }
    delete element.dataset.glassMode;
  };

  const apply = (opts: GlassOptions) => {
    if (destroyed) return;
    current = opts;
    syncSelectGuard(opts.selectable);

    const { config, layerOptions } = buildButtonOptions(opts);
    const wantedTier = resolveEngineTier(config.engine, currentCapabilities());
    const wantedHolds = opts.holds === true;

    if (wantedTier === "webgl2") {
      if (layer && mountedHolds === wantedHolds) {
        layer.setOptions(layerOptions);
        activeTier = "webgl2";
        syncForeground(layerOptions.foreground, false);
        return;
      }
      unmountLayer();
      const next = new ButtonLayer(element, canvas, layerOptions);
      if (next.attach()) {
        layer = next;
        mountedHolds = wantedHolds;
        activeTier = "webgl2";
        syncForeground(layerOptions.foreground, false);
        return;
      }
    }

    unmountLayer();
    activeTier = "frost";
    element.dataset.glassMode = "frost";
    syncForeground(layerOptions.foreground, true);
  };

  apply(current);
  const stopCapabilities = watchCapabilities(() => apply(current));

  return {
    update(next: GlassOptions = {}) {
      if (destroyed) return;
      apply(next);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      stopCapabilities();
      stopSelect?.();
      stopSelect = null;
      stopPageInk?.();
      stopPageInk = null;
      unmountLayer();
      if (hadFg && initialFg !== undefined) element.dataset.fg = initialFg;
      else delete element.dataset.fg;
      canvas.remove();
      if (!hadSurfaceClass) element.classList.remove("sklo-glass-surface");
    },
    get tier(): ResolvedGlassTier {
      return activeTier;
    },
  };
}
