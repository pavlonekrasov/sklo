/** The pictures of the page on a few large textures: the planner says where, and the pages hold them. */

import type { AtlasLookup } from "../../core/displayList.ts";
import type { Readback } from "../primitives.ts";
import type { AtlasPages, AtlasPageSize, AtlasSource } from "./atlasPages.ts";
import { AtlasPlanner, type Placement } from "./atlasPlanner.ts";

export type { AtlasSource };

export class GpuAtlas implements AtlasLookup {
  private readonly planner: AtlasPlanner;
  private readonly pages: AtlasPages;
  /** Goes up whenever a bitmap that was already placed moves, so instance data is built again. */
  generation = 0;

  constructor(maxTexture: number, pages: AtlasPages) {
    this.planner = new AtlasPlanner(maxTexture);
    this.pages = pages;
  }

  get(id: number): Placement | null {
    return this.planner.get(id);
  }

  get bytes(): number {
    return this.planner.bytes;
  }

  /**
   * Place bitmap `id` (`width` x `height` texels, the source's own size) and upload `source`
   * into it. A bitmap already placed at that size is overwritten in place (video frames).
   */
  put(id: number, source: AtlasSource, width: number, height: number): Placement | null {
    const before = this.planner.get(id);
    const place = this.planner.allocate(id, width, height, (plan) => this.compacted(this.pages.execute(plan)));
    this.syncPages();
    if (!place) return null;
    if (before && place !== before) this.generation += 1;
    this.pages.upload(place, source);
    return place;
  }

  /** A small copy of a bitmap, to tell whether it has changed. */
  glance(id: number): Readback | null {
    const place = this.planner.get(id);
    return place && this.pages.glance(place);
  }

  release(id: number): void {
    this.planner.free(id);
    this.syncPages();
  }

  /** Reclaim holes left by released bitmaps once they are at least half of the pages. */
  maybeCompact(): boolean {
    const plan = this.planner.compactPlan();
    if (!plan || !this.compacted(this.pages.execute(plan))) return false;
    this.planner.commitPlan(plan);
    this.syncPages();
    return true;
  }

  dispose(): void {
    this.pages.sync([]);
    this.planner.clear();
    this.generation += 1;
  }

  private compacted(ok: boolean): boolean {
    if (ok) this.generation += 1;
    return ok;
  }

  /** Make textures for pages the planner added; delete those it dropped. */
  private syncPages(): void {
    const sizes: AtlasPageSize[] = [];
    for (let index = 0; index < this.planner.pageCount; index += 1) sizes.push(this.planner.pageAt(index));
    this.pages.sync(sizes);
  }
}
