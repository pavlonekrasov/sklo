/**
 * Pictures of real page content (labels, icons, a menu's rows) as textures, for glass to bend. They are
 * painted at the screen's density when that content changes, and never while something only moves.
 */

import { paintElement } from "./domPainter.ts";
import { isEmpty, type LayerTexture } from "./primitives.ts";

/** An element, and where its centre goes in the picture, in CSS px. */
export interface ChromeRowSlot {
  readonly element: HTMLElement | null;
  readonly centerX: number;
  readonly centerY: number;
}

const pixels = (css: number, density: number): number => Math.max(1, Math.round(css * density));

/** `canvas` as an empty sheet: setting its size also clears it and resets its context. */
function blankSheet(canvas: HTMLCanvasElement, width: number, height: number): CanvasRenderingContext2D | null {
  canvas.width = width;
  canvas.height = height;
  return canvas.getContext("2d");
}

/**
 * Paints `element` with its corner at the origin. What the glass draws itself is hidden on the page
 * with `opacity: 0`, which is lifted for this moment, unless it is showing already.
 */
function paint(
  ctx: CanvasRenderingContext2D,
  element: HTMLElement,
  { left, top }: DOMRect,
  onAsyncLoad: () => void,
): void {
  const { style } = element;
  const before = style.opacity;
  const hidden = getComputedStyle(element).opacity === "0";
  if (hidden) style.opacity = "1";
  ctx.save();
  try {
    paintElement(ctx, element, left, top, onAsyncLoad);
  } finally {
    ctx.restore();
    if (hidden) style.opacity = before;
  }
}

/** One picture of `width` x `height` CSS px with every slot's element in its place. */
export function rasterizeChromeRow(
  gl: WebGL2RenderingContext,
  scratch: HTMLCanvasElement,
  target: LayerTexture,
  width: number,
  height: number,
  density: number,
  slots: readonly ChromeRowSlot[],
  onAsyncLoad: () => void,
): void {
  const ctx = blankSheet(scratch, pixels(width, density), pixels(height, density));
  if (!ctx) return;
  for (const { element, centerX, centerY } of slots) {
    const rect = element?.getBoundingClientRect();
    if (!element || !rect || isEmpty(rect)) continue;
    const x = (centerX - rect.width / 2) * density;
    const y = (centerY - rect.height / 2) * density;
    ctx.setTransform(density, 0, 0, density, x, y);
    paint(ctx, element, rect, onAsyncLoad);
  }
  target.upload(gl, scratch);
}

/**
 * A picture of one element that it fills to the edges. A pressed one is scaled, but its style has the font size
 * and corners that it has at rest: so it is read like that, and the picture is what's scaled.
 */
export function rasterizeElementTexture(
  gl: WebGL2RenderingContext,
  scratch: HTMLCanvasElement,
  target: LayerTexture,
  element: HTMLElement,
  density: number,
  mipmapped: boolean,
  onAsyncLoad: () => void,
): void {
  const shown = element.getBoundingClientRect();
  if (isEmpty(shown)) return;
  const ctx = blankSheet(scratch, pixels(shown.width, density), pixels(shown.height, density));
  if (!ctx) return;
  const { style } = element;
  const { scale } = style;
  const isScaled = scale !== "" && scale !== "none";
  if (isScaled) style.scale = "none";
  try {
    const rect = isScaled ? element.getBoundingClientRect() : shown;
    ctx.scale(scratch.width / rect.width, scratch.height / rect.height);
    paint(ctx, element, rect, onAsyncLoad);
  } finally {
    if (isScaled) style.scale = scale;
  }
  target.upload(gl, scratch, mipmapped);
}
