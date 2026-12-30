/** Search fields: a field with a drop of the same glass at its end, which comes away as the field is used. */

import { Box } from "../primitives.ts";
import { ButtonLayer } from "./buttonLayer.ts";
import type { GlassShape } from "./glass.ts";
import { keyOf } from "./shared.ts";

export class SearchLayer extends ButtonLayer {
  private drop: HTMLElement | null = null;
  private neck = 0;

  /** Where the drop is, unless it is all inside the field, and how far apart the two still join, CSS px. */
  setDrop(drop: HTMLElement | null, neck: number): void {
    this.drop = drop;
    this.neck = neck;
    this.wake();
  }

  /** The field is about to be at `goal`, or has got there. */
  headFor(goal: DOMRect | null): void {
    this.ink.headFor(goal);
    this.wake();
  }

  protected get state(): string {
    const at = this.drop?.getBoundingClientRect();
    return at ? keyOf(3, at.left, at.top, at.width, this.neck) : "";
  }

  protected outline(_gl: WebGL2RenderingContext, box: Box, radius: readonly [number, number], density: number): GlassShape {
    if (!this.drop) return { box, radius };
    const lobe = Box.ofRect(this.drop.getBoundingClientRect(), density);
    return { box, radius, lobe: { box: lobe, neck: this.neck * density } };
  }

  /** The drop is of the same glass as the field, with the same ink on it. */
  protected showAs(mode: "gl" | "gl-morph" | "frost"): void {
    super.showAs(mode);
    if (!this.drop) return;
    const { glassMode, fg } = this.element.dataset;
    const { dataset } = this.drop;
    if (dataset.glassMode !== glassMode) dataset.glassMode = glassMode;
    if (fg && dataset.fg !== fg) dataset.fg = fg;
  }
}
