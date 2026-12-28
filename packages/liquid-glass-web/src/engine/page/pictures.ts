/**
 * The pictures behind glass, each painted into the atlas once and shared by everything that looks the
 * same. A reading of the page asks for what it needs, and the painting is done afterwards, in slices.
 */

import type { AtlasSource, GpuAtlas } from "./atlas.ts";

/** Paints a picture on a cleared canvas of its size. Returns whether part of it is still loading. */
export type Draw = (ctx: CanvasRenderingContext2D) => boolean;

interface Picture {
  readonly id: number;
  readonly width: number;
  readonly height: number;
  /** The last reading that asked for it. */
  askedIn: number;
  /** It is in the atlas, with nothing missing. */
  finished: boolean;
}

interface Job {
  readonly picture: Picture;
  readonly paint: Draw | AtlasSource;
  /** The element whose pixels it copies. */
  readonly of: Element | null;
}

/** How long a reading waits for images that are still being decoded, ms. */
const DECODE_MS = 400;

const decoded = new WeakSet<Element>();
const decoding = new WeakSet<Element>();

/** Whether painting `image` now would have to decode it first (or, in WebKit, come out black). */
function isDecoding(image: Element | null): boolean {
  if (!(image instanceof HTMLImageElement) || decoded.has(image) || !image.decode) return false;
  if (!decoding.has(image)) {
    decoding.add(image);
    const done = () => {
      decoded.add(image);
      decoding.delete(image);
    };
    image.decode().then(done, done);
  }
  return true;
}

export class Pictures {
  /** Goes up when a picture on show is painted again. */
  version = 0;
  private readonly atlas: GpuAtlas;
  private readonly pictures = new Map<string, Picture>();
  private jobs: Job[] = [];
  private reading = 0;
  private lastId = 0;
  private onShow: ReadonlySet<number> = new Set();
  /** Those that could not be painted. */
  private readonly missing = new Set<number>();
  private readonly unreadable = new WeakSet<Element>();
  private sheet: CanvasRenderingContext2D | null = null;

  constructor(atlas: GpuAtlas) {
    this.atlas = atlas;
  }

  /** Starts a new reading; what an earlier one asked for and didn't get is forgotten. */
  begin(): void {
    this.reading += 1;
    this.jobs = [];
    this.missing.clear();
  }

  /** The browser refused to let its pixels be read. */
  isUnreadable(element: Element): boolean {
    return this.unreadable.has(element);
  }

  isMissing(id: number): boolean {
    return this.missing.has(id);
  }

  /** The id of the picture `key` describes. `prepare` is only called when it has yet to be painted. */
  ask(key: string, width: number, height: number, of: Element | null, prepare: () => Draw | AtlasSource): number {
    let picture = this.pictures.get(key);
    if (!picture) {
      picture = { id: ++this.lastId, width, height, askedIn: 0, finished: false };
      this.pictures.set(key, picture);
    }
    if (picture.askedIn !== this.reading) {
      picture.askedIn = this.reading;
      if (!picture.finished) this.jobs.push({ picture, paint: prepare(), of });
    }
    return picture.id;
  }

  /**
   * Paints what was asked for, yielding whenever `paused` says so. Returns false as soon as something
   * doesn't fit, unless it is the `last` try, which leaves that out.
   */
  *paint(paused: () => boolean, last: boolean): Generator<void, boolean> {
    const until = performance.now() + DECODE_MS;
    while (this.jobs.length > 0) {
      const later: Job[] = [];
      for (const job of this.jobs) {
        if (performance.now() < until && isDecoding(job.of)) {
          later.push(job);
          continue;
        }
        if (paused()) yield;
        if (this.run(job)) continue;
        if (!last) return false;
        this.missing.add(job.picture.id);
      }
      this.jobs = later;
      if (later.length > 0) yield;
    }
    return true;
  }

  /** The pictures now on show are `ids`; the rest makes room for others. Returns their size in texels. */
  show(ids: ReadonlySet<number>): number {
    this.onShow = ids;
    this.releaseUnused();
    this.atlas.maybeCompact();
    let texels = 0;
    for (const { id, width, height } of this.pictures.values()) if (ids.has(id)) texels += width * height;
    return texels;
  }

  /** Paints a picture on show again, as its element looks now. */
  repaint(id: number, width: number, height: number, element: AtlasSource): void {
    try {
      const { width: w, height: h } = "videoWidth" in element ? { width: element.videoWidth, height: element.videoHeight } : element;
      const draw: Draw = (ctx) => {
        ctx.drawImage(element, 0, 0, width, height);
        return false;
      };
      const source = w === width && h === height ? element : this.draw(width, height, draw).canvas;
      this.atlas.put(id, source, width, height);
      this.version += 1;
    } catch {
      // A video between two frames, or a canvas that has just drawn something of another site.
    }
  }

  private run({ picture, paint, of }: Job): boolean {
    const { id, width, height } = picture;
    try {
      let loading = false;
      const source = typeof paint === "function" ? this.draw(width, height, (ctx) => (loading = paint(ctx))).canvas : paint;
      const placed = this.atlas.put(id, source, width, height) ?? (this.releaseUnused() && this.atlas.put(id, source, width, height));
      if (!placed) return false;
      picture.finished = !loading;
      if (this.onShow.has(id)) this.version += 1;
    } catch {
      if (of) this.unreadable.add(of);
      this.missing.add(id);
      // Pixels of another site stay on a canvas for good.
      this.sheet = null;
    }
    return true;
  }

  private draw(width: number, height: number, draw: Draw): CanvasRenderingContext2D {
    this.sheet ??= document.createElement("canvas").getContext("2d");
    if (!this.sheet) throw new Error("No Canvas 2D");
    // Setting its size also clears a canvas, and resets its context.
    Object.assign(this.sheet.canvas, { width, height });
    draw(this.sheet);
    return this.sheet;
  }

  /** Frees what is neither on show nor asked for. Returns whether that was anything. */
  private releaseUnused(): boolean {
    let any = false;
    for (const [key, { id, askedIn }] of this.pictures) {
      if (askedIn === this.reading || this.onShow.has(id)) continue;
      this.atlas.release(id);
      this.pictures.delete(key);
      any = true;
    }
    return any;
  }
}
