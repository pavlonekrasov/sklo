/**
 * The shape of the glass: rounded boxes with continuous corners, and how two of them run together.
 * `GLSL_SHAPE` is the same geometry on the GPU, with the reasoning behind it.
 */

import { clamp01, lerp } from "./math.ts";

/** The radius of a plain round corner, measured in the reach of the continuous one that replaces it. */
const ARC = 1 / 1.5286649465560913;

export interface FieldSample {
  /** Signed distance in px (< 0 inside, > 0 outside). */
  readonly distance: number;
  /** Outward gradient / normal X. */
  readonly nx: number;
  /** Outward gradient / normal Y. */
  readonly ny: number;
}

export type RgbaTuple = readonly [r: number, g: number, b: number, a: number];

/** A rounded box to sample at many points. `sampleAt` writes to the fields, so it allocates nothing. */
export class Squircle implements FieldSample {
  distance = 0;
  nx = 0;
  ny = 0;
  private x = 0;
  private y = 0;
  private halfW = 0;
  private halfH = 0;
  /** How far a corner reaches along its sides; 0 for a square one. */
  private reach = 0;
  /** Corners with two radii are circular in a space squashed by these. */
  private squashX = 1;
  private squashY = 1;
  /** 1 where the side is too short for an eased corner, so that it is a plain arc. */
  private tightX = 0;
  private tightY = 0;

  place(
    box: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
    radiusX: number,
    radiusY = radiusX,
  ): this {
    this.x = box.x;
    this.y = box.y;
    this.halfW = box.width / 2;
    this.halfH = box.height / 2;
    const radius = Math.min(radiusX, radiusY);
    this.reach = radius > 1e-6 ? radius / ARC : 0;
    if (this.reach === 0) return this;
    this.squashX = radius / radiusX;
    this.squashY = radius / radiusY;
    this.tightX = clamp01((1 - (this.halfW * this.squashX) / this.reach) / (1 - ARC));
    this.tightY = clamp01((1 - (this.halfH * this.squashY) / this.reach) / (1 - ARC));
    return this;
  }

  sampleAt(px: number, py: number): this {
    const { halfW, halfH, reach } = this;
    const x = px - this.x;
    const y = py - this.y;
    let sideX = Math.abs(x) - halfW;
    let sideY = Math.abs(y) - halfH;
    let squashX = 1;
    let squashY = 1;
    this.distance = Math.max(sideX, sideY);
    if (reach > 0) {
      ({ squashX, squashY } = this);
      const atX = 1 + (sideX * squashX) / reach;
      const atY = 1 + (sideY * squashY) / reach;
      const start = (1 - ARC) * Math.max(this.tightX, this.tightY);
      sideX = atX - start;
      sideY = atY - start;
      this.distance = reach * (this.corner(atX, atY) - 1 + Math.min(Math.max(sideX, sideY), 0));
    }

    let nx = sideX > sideY ? 1 : 0;
    let ny = 1 - nx;
    if (reach > 0 && Math.max(sideX, sideY) > 0) {
      nx = Math.max(sideX, 0);
      ny = Math.max(sideY, 0);
      const length = Math.hypot(nx, ny);
      nx /= length;
      ny /= length;
    }
    if (x < 0) nx = -nx;
    if (y < 0) ny = -ny;
    this.nx = nx * squashX;
    this.ny = ny * squashY;
    return this;
  }

  /** Distance from the start of the corner, in reaches: 1 on the edge. */
  private corner(atX: number, atY: number): number {
    const zx = Math.max(atX, 0);
    const zy = Math.max(atY, 0);
    const t = Math.min(zx, zy) / Math.max(zx, zy, 1e-6);
    const r = Math.hypot(zx, zy);
    const bulge = t * t * (0.268531 + t * (1.26803 + t * (-3.64122 + t * (3.15601 - 0.926054 * t))));
    const eased = r + 1 - 1 / (1 - bulge * Math.min(r, 1));
    const arc = 1 - ARC + Math.hypot(Math.max(atX - 1 + ARC, 0), Math.max(atY - 1 + ARC, 0));
    const towardsY = zy > zx ? Math.max(t - 0.5, 0) : Math.min(1.5 - t, 1);
    return lerp(eased, arc, lerp(this.tightX, this.tightY, towardsY));
  }
}

/**
 * How two shapes run together at a point: b's share, and how far the bridge between them bulges out.
 * Only edges that face each other are bridged, so sides that line up stay straight.
 */
export function meet(a: FieldSample, b: FieldSample, spacing: number): [share: number, bulge: number] {
  const lengths = Math.hypot(a.nx, a.ny) * Math.hypot(b.nx, b.ny) || 1;
  const reach = spacing * clamp01(0.5 - (0.5 * (a.nx * b.nx + a.ny * b.ny)) / lengths);
  if (reach < 1e-4) return [b.distance < a.distance ? 1 : 0, 0];
  const share = clamp01(0.5 + (0.5 * (a.distance - b.distance)) / reach);
  return [share, reach * share * (1 - share)];
}
