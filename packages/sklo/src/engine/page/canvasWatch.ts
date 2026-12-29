/**
 * Tells which canvases are being drawn on. They don't say so themselves, so this looks at their
 * pictures in the atlas: every few frames while they change, and once they have stopped only when
 * asked. It sees each a frame or two later, because a frame that waits for the GPU is a slow one.
 */

import type { Readback } from "../primitives.ts";

const FRAMES_PER_LOOK = 8;
/** One that looks the same this many times in a row has stopped. */
const LOOKS = 4;

interface Watched {
  frames: number;
  same: number;
  glance: Readback | null;
  seen: Uint8Array | null;
}

export class CanvasWatch {
  private readonly watched = new WeakMap<HTMLCanvasElement, Watched>();
  private readonly glance: (picture: number) => Readback | null;

  constructor(glance: (picture: number) => Readback | null) {
    this.glance = glance;
  }

  /** Whether `canvas` still changes, going by its `picture`. To be asked every frame. */
  moves(canvas: HTMLCanvasElement, picture: number): boolean {
    const known = this.know(canvas);
    if (known.same < LOOKS && known.frames++ % FRAMES_PER_LOOK === 0) known.glance ??= this.glance(picture);
    return known.same < LOOKS;
  }

  /** Whether one that had stopped has changed since. This looks at its new `picture` for the next time. */
  stirs(canvas: HTMLCanvasElement, picture: number): boolean {
    const known = this.know(canvas);
    if (known.same < LOOKS) return true;
    known.glance ??= this.glance(picture);
    return false;
  }

  /** What is known of it, after what has been seen by now. */
  private know(canvas: HTMLCanvasElement): Watched {
    let known = this.watched.get(canvas);
    if (!known) this.watched.set(canvas, (known = { frames: 0, same: 0, glance: null, seen: null }));
    const pixels = known.glance?.take();
    if (!pixels) return known;
    const { seen } = known;
    known.same = seen && pixels.every((value, i) => value === seen[i]) ? known.same + 1 : 0;
    known.seen = pixels;
    known.glance = null;
    return known;
  }
}
