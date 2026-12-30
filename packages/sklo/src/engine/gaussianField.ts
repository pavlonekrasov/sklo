/**
 * The outline of a menu while it pours out of its trigger: the union of the two boxes, blurred until
 * the neck between them is round. It is worked out on a coarse grid on the CPU, and the GPU reads it
 * from an RGBA8 texture, which every WebGL2 device can filter.
 *
 * A blur draws round shapes in, but the trigger draws its own edge, where that is. So only what the panel adds
 * to it is blurred: that is never less than nothing, and the outline leaves the trigger's without a corner.
 */

import { clamp01, lerp } from "../core/math.ts";
import { Squircle, meet } from "../core/squircle.ts";
import { createTexture, stepped, type Box } from "./primitives.ts";

/** Grid cells along the longer side, unless the step is locked. */
const MAX_CELLS = 64;
/** Weights below this don't show. */
const MIN_WEIGHT = 0.002;
const MAX_RADIUS = 16;
/** A cell is (distance, normal). */
const CHANNELS = 3;
/** The texture says exactly how much the panel adds to the trigger, up to this many px. */
export const ADDED_RANGE = 64;

/** The middle and one side of a Gaussian, `sigma` in cells. */
function halfGaussian(sigma: number): number[] {
  const radius = Math.min(Math.ceil(4 * sigma), MAX_RADIUS);
  const heights = Array.from({ length: radius + 1 }, (_, i) => Math.exp(-0.5 * (i / sigma) ** 2));
  const normalized = (half: number[]) => {
    const total = 2 * half.reduce((sum, h) => sum + h) - half[0];
    return half.map((h) => h / total);
  };
  return normalized(normalized(heights).filter((weight) => weight >= MIN_WEIGHT));
}

/** `buffer`, or a longer one if it is too short. */
const roomFor = (buffer: Float32Array<ArrayBuffer>, length: number): Float32Array<ArrayBuffer> =>
  buffer.length >= length ? buffer : new Float32Array(length);

/**
 * Blurs a grid along one axis. `from` has `lead` more cells than `to` before each row, `rowCells`
 * from one row to the next, and neighbours along the axis are `apart` cells from each other.
 */
function blurAxis(
  from: Float32Array,
  to: Float32Array,
  size: { readonly columns: number; readonly rows: number },
  layout: { readonly lead: number; readonly rowCells: number; readonly apart: number },
  kernel: readonly number[],
): void {
  const apart = layout.apart * CHANNELS;
  let out = 0;
  for (let row = 0; row < size.rows; row++) {
    let at = (layout.lead + row * layout.rowCells) * CHANNELS;
    for (const end = at + size.columns * CHANNELS; at < end; at++) {
      let sum = kernel[0] * from[at];
      for (let i = 1; i < kernel.length; i++) sum += kernel[i] * (from[at - i * apart] + from[at + i * apart]);
      to[out++] = sum;
    }
  }
}

export class GaussianField {
  /** Viewport px of the first cell, and from one cell to the next. */
  originX = 0;
  originY = 0;
  step = 1;
  width = 0;
  height = 0;
  /** Largest distance in the grid. */
  range = 1;
  /** Goes up with every update. */
  generation = 0;
  /** (distance, unit normal) for each cell, row by row. */
  cells = new Float32Array(0);
  /** How much further out the edge is than that of the trigger alone, for each cell. */
  added = new Float32Array(0);

  private readonly minStep: number;
  private readonly panel = new Squircle();
  private readonly trigger = new Squircle();
  private raw = new Float32Array(0);
  private between = new Float32Array(0);
  private bytes = new Uint8Array(0);

  constructor(minStep: number) {
    this.minStep = minStep;
  }

  /**
   * Returns false when there is nothing to smooth. A morph locks the step it started with: cells that
   * change size from frame to frame would make the edge shimmer. `side` is which way the panel lies from
   * the trigger (-1, 0 or 1 across and down): the blur adds nothing to the trigger's other side.
   */
  update(
    panel: Box,
    radius: number,
    trigger: Box | null,
    triggerRadius: number,
    smoothing: number,
    lockedStep = 0,
    side: readonly [x: number, y: number] = [0, 0],
  ): boolean {
    if (!(smoothing > 1e-6)) return false;
    const around = trigger ? panel.around(trigger) : panel;
    const bulge = trigger ? smoothing / 4 : 0; // of the neck, past both boxes
    const longest = Math.max(around.width, around.height) + 2 * bulge;
    const step = Math.max(this.minStep, lockedStep || Math.max(smoothing / 4, longest / MAX_CELLS));
    const kernel = halfGaussian(smoothing / step);
    if (kernel.length < 2) return false;

    this.step = step;
    this.originX = (Math.floor((around.left - bulge) / step) - 1) * step;
    this.originY = (Math.floor((around.top - bulge) / step) - 1) * step;
    const columns = Math.ceil((around.right + bulge - this.originX) / step) + 2;
    const rows = Math.ceil((around.bottom + bulge - this.originY) / step) + 2;
    this.width = columns;
    this.height = rows;

    // The blur reads `pad` cells beyond the grid on every side.
    const pad = kernel.length - 1;
    const wide = columns + 2 * pad;
    const tall = rows + 2 * pad;
    this.raw = roomFor(this.raw, wide * tall * CHANNELS);
    this.between = roomFor(this.between, columns * tall * CHANNELS);
    this.cells = roomFor(this.cells, columns * rows * CHANNELS);
    this.added = roomFor(this.added, columns * rows);

    this.panel.place(panel, Math.max(radius, 0.01));
    if (trigger) this.trigger.place(trigger, Math.max(triggerRadius, 0.01));
    this.fill(wide, tall, pad, trigger ? smoothing : 0);
    blurAxis(this.raw, this.between, { columns, rows: tall }, { lead: pad, rowCells: wide, apart: 1 }, kernel);
    blurAxis(
      this.between,
      this.cells,
      { columns, rows },
      { lead: pad * columns, rowCells: columns, apart: columns },
      kernel,
    );
    if (trigger) this.addToTrigger(trigger, side, pad, wide);
    else this.added.fill(0);
    this.finish();
    this.generation += 1;
    return true;
  }

  /**
   * The panel alone, or, with a `spacing`, what it adds to the trigger: the two boxes joined where they are
   * within that of each other, less the trigger.
   */
  private fill(columns: number, rows: number, pad: number, spacing: number): void {
    const { raw, panel, trigger, step } = this;
    let out = 0;
    for (let row = 0; row < rows; row++) {
      const y = this.originY + (row - pad) * step;
      for (let column = 0; column < columns; column++) {
        const x = this.originX + (column - pad) * step;
        let { distance, nx, ny } = panel.sampleAt(x, y);
        if (spacing > 0) {
          const [share, neck] = meet(panel, trigger.sampleAt(x, y), spacing);
          distance = (1 - share) * (distance - trigger.distance) - neck;
          nx = (1 - share) * (nx - trigger.nx);
          ny = (1 - share) * (ny - trigger.ny);
        }
        raw[out++] = distance;
        raw[out++] = nx;
        raw[out++] = ny;
      }
    }
  }

  /** Puts the trigger back under what has been blurred. */
  private addToTrigger(box: Box, [sideX, sideY]: readonly [number, number], pad: number, rawColumns: number): void {
    const { raw, cells, added, trigger, step, width, height } = this;
    // From nothing at the trigger's far edge to all of it at its middle.
    const eased = (side: number, off: number, half: number) => {
      const t = side ? clamp01(1 + (side * off) / Math.max(half, 1)) : 1;
      return t * t * (3 - 2 * t);
    };
    for (let row = 0; row < height; row++) {
      const y = this.originY + row * step;
      const down = eased(sideY, y - box.y, box.height / 2);
      for (let column = 0; column < width; column++) {
        const x = this.originX + column * step;
        const share = down * eased(sideX, x - box.x, box.width / 2);
        const cell = row * width + column;
        const at = cell * CHANNELS;
        const from = ((row + pad) * rawColumns + column + pad) * CHANNELS;
        trigger.sampleAt(x, y);
        added[cell] = lerp(raw[from], cells[at], share);
        cells[at] = trigger.distance + added[cell];
        cells[at + 1] = trigger.nx + lerp(raw[from + 1], cells[at + 1], share);
        cells[at + 2] = trigger.ny + lerp(raw[from + 2], cells[at + 2], share);
      }
    }
  }

  /** Makes the normals unit length again and finds the range. */
  private finish(): void {
    const { cells } = this;
    this.range = 1;
    for (let at = 0; at < this.width * this.height * CHANNELS; at += CHANNELS) {
      this.range = Math.max(this.range, Math.abs(cells[at]));
      const length = Math.hypot(cells[at + 1], cells[at + 2]);
      if (length < 1e-6) continue;
      cells[at + 1] /= length;
      cells[at + 2] /= length;
    }
  }

  /**
   * The grid as `fieldTexel()` in `shaders/glass.ts` reads it: -1..1 as a byte, distance over range, and in
   * the last one how much the panel adds, from ADDED_RANGE to nothing.
   */
  encodeRgba8(): Uint8Array {
    const { cells, added, range } = this;
    const count = this.width * this.height;
    if (this.bytes.length < count * 4) this.bytes = new Uint8Array(count * 4);
    const byte = (v: number) => Math.round(255 * clamp01(0.5 + 0.5 * v));
    for (let i = 0; i < count; i++) {
      const at = i * CHANNELS;
      this.bytes[i * 4] = byte(cells[at] / range);
      this.bytes[i * 4 + 1] = byte(cells[at + 1]);
      this.bytes[i * 4 + 2] = byte(cells[at + 2]);
      this.bytes[i * 4 + 3] = Math.round(255 * clamp01(1 + added[i] / ADDED_RANGE));
    }
    return this.bytes.subarray(0, count * 4);
  }
}

/** The texture a `GaussianField` is uploaded to. */
export class FieldTexture {
  texture: WebGLTexture | null = null;
  width = 0;
  height = 0;
  /** The field's generation when it was last uploaded. */
  private generation = -1;

  upload(gl: WebGL2RenderingContext, field: GaussianField): void {
    if (this.generation === field.generation) return;
    if (field.width > this.width || field.height > this.height) {
      const [width, height] = [stepped(field.width), stepped(field.height)];
      this.release(gl);
      this.texture = createTexture(gl, width, height);
      this.width = width;
      this.height = height;
    }
    this.generation = field.generation;
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, field.width, field.height, gl.RGBA, gl.UNSIGNED_BYTE, field.encodeRgba8());
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  release(gl: WebGL2RenderingContext): void {
    gl.deleteTexture(this.texture);
    this.texture = null;
    this.width = this.height = 0;
    this.generation = -1;
  }
}
