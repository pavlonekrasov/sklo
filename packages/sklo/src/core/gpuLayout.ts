/** The shared GL canvas grows in 128 px steps, so frames where glass moves don't resize it. */

export const GPU_CANVAS_STEP = 128;

/** Rounds a required pixel dimension up to the nearest `GPU_CANVAS_STEP` (128 px) ceiling. */
export function quantizeCanvasDim(px: number, maxDim: number): number {
  return Math.min(maxDim, Math.max(GPU_CANVAS_STEP, Math.ceil(px / GPU_CANVAS_STEP) * GPU_CANVAS_STEP));
}
