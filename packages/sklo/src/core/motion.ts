/** SwiftUI's `.snappy`, `.smooth` and `.bouncy`. */
export type GlassMotionPreset = "snappy" | "smooth" | "bouncy";

/** Parametric SwiftUI spring and gelatinous deformation tuning. */
export interface GlassMotionConfig {
  /** Spring character: "snappy" (default), "smooth" (no overshoot), or "bouncy" (playful liquid). */
  readonly preset?: GlassMotionPreset;
  /** SwiftUI's `duration`: how long the springs take, in seconds (0.2..0.7, default 0.5). */
  readonly response?: number;
  /** How far springs overshoot (0..0.45, default 0.15 for snappy). */
  readonly bounce?: number;
  /** Gelatinous stretch and press-pull multiplier (0..1.5, default 1.0; 0 disables stretch/pull). */
  readonly elasticity?: number;
}

export interface ResolvedGlassMotion {
  readonly preset: GlassMotionPreset;
  readonly response: number;
  readonly bounce: number;
  readonly elasticity: number;
}

export const GLASS_MOTION_PRESETS: Readonly<
  Record<
    GlassMotionPreset,
    { readonly response: number; readonly bounce: number; readonly elasticity: number }
  >
> = {
  snappy: { response: 0.5, bounce: 0.15, elasticity: 1.0 },
  smooth: { response: 0.5, bounce: 0.0, elasticity: 0.6 },
  bouncy: { response: 0.5, bounce: 0.3, elasticity: 1.35 },
};

const clampMotion = (v: number, lo: number, hi: number, fallback: number): number =>
  Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

/** A preset with what `motion` says instead of it, within what looks right. */
export function resolveGlassMotion(motion: GlassMotionConfig = {}): ResolvedGlassMotion {
  const preset = motion.preset && motion.preset in GLASS_MOTION_PRESETS ? motion.preset : "snappy";
  const usual = GLASS_MOTION_PRESETS[preset];
  return {
    preset,
    response: clampMotion(motion.response ?? usual.response, 0.2, 0.7, usual.response),
    bounce: clampMotion(motion.bounce ?? usual.bounce, 0, 0.45, usual.bounce),
    elasticity: clampMotion(motion.elasticity ?? usual.elasticity, 0, 1.5, usual.elasticity),
  };
}

export const DEFAULT_GLASS_MOTION: ResolvedGlassMotion = resolveGlassMotion();
