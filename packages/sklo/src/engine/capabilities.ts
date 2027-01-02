/**
 * Runtime capability detection for the single-context WebGL2 + CSS Frost architecture.
 *
 * Two tiers only:
 *   - `"webgl2"`: single shared main-thread WebGL2 context (Chrome, Edge, Safari, iOS 16+, Firefox).
 *   - `"frost"`: accessible ~60-line CSS Frost fallback (SSR pre-hydration, `prefers-reduced-transparency`,
 *     `prefers-contrast: more`, `forced-colors`, WebGL2 unavailable, or explicit `engine="frost"`).
 */

import type { GlassEnginePreference } from "../core/presets.ts";

export type ResolvedGlassTier = "webgl2" | "frost";

export interface GlassCapabilities {
  readonly webgl2: boolean;
  readonly reducedMotion: boolean;
  readonly reducedTransparency: boolean;
  readonly moreContrast: boolean;
  readonly forcedColors: boolean;
}

/** What the server render and the first client render assume. */
export const NO_CAPABILITIES: GlassCapabilities = {
  webgl2: false,
  reducedMotion: false,
  reducedTransparency: false,
  moreContrast: false,
  forcedColors: false,
};

const prefers = (query: string): boolean =>
  typeof window !== "undefined" && window.matchMedia?.(query).matches === true;

export const isReducedMotion = (): boolean => prefers("(prefers-reduced-motion: reduce)");
export const isSystemDark = (): boolean => prefers("(prefers-color-scheme: dark)");

let cachedWebgl2: boolean | null = null;

function hasWebgl2(): boolean {
  if (cachedWebgl2 !== null) return cachedWebgl2;
  if (typeof document === "undefined" || typeof WebGL2RenderingContext === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const gl = canvas.getContext("webgl2", { alpha: true, antialias: false, depth: false, stencil: false });
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    cachedWebgl2 = gl !== null;
  } catch {
    cachedWebgl2 = false;
  }
  return cachedWebgl2;
}

let current: GlassCapabilities | null = null;

/** What `readGlassCapabilities` says, as the same object until any of it changes. */
export function currentCapabilities(): GlassCapabilities {
  const next = readGlassCapabilities();
  const names = Object.keys(next) as (keyof GlassCapabilities)[];
  if (!current || names.some((name) => next[name] !== current?.[name])) current = next;
  return current;
}

export function readGlassCapabilities(): GlassCapabilities {
  return {
    webgl2: hasWebgl2(),
    reducedMotion: isReducedMotion(),
    reducedTransparency: prefers("(prefers-reduced-transparency: reduce)"),
    moreContrast: prefers("(prefers-contrast: more)"),
    forcedColors: prefers("(forced-colors: active)"),
  };
}

/** Calls `changed` when an OS setting that `readGlassCapabilities` reads changes; returns how to stop. */
export function watchCapabilities(changed: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  const queries = [
    "(prefers-reduced-motion: reduce)",
    "(prefers-reduced-transparency: reduce)",
    "(prefers-contrast: more)",
    "(forced-colors: active)",
  ].map((query) => window.matchMedia(query));
  for (const query of queries) query.addEventListener("change", changed);
  return () => {
    for (const query of queries) query.removeEventListener("change", changed);
  };
}

/** Resolves the active rendering tier from preference, WebGL2 support, and OS accessibility settings. */
export function resolveEngineTier(
  preference: GlassEnginePreference,
  capabilities: GlassCapabilities,
): ResolvedGlassTier {
  if (capabilities.reducedTransparency || capabilities.moreContrast || capabilities.forcedColors) {
    return "frost";
  }
  if (preference === "frost") return "frost";
  return capabilities.webgl2 ? "webgl2" : "frost";
}
