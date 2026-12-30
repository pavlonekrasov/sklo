/**
 * Menus: the glass that pours out of a trigger and settles as a panel (`menuMotion.ts`), and what is
 * printed on it while it moves. Once the panel has settled, its rows are the page's own again.
 */

import { parseCssColor } from "../../core/cssColor.ts";
import { NEUTRAL_LOOK, type GlassLook } from "../../core/look.ts";
import { radiusToSigma, touchLightGain } from "../../core/material.ts";
import { RowMark, type MarkedRow } from "../../core/mark.ts";
import { clamp, clamp01, lerp } from "../../core/math.ts";
import type { RgbaTuple } from "../../core/squircle.ts";
import { FRAG_MENU_CONTENT } from "../../shaders/menu.ts";
import { isReducedMotion } from "../capabilities.ts";
import { rasterizeElementTexture } from "../chromeTexture.ts";
import { FieldTexture, GaussianField } from "../gaussianField.ts";
import { GlassEngine, type GlassLayerFrame } from "../glassEngine.ts";
import type { PageTexture } from "../page/backdrop.ts";
import { PanelGround, groundPrograms } from "../ground.ts";
import { Box, ContextCache, GlProgram, isEmpty, LayerTexture } from "../primitives.ts";
import { Steps } from "../steps.ts";
import { FINGER_REACH, followFinger } from "../touch.ts";
import { bindShape, drawGlass, glassPrograms, type GlassShape } from "./glass.ts";
import { MenuJelly, MenuMorph, type MorphPose } from "./menuMotion.ts";
import {
  AdaptiveInk,
  ControlLayer,
  cornersOf,
  keyOf,
  MAX_DENSITY,
  over,
  PATIENCE,
  placeCanvas,
  startPass,
  type LayerOptions,
} from "./shared.ts";

export type MenuAlign = "auto" | "start" | "center" | "end";

export interface MenuLayerOptions extends LayerOptions {
  readonly open: boolean;
  readonly glassTrigger?: boolean;
  readonly cornerRadius?: number;
  readonly jelly?: number;
  readonly morphBlur?: number;
  /** Whether there are controls on it. */
  readonly holds?: boolean;
  /** Whether it is as tall as the window, so that it has to swing without leaving it. */
  readonly fillsWindow?: boolean;
  /** What dims the page under it, in the colour that CSS gives it. It comes and goes with the panel. */
  readonly veil?: HTMLElement | null;
  /** Called once a closing menu can't be seen any more, some 150 ms before it has settled. */
  readonly onOutOfSight?: () => void;
  /** Called once a closing menu is all back in its trigger. */
  readonly onCollapsed?: () => void;
}

const contentPrograms = new ContextCache((gl, vertex) => new GlProgram(gl, vertex, FRAG_MENU_CONTENT));

/** Starts compiling what a menu draws with, so that the first one to open doesn't wait. */
export function prepareMenu(styled: boolean): (() => void) | undefined {
  return GlassEngine.get()?.prepare((gl, vertex) => {
    contentPrograms.get(gl, vertex);
    glassPrograms.pick(gl, vertex, styled);
    groundPrograms.get(gl, vertex);
  });
}

/** Seconds after which a panel has long opened. */
const LONG_AGO = 10;

// Lengths are in CSS px.
const CORNER_RADIUS = 28;
/** The outline is worked out this far around trigger and panel, and drawn this much farther. */
const FIELD_MARGIN = 48;
const CANVAS_MARGIN = 64;
/** Cells of the outline: the finest it gets, and how many at least go into the longer side. */
const FINEST_CELL = 5;
const CELLS = 64;

/** Between the plate behind the active row and the panel's edge, and how much slimmer a long stretch makes it. */
const PLATE_INSET = 8;
const PLATE_PINCH = 7;
/** How far the light on the plate behind the active row reaches, as a share of its width. */
const PLATE_REACH = 0.62;
/**
 * Its opacity at a finger and away from it, black on light glass and white on dark; halfway between
 * the two all over while nothing presses it. More white than this under a white label takes the label
 * below 4.5:1 on bright glass.
 */
const PLATE_ALPHA = { light: [0.14, 0.07], dark: [0.12, 0.08] } as const;

const NO_VEIL = { now: [0, 0, 0, 0], most: 0, isBlack: false } as const;

/** What the panel is a drop of: the trigger, or the group of a toolbar, whose buttons have no edge of their own. */
const sourceOf = (trigger: HTMLElement) => trigger.closest<HTMLElement>(".sklo-toolbar__group") ?? trigger;

/** How the icons in `element` are turned right now: a chevron may be on its way. */
const turnsOf = (element: HTMLElement) =>
  Array.from(element.querySelectorAll("svg"), (svg) => getComputedStyle(svg).transform).join();

/** An image of an element, painted again when its key changes. */
class Print {
  readonly texture = new LayerTexture();
  /** Goes up when something in it has loaded since. */
  private version = 0;
  private key = "";

  /** Whether `element` has to be painted (again) to look like this. */
  isStale(element: HTMLElement, density: number, variant = ""): boolean {
    const { width, height } = element.getBoundingClientRect();
    const key = [Math.round(width * density), Math.round(height * density), this.version, variant].join();
    if (key === this.key && this.texture.texture) return false;
    this.key = key;
    return true;
  }

  /** Has it painted again the next time it is needed. */
  outdate(): void {
    this.version += 1;
  }

  paint(gl: WebGL2RenderingContext, scratch: HTMLCanvasElement, element: HTMLElement, density: number, wake: () => void): void {
    rasterizeElementTexture(gl, scratch, this.texture, element, density, false, () => {
      this.version += 1;
      wake();
    });
  }

  release(gl: WebGL2RenderingContext): void {
    this.key = "";
    this.texture.release(gl);
  }
}

/** Everything one frame of a menu is drawn from, in device px. */
interface MenuFrame {
  readonly pose: MorphPose;
  /** The panel as a pull on it has deformed it. */
  readonly shown: Box;
  readonly trigger: Box;
  readonly panel: Box;
  readonly surface: Box;
  readonly shape: GlassShape;
  readonly density: number;
  readonly dark: number;
}

export class MenuLayer extends ControlLayer<MenuLayerOptions> {
  protected readonly isAbove = true;
  private readonly ground: PanelGround | null;
  private readonly trigger: HTMLElement;
  private readonly triggerStyle: CSSStyleDeclaration;
  private readonly morph = new MenuMorph();
  private readonly jelly = new MenuJelly();
  private readonly ink: AdaptiveInk;
  private readonly mark = new RowMark(PLATE_INSET, PLATE_PINCH);

  private readonly grid = new GaussianField(4);
  private readonly gridTexture = new FieldTexture();
  private readonly rows = new Print();
  private readonly label = new Print();
  private readonly scratch = document.createElement("canvas");

  private morphing = false;
  /** What is on the panel has changed since it was printed. */
  private dirty = false;
  /** Whether `onOutOfSight` and `onCollapsed` have been called for this closing. */
  private outOfSight = false;
  private collapsed = false;
  /** Seconds that the open panel has waited for its glass. */
  private waited = 0;
  private readonly patience = new Steps((seconds) => {
    if (this.morph.pose) return false;
    this.waited += seconds;
    if (this.waited < PATIENCE) return true;
    this.showAs("frost");
    if (this.options.veil) this.options.veil.style.opacity = "1";
    return false;
  });

  constructor(
    trigger: HTMLElement,
    panel: HTMLElement,
    canvas: HTMLCanvasElement,
    options: MenuLayerOptions,
  ) {
    super(panel, canvas, options);
    this.trigger = sourceOf(trigger);
    this.triggerStyle = getComputedStyle(this.trigger);
    this.ground = options.holds ? new PanelGround(panel, true) : null;
    this.ink = new AdaptiveInk(panel, options.foreground);
    this.morph.feel = this.jelly.feel = this.mark.feel = this.feel;
    this.morph.fillsWindow = options.fillsWindow === true;
  }

  setOptions(next: MenuLayerOptions): void {
    const { open } = this.options;
    this.options = next;
    this.version += 1;
    this.morph.feel = this.jelly.feel = this.mark.feel = this.feel;
    if (next.open !== open && !this.morph.pose) this.expect();
    if (next.open !== open && this.morph.pose) {
      if (!next.open) {
        this.mark.goTo(null);
        this.jelly.release();
        // What folds away is what was there last: a switch that has been flipped, a field that was filled in.
        if (this.dirty) this.rows.outdate();
        this.dirty = false;
      }
      this.turn(next.open);
    }
    this.wake();
  }

  attach(): boolean {
    this.expect();
    return super.attach();
  }

  destroy(): void {
    this.patience.stop();
    super.destroy();
    this.ink.leave();
  }

  /** The panel can't be seen until there is glass to pour. If that takes long it comes as frost, and stays where it is. */
  private expect(): void {
    this.patience.stop();
    if (!this.options.open) return this.collapse();
    this.collapsed = false;
    this.waited = 0;
    this.patience.start();
  }

  private collapse(): void {
    if (this.collapsed) return;
    this.collapsed = true;
    this.options.onCollapsed?.();
  }

  private turn(open: boolean): void {
    this.morphing = true;
    this.outOfSight = false;
    this.collapsed = false;
    this.morph.turn(open, isReducedMotion());
  }

  /** Slides the plate to a row, or fades it out. */
  setActiveRow(row: MarkedRow | null): void {
    this.mark.goTo(row, isReducedMotion());
    this.wake();
  }

  protected listen(signal: AbortSignal): void {
    this.watchContent(signal);
    const density = () => Math.min(window.devicePixelRatio || 1, MAX_DENSITY);
    followFinger(this.element, signal, {
      down: (x, y, lit) => {
        if (!this.options.open) return;
        this.jelly.down(x * density(), y * density(), lit);
        this.wake();
      },
      move: (x, y) => {
        if (!this.options.open) return;
        this.jelly.move(x * density(), y * density());
        this.wake();
      },
      up: () => {
        this.jelly.release();
        this.wake();
      },
    });
  }

  /** The open panel shows the page's own rows, so a change to them only counts once it folds away. */
  private watchContent(signal: AbortSignal): void {
    const isOfPage = ({ target }: MutationRecord) => target !== this.element && target !== this.trigger && !(target instanceof HTMLCanvasElement);
    const changed = () => void (this.dirty = true);
    for (const type of ["input", "change", "scroll"]) {
      this.element.addEventListener(type, changed, { capture: true, passive: true, signal });
    }
    if (typeof MutationObserver === "undefined") return;
    // Its own attributes are the layer's doing, and the canvases of controls on it change as they draw.
    const observer = new MutationObserver((records) => {
      if (records.some(isOfPage)) changed();
    });
    const everything = { subtree: true, childList: true, attributes: true, characterData: true };
    observer.observe(this.element, everything);
    // The button's label may say what has been chosen.
    const label = new MutationObserver((records) => {
      if (records.some(isOfPage)) this.label.outdate();
    });
    label.observe(this.trigger, everything);
    signal.addEventListener("abort", () => {
      observer.disconnect();
      label.disconnect();
    });
  }

  get isPanel(): boolean {
    return this.ground !== null;
  }

  protected enter(): () => void {
    return this.ground?.enter() ?? super.enter();
  }

  protected dropPrograms(gl: WebGL2RenderingContext): void {
    glassPrograms.drop(gl);
    contentPrograms.drop(gl);
    groundPrograms.drop(gl);
  }

  protected releaseGl(gl: WebGL2RenderingContext): void {
    this.ground?.release();
    this.gridTexture.release(gl);
    this.rows.release(gl);
    this.label.release(gl);
  }

  private advance(now: number): boolean {
    const { morph, jelly, mark, ink, options } = this;
    const dt = this.tick(now);
    if (this.morphing && morph.advance(dt)) this.morphing = false;
    if (morph.outOfSight && !this.outOfSight) {
      this.outOfSight = true;
      options.onOutOfSight?.();
    }
    if (!this.morphing && !morph.expanded) this.collapse();
    ink.dark.advance(dt);
    mark.advance(dt);
    jelly.advance(dt);
    return this.morphing || !jelly.isSettled || !mark.isSettled || !ink.dark.isSettled;
  }

  render(frame: GlassLayerFrame): boolean {
    const { ctx, options, morph, ink, element } = this;
    const { gl, vertexShader } = frame;
    const triggerRect = this.trigger.getBoundingClientRect();
    const panelRect = element.getBoundingClientRect();
    const sides = [triggerRect.width, triggerRect.height, panelRect.width, panelRect.height];
    // The panel waits far off the page until it has been measured.
    if (!ctx || Math.min(...sides) < 1 || Math.min(panelRect.left, panelRect.top) < -1000) return false;

    this.adopt(gl);
    const look = options.look ?? NEUTRAL_LOOK;
    const content = contentPrograms.get(gl, vertexShader);
    const glass = glassPrograms.pick(gl, vertexShader, look.styled);
    if (!glass || !content.ready) return options.open;
    if (!morph.pose && !this.pageBehind(frame, panelRect)) return false;

    const d = Math.min(frame.dpr, MAX_DENSITY);
    const trigger = Box.ofRect(triggerRect, d);
    const panel = Box.ofRect(panelRect, d);
    const radius = (options.cornerRadius ?? CORNER_RADIUS) * d;
    if (morph.pose) {
      morph.follow(trigger, panel, radius);
    } else {
      morph.start(trigger, panel, radius, d);
      if (options.open) this.turn(true);
      if (element.dataset.glassMode === "frost") this.morphing = !morph.advance(LONG_AGO);
    }
    const running = this.advance(frame.now) || !glass.settled;
    if (!running) this.lastNow = 0;
    const { pose } = morph;
    if (!pose) return running;
    const veil = this.moveVeil(clamp01(pose.progress));
    if (!morph.expanded && !this.morphing && pose.progress < 0.01) {
      ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      // React removes the panel a frame or more after `onCollapsed`. Without a mode it would show again until then.
      this.showAs("gl-morph");
      return false;
    }

    const page = this.pageBehind(frame, panelRect);
    if (!page) return running;
    // Only what darkens the page is known to help the text or to harm it.
    const read = ink.read(frame, page, panelRect, options, true, veil.isBlack ? veil.most : 0);
    if (!read) return true;
    const scrim = over(read, veil.now);
    this.paint(gl, d, pose);

    const dark = clamp01(ink.dark.value);
    const place = keyOf(1, panelRect.left, panelRect.top, panelRect.width, panelRect.height);
    const key = [place, page.version, this.version, d, keyOf(3, dark, scrim[3]), this.ground?.use].join();
    if (!running && key === this.drawnKey) return ink.waiting;
    this.drawnKey = running ? "" : key;

    const viewport = Box.ofEdges(0, 0, Math.round(window.innerWidth * d), Math.round(window.innerHeight * d));
    const around = trigger.around(panel);
    const surface = around.grown((FIELD_MARGIN + CANVAS_MARGIN) * d).within(viewport);
    if (isEmpty(surface)) return running;
    placeCanvas(this.canvas, surface.width, surface.height, {
      left: surface.left / d,
      top: surface.top / d,
      width: surface.width / d,
      height: surface.height / d,
    });

    const away = [panel.x < trigger.x ? -1 : 1, panel.y < trigger.y ? -1 : 1];
    const give = (options.jelly ?? 1) * this.feel.elasticity;
    const shown = this.jelly.deform(pose.panel, away[0], away[1], d, give);
    const longest = Math.max(around.width, around.height) + 2 * FIELD_MARGIN * d;
    const corners = cornersOf(this.triggerStyle, triggerRect, d);
    const shape = this.outline(gl, pose, shown, corners, Math.max(FINEST_CELL * d, longest / CELLS));
    const seen: MenuFrame = { pose, shown, trigger, panel, surface, shape, density: d, dark };

    this.drawGlass(frame, glass.programs, page, seen, scrim, look);
    gl.enable(gl.BLEND);
    // Joined to its trigger there is only so much of this glass at every pixel, and no more of what is on it.
    gl.blendFunc(shape.lobe ? gl.DST_ALPHA : gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.drawContent(frame, content, seen);
    gl.disable(gl.BLEND);
    // On its way a picture shows all that is on it.
    if (!this.morphing) this.ground?.keep(frame, page, surface, d, veil.now);
    frame.present(ctx, surface.width, surface.height);
    return running || ink.waiting;
  }

  private moveVeil(share: number): { readonly now: RgbaTuple; readonly most: number; readonly isBlack: boolean } {
    const { veil } = this.options;
    if (!veil) return NO_VEIL;
    veil.style.opacity = share.toFixed(4);
    const { r, g, b, alpha } = parseCssColor(getComputedStyle(veil).backgroundColor) ?? { r: 0, g: 0, b: 0, alpha: 0 };
    return { now: [r / 255, g / 255, b / 255, alpha * share], most: alpha, isBlack: r + g + b === 0 };
  }

  /** Paints the rows, and the trigger's label while it can be seen. */
  private paint(gl: WebGL2RenderingContext, density: number, pose: MorphPose): void {
    const { element, scratch, ink } = this;
    const { dataset } = element;
    const wake = () => this.wake();
    // GL mode comes first: the CSS fallback's surface and hover row must not be baked in. The second
    // attribute shows the rows that GL mode hides.
    const mode = this.morphing ? "gl-morph" : "gl";
    if (dataset.glassMode !== mode) dataset.glassMode = mode;
    if (this.rows.isStale(element, density, String(ink.polarity))) {
      dataset.glassRasterizing = "true";
      try {
        this.rows.paint(gl, scratch, element, density, wake);
      } finally {
        delete dataset.glassRasterizing;
      }
    }
    const labelShows = pose.triggerAlpha > 0.001 || (this.pours && pose.union > 0.001);
    if (labelShows && this.label.isStale(this.trigger, density, turnsOf(this.trigger))) {
      this.label.paint(gl, scratch, this.trigger, density, wake);
    }
  }

  private outline(
    gl: WebGL2RenderingContext,
    pose: MorphPose,
    shown: Box,
    corners: readonly [x: number, y: number],
    cell: number,
  ): GlassShape {
    const { grid, gridTexture: texture } = this;
    const { radius, neck, union } = pose;
    const box = this.pours && union > 0 ? pose.trigger : null;
    // On a panel a button is only a fill.
    const under = this.trigger.matches(".sklo-glass-surface") ? undefined : pose.under;
    const smooth = grid.update(shown, radius, box, Math.min(...corners), neck, cell, pose.side);
    if (smooth) texture.upload(gl, grid);
    return {
      box: shown,
      radius: [radius, radius],
      lobe: box ? { box, neck, radius: corners, union, under } : undefined,
      field: smooth ? { grid, texture } : null,
    };
  }

  /** A panel that only fades has none of the trigger's glass, and neither has one whose trigger isn't glass. */
  private get pours(): boolean {
    return this.options.glassTrigger !== false && !this.morph.fades;
  }

  private drawGlass(
    frame: GlassLayerFrame,
    program: GlProgram,
    page: PageTexture,
    seen: MenuFrame,
    scrim: RgbaTuple,
    look: GlassLook,
  ): void {
    const { options } = this;
    const { pose, shown, shape, surface, density: d, dark } = seen;
    // Back in its trigger it is glass of that size.
    const { box, union = 0 } = shape.lobe ?? { box: shown };
    const width = Math.max(shown.width, box.width * union) / d;
    const height = Math.max(shown.height, box.height * union) / d;
    const { x, y, amount } = this.jelly.light.sample;
    const lit = amount * pose.progress * touchLightGain(width, height);
    const piece = {
      page,
      surface,
      density: d,
      shape,
      area: seen.trigger.around(seen.panel).grown(FIELD_MARGIN * d),
      glass: options.glass,
      look,
      width,
      height,
      dark,
      scrim,
      touch: [x, y, FINGER_REACH * d, lit] as const,
      clarity: pose.clarity,
      opacity: this.pours ? 1 : pose.progress,
    };
    drawGlass(frame, program, piece, () => frame.target(surface.width, surface.height));
  }

  /** The rows, stretched with the glass, and the trigger's label under it; its rim bends both. */
  private drawContent(frame: GlassLayerFrame, program: GlProgram, seen: MenuFrame): void {
    const { options, morphing, morph } = this;
    const { pose, shown, trigger, panel, surface, shape, density: d } = seen;
    const { texture: rows } = this.rows;
    const { texture: label } = this.label;
    // Of an image drawn at `scale`, in the px of the canvas.
    const blur = (px: number, scale = 1) => radiusToSigma((px * (options.morphBlur ?? 1)) / scale) * scale;

    startPass(program, surface, d);
    bindShape(program, 2, shape, frame.blank);
    program.set("uWarp", morphing ? 1 : 0);
    program.set("uLens", pose.lens, -pose.bend * Math.min(options.glass?.refraction ?? 1, 1));

    // The rows zoom about the middle of the panel.
    const scaleX = (shown.width / panel.width) * pose.zoom;
    const scaleY = (shown.height / panel.height) * pose.zoom;
    const rowsBlur = Math.hypot(blur(pose.rowsBlur, Math.max(Math.min(scaleX, scaleY), 0.25)), blur(pose.blur));
    program
      .sample("uRows", 0, rows.texture ?? frame.blank)
      .set("uRowsMap", shown.x - (panel.width * scaleX) / 2, shown.y - (panel.height * scaleY) / 2, scaleX, scaleY)
      .set("uRowsBlur", rowsBlur)
      // The settled panel shows the page's own rows, which stay sharp, over the plate.
      .set("uRowsAlpha", rows.texture ? pose.rowsAlpha : 0, morphing || !morph.expanded ? 1 : 0);

    // The trigger stays where it is, and its label is as sharp under the menu's glass as beside it. Only a panel that
    // lies over it once open blurs it out as they part, and one that has none of its glass.
    const isBeside = shape.lobe !== undefined && isEmpty(trigger.within(panel));
    const over = isBeside ? 0 : 1 - (shape.lobe?.union ?? 0);
    program
      .sample("uTrigger", 1, label.texture ?? frame.blank)
      .set("uTriggerMap", trigger.left, trigger.top, 1, 1)
      .set("uTriggerBlur", blur(pose.blur) * over)
      .set("uTriggerAlpha", label.texture && morphing ? lerp(1, pose.triggerAlpha, over) : 0);

    this.placePlate(program, seen, rowsBlur, Math.min(scaleX, scaleY));
    program.draw();
  }

  /** The plate lies in the coordinates of the rows, which are `scale` times as large on the glass. */
  private placePlate(program: GlProgram, { panel, density: d, dark }: MenuFrame, blur: number, scale: number): void {
    const { shape, opacity: alpha } = this.mark;
    const left = shape.inset * d;
    const right = Math.max(panel.width - left, left + 1);
    const [top, bottom] = [shape.top * d, shape.bottom * d];
    const { x, amount } = this.jelly.light.sample;
    const [most, least] = PLATE_ALPHA[dark < 0.5 ? "light" : "dark"];
    const even = (most + least) / 2;
    const near = even + (most - even) * amount;
    const far = even + (least - even) * amount;
    program
      .set("uPlate", left, top, right, bottom)
      .set("uPlateLight", clamp(x - panel.left, left, right), (top + bottom) / 2, (right - left) * PLATE_REACH)
      .set("uPlateInk", dark < 0.5 ? 0 : 1, near * alpha, far * alpha)
      .set("uPlateSoft", Math.max(1, blur) / Math.max(scale, 1e-4));
  }
}
