/**
 * How a search field grows when it is used. The button that cancels lies in the end of the field, as a drop
 * of the same glass; the field draws back from it and the two come apart, or run together again.
 */

import { NEUTRAL_FEEL } from "./look.ts";
import { clamp01, ramp } from "./math.ts";
import { AnalyticalSpring, AnalyticalSpringSpec } from "./spring.ts";

const TURN = new AnalyticalSpringSpec(0.84, 0.4);
/** CSS px between the field and the drop once they are apart, and how far apart they still join on the way. */
const GAP = 8;
const NECK = 22;

export interface SearchPose {
  /** How much of the room beside it the field takes, 0..1. */
  readonly grow: number;
  /** CSS px that it leaves to the drop and the gap at its end. */
  readonly room: number;
  /** How far apart the two still join, CSS px. */
  readonly neck: number;
  /** How much of the cross on the drop shows, 0..1. */
  readonly cross: number;
}

export class SearchMotion {
  feel = NEUTRAL_FEEL;
  private readonly apart = new AnalyticalSpring(0.0008, 0.012);

  get isSettled(): boolean {
    return this.apart.isSettled;
  }

  turn(active: boolean, reducedMotion = false): void {
    if (reducedMotion) this.apart.reset(active ? 1 : 0);
    else this.apart.target(active ? 1 : 0, this.feel.of(TURN));
  }

  advance(seconds: number): void {
    this.apart.advance(seconds);
  }

  /** Where it is, for a field `height` CSS px high and a drop as large as that. */
  pose(height: number): SearchPose {
    return this.at(this.apart.value, height);
  }

  /** Where it will be. */
  end(height: number): SearchPose {
    return this.at(this.apart.targetValue, height);
  }

  private at(value: number, height: number): SearchPose {
    return {
      grow: clamp01(value),
      room: Math.max(value, 0) * (height + GAP),
      neck: NECK * ramp(value, 0, 0.3) * (1 - ramp(value, 0.7, 1)),
      cross: ramp(value, 0.45, 0.9),
    };
  }
}
