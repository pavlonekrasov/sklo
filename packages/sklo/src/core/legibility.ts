import { contrastRatio, relativeLuminance, type SRGB } from "./color.ts";
import { clamp01 } from "./math.ts";

export type LegibilityPolarity = "light" | "dark";

export interface PolarityStabilityState {
  readonly committed: LegibilityPolarity | null;
  readonly candidate: LegibilityPolarity | null;
  readonly candidateSince: number | null;
}

export interface PolarityObservation {
  readonly state: PolarityStabilityState;
  readonly committed: LegibilityPolarity | null;
}

export interface AdaptiveLegibilityOptions {
  /** Opacity of the tint already painted (0..1). */
  readonly baseTintAlpha?: number;
  /** Previously committed polarity, for hysteresis. */
  readonly previousPolarity?: LegibilityPolarity;
  /** The polarity to use whatever the backdrop is. */
  readonly forcedPolarity?: LegibilityPolarity;
  /** The lowest contrast ratio to hold (default 5): more where text is faint, or lies on a fill. */
  readonly contrast?: number;
  /**
   * The glass over the page. With it, light text is held to what the shader draws there, and `scrimAlpha` is all of the
   * scrim that takes. Without it the page counts as darkened by the tint, though dark glass gives off light of its own.
   */
  readonly glass?: "regular" | "clear";
  /** How much darker the page is than it was (0..1), if that comes from black that lies over the glass as well. */
  readonly dim?: number;
}

export interface AdaptiveLegibilityResult {
  readonly polarity: LegibilityPolarity;
  readonly scrimRgb: SRGB;
  /** Extra scrim alpha drawn over baseTintAlpha (0..0.85). */
  readonly scrimAlpha: number;
  /** Lowest contrast ratio across the samples after the scrim. */
  readonly worstContrast: number;
}

const LIGHT_FG: SRGB = [255, 255, 255];
const DARK_FG: SRGB = [10, 12, 18];
const DARK_SCRIM_RGB: SRGB = [12, 16, 26];
const LIGHT_SCRIM_RGB: SRGB = [250, 251, 254];
/** The lowest contrast ratio that is held across the samples. */
const TARGET_CONTRAST = 5;
const MAX_PLATEAU_ALPHA = 0.78;

/** Hysteresis thresholds on mean luminance, so polarity doesn't flicker over small bright or dark patches. */
const FLIP_TO_DARK_INK_LUM = 0.56;
const FLIP_TO_LIGHT_INK_LUM = 0.24;
export const DEFAULT_POLARITY_DWELL_MS = 220;
const INITIAL_POLARITY_LUM = 0.38;

function blendOver(fg: SRGB, bg: SRGB, alpha: number): SRGB {
  const a = clamp01(alpha);
  const inv = 1 - a;
  return [fg[0] * a + bg[0] * inv, fg[1] * a + bg[1] * inv, fg[2] * a + bg[2] * inv];
}

/** What dark glass makes of a colour of the page: `regularGlass` and `clearGlass` of the shaders, and black over both. */
function throughDarkGlass(page: SRGB, glass: "regular" | "clear", dim: number): SRGB {
  const lit = 1 - dim;
  const y = (0.2126 * page[0] + 0.7152 * page[1] + 0.0722 * page[2]) / (255 * lit);
  const [base, vivid] = glass === "clear" ? [0.1255 + 0.953 * y, 0.953 * 1.115] : [0.1255 + y * (0.961 - 0.361 * y), 1.07];
  const channel = (c: number) => 255 * lit * clamp01(base + vivid * (c / (255 * lit) - y));
  return [channel(page[0]), channel(page[1]), channel(page[2])];
}

/** The lowest contrast ratio of text over `samples` with the tint of `scrimRgb` and a scrim over it. */
function worstContrast(
  textLum: number,
  scrimRgb: SRGB,
  scrimAlpha: number,
  baseTintAlpha: number,
  samples: readonly SRGB[],
): number {
  const ratios = samples.map((bg) => {
    const tinted = blendOver(scrimRgb, bg, baseTintAlpha);
    return contrastRatio(textLum, relativeLuminance(blendOver(scrimRgb, tinted, scrimAlpha)));
  });
  return Math.min(...ratios);
}

/** The smallest scrim with which text of `polarity` reaches the `target` contrast. */
function solveScrim(polarity: LegibilityPolarity, samples: readonly SRGB[], baseTintAlpha: number, target: number) {
  const scrimRgb = polarity === "light" ? DARK_SCRIM_RGB : LIGHT_SCRIM_RGB;
  const textLum = relativeLuminance(polarity === "light" ? LIGHT_FG : DARK_FG);
  const worst = (alpha: number) => worstContrast(textLum, scrimRgb, alpha, baseTintAlpha, samples);
  if (worst(0) >= target) return { scrimRgb, scrimAlpha: 0, worstContrast: worst(0) };

  let lo = 0;
  let hi = clamp01((MAX_PLATEAU_ALPHA - baseTintAlpha) / Math.max(0.05, 1 - baseTintAlpha));
  for (let i = 0; i < 24; i++) {
    const mid = 0.5 * (lo + hi);
    if (worst(mid) >= target) hi = mid;
    else lo = mid;
  }
  const scrimAlpha = +hi.toFixed(3);
  return { scrimRgb, scrimAlpha, worstContrast: worst(scrimAlpha) };
}

/** Commits a new polarity once it has held for `dwellMs`, or at once for 0. */
export function stabilizePolarity(
  state: Readonly<PolarityStabilityState>,
  observed: LegibilityPolarity,
  atMs: number,
  dwellMs = DEFAULT_POLARITY_DWELL_MS,
): PolarityObservation {
  if (state.committed === null) {
    return {
      state: { committed: observed, candidate: null, candidateSince: null },
      committed: observed,
    };
  }

  if (observed === state.committed) {
    return {
      state: { committed: state.committed, candidate: null, candidateSince: null },
      committed: null,
    };
  }

  if (dwellMs > 0 && (state.candidate !== observed || state.candidateSince === null)) {
    return {
      state: { committed: state.committed, candidate: observed, candidateSince: atMs },
      committed: null,
    };
  }

  if (state.candidateSince !== null && atMs - state.candidateSince < dwellMs) {
    return { state: { ...state }, committed: null };
  }

  return {
    state: { committed: observed, candidate: null, candidateSince: null },
    committed: observed,
  };
}

/**
 * Picks text polarity from mean backdrop luminance (with hysteresis), then the smallest uniform scrim
 * that keeps the text readable.
 */
export function solveAdaptiveLegibility(
  samples: readonly SRGB[],
  options: AdaptiveLegibilityOptions = {},
): AdaptiveLegibilityResult {
  const seen: readonly SRGB[] = samples.length > 0 ? samples : [[14, 18, 28]];
  const luminance = seen.reduce((sum, rgb) => sum + relativeLuminance(rgb), 0) / seen.length;
  const { forcedPolarity, previousPolarity } = options;
  const darkFrom =
    previousPolarity === "light"
      ? FLIP_TO_DARK_INK_LUM
      : previousPolarity === "dark"
        ? FLIP_TO_LIGHT_INK_LUM
        : INITIAL_POLARITY_LUM;
  const polarity = forcedPolarity ?? (luminance >= darkFrom ? "dark" : "light");
  const { baseTintAlpha = 0.18, contrast = TARGET_CONTRAST, glass, dim = 0 } = options;
  const { scrimRgb, scrimAlpha, worstContrast } =
    glass && polarity === "light"
      ? solveScrim(polarity, seen.map((page) => throughDarkGlass(page, glass, Math.min(dim, 0.95))), 0, contrast)
      : solveScrim(polarity, seen, clamp01(baseTintAlpha), contrast);
  return {
    polarity,
    scrimRgb,
    // In steps, so that it doesn't shimmer.
    scrimAlpha: scrimAlpha < 0.01 ? 0 : Math.ceil(scrimAlpha * 50) / 50,
    worstContrast: +worstContrast.toFixed(2),
  };
}
