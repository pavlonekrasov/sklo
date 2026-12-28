
export type SRGB = readonly [number, number, number];
export type RgbColor = { readonly r: number; readonly g: number; readonly b: number };

/** Encoded sRGB byte-scale channel [0..255] -> linear light without range clipping. */
export function srgb255ToLinear(channel: number): number {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
}

/** Clamped sRGB byte-scale channel [0..255] -> linear light [0..1]. */
export function clampedSrgb255ToLinear(channel: number): number {
  return srgb255ToLinear(Math.min(255, Math.max(0, channel)));
}

/** WCAG 2.1 relative luminance from encoded sRGB bytes [0..255]. */
export function relativeLuminance([r, g, b]: SRGB): number {
  return (
    0.2126 * clampedSrgb255ToLinear(r) +
    0.7152 * clampedSrgb255ToLinear(g) +
    0.0722 * clampedSrgb255ToLinear(b)
  );
}

/** WCAG 2.1 contrast ratio for two relative-luminance values. */
export function contrastRatio(a: number, b: number): number {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
