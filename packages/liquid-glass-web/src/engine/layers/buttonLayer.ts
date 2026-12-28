/**
 * Buttons: glass that lights up under a finger, swells and gives. Other things that are one piece of glass
 * are made of the same: they say what else they look like in `outline` and `shade`.
 */

import { NEUTRAL_LOOK } from "../../core/look.ts";
import { clamp } from "../../core/math.ts";
import type { RgbaTuple } from "../../core/squircle.ts";
import { FINGER_REACH, TouchDriver } from "../touch.ts";
import type { GlassLayerFrame } from "../glassEngine.ts";
import { Box, isEmpty } from "../primitives.ts";
import type { LegibilityPolarity } from "../../core/legibility.ts";
import { PanelGround, groundPrograms } from "../ground.ts";
import { drawGlass, glassPrograms, type GlassShape } from "./glass.ts";
import { AdaptiveInk, ControlLayer, isOffscreen, keyOf, MAX_DENSITY, type LayerOptions } from "./shared.ts";

export interface ButtonLayerOptions extends LayerOptions {
  /** Whether it answers to a finger (default true). */
  readonly interactive?: boolean;
  /** Whether it swells under one (default true). */
  readonly pressCompression?: boolean;
  /** Whether other controls lie on it. */
  readonly holds?: boolean;
}

/** CSS px that a shadow, or only the line around the glass, takes up beside it. */
const SHADOW_REACH = 52;
const EDGE_REACH = 12;
/** Glass smaller than this casts no shadow. */
const SHADOW_SIZE = 60;

export class ButtonLayer extends ControlLayer<ButtonLayerOptions> {
  protected readonly ink: AdaptiveInk;
  private ground: PanelGround | null = null;

  private touch: TouchDriver | null = null;
  /** Leaves a press alone that is for something on it, such as text. */
  isStill = false;

  constructor(element: HTMLElement, canvas: HTMLCanvasElement, options: ButtonLayerOptions) {
    super(element, canvas, options);
    this.ink = new AdaptiveInk(element, options.foreground);
  }

  setOptions(next: ButtonLayerOptions): void {
    this.options = next;
    this.version += 1;
    this.followTouch();
    this.wake();
  }

  destroy(): void {
    super.destroy();
    this.ink.leave();
  }

  protected listen(signal: AbortSignal): void {
    this.followTouch();
    signal.addEventListener("abort", () => {
      this.touch?.destroy();
      this.touch = null;
    });
  }

  get isPanel(): boolean {
    return this.options.holds === true;
  }

  protected enter(): () => void {
    if (!this.isPanel) return super.enter();
    this.ground = new PanelGround(this.element, this.isAbove);
    return this.ground.enter();
  }

  protected dropPrograms(gl: WebGL2RenderingContext): void {
    glassPrograms.drop(gl);
    if (this.ground) groundPrograms.drop(gl);
  }

  protected releaseGl(_gl: WebGL2RenderingContext): void {
    this.ground?.release();
  }

  private followTouch(): void {
    const { interactive = true, pressCompression = true } = this.options;
    if (!interactive) {
      this.touch?.destroy();
      this.touch = null;
      return;
    }
    this.touch ??= new TouchDriver(this.element, () => this.wake(), () => !this.isStill);
    this.touch.setFeel(this.feel, pressCompression);
  }

  /** The corners as CSS rounds them, stretched along with the element. */
  private radius(rect: DOMRect, density: number): [x: number, y: number] {
    const [width, height] = this.layoutSize();
    const short = Math.min(width, height);
    const css = this.style.borderTopLeftRadius || "0px";
    const given = Number.parseFloat(css) || 0;
    const radius = clamp(/^[^ ]+%/.test(css) ? (given / 100) * short : given, 0, short / 2);
    return [(radius * rect.width * density) / width, (radius * rect.height * density) / height];
  }

  /** The shape of the glass, whose box is that of the element. */
  protected outline(_gl: WebGL2RenderingContext, box: Box, radius: readonly [number, number], _density: number): GlassShape {
    return { box, radius };
  }

  /** How much darker than it says the page behind it is, or is about to be, 0..1. */
  protected get dim(): number {
    return 0;
  }

  /** What tells one shape or shade from another on the same place. */
  protected get state(): string {
    return "";
  }

  /** Whether nothing of it can be seen. */
  protected isOut(rect: DOMRect, margin: number): boolean {
    return isOffscreen(rect, margin, margin);
  }

  /** The ink it has to have, whatever is behind it. */
  protected get fixedInk(): LegibilityPolarity | null {
    return null;
  }

  /** How dark the page around it is right now, 0..1. */
  protected get shadeAround(): number {
    return 0;
  }

  /** What lies over the page in the glass. `scrim` is what its text needs. */
  protected shade(scrim: RgbaTuple): RgbaTuple {
    return scrim;
  }

  render(frame: GlassLayerFrame): boolean {
    const { element, ctx, options, ink, touch } = this;
    const { gl, now } = frame;
    const d = Math.min(frame.dpr, MAX_DENSITY);
    this.adopt(gl);
    touch?.advance(now);
    ink.dark.advance(this.tick(now));
    let moving = touch?.active === true || !ink.dark.isSettled;
    if (!moving) this.lastNow = 0;

    const rect = element.getBoundingClientRect();
    const { look = NEUTRAL_LOOK, glass } = options;
    const [width, height] = this.layoutSize();
    const shaded = Math.min(width, height) > SHADOW_SIZE || look.shadow > 0;
    const margin = shaded ? SHADOW_REACH : EDGE_REACH;
    if (!ctx || isEmpty(rect) || this.isOut(rect, margin)) return moving;
    // Before the page is there, so that the compiler runs while that is being read.
    const picked = glassPrograms.pick(gl, frame.vertexShader, look.styled);
    const page = this.pageBehind(frame, rect);
    if (!page) return moving;
    if (!picked) return true;

    const { fixedInk } = this;
    const read = fixedInk ? ink.follow(fixedInk) : ink.read(frame, page, rect, options, false, this.dim);
    if (!read) return true;
    const scrim = this.shade(read);
    moving ||= !picked.settled || !ink.dark.isSettled || ink.waiting;
    const { x, y, amount } = touch?.light ?? { x: 0, y: 0, amount: 0 };
    const key = [
      this.version,
      this.state,
      this.ground?.use,
      picked.styled,
      page.version,
      keyOf(1, rect.left, rect.top, rect.width, rect.height, ...(amount > 0.001 ? [x, y] : [])),
      keyOf(3, ink.dark.value, amount, scrim[3], d),
    ].join();
    if (key === this.drawnKey) return moving;
    this.drawnKey = key;

    const shape = this.outline(gl, Box.ofRect(rect, d), this.radius(rect, d), d);
    const { box, lobe } = shape;
    const { left, right } = lobe ? box.around(lobe.box) : box;
    const surface = this.fitCanvas(rect, margin, margin, d, lobe ? { left: left / d, right: right / d } : rect);
    const lit = [x * d, y * d, FINGER_REACH * d, amount] as const;
    const piece = { page, surface, density: d, shape, glass, look, width, height, dark: ink.dark.value, scrim, touch: lit };
    drawGlass(frame, picked.programs, piece, () => frame.target(surface.width, surface.height));
    this.ground?.keep(frame, page, surface, d, [0, 0, 0, this.shadeAround]);
    frame.present(ctx, surface.width, surface.height);
    this.showAs("gl");
    return moving;
  }
}
