/**
 * What each surface size gets from the glass: bezel depth, refraction pull capped so pixels never fold,
 * frost, and touch light, plus where the frost passes read.
 * The per-pixel material math is in `src/shaders`.
 */

import {
  BK7,
  buildClampTable,
  HARD_MIN_JACOBIAN,
  type ClampTableResult,
  type GlassOptics,
  type GlassShapeProfile,
} from "./optics.ts";
import type { LensLook } from "./look.ts";
import { GLASS_VARIANTS, type GlassVariant } from "./presets.ts";
import { clamp, clamp01, ramp } from "./math.ts";

export const MATERIAL_BLUR_TAPS = 16;

/** Up to here a blur is made of the page's mip levels. Twice as much is all frost, which has passes of its own. */
const SOFT_BLUR_MAX = 4;
/** Blur of the detail that shows through the frost in the middle of a sheet, sigma in CSS px. */
const SHEET_SOFTNESS = 3;

/** Converts a CSS blur radius (px) to Gaussian sigma matching Apple CoreImage blur scaling. */
export function radiusToSigma(radius: number): number {
  return radius > 0 ? 0.57735 * radius + 0.5 : 0;
}

/** Size-adaptive touch illumination gain: small controls gleam brighter than large panels. */
export function touchLightGain(widthCss: number, heightCss: number): number {
  const longest = Math.max(widthCss, heightCss);
  const shortest = Math.min(widthCss, heightCss);
  const control = 0.17 + (0.42 - 0.17) * (1 - ramp(longest, 80, 120));
  return control + (0.08 - control) * ramp(shortest, 80, 160);
}

export interface SurfaceOpticParams {
  /** 0 = clear, 1 = regular (or tinted regular). */
  readonly regular: number;
  /** Continuous size weight `clamp01((min(w, h) - 56) / 60)` (0 = compact pill, 1 = large card/sheet). */
  readonly large: number;
  /** Curved bezel depth in CSS px, scaled to surface size (`min(size * 0.34, 19)`). */
  readonly bezelCss: number;
  /** Peak lateral refraction pull in CSS px, fold-clamped against `minJacobian`. */
  readonly pullCss: number;
  /** Blur of the sharp view, sigma in CSS px. Frosted regular glass has it only in the middle of a sheet. */
  readonly softSigmaCss: number;
  /** How much of the view is the frosted one, 0..1. */
  readonly frostShare: number;
  /** Broad frost blur radius (CSS px). */
  readonly frostRadiusCss: number;
  /** Guaranteed minimum sampling Jacobian `min(1 + d'(s)) >= minJacobian`. */
  readonly minJacobian: number;
}

export interface ResolveSurfaceOpticsInput {
  readonly widthCss: number;
  readonly heightCss: number;
  readonly variant: GlassVariant;
  readonly refraction?: number;
  readonly blurCss?: number;
  readonly ior?: number;
  readonly profile?: GlassShapeProfile;
  readonly minJacobian?: number;
  /** Scales the lens this size gets (`GlassLook.lens`). */
  readonly lens?: LensLook;
}

type FoldLimits = Pick<ClampTableResult, "dMax" | "clampedMinJacobian">;

/** As many lenses as are remembered: more than a page has sizes of glass, few enough for one that grows. */
const MAX_LENSES = 64;
const lenses = new Map<string, FoldLimits>();

/** Solving a lens takes 1200 steps, and every piece of glass asks for its own on every frame. */
function foldLimits(optics: GlassOptics): FoldLimits {
  const { bezel, thickness, ior, profile, minJacobian, maxMultiplier } = optics;
  const key = [bezel, thickness, ior, profile, minJacobian, maxMultiplier].join();
  let limits = lenses.get(key);
  if (!limits) {
    const { dMax, clampedMinJacobian } = buildClampTable(optics);
    limits = { dMax, clampedMinJacobian };
    if (lenses.size >= MAX_LENSES) lenses.delete(lenses.keys().next().value!);
    lenses.set(key, limits);
  }
  return limits;
}

/**
 * Resolves size-adaptive Material v3 optics while enforcing our fold-free Jacobian floor
 * (`min(1 + d'(s)) >= minJacobian`) so refraction never folds or inverts pixels on any size.
 */
export function resolveSurfaceOptics(input: ResolveSurfaceOpticsInput): SurfaceOpticParams {
  const size = Math.max(1, Math.min(input.widthCss, input.heightCss));
  const isRegular = input.variant !== "clear";
  const large = clamp01((size - 56) / 60);
  const refraction = clamp(input.refraction ?? 1, 0, 1.3);
  const { bezel: bezelScale, pull: pullScale } = input.lens ?? { bezel: 1, pull: 1 };
  const bezelCss = Math.min(Math.min(size * 0.34, 19) * bezelScale, size * 0.5);
  const rawPullCss = Math.min(10 + size * 0.54, 66) * (isRegular ? 0.64 : 1) * refraction * pullScale;

  // Enforce fold-free sampling Jacobian along the bezel: for u(d) = 1 - (d + lip)/(b + lip),
  // displacement p(d) = pull * (1 - sqrt(1 - u^2)) has steepest derivative at the inner knee;
  // capping pull against `(1 - minJ) * bezel * 1.45` keeps `min(1 + d'(s)) >= minJacobian`
  // across the interior while preserving full Apple optical curvature at the curved outer lip.
  const minJacobian = clamp(input.minJacobian ?? 0.22, HARD_MIN_JACOBIAN, 0.55);
  const snellOptics: GlassOptics = {
    bezel: Math.max(2, bezelCss),
    thickness: Math.min(28, Math.max(10, size * 0.38)),
    ior: clamp(input.ior ?? BK7, 1.15, 1.85),
    profile: input.profile ?? "circle",
    minJacobian,
    maxMultiplier: Math.max(1, refraction),
  };
  const clampStats = foldLimits(snellOptics);
  // Allow lush Apple lip bending up to the fold-safe envelope anchored to physical Snell capacity.
  const foldSafeCeiling = Math.max(clampStats.dMax * 2.4 * pullScale, (1 - minJacobian) * bezelCss * 2.1);
  const pullCss = Math.min(rawPullCss, foldSafeCeiling);

  const frostRadiusCss = clamp(
    input.blurCss ?? GLASS_VARIANTS[input.variant].blur,
    0,
    40,
  );
  const frostShare = clamp01(frostRadiusCss / SOFT_BLUR_MAX - 1);
  const soft = radiusToSigma(Math.min(frostRadiusCss, SOFT_BLUR_MAX));
  const softSigmaCss = isRegular ? soft + (SHEET_SOFTNESS - soft) * frostShare : soft;

  return {
    regular: isRegular ? 1 : 0,
    large,
    bezelCss,
    pullCss,
    softSigmaCss,
    frostShare,
    frostRadiusCss,
    minJacobian: Math.min(clampStats.clampedMinJacobian, minJacobian),
  };
}

/**
 * Where a blur of `sigma` texels reads on either side of a pixel, as offset and weight in turn. The
 * GPU blends two neighbouring texels in one read, so each covers two of them: the pixel itself, half
 * from each side, with the texel next to it, then texels 2 and 3, and so on.
 */
export function gaussianTaps(sigma: number): Float32Array {
  const last = Math.min(Math.max(1, Math.ceil(3 * sigma)), 2 * MATERIAL_BLUR_TAPS - 1);
  const height = (texel: number) => (texel > last ? 0 : Math.exp(-0.5 * (texel / sigma) ** 2));
  const taps: number[] = [];
  let total = 0;
  for (let texel = 0; texel <= last; texel += 2) {
    const near = texel === 0 ? height(0) / 2 : height(texel);
    const far = height(texel + 1);
    taps.push(texel + far / (near + far), near + far);
    total += 2 * (near + far);
  }
  return Float32Array.from(taps, (value, i) => (i % 2 ? value / total : value));
}
