/**
 * Paints an `<svg>` of the page with Canvas 2D. As an image it takes the browser some frames to load, and
 * a changing one as often again, so plain shapes, which is what icons are made of, are drawn right away.
 */

import type { Box } from "../core/backdrop.ts";
import { inlineSvgImage, px } from "./page/paint.ts";

interface Shape {
  readonly path: Path2D;
  /** From its own units to those of the `<svg>`. */
  readonly matrix: DOMMatrix;
  readonly style: CSSStyleDeclaration;
  readonly alpha: number;
}

/** They show nothing by themselves. */
const SILENT = /^(defs|desc|metadata|style|title)$/;

const isSet = (value: string | undefined): boolean => !!value && value !== "none";
const number = (value: string): number => Number.parseFloat(value) || 0;

function outlineOf(el: SVGElement): Path2D | null {
  const at = (name: string) => (el as unknown as Record<string, SVGAnimatedLength>)[name].baseVal.value;
  const path = new Path2D();
  switch (el.localName) {
    case "path":
      return new Path2D(el.getAttribute("d") ?? "");
    case "circle":
      path.arc(at("cx"), at("cy"), at("r"), 0, 2 * Math.PI);
      path.closePath();
      return path;
    case "ellipse":
      path.ellipse(at("cx"), at("cy"), at("rx"), at("ry"), 0, 0, 2 * Math.PI);
      path.closePath();
      return path;
    case "line":
      path.moveTo(at("x1"), at("y1"));
      path.lineTo(at("x2"), at("y2"));
      return path;
    case "rect": {
      const [rx, ry] = [at("rx") || at("ry"), at("ry") || at("rx")];
      path.roundRect(at("x"), at("y"), at("width"), at("height"), { x: rx, y: ry });
      return path;
    }
    case "polyline":
    case "polygon":
      for (const { x, y } of Array.from((el as SVGPolygonElement).points)) path.lineTo(x, y);
      if (el.localName === "polygon") path.closePath();
      return path;
  }
  return null;
}

/**
 * Adds what `parent` shows to `shapes`. Returns false when that takes more than plain shapes. `toUnits`
 * undoes what the screen does to the units of the `<svg>`: in `getCTM()`, Firefox has its CSS transform too.
 */
function collect(parent: Element, alpha: number, toUnits: DOMMatrix, shapes: Shape[]): boolean {
  for (const el of Array.from(parent.children)) {
    if (SILENT.test(el.localName)) continue;
    if (!(el instanceof SVGGraphicsElement)) return false;
    const style = getComputedStyle(el);
    if (style.display === "none") continue;
    const effects = [style.filter, style.clipPath, style.mask || style.webkitMask, style.vectorEffect];
    // Computed, an unset `mask` is "none" and then some, or nothing at all.
    if (effects.some((value) => isSet(value) && !value.startsWith("none"))) return false;
    const opacity = Number.parseFloat(style.opacity);
    if (el.localName === "g") {
      // Together they are as see-through as each of them only while there is one.
      if (opacity < 1 && el.childElementCount > 1) return false;
      if (!collect(el, alpha * opacity, toUnits, shapes)) return false;
      continue;
    }
    const path = outlineOf(el);
    const matrix = path && el.getScreenCTM();
    if (!path || !matrix || `${style.fill}${style.stroke}`.includes("url(")) return false;
    if (opacity < 1 && isSet(style.fill) && isSet(style.stroke)) return false;
    if (style.visibility === "visible") shapes.push({ path, matrix: toUnits.multiply(matrix), style, alpha: alpha * opacity });
  }
  return true;
}

/** From the units of `svg` to CSS px, or null for one that isn't centred in its box like nearly all are. */
function viewBoxMatrix(svg: SVGSVGElement, width: number, height: number): DOMMatrix | null {
  const viewBox = svg.hasAttribute("viewBox") ? svg.viewBox.baseVal : null;
  if (!viewBox) return new DOMMatrix();
  if (!(viewBox.width > 0 && viewBox.height > 0)) return null;
  if (!/^(xMidYMid( meet)?)?$/.test(svg.getAttribute("preserveAspectRatio")?.trim() ?? "")) return null;
  const scale = Math.min(width / viewBox.width, height / viewBox.height);
  return new DOMMatrix([
    scale,
    0,
    0,
    scale,
    (width - viewBox.width * scale) / 2 - viewBox.x * scale,
    (height - viewBox.height * scale) / 2 - viewBox.y * scale,
  ]);
}

/** Draws the shapes of `svg`, which is `width` x `height` CSS px, at the origin; or nothing, and returns false. */
function drawShapes(ctx: CanvasRenderingContext2D, svg: SVGSVGElement, width: number, height: number): boolean {
  const shapes: Shape[] = [];
  const toBox = viewBoxMatrix(svg, width, height);
  const screen = svg.getScreenCTM();
  if (!toBox || !screen || !collect(svg, ctx.globalAlpha, screen.inverse(), shapes)) return false;
  ctx.beginPath();
  ctx.rect(0, 0, width, height);
  ctx.clip();
  for (const { path, matrix, style, alpha } of shapes) {
    const paint = (color: string) => (color.toLowerCase() === "currentcolor" ? style.color : color);
    const { a, b, c, d, e, f } = toBox.multiply(matrix);
    ctx.save();
    ctx.transform(a, b, c, d, e, f);
    if (isSet(style.fill)) {
      ctx.globalAlpha = alpha * Number.parseFloat(style.fillOpacity);
      ctx.fillStyle = paint(style.fill);
      ctx.fill(path, style.fillRule === "evenodd" ? "evenodd" : "nonzero");
    }
    if (isSet(style.stroke) && number(style.strokeWidth) > 0) {
      ctx.globalAlpha = alpha * Number.parseFloat(style.strokeOpacity);
      ctx.strokeStyle = paint(style.stroke);
      ctx.lineWidth = number(style.strokeWidth);
      ctx.lineCap = style.strokeLinecap as CanvasLineCap;
      ctx.lineJoin = style.strokeLinejoin as CanvasLineJoin;
      ctx.miterLimit = number(style.strokeMiterlimit) || 4;
      ctx.setLineDash(isSet(style.strokeDasharray) ? style.strokeDasharray.split(/[\s,]+/).map(number) : []);
      ctx.lineDashOffset = number(style.strokeDashoffset);
      ctx.stroke(path);
    }
    ctx.restore();
  }
  return true;
}

/**
 * Paints `svg` where `box` says it shows, turned as its own `transform` has it. `onLoad` is called when
 * it had to become an image, and that has arrived.
 */
export function paintSvg(
  ctx: CanvasRenderingContext2D,
  svg: SVGSVGElement,
  style: CSSStyleDeclaration,
  box: Box,
  onLoad: () => void,
): void {
  const width = px(style.width) || box.width;
  const height = px(style.height) || box.height;
  const { a, b, c, d } = new DOMMatrix(isSet(style.transform) ? style.transform : "");
  // `box` is as large as what it turns to covers, and as whatever it is in has scaled it.
  const scale = box.width / (Math.abs(a) * width + Math.abs(c) * height);
  if (!Number.isFinite(scale)) return;
  ctx.save();
  ctx.translate(box.x + box.width / 2, box.y + box.height / 2);
  ctx.transform(a * scale, b * scale, c * scale, d * scale, 0, 0);
  ctx.translate(-width / 2, -height / 2);
  if (!drawShapes(ctx, svg, width, height)) {
    const image = inlineSvgImage(svg, onLoad, { width, height, upright: true });
    if (image) ctx.drawImage(image, 0, 0, width, height);
  }
  ctx.restore();
}
