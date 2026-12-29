/**
 * Paints with Canvas 2D what CSS can put on a page: gradients and tiled backgrounds, pictures with
 * `object-fit`, inline SVG and text. Glass takes both the page and its own labels from here.
 */

import {
  objectFitRect,
  type Box,
  type CssGradientStop,
  type ParsedBackgroundLayer,
} from "../../core/backdrop.ts";
import { parseCssColor } from "../../core/cssColor.ts";
import { snapTileToDevice } from "../../core/sceneCaptureMath.ts";

export type MediaElement = HTMLImageElement | HTMLVideoElement | HTMLCanvasElement;

/** An image on its way to being painted: from CSS, or a copy of an `<img>`. */
interface LoadedImage {
  readonly img: HTMLImageElement;
  state: "loading" | "ready" | "failed";
  /** Told once when that changes. */
  readonly waiting: Set<() => void>;
}

const images = new Map<string, LoadedImage>();
const inlineSvgCache = new WeakMap<SVGSVGElement, { readonly key: string; readonly image: LoadedImage }>();

/** Starts loading `src` and decodes it, so that painting it never waits (nor comes out black in WebKit). */
function load(src: string, crossOrigin: boolean): LoadedImage {
  const image: LoadedImage = { img: new Image(), state: "loading", waiting: new Set() };
  const { img, waiting } = image;
  const settle = (state: LoadedImage["state"]) => () => {
    image.state = state;
    for (const tell of waiting) tell();
    waiting.clear();
  };
  img.onload = () => {
    const ready = settle("ready");
    if (typeof img.decode === "function") img.decode().then(ready, ready);
    else ready();
  };
  img.onerror = settle("failed");
  if (crossOrigin) img.crossOrigin = "anonymous";
  img.src = src;
  return image;
}

/** Whether `url` is of another site, whose pictures a page may show but, unless they allow it, not read. */
export function isForeign(url: string): boolean {
  try {
    const { protocol, origin } = new URL(url, location.href);
    return /^https?:$/.test(protocol) && origin !== location.origin;
  } catch {
    return false;
  }
}

/** The image at `url`, asked for in a way that lets the page read it. `onLoad` hears when it is there. */
export function loadImage(url: string, onLoad: () => void): LoadedImage {
  let image = images.get(url);
  if (!image) {
    image = load(url, isForeign(url));
    images.set(url, image);
  }
  if (image.state === "loading") image.waiting.add(onLoad);
  return image;
}

/** Formats a parsed CSS color as CSS Color 3 integer `rgba(r, g, b, a)` safe on iOS 16+ Canvas 2D. */
export function toCanvasRgba(c: { readonly r: number; readonly g: number; readonly b: number; readonly alpha: number }): string {
  const r = Math.max(0, Math.min(255, Math.round(c.r)));
  const g = Math.max(0, Math.min(255, Math.round(c.g)));
  const b = Math.max(0, Math.min(255, Math.round(c.b)));
  const a = Math.max(0, Math.min(1, +c.alpha.toFixed(4)));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

export const px = (v: string) => Number.parseFloat(v) || 0;

export function boxesIntersect(a: Box, b: Box): boolean {
  return (
    a.width > 0 &&
    a.height > 0 &&
    b.width > 0 &&
    b.height > 0 &&
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

export function isMedia(el: Element): el is MediaElement {
  return (
    el instanceof HTMLImageElement ||
    el instanceof HTMLVideoElement ||
    el instanceof HTMLCanvasElement
  );
}

export function mediaSize(source: MediaElement): [number, number] {
  if (source instanceof HTMLImageElement) {
    return source.complete ? [source.naturalWidth, source.naturalHeight] : [0, 0];
  }
  if (source instanceof HTMLVideoElement) {
    return source.readyState >= 2 ? [source.videoWidth, source.videoHeight] : [0, 0];
  }
  return [source.width, source.height];
}

export function drawnMediaBox(
  source: MediaElement,
  cs: CSSStyleDeclaration,
  mw: number,
  mh: number,
): Box | null {
  const r = source.getBoundingClientRect();
  const lw = source.offsetWidth || r.width;
  const lh = source.offsetHeight || r.height;
  if (!(lw > 0 && lh > 0)) return null;
  const kx = r.width / lw;
  const ky = r.height / lh;
  const bl = px(cs.borderLeftWidth);
  const bt = px(cs.borderTopWidth);
  const br = px(cs.borderRightWidth);
  const bb = px(cs.borderBottomWidth);
  const pl = px(cs.paddingLeft);
  const pt = px(cs.paddingTop);
  const pr = px(cs.paddingRight);
  const pb = px(cs.paddingBottom);
  const cw = lw - bl - br - pl - pr;
  const ch = lh - bt - bb - pt - pb;
  const fitted = objectFitRect(cs.objectFit || "fill", cs.objectPosition || "50% 50%", mw, mh, cw, ch);
  if (!fitted) return null;
  return {
    x: r.left + (bl + pl + fitted.x) * kx,
    y: r.top + (bt + pt + fitted.y) * ky,
    width: fitted.width * kx,
    height: fitted.height * ky,
  };
}

function resolvePosOffset(token: string, free: number): number {
  const t = token.trim().toLowerCase();
  if (t === "left" || t === "top") return 0;
  if (t === "center") return free / 2;
  if (t === "right" || t === "bottom") return free;
  const m = /^(-?\d*\.?\d+)(px|%)$/.exec(t);
  if (!m) return 0;
  return m[2] === "%" ? (Number(m[1]) / 100) * free : Number(m[1]);
}

function resolveLinearStops(
  stops: readonly CssGradientStop[],
  axisLen: number,
  repeating: boolean,
): { offset: number; color: string }[] {
  if (stops.length === 0 || axisLen <= 0) return [];
  const raw: { posPx: number | null; color: string }[] = stops.map((s) => ({
    color: s.color,
    posPx:
      s.posValue === null
        ? null
        : s.posUnit === "%"
          ? (s.posValue / 100) * axisLen
          : s.posValue,
  }));
  if (raw[0].posPx === null) raw[0].posPx = 0;
  if (raw[raw.length - 1].posPx === null) raw[raw.length - 1].posPx = axisLen;

  // Fill any intermediate null stops linearly
  let i = 0;
  while (i < raw.length) {
    if (raw[i].posPx === null) {
      let j = i + 1;
      while (j < raw.length && raw[j].posPx === null) j++;
      const startPx = raw[i - 1].posPx ?? 0;
      const endPx = raw[j]?.posPx ?? axisLen;
      const span = j - (i - 1);
      for (let k = i; k < j; k++) {
        raw[k].posPx = startPx + ((endPx - startPx) * (k - (i - 1))) / span;
      }
      i = j;
    } else {
      i++;
    }
  }

  const base = raw.map((s) => ({ posPx: s.posPx ?? 0, color: s.color }));
  if (!repeating) {
    return base.map((s) => ({
      offset: Math.max(0, Math.min(1, s.posPx / axisLen)),
      color: s.color,
    }));
  }

  const first = base[0].posPx;
  const last = base[base.length - 1].posPx;
  const period = last - first;
  if (!(period > 0.5)) {
    return base.map((s) => ({ offset: Math.max(0, Math.min(1, s.posPx / axisLen)), color: s.color }));
  }

  const out: { offset: number; color: string }[] = [];
  const startCycle = Math.floor(-first / period) - 1;
  const endCycle = Math.ceil((axisLen - first) / period) + 1;
  for (let c = startCycle; c <= endCycle; c++) {
    const shift = c * period;
    for (const s of base) {
      const t = (s.posPx + shift) / axisLen;
      if (t >= -0.02 && t <= 1.02) {
        out.push({ offset: Math.max(0, Math.min(1, t)), color: s.color });
      }
    }
  }
  return out;
}

let tileScratchCanvas: HTMLCanvasElement | null = null;
let tileScratchCtx: CanvasRenderingContext2D | null = null;

function paintLinearGradientOnCtx(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  angleDeg: number,
  stops: readonly CssGradientStop[],
  repeating: boolean,
) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  const dx = Math.cos(rad);
  const dy = Math.sin(rad);
  const halfLen = (Math.abs(w * dx) + Math.abs(h * dy)) * 0.5;
  if (!(halfLen > 0.01)) return;
  const cx = x + w * 0.5;
  const cy = y + h * 0.5;
  const grad = ctx.createLinearGradient(
    cx - dx * halfLen,
    cy - dy * halfLen,
    cx + dx * halfLen,
    cy + dy * halfLen,
  );
  const resolved = resolveLinearStops(stops, halfLen * 2, repeating);
  for (const s of resolved) {
    try {
      grad.addColorStop(s.offset, s.color);
    } catch {
      // Ignore unsupported CSS color tokens rather than aborting the frame
    }
  }
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, w, h);
}

function paintRadialGradientOnCtx(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  cxTok: string,
  cyTok: string,
  stops: readonly CssGradientStop[],
  repeating: boolean,
) {
  const cx = x + resolvePosOffset(cxTok, w);
  const cy = y + resolvePosOffset(cyTok, h);
  const r = Math.hypot(Math.max(cx - x, x + w - cx), Math.max(cy - y, y + h - cy));
  if (!(r > 0.01)) return;
  const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
  const resolved = resolveLinearStops(stops, r, repeating);
  for (const s of resolved) {
    try {
      grad.addColorStop(s.offset, s.color);
    } catch {
      // Ignore unsupported CSS color tokens rather than aborting the frame
    }
  }
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, w, h);
}

type ImageLayer = Extract<ParsedBackgroundLayer, { kind: "url" }>;

/** Returns whether it is still loading. */
function paintImageLayer(ctx: CanvasRenderingContext2D, layer: ImageLayer, area: Box, onAsyncLoad: () => void): boolean {
  const { img, state } = loadImage(layer.url, onAsyncLoad);
  const { naturalWidth, naturalHeight } = img;
  if (state !== "ready" || !(naturalWidth > 0)) return state === "loading";
  const { sizeX, sizeY, sizeMode } = layer;
  let width = sizeX ?? (sizeY === null ? naturalWidth : (sizeY * naturalWidth) / naturalHeight);
  let height = sizeY ?? (sizeX === null ? naturalHeight : (sizeX * naturalHeight) / naturalWidth);
  if (sizeMode === "cover" || sizeMode === "contain") {
    const across = area.width / naturalWidth;
    const down = area.height / naturalHeight;
    const scale = sizeMode === "cover" ? Math.max(across, down) : Math.min(across, down);
    width = naturalWidth * scale;
    height = naturalHeight * scale;
  }
  const x = area.x + resolvePosOffset(layer.posX, area.width - width);
  const y = area.y + resolvePosOffset(layer.posY, area.height - height);
  const repeat = layer.repeatX ? (layer.repeatY ? "repeat" : "repeat-x") : layer.repeatY ? "repeat-y" : "no-repeat";
  const pattern = repeat === "no-repeat" ? null : ctx.createPattern(img, repeat);
  ctx.save();
  ctx.beginPath();
  ctx.rect(area.x, area.y, area.width, area.height);
  ctx.clip();
  ctx.translate(x, y);
  if (pattern) {
    const scaleX = width / naturalWidth;
    const scaleY = height / naturalHeight;
    ctx.scale(scaleX, scaleY);
    ctx.fillStyle = pattern;
    ctx.fillRect((area.x - x) / scaleX, (area.y - y) / scaleY, area.width / scaleX, area.height / scaleY);
  } else {
    ctx.drawImage(img, 0, 0, width, height);
  }
  ctx.restore();
  return false;
}

/** The size of the tile a gradient repeats over its box, CSS px, or null when it doesn't. */
export function gradientTile(layer: ParsedBackgroundLayer): readonly [width: number, height: number] | null {
  const { kind, sizeX, sizeY, sizeMode, repeatX, repeatY } = layer;
  if (kind === "url" || sizeMode !== "explicit" || !sizeX || !sizeY) return null;
  return sizeX <= 512 && sizeY <= 512 && (repeatX || repeatY) ? [sizeX, sizeY] : null;
}

/** Paints one background layer of a box. Returns whether part of it is still loading. */
export function paintBackgroundLayer(
  ctx: CanvasRenderingContext2D,
  layer: ParsedBackgroundLayer,
  elX: number,
  elY: number,
  elW: number,
  elH: number,
  onAsyncLoad: () => void,
): boolean {
  if (layer.kind === "url") return paintImageLayer(ctx, layer, { x: elX, y: elY, width: elW, height: elH }, onAsyncLoad);

  const tile = gradientTile(layer);
  if (tile) {
    const [tileW, tileH] = tile;
    tileScratchCanvas ??= document.createElement("canvas");
    tileScratchCtx ??= tileScratchCanvas.getContext("2d");
    const tCtx = tileScratchCtx;
    if (!tCtx) return false;
    const offX = resolvePosOffset(layer.posX, elW - tileW);
    const offY = resolvePosOffset(layer.posY, elH - tileH);
    // Snap the tile to whole device pixels, as browsers do, so hard gradient stops stay seamless.
    const m = ctx.getTransform();
    const snap = snapTileToDevice(m, elX + offX, elY + offY, tileW, tileH);
    if (!snap) return false;
    const { width: pw, height: ph } = snap;
    tileScratchCanvas.width = pw;
    tileScratchCanvas.height = ph;
    tCtx.setTransform(pw / tileW, 0, 0, ph / tileH, 0, 0);
    tCtx.clearRect(0, 0, tileW, tileH);

    if (layer.kind === "linear-gradient") {
      paintLinearGradientOnCtx(tCtx, 0, 0, tileW, tileH, layer.angleDeg, layer.stops, layer.repeating);
    } else {
      paintRadialGradientOnCtx(tCtx, 0, 0, tileW, tileH, layer.cx, layer.cy, layer.stops, layer.repeating);
    }

    const repeatStr = layer.repeatX ? (layer.repeatY ? "repeat" : "repeat-x") : "repeat-y";
    const pat = ctx.createPattern(tileScratchCanvas, repeatStr);
    if (pat) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(elX, elY, elW, elH);
      ctx.clip();
      ctx.setTransform(1, 0, 0, 1, snap.x, snap.y);
      ctx.fillStyle = pat;
      ctx.fillRect(
        Math.floor(m.e + m.a * elX - snap.x) - 1,
        Math.floor(m.f + m.d * elY - snap.y) - 1,
        Math.ceil(elW * m.a) + 2,
        Math.ceil(elH * m.d) + 2,
      );
      ctx.restore();
    }
    return false;
  }

  if (layer.kind === "linear-gradient") {
    paintLinearGradientOnCtx(ctx, elX, elY, elW, elH, layer.angleDeg, layer.stops, layer.repeating);
  } else {
    paintRadialGradientOnCtx(ctx, elX, elY, elW, elH, layer.cx, layer.cy, layer.stops, layer.repeating);
  }
  return false;
}

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * `svg` as an image with the styles it inherits, or null until that is ready. An `upright` one leaves its
 * own `transform` to whoever paints it.
 */
export function inlineSvgImage(
  svg: SVGSVGElement,
  onAsyncLoad: () => void,
  { width, height, upright = false }: { width: number; height: number; upright?: boolean } = svg.getBoundingClientRect(),
): HTMLImageElement | null {
  const { color, strokeWidth } = getComputedStyle(svg);
  const viewBox = svg.getAttribute("viewBox");
  const markup = svg.innerHTML;
  const key = `${Math.round(width)}x${Math.round(height)}|${viewBox}|${color}|${strokeWidth}|${markup.length}:${hashString(markup)}`;
  let entry = inlineSvgCache.get(svg);
  if (entry?.key !== key) {
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    if (color) clone.style.color = color;
    if (strokeWidth && strokeWidth !== "1px") clone.style.strokeWidth = strokeWidth;
    if (upright) clone.style.transform = "none";
    if (width > 0 && height > 0) {
      // An icon is painted larger than it is, so that it stays sharp on dense screens.
      const scale = viewBox ? Math.min(3, Math.max(1, 512 / Math.max(width, height))) : 1;
      clone.setAttribute("width", String(Math.round(width * scale)));
      clone.setAttribute("height", String(Math.round(height * scale)));
    }
    const xml = new XMLSerializer().serializeToString(clone);
    entry = { key, image: load(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`, false) };
    inlineSvgCache.set(svg, entry);
  }
  const { img, state, waiting } = entry.image;
  if (state === "loading") waiting.add(onAsyncLoad);
  return state === "ready" && img.naturalWidth > 0 ? img : null;
}

/** Where each piece of a text is: its left end and the middle of its line, CSS px from some origin. */
export interface TextRuns {
  readonly fill: string;
  readonly font: string;
  readonly letterSpacing: string;
  readonly runs: readonly (readonly [text: string, x: number, y: number])[];
}

/** Text as it shows: in one line, and as `text-transform` has it. */
function shownText(raw: string, transform: string): string {
  const text = raw.trim().replace(/\s+/g, " ");
  if (transform === "uppercase") return text.toUpperCase();
  if (transform === "lowercase") return text.toLowerCase();
  return transform === "capitalize" ? text.replace(/(^|\s)\S/g, (start) => start.toUpperCase()) : text;
}

/**
 * The text directly in an element, a line at a time, or a word at a time where it wraps. The page is
 * measured as it is read, and painted later.
 */
export function measureTextNodes(
  el: Element,
  cs: CSSStyleDeclaration,
  from: { readonly x: number; readonly y: number },
): TextRuns | null {
  const color = parseCssColor(cs.color);
  if (!color) return null;
  const range = document.createRange();
  const runs: [string, number, number][] = [];
  const add = (text: string, { left, top, height }: DOMRect) =>
    runs.push([shownText(text, cs.textTransform), left - from.x, top + height / 2 - from.y]);
  for (let node = el.firstChild; node; node = node.nextSibling) {
    const text = node.nodeType === 3 ? (node.textContent ?? "") : "";
    if (!text.trim()) continue;
    range.selectNodeContents(node);
    const lines = range.getClientRects();
    if (lines.length === 1) add(text, lines[0]);
    if (lines.length < 2) continue;
    for (const word of text.matchAll(/\S+/g)) {
      range.setStart(node, word.index);
      range.setEnd(node, word.index + word[0].length);
      add(word[0], range.getBoundingClientRect());
    }
  }
  if (runs.length === 0) return null;
  return {
    fill: toCanvasRgba(color),
    font: `${cs.fontStyle || "normal"} ${cs.fontWeight || "400"} ${px(cs.fontSize) || 16}px ${cs.fontFamily || "sans-serif"}`,
    letterSpacing: cs.letterSpacing && cs.letterSpacing !== "normal" ? cs.letterSpacing : "",
    runs,
  };
}

/** Draws a measured text, without looking at the page. */
export function drawTextRuns(ctx: CanvasRenderingContext2D, { fill, font, letterSpacing, runs }: TextRuns, color = fill): void {
  ctx.save();
  ctx.fillStyle = color;
  ctx.font = font;
  if (letterSpacing && "letterSpacing" in ctx) ctx.letterSpacing = letterSpacing;
  // A line of text is as high as its font, from ascent to descent. (Firefox tells since version 116.)
  const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = ctx.measureText("x");
  const isKnown = up + down > 0;
  ctx.textBaseline = isKnown ? "alphabetic" : "middle";
  for (const [text, x, middle] of runs) ctx.fillText(text, x, isKnown ? middle + (up - down) / 2 : middle);
  ctx.restore();
}
