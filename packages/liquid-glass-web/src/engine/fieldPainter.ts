/** The text in the fields of a form, which a browser keeps to itself: no node of the page has it. */

import type { Box } from "../core/backdrop.ts";
import { parseCssColor } from "../core/cssColor.ts";
import { drawTextRuns, px, toCanvasRgba } from "./page/paint.ts";

const WITHOUT_TEXT = /^(?:button|checkbox|color|file|hidden|image|radio|range|reset|submit)$/;

/** `text` in lines no wider than `room`, broken between words, as in a text area. */
export function wrapText(text: string, room: number, widthOf: (line: string) => number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/(?<=\s)/)) {
      if (line && widthOf((line + word).trimEnd()) > room) {
        lines.push(line);
        line = "";
      }
      line += word;
    }
    lines.push(line);
  }
  return lines;
}

/**
 * The middle of a line of text around `middle`, for `drawTextRuns`, so that its baseline is where a browser puts
 * it: with a line that begins on a device pixel, and a font of whole ones, of which there are `ratio` in a CSS px.
 */
export function lineMiddle(middle: number, up: number, down: number, ratio: number): number {
  const snap = (length: number) => Math.round(length * ratio) / ratio;
  const top = Math.floor((middle - (snap(up) + snap(down)) / 2) * ratio + 1e-6) / ratio;
  return top + snap(up) - (up - down) / 2;
}

/** What it shows, and whether that is only its placeholder. */
function shownIn(element: Element): { readonly text: string; readonly isHint: boolean } | null {
  if (element instanceof HTMLSelectElement) return { text: element.selectedOptions[0]?.text ?? "", isHint: false };
  const isArea = element instanceof HTMLTextAreaElement;
  if (!isArea && !(element instanceof HTMLInputElement && !WITHOUT_TEXT.test(element.type))) return null;
  if (!element.value) return { text: element.placeholder, isHint: true };
  return { text: element.type === "password" ? "\u2022".repeat(element.value.length) : element.value, isHint: false };
}

/** Paints the text of `element`, which lies at `box`, if it is a field with text. */
export function paintField(ctx: CanvasRenderingContext2D, element: Element, cs: CSSStyleDeclaration, box: Box): void {
  const shown = shownIn(element);
  if (!shown?.text) return;
  const look = shown.isHint ? getComputedStyle(element, "::placeholder") : cs;
  const color = parseCssColor(look.color) ?? parseCssColor(cs.color);
  if (!color) return;

  const start = box.x + px(cs.borderLeftWidth) + px(cs.paddingLeft);
  const end = box.x + box.width - px(cs.borderRightWidth) - px(cs.paddingRight);
  const top = box.y + px(cs.borderTopWidth) + px(cs.paddingTop);
  const bottom = box.y + box.height - px(cs.borderBottomWidth) - px(cs.paddingBottom);
  const size = px(cs.fontSize) || 16;
  const font = `${cs.fontStyle || "normal"} ${cs.fontWeight || "400"} ${size}px ${cs.fontFamily || "sans-serif"}`;
  const letterSpacing = cs.letterSpacing && cs.letterSpacing !== "normal" ? cs.letterSpacing : "";
  ctx.save();
  ctx.beginPath();
  ctx.rect(start, box.y, Math.max(0, end - start), box.height);
  ctx.clip();
  ctx.font = font;
  if (letterSpacing && "letterSpacing" in ctx) ctx.letterSpacing = letterSpacing;
  const widthOf = (line: string) => ctx.measureText(line).width;
  const isRtl = cs.direction === "rtl";
  const align = cs.textAlign === "center" ? 0.5 : cs.textAlign === "right" || (cs.textAlign === "end") !== isRtl ? 1 : 0;
  const xOf = (line: string) => start - element.scrollLeft + Math.max(0, end - start - widthOf(line)) * align;

  const isArea = element instanceof HTMLTextAreaElement;
  const lines = isArea ? wrapText(shown.text, end - start, widthOf) : [shown.text];
  const lineHeight = px(cs.lineHeight) || size * 1.2;
  const first = isArea ? top - element.scrollTop + lineHeight / 2 : (top + bottom) / 2;
  const { fontBoundingBoxAscent: up = 0, fontBoundingBoxDescent: down = 0 } = ctx.measureText("x");
  const middleOf = (i: number) => lineMiddle(first + i * lineHeight, up, down, window.devicePixelRatio || 1);
  const runs = lines.map((line, i): [string, number, number] => [line, xOf(line.trimEnd()), middleOf(i)]);
  if (shown.isHint) ctx.globalAlpha *= Number.parseFloat(look.opacity) || 1;
  drawTextRuns(ctx, { fill: toCanvasRgba(color), font, letterSpacing, runs });
  ctx.restore();
}
