/** Scalar helpers shared by the core maths and the engine layers. */

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const clamp01 = (v: number): number => clamp(v, 0, 1);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** 0 at `from`, 1 at `to`, linear between. */
export const ramp = (v: number, from: number, to: number): number =>
  to === from ? (v >= to ? 1 : 0) : clamp01((v - from) / (to - from));
