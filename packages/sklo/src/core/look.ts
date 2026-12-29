/**
 * How far a config departs from its variant's defaults.
 *
 * The material works out bezel, light, rim and shadow from the size of the glass. `optics`,
 * `shapeProfile` and `motion` steer that instead of replacing it: an option left at its default is
 * exactly neutral, and one that isn't acts in proportion to how far it moved.
 */

import { clamp } from "./math.ts";
import { GLASS_MOTION_PRESETS, type ResolvedGlassMotion } from "./motion.ts";
import { buildClampTable, type GlassShapeProfile } from "./optics.ts";
import { GLASS_VARIANTS, type ResolvedGlassConfig } from "./presets.ts";
import { AnalyticalSpringSpec } from "./spring.ts";

/** Multipliers on the lens the material picked for a size (1 = its own). */
export interface LensLook {
  readonly bezel: number;
  readonly pull: number;
}

/** Saturation, brightness and contrast of what is seen through the glass (1 = unchanged). */
export type GlassTone = readonly [saturate: number, brightness: number, contrast: number];

export interface GlassLook {
  /** Whether `style` or `loupe` says anything; if not, the default shaders draw this glass. */
  readonly styled: boolean;
  /**
   * `mat4 uStyle` of the styled shaders, column by column:
   * tone and bezel curve; light axis, wrap and focus; specular, back bounce, shade and rim tint;
   * shadow, ring and whether the ring is light. Shade, shadow and ring go through `steer()`.
   */
  readonly style: Float32Array;
  readonly tone: GlassTone;
  /** Extra tint at the rim (0 = none). */
  readonly rimTint: number;
  /** Lens of the glass itself. */
  readonly lens: LensLook;
  /** Lens of the droplet a tab bar, slider or switch lifts. */
  readonly loupe: LensLook;
  /** Fold-free floor for the surface lens. */
  readonly minJacobian: number;
  /** Colour fringe of the lifted tab lens (1 = the material's own). */
  readonly fringe: number;
  readonly shade: number;
  readonly shadow: number;
}

const PROFILE_INDEX: Readonly<Record<GlassShapeProfile, number>> = { circle: 0, c2squircle: 1, squircle: 2 };
const NEUTRAL_STYLE = [1, 1, 1, 0, 0, -1, 0.5, 1, 1, 1, 0, 0, 0, 0, 0, 0];
const MAX_WRAP = 0.92;

/** Neutral look, for glass drawn without a config. */
export const NEUTRAL_LOOK: GlassLook = {
  styled: false,
  style: new Float32Array(NEUTRAL_STYLE),
  tone: [1, 1, 1],
  rimTint: 0,
  lens: { bezel: 1, pull: 1 },
  loupe: { bezel: 1, pull: 1 },
  minJacobian: GLASS_VARIANTS.regular.minJacobian,
  fringe: 1,
  shade: 0,
  shadow: 0,
};

const ratio = (value: number, seed: number): number => (value === seed ? 1 : value / seed);

/** Below its default an alpha fades out what the material draws (-1 = gone); above, it adds to it. */
const departure = (value: number, seed: number): number => (value < seed ? value / seed - 1 : value - seed);

/** `base` steered by a `departure()`. GLSL `steer()` does the same. */
export const steer = (base: number, by: number): number => base * (1 + Math.min(by, 0)) + Math.max(by, 0);

/** Farthest a bezel moves the image (CSS px), from Snell's law. */
const reachOf = (bezel: number, thickness: number, ior: number, minJacobian: number): number =>
  buildClampTable({ bezel, thickness, ior, minJacobian, profile: "circle" }).dMax;

const looks = new WeakMap<ResolvedGlassConfig, GlassLook>();

export function resolveLook(config: ResolvedGlassConfig): GlassLook {
  const known = looks.get(config);
  if (known) return known;
  const seed = GLASS_VARIANTS[config.variant];

  const lensOf = (bezel: number, thickness: number, seedBezel: number, seedThickness: number): LensLook => {
    const untouched =
      bezel === seedBezel &&
      thickness === seedThickness &&
      config.ior === seed.ior &&
      config.minJacobian === seed.minJacobian;
    if (untouched) return NEUTRAL_LOOK.lens;
    const reach = reachOf(bezel, thickness, config.ior, config.minJacobian);
    return {
      bezel: ratio(bezel, seedBezel),
      pull: reach / reachOf(seedBezel, seedThickness, seed.ior, seed.minJacobian),
    };
  };
  const loupe = lensOf(config.loupeBezel, config.loupeThickness, seed.loupeBezel, seed.loupeThickness);

  const tone: GlassTone = [
    ratio(config.saturate, seed.saturate),
    ratio(config.brightness, seed.brightness),
    ratio(config.contrast, seed.contrast),
  ];
  const turn = ((config.lightAngleDeg - seed.lightAngleDeg) * Math.PI) / 180;
  const rimTint = Math.max(0, config.rimAlphaMin - seed.rimAlphaMin);
  const shade = departure(config.shadeColor.a, seed.shadeColor.a);
  const shadow = departure(config.shadowAlpha, seed.shadowAlpha);
  // A light ring is not something the material draws, so it carries its own alpha.
  const ring = config.edgeRingLight ? config.edgeRingAlpha : departure(config.edgeRingAlpha, seed.edgeRingAlpha);

  const style = new Float32Array([
    ...tone,
    PROFILE_INDEX[config.profile] ?? 0,
    turn === 0 ? 0 : Math.sin(turn),
    turn === 0 ? -1 : -Math.cos(turn),
    clamp(0.5 * (seed.lightLift / config.lightLift), 0, MAX_WRAP),
    ratio(config.lightExponent, seed.lightExponent),
    ratio(config.highlightColor.a, seed.highlightColor.a),
    ratio(config.backBounce, seed.backBounce),
    shade,
    rimTint,
    shadow,
    ring,
    config.edgeRingLight ? 1 : 0,
    0,
  ]);

  const loupePull = loupe.pull * ratio(config.loupeStrength, seed.loupeStrength);

  const look: GlassLook = {
    styled: loupe.bezel !== 1 || loupePull !== 1 || style.some((v, i) => v !== NEUTRAL_LOOK.style[i]),
    style,
    tone,
    rimTint,
    lens: lensOf(config.bezel, config.thickness, seed.bezel, seed.thickness),
    loupe: { bezel: loupe.bezel, pull: loupePull },
    minJacobian: config.minJacobian,
    fringe: ratio(config.loupeDispersion, seed.loupeDispersion),
    shade,
    shadow,
  };
  looks.set(config, look);
  return look;
}

/** What GLSL `styledTone` does to a color, for 0..255 channels. */
export function applyTone(
  rgb: readonly [number, number, number],
  [saturate, brightness, contrast]: GlassTone,
): [number, number, number] {
  const luma = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  const channel = (c: number): number =>
    clamp(((luma + (c - luma) * saturate - 127.5) * contrast + 127.5) * brightness, 0, 255);
  return [channel(rgb[0]), channel(rgb[1]), channel(rgb[2])];
}

/** The least damping `bounce` can leave a spring that wasn't looser to begin with. */
const MIN_DAMPING = 0.35;

/**
 * `motion` applied to the engine's own springs. `response` sets the pace of a control's clock, so
 * springs and scripted delays keep their timing relative to each other; `bounce` loosens or
 * tightens every spring that overshoots and leaves the critically damped ones alone.
 */
export class SpringFeel {
  /** Clock divisor: below 1 is quicker than the default. */
  readonly pace: number;
  readonly elasticity: number;
  private readonly bounce: number;
  private readonly tuned = new WeakMap<AnalyticalSpringSpec, AnalyticalSpringSpec>();

  constructor({ response, bounce, elasticity }: Pick<ResolvedGlassMotion, "response" | "bounce" | "elasticity">) {
    this.pace = ratio(response, GLASS_MOTION_PRESETS.snappy.response);
    this.bounce = bounce;
    this.elasticity = elasticity;
  }

  /** `spec` with this bounce. */
  of(spec: AnalyticalSpringSpec): AnalyticalSpringSpec {
    const usual = GLASS_MOTION_PRESETS.snappy.bounce;
    if (this.bounce === usual || spec.dampingRatio >= 1) return spec;
    let tuned = this.tuned.get(spec);
    if (!tuned) {
      const own = 1 - spec.dampingRatio;
      const damping =
        this.bounce < usual
          ? 1 - own * (this.bounce / usual)
          : Math.max(1 - own - (this.bounce - usual), Math.min(spec.dampingRatio, MIN_DAMPING));
      tuned = new AnalyticalSpringSpec(damping, spec.response);
      this.tuned.set(spec, tuned);
    }
    return tuned;
  }
}

const feels = new WeakMap<ResolvedGlassMotion, SpringFeel>();

export function springFeel(motion: ResolvedGlassMotion): SpringFeel {
  let feel = feels.get(motion);
  if (!feel) {
    feel = new SpringFeel(motion);
    feels.set(motion, feel);
  }
  return feel;
}

export const NEUTRAL_FEEL = new SpringFeel(GLASS_MOTION_PRESETS.snappy);
