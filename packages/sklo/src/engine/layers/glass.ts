/** The glass that buttons, tab bars, segmented controls and menus are made of: one shader for all. */

import type { GlassLook } from "../../core/look.ts";
import { radiusToSigma, resolveSurfaceOptics } from "../../core/material.ts";
import { clamp01 } from "../../core/math.ts";
import type { RgbaTuple } from "../../core/squircle.ts";
import { FRAG_GLASS } from "../../shaders/glass.ts";
import { ADDED_RANGE, type FieldTexture, type GaussianField } from "../gaussianField.ts";
import type { GlassLayerFrame } from "../glassEngine.ts";
import { bindPage, type PageTexture } from "../page/backdrop.ts";
import { Box, GlProgram, StyledPrograms } from "../primitives.ts";
import { boxUniform, resolveTint, startPass, type GlassMaterial } from "./shared.ts";

export const glassPrograms = new StyledPrograms(
  (gl, vertex, variant) => new GlProgram(gl, vertex, variant(FRAG_GLASS)),
);

/** The outline of the glass, device px. */
export interface GlassShape {
  readonly box: Box;
  /** One that is stretched has corners with two. */
  readonly radius: readonly [x: number, y: number];
  /** Another box that it runs together with, and how far apart the two still join. */
  readonly lobe?: {
    readonly box: Box;
    readonly neck: number;
    /** Round, unless it says otherwise. */
    readonly radius?: readonly [x: number, y: number];
    /**
     * Of one that draws itself, as the trigger of a menu does: how much the two are one piece of glass, 0..1.
     * What is only the lobe is left out then.
     */
    readonly union?: number;
    /** And if it has no glass of its own: how much of this is under all of it, 0..1. */
    readonly under?: number;
  };
  /** The two joined smoothly, while they are. */
  readonly field?: { readonly grid: GaussianField; readonly texture: FieldTexture } | null;
}

/** One piece of glass on one frame. */
export interface GlassPiece {
  readonly page: PageTexture;
  /** What the canvas covers of the viewport, device px. */
  readonly surface: Box;
  readonly density: number;
  readonly shape: GlassShape;
  /** All that it may take up while it moves; its box, if it is always the same. */
  readonly area?: Box;
  readonly glass?: GlassMaterial;
  readonly look: GlassLook;
  /** Its size at rest, CSS px: a larger piece has a deeper lens and a deeper shadow. */
  readonly width: number;
  readonly height: number;
  /** 0 light to 1 dark. */
  readonly dark: number;
  readonly scrim: RgbaTuple;
  /** Where a finger is and how far its light reaches, in device px, and how strong that is. */
  readonly touch?: readonly [x: number, y: number, reach: number, amount: number];
  /** 0 frosted to 1 clear. */
  readonly clarity?: number;
  readonly opacity?: number;
}

const NO_TOUCH = [0, 0, 1, 0] as const;
const FRINGE = 0.16;
/** CSS px around the glass that its rim may show, on top of what the blur reaches. */
const FROST_MARGIN = 16;

const premultiplied = ([r, g, b, a]: RgbaTuple): RgbaTuple => [r * a, g * a, b * a, a];

/** For every program that includes `GLSL_BODY`. */
export function bindShape(program: GlProgram, unit: number, shape: GlassShape, blank: WebGLTexture): void {
  const { box, radius, lobe, field } = shape;
  program.set("uBody", ...boxUniform(box)).set("uBodyRadius", ...radius);
  const round = lobe ? Math.min(lobe.box.width, lobe.box.height) / 2 : -1;
  program.set("uLobeRadius", ...(lobe?.radius ?? [round, round])).set("uUnion", lobe?.union ?? 0).set("uUnder", lobe?.under ?? -1);
  if (lobe) program.set("uLobe", ...boxUniform(lobe.box)).set("uNeck", lobe.neck);
  program.sample("uField", unit, field?.texture.texture ?? blank);
  if (!field) {
    program.set("uFieldSize", 0, 0, 0, 0);
    return;
  }
  const { grid, texture } = field;
  program
    .set("uFieldMap", 0.5 - grid.originX / grid.step, 0.5 - grid.originY / grid.step, 1 / grid.step)
    .set("uFieldSize", grid.width, grid.height, 1 / texture.width, 1 / texture.height)
    .set("uFieldRange", grid.range, ADDED_RANGE);
}

/** Draws glass into the target that `aim` binds. */
export function drawGlass(frame: GlassLayerFrame, program: GlProgram, piece: GlassPiece, aim: () => void): void {
  const { page, surface, density, shape, area = shape.box, look } = piece;
  const { width, height, dark, scrim, touch = NO_TOUCH, clarity = 0, opacity = 1 } = piece;
  const { variant = "regular", blur, refraction, dispersion = 0, tint } = piece.glass ?? {};
  const optics = resolveSurfaceOptics({
    widthCss: width,
    heightCss: height,
    variant,
    refraction,
    blurCss: blur,
    minJacobian: look.minJacobian,
    lens: look.lens,
  });
  const frosts = optics.frostShare > 0;
  if (frosts) {
    const sigma = radiusToSigma(optics.frostRadiusCss * density);
    // Past its edges the page has nothing to blur.
    const { x, y, w, h } = page.box;
    const all = Box.ofEdges(x * density, y * density, (x + w) * density, (y + h) * density);
    const seen = area.grown(Math.ceil(2 * sigma + FROST_MARGIN * density)).within(all);
    frame.frost.run(page, seen, sigma, density);
  }

  aim();
  startPass(program, surface, density);
  if (frosts) frame.frost.bind(program, 0);
  else program.sample("uFrost", 0, frame.blank);
  bindPage(program, 1, page, density);
  bindShape(program, 2, shape, frame.blank);
  program
    .fill("uStyle", 16, look.style)
    .set(
      "uLens",
      optics.bezelCss * density,
      optics.pullCss * (1 - 0.6 * clarity) * density,
      optics.softSigmaCss * density,
      optics.frostShare,
    )
    .set("uLook", optics.regular, clamp01(dark), optics.large)
    .set("uTint", ...premultiplied(resolveTint(tint) ?? [0, 0, 0, 0]))
    .set("uScrim", ...premultiplied(scrim))
    .set("uTouch", ...touch)
    .set("uFringe", FRINGE * clamp01(dispersion))
    .set("uClear", clarity)
    .set("uOpacity", opacity)
    .draw();
}
