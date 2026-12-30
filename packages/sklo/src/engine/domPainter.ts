/**
 * Paints an element of the page with Canvas 2D: a label, an icon, the rows of a menu. Those are small
 * and change rarely, so they are painted as a whole; a page is read piece by piece (`page/capture.ts`).
 */

import { parseCssBackgroundLayers, type Box } from "../core/backdrop.ts";
import { parseCssColor } from "../core/cssColor.ts";
import { cornerRadii, parseBoxShadows } from "../core/sceneCaptureMath.ts";
import { paintField } from "./fieldPainter.ts";
import {
  drawnMediaBox,
  drawTextRuns,
  isMedia,
  measureTextNodes,
  mediaSize,
  paintBackgroundLayer,
  px,
  toCanvasRgba,
} from "./page/paint.ts";
import { paintSvg } from "./svgPainter.ts";

const LEFT_OUT = ".sklo-gl-canvas, [data-sklo-ignore]";

type Radii = readonly [number, number, number, number];

const isVisible = (color: string) => (parseCssColor(color)?.alpha ?? 0) > 0.002;

function outline(ctx: CanvasRenderingContext2D, { x, y, width, height }: Box, radii: Radii, inset = 0): void {
  const inner = (length: number) => Math.max(0, length - 2 * inset);
  ctx.beginPath();
  ctx.roundRect(x + inset, y + inset, inner(width), inner(height), radii.map((radius) => Math.max(0, radius - inset)));
}

/** Canvas takes the length of a shadow in pixels of its own, whatever its scale. */
function paintShadows(ctx: CanvasRenderingContext2D, cs: CSSStyleDeclaration, box: Box, radii: Radii): void {
  const shadows = parseBoxShadows(cs.boxShadow);
  if (shadows.length === 0) return;
  const scale = ctx.getTransform().a;
  // None of it is under the box, which can be translucent.
  const beside = new Path2D();
  beside.rect(box.x - 1e4, box.y - 1e4, box.width + 2e4, box.height + 2e4);
  beside.roundRect(box.x, box.y, box.width, box.height, [...radii]);
  ctx.save();
  ctx.clip(beside, "evenodd");
  ctx.fillStyle = "#000";
  for (const { x, y, blur, spread, color: [r, g, b, alpha] } of shadows.reverse()) {
    ctx.shadowColor = toCanvasRgba({ r: r * 255, g: g * 255, b: b * 255, alpha });
    ctx.shadowBlur = blur * scale;
    // What casts it is out of the picture.
    ctx.shadowOffsetX = (x + 1e4) * scale;
    ctx.shadowOffsetY = y * scale;
    outline(ctx, { ...box, x: box.x - 1e4 }, radii, -spread);
    ctx.fill();
  }
  ctx.restore();
}

function paintBackground(ctx: CanvasRenderingContext2D, cs: CSSStyleDeclaration, box: Box, radii: Radii, onLoad: () => void): void {
  if (isVisible(cs.backgroundColor)) {
    outline(ctx, box, radii);
    ctx.fillStyle = cs.backgroundColor;
    ctx.fill();
  }
  if (cs.backgroundImage && cs.backgroundImage !== "none") {
    ctx.save();
    outline(ctx, box, radii);
    ctx.clip();
    const layers = parseCssBackgroundLayers(cs.backgroundImage, cs.backgroundSize, cs.backgroundPosition, cs.backgroundRepeat);
    for (const layer of layers.reverse()) paintBackgroundLayer(ctx, layer, box.x, box.y, box.width, box.height, onLoad);
    ctx.restore();
  }
  const border = px(cs.borderTopWidth);
  if (border > 0 && isVisible(cs.borderTopColor)) {
    outline(ctx, box, radii, border / 2);
    ctx.lineWidth = border;
    ctx.strokeStyle = cs.borderTopColor;
    ctx.stroke();
  }
}

/** Below the text, among it, or above it, and there by `z-index`. */
function levelOf(cs: CSSStyleDeclaration, flexItem: boolean): number {
  const positioned = cs.position !== "static";
  const z = positioned || flexItem ? Number.parseInt(cs.zIndex, 10) || 0 : 0;
  return z || (positioned ? 0.5 : 0);
}

/** Paints `element` as if the viewport point `left`, `top` were the origin of `ctx`. */
export function paintElement(
  ctx: CanvasRenderingContext2D,
  element: Element,
  left: number,
  top: number,
  onLoad: () => void,
  opacity = 1,
): void {
  if (element.matches(LEFT_OUT)) return;
  const cs = getComputedStyle(element);
  const alpha = opacity * Number.parseFloat(cs.opacity);
  if (cs.display === "none" || !(alpha > 0.01)) return;
  const rect = element.getBoundingClientRect();
  const { width, height } = rect;
  const box: Box = { x: rect.left - left, y: rect.top - top, width, height };
  const corners = [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius] as const;
  const radii = cornerRadii(corners, width, height);
  const shows = cs.visibility === "visible";

  ctx.globalAlpha = alpha;
  if (shows && width > 0 && height > 0) {
    paintShadows(ctx, cs, box, radii);
    paintBackground(ctx, cs, box, radii, onLoad);
    if (element instanceof SVGSVGElement) {
      paintSvg(ctx, element, cs, box, onLoad);
      return;
    }
    if (isMedia(element)) {
      const [mediaWidth, mediaHeight] = mediaSize(element);
      const at = mediaWidth > 0 && mediaHeight > 0 && drawnMediaBox(element, cs, mediaWidth, mediaHeight);
      if (!at) return;
      ctx.save();
      outline(ctx, box, radii);
      ctx.clip();
      ctx.drawImage(element, at.x - left, at.y - top, at.width, at.height);
      ctx.restore();
      return;
    }
  }

  const clips = cs.overflow !== "visible";
  ctx.save();
  if (clips) {
    outline(ctx, box, radii);
    ctx.clip();
  }
  const flexItems = /flex|grid/.test(cs.display);
  const children = Array.from(element.children, (child) => ({ child, level: levelOf(getComputedStyle(child), flexItems) }));
  children.sort((a, b) => a.level - b.level);
  const below = children.filter(({ level }) => level < 0);
  for (const { child } of below) paintElement(ctx, child, left, top, onLoad, alpha);
  ctx.globalAlpha = alpha;
  if (shows) paintField(ctx, element, cs, box);
  const text = shows && measureTextNodes(element, cs, { x: left, y: top });
  if (text) drawTextRuns(ctx, text);
  for (const { child } of children.slice(below.length)) paintElement(ctx, child, left, top, onLoad, alpha);
  ctx.restore();
}
