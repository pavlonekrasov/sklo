/**
 * What the page draws behind glass, and the instance data the GPU draws it from. Everything here is
 * plain memory, so it outlives a lost WebGL context.
 *
 * Units are CSS px. A position is where something lay on screen before its scroller moved; each frame
 * the GPU adds how far that scroller has moved since. Colors are straight RGBA in 0..1 here, and
 * premultiplied in the instances.
 */

export type Rgba = readonly [r: number, g: number, b: number, a: number];
/** Corner radii, clockwise from the top left. */
export type Radii = readonly [topLeft: number, topRight: number, bottomRight: number, bottomLeft: number];
export type Point = readonly [x: number, y: number];

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** How far the content of each scroller has moved, by its id. Id 0 is the window, which never does. */
export type Moved = ReadonlyMap<number, Point>;

/** The blend modes the GPU can do on its own; the page's others come close to one of them, or don't. */
export type Blend = "normal" | "multiply" | "screen" | "exclusion" | "add";

/** Where something is: what moves it, and what cuts it off (0 for nothing). */
export interface Place {
  readonly scroller: number;
  readonly clip: number;
}

/** A rectangle that cuts off whatever refers to it. */
export interface Clip {
  readonly id: number;
  /** The clip this one is nested in (0 for none). */
  readonly parent: number;
  readonly scroller: number;
  readonly rect: Rect;
  readonly radii: Radii;
}

export interface BoxShadow {
  readonly x: number;
  readonly y: number;
  readonly blur: number;
  readonly spread: number;
  readonly color: Rgba;
}

interface ItemBase extends Place {
  /** The same as long as the node it came from lives. */
  readonly key: number;
  /** Paint order, ascending. */
  readonly order: number;
  readonly blend: Blend;
  /** Product of every ancestor's opacity. */
  readonly opacity: number;
  readonly rect: Rect;
  readonly radii: Radii;
}

/** A filled, bordered, shadowed, rounded rectangle: every CSS box background. */
export interface BoxItem extends ItemBase {
  readonly kind: "box";
  readonly fill: Rgba;
  /** Border widths, clockwise from the top. All zero for none. */
  readonly border: readonly [top: number, right: number, bottom: number, left: number];
  readonly borderColor: Rgba;
  readonly shadows: readonly BoxShadow[];
}

/** A picture: text, an image, an icon, a gradient, a video or canvas frame. */
export interface BitmapItem extends ItemBase {
  readonly kind: "bitmap";
  /** Its id in the atlas. */
  readonly bitmap: number;
  /** The part of it to draw, in its own pixels. */
  readonly source: Rect;
}

export type SceneItem = BoxItem | BitmapItem;

interface AtlasPlacement {
  readonly page: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly pageWidth: number;
  readonly pageHeight: number;
}

export interface AtlasLookup {
  /** Goes up whenever a bitmap that was already placed moves. */
  readonly generation: number;
  get(id: number): AtlasPlacement | null;
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-3;
const allNear = (a: readonly number[], b: readonly number[]) => a.every((value, i) => near(value, b[i]));
const sameRect = (a: Rect, b: Rect) =>
  near(a.x, b.x) && near(a.y, b.y) && near(a.width, b.width) && near(a.height, b.height);

const sameShadow = (a: BoxShadow, b: BoxShadow) =>
  a.x === b.x && a.y === b.y && a.blur === b.blur && a.spread === b.spread && allNear(a.color, b.color);

function sameItem(a: SceneItem, b: SceneItem): boolean {
  if (
    a.order !== b.order ||
    a.scroller !== b.scroller ||
    a.clip !== b.clip ||
    a.blend !== b.blend ||
    !near(a.opacity, b.opacity) ||
    !sameRect(a.rect, b.rect) ||
    !allNear(a.radii, b.radii)
  ) {
    return false;
  }
  if (a.kind === "bitmap") return b.kind === "bitmap" && a.bitmap === b.bitmap && sameRect(a.source, b.source);
  return (
    b.kind === "box" &&
    allNear(a.fill, b.fill) &&
    allNear(a.border, b.border) &&
    allNear(a.borderColor, b.borderColor) &&
    a.shadows.length === b.shadows.length &&
    a.shadows.every((shadow, i) => sameShadow(shadow, b.shadows[i]))
  );
}

const sameClip = (a: Clip, b: Clip | undefined) =>
  !!b && a.parent === b.parent && a.scroller === b.scroller && sameRect(a.rect, b.rect) && allNear(a.radii, b.radii);

/** Floats per instance: six vec4 attributes (see the item painter's vertex shader). */
export const INSTANCE_FLOATS = 24;

export const KIND_BOX = 0;
export const KIND_BITMAP = 1;
export const KIND_SHADOW = 2;

/** Consecutive instances drawn in one call. */
export interface Run {
  readonly start: number;
  readonly count: number;
  /** The atlas page they need, or -1. */
  readonly page: number;
  readonly blend: Blend;
}

const STILL: Point = [0, 0];

export class DisplayList {
  /** Goes up when anything it shows changes. */
  version = 0;
  private shown: ReadonlyMap<number, SceneItem> = new Map();
  private clips: ReadonlyMap<number, Clip> = new Map();

  private stale = true;
  private builtGeneration = -1;
  private instanceData = new Float32Array(0);
  private runs: Run[] = [];
  private clipTable = new Float32Array(12);
  /** The row of each clip and scroller in the tables the shader reads. */
  private clipRows: ReadonlyMap<number, number> = new Map();
  private scrollerRows: ReadonlyMap<number, number> = new Map([[0, 0]]);

  get items(): ReadonlyMap<number, SceneItem> {
    return this.shown;
  }

  /** The order `key` has now, or NaN: what stays in place should keep it. */
  orderOf(key: number): number {
    return this.shown.get(key)?.order ?? Number.NaN;
  }

  /** Shows `items` and `clips` and nothing else. Returns whether that is anything new. */
  show(items: readonly SceneItem[], clips: readonly Clip[]): boolean {
    const next = new Map<number, SceneItem>();
    let changed = items.length !== this.shown.size || clips.length !== this.clips.size;
    for (const item of items) {
      const before = this.shown.get(item.key);
      changed ||= !before || !sameItem(before, item);
      next.set(item.key, item);
    }
    changed ||= clips.some((clip) => !sameClip(clip, this.clips.get(clip.id)));
    if (!changed) return false;
    this.shown = next;
    this.clips = new Map(clips.map((clip) => [clip.id, clip]));
    this.refresh();
    return true;
  }

  /** A bitmap it shows has only now been placed. */
  refresh(): void {
    this.stale = true;
    this.version += 1;
  }

  /** Instance data and draw calls, built again only after a change or an atlas repack. */
  instances(atlas: AtlasLookup): { data: Float32Array; runs: readonly Run[]; rebuilt: boolean } {
    const rebuilt = this.stale || this.builtGeneration !== atlas.generation;
    if (rebuilt) {
      this.buildTables();
      this.build(atlas);
      this.stale = false;
      this.builtGeneration = atlas.generation;
    }
    return { data: this.instanceData, runs: this.runs, rebuilt };
  }

  /** Three texels per clip: rect, radii, [scroller row, parent row, 0, 0]. Goes with `instances`. */
  clipData(): { data: Float32Array; count: number } {
    return { data: this.clipTable, count: this.clipRows.size };
  }

  /** A texel per scroller of `instances`: how far its content has moved. */
  scrollData(moved: Moved): Float32Array {
    const out = new Float32Array(this.scrollerRows.size * 4);
    for (const [id, row] of this.scrollerRows) out.set(moved.get(id) ?? STILL, row * 4);
    return out;
  }

  /** The part of `rect` its clips leave to be seen right now, or null. */
  visible(rect: Rect, { scroller, clip }: Place, moved: Moved): Rect | null {
    const at = ({ x, y, width, height }: Rect, id: number) => {
      const [dx, dy] = moved.get(id) ?? STILL;
      return { left: x + dx, top: y + dy, right: x + dx + width, bottom: y + dy + height };
    };
    let { left, top, right, bottom } = at(rect, scroller);
    for (let by = this.clips.get(clip); by; by = this.clips.get(by.parent)) {
      const edge = at(by.rect, by.scroller);
      left = Math.max(left, edge.left);
      top = Math.max(top, edge.top);
      right = Math.min(right, edge.right);
      bottom = Math.min(bottom, edge.bottom);
    }
    return right > left && bottom > top ? { x: left, y: top, width: right - left, height: bottom - top } : null;
  }

  private buildTables(): void {
    const scrollers = new Map<number, number>([[0, 0]]);
    for (const { scroller } of [...this.shown.values(), ...this.clips.values()]) {
      if (!scrollers.has(scroller)) scrollers.set(scroller, scrollers.size);
    }
    const clips = new Map<number, number>();
    for (const id of this.clips.keys()) clips.set(id, clips.size);
    const table = new Float32Array(Math.max(1, clips.size) * 12);
    for (const { id, parent, scroller, rect, radii } of this.clips.values()) {
      const row = (clips.get(id) ?? 0) * 12;
      table.set([rect.x, rect.y, rect.width, rect.height, ...radii], row);
      table.set([scrollers.get(scroller) ?? 0, clips.get(parent) ?? -1], row + 8);
    }
    this.scrollerRows = scrollers;
    this.clipRows = clips;
    this.clipTable = table;
  }

  private build(atlas: AtlasLookup): void {
    const list = [...this.shown.values()].sort((a, b) => a.order - b.order);
    let total = 0;
    for (const item of list) total += item.kind === "box" ? 1 + item.shadows.length : 1;
    const data = new Float32Array(total * INSTANCE_FLOATS);
    const runs: Run[] = [];
    let cursor = 0;
    let run = { start: 0, count: 0, page: -1, blend: "normal" as Blend };
    /** The next instance, in the current run or, if that can't take it, in a new one. */
    const add = (blend: Blend, page = -1): number => {
      if (run.blend !== blend || (page >= 0 && run.page >= 0 && run.page !== page)) {
        if (run.count > 0) runs.push(run);
        run = { start: cursor, count: 0, page: -1, blend };
      }
      if (page >= 0) run.page = page;
      run.count += 1;
      return cursor++;
    };
    for (const item of list) {
      if (item.kind === "bitmap") {
        const place = atlas.get(item.bitmap);
        if (place) this.writeBitmap(data, add(item.blend, place.page), item, place);
        continue;
      }
      // CSS paints the first shadow on top, so shadows go in reverse, all under the box.
      for (const shadow of [...item.shadows].reverse()) {
        if (shadow.color[3] > 0) this.writeShadow(data, add(item.blend), item, shadow);
      }
      const bordered = item.border.some((width) => width > 0) && item.borderColor[3] > 0;
      if (item.fill[3] > 0 || bordered) this.writeBox(data, add(item.blend), item);
    }
    if (run.count > 0) runs.push(run);
    this.instanceData = data.subarray(0, cursor * INSTANCE_FLOATS);
    this.runs = runs;
  }

  private writeCommon(data: Float32Array, at: number, item: SceneItem, kind: number): number {
    const o = at * INSTANCE_FLOATS;
    const { rect } = item;
    data.set([rect.x, rect.y, rect.width, rect.height, ...item.radii], o);
    data.set([kind, this.clipRows.get(item.clip) ?? -1, this.scrollerRows.get(item.scroller) ?? 0, item.opacity], o + 20);
    return o;
  }

  private writeBox(data: Float32Array, at: number, item: BoxItem): void {
    const o = this.writeCommon(data, at, item, KIND_BOX);
    data.set([...premultiply(item.fill), ...item.border, ...premultiply(item.borderColor)], o + 8);
  }

  private writeShadow(data: Float32Array, at: number, item: BoxItem, shadow: BoxShadow): void {
    const o = this.writeCommon(data, at, item, KIND_SHADOW);
    // CSS blur radius is twice the Gaussian's standard deviation.
    data.set([shadow.blur / 2, shadow.spread, shadow.x, shadow.y, ...premultiply(shadow.color)], o + 12);
  }

  private writeBitmap(data: Float32Array, at: number, item: BitmapItem, place: AtlasPlacement): void {
    const o = this.writeCommon(data, at, item, KIND_BITMAP);
    const { x, y, width, height } = item.source;
    const { pageWidth, pageHeight } = place;
    data.set(
      [
        (place.x + x) / pageWidth,
        (place.y + y) / pageHeight,
        (place.x + x + width) / pageWidth,
        (place.y + y + height) / pageHeight,
        1 / pageWidth,
        1 / pageHeight,
      ],
      o + 8,
    );
  }
}

function premultiply([r, g, b, a]: Rgba): Rgba {
  return [r * a, g * a, b * a, a];
}
