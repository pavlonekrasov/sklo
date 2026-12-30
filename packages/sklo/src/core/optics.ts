/**
 * Refraction through a glass bezel: height profiles, Snell displacement and the Jacobian clamp that
 * keeps the image from folding over itself.
 */

import { clamp01 } from "./math.ts";

export type GlassShapeProfile = "circle" | "c2squircle" | "squircle";

export interface Srgba {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
}

export interface GlassOptics {
  /** Bezel width b (CSS px): outer curved band where refraction and Fresnel live. */
  readonly bezel: number;
  /** Plateau thickness T (CSS px): vertical glass height across the flat interior. */
  readonly thickness: number;
  /** Refractive index n (Schott N-BK7 crown glass d-line default = 1.5168). */
  readonly ior: number;
  /** Height profile f(x) enforcing h(0) = 0, h(b) = T, h'(b) = 0. */
  readonly profile: GlassShapeProfile;
  /** Minimum sampling Jacobian min(1 + M_max * d'(s)) enforced by fold clamp. */
  readonly minJacobian: number;
  /** Largest downstream scale multiplier (strength * pressGain * blueBandFactor). */
  readonly maxMultiplier?: number;
}

/** Refractive index of Schott N-BK7 crown glass (at 587.6 nm). */
export const BK7 = 1.5168;

const C2_SMOOTHSTEP_MIX = 0.55;
const SLOPE_DX = 1e-4;
const CLAMP_SAMPLES = 1200;
export const HARD_MIN_JACOBIAN = 0.2;
const HARD_MAX_JACOBIAN = 0.55;

/** Normalized bezel height f(x) for x in [0, 1], enforcing f(0) = 0, f(1) = 1, f'(1) = 0. */
export function profileHeight(profile: GlassShapeProfile, x: number): number {
  const t = clamp01(x);
  if (profile === "circle") return Math.sqrt(1 - (1 - t) ** 2);
  if (profile === "squircle") return Math.pow(1 - Math.pow(1 - t, 4), 0.25);
  const smooth = t * t * (3 - 2 * t);
  const u = (1 - C2_SMOOTHSTEP_MIX) * t + C2_SMOOTHSTEP_MIX * smooth;
  return Math.pow(1 - Math.pow(1 - u, 4), 0.25);
}

/** Physical surface height h(s) in CSS px. */
export function surfaceHeight(optics: GlassOptics, s: number): number {
  return optics.thickness * profileHeight(optics.profile, s / optics.bezel);
}

/** Physical surface slope h'(s) via central difference. */
export function surfaceSlope(optics: GlassOptics, s: number): number {
  const x = clamp01(s / optics.bezel);
  const a = Math.min(1, x + SLOPE_DX);
  const b = Math.max(0, x - SLOPE_DX);
  const dfdx = (profileHeight(optics.profile, a) - profileHeight(optics.profile, b)) / (a - b);
  return (optics.thickness / optics.bezel) * dfdx;
}

/**
 * Single-interface Snell displacement d(s) = h(s) * tan(theta1 - theta2).
 * Enforces strict boundary continuity h(0) = 0 -> d(0) = 0 and d(b) = 0.
 */
export function rawDisplacementAt(optics: GlassOptics, s: number): number {
  if (s <= 0 || s >= optics.bezel) return 0;
  const theta1 = Math.atan(surfaceSlope(optics, s));
  const theta2 = Math.asin(Math.sin(theta1) / optics.ior);
  return surfaceHeight(optics, s) * Math.tan(theta1 - theta2);
}

export interface ClampTableResult {
  readonly raw: Float64Array;
  readonly clamped: Float64Array;
  readonly folded: boolean;
  readonly rawMinJacobian: number;
  readonly clampedMinJacobian: number;
  readonly dMax: number;
}

/** Builds fold-clamped 1D Snell displacement LUT guaranteeing min(1 + M * d'(s)) >= minJacobian. */
export function buildClampTable(optics: GlassOptics): ClampTableResult {
  const step = optics.bezel / CLAMP_SAMPLES;
  const raw = new Float64Array(CLAMP_SAMPLES + 1);
  for (let i = 0; i <= CLAMP_SAMPLES; i++) {
    raw[i] = rawDisplacementAt(optics, i * step);
  }

  const mult = Math.max(1, optics.maxMultiplier ?? 1);
  let rawMinJacobian = Infinity;
  for (let i = 1; i <= CLAMP_SAMPLES; i++) {
    rawMinJacobian = Math.min(rawMinJacobian, 1 + (mult * (raw[i] - raw[i - 1])) / step);
  }

  const floor = Math.max(HARD_MIN_JACOBIAN, Math.min(HARD_MAX_JACOBIAN, optics.minJacobian));
  const folded = rawMinJacobian < floor;
  const clamped = new Float64Array(CLAMP_SAMPLES + 1);

  if (folded) {
    const rise = ((1 - floor) / mult) * step;
    clamped[CLAMP_SAMPLES] = raw[CLAMP_SAMPLES];
    for (let i = CLAMP_SAMPLES - 1; i >= 0; i--) {
      clamped[i] = Math.min(raw[i], clamped[i + 1] + rise);
    }
  } else {
    clamped.set(raw);
  }

  let dMax = 0;
  let clampedMinJacobian = Infinity;
  for (let i = 0; i <= CLAMP_SAMPLES; i++) {
    if (clamped[i] > dMax) dMax = clamped[i];
    if (i > 0) {
      clampedMinJacobian = Math.min(
        clampedMinJacobian,
        1 + (mult * (clamped[i] - clamped[i - 1])) / step,
      );
    }
  }

  return { raw, clamped, folded, rawMinJacobian, clampedMinJacobian, dMax };
}
