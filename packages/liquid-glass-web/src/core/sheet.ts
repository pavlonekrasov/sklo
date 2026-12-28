/**
 * How a sheet stands and moves. Its bottom edge has a place, and `rise` is how far its top edge is above that,
 * in CSS px: below the lowest height it rests at, it is on its way in or out and moves as it is, above that it grows.
 */

import { projectFlick } from "./gesture.ts";
import { NEUTRAL_FEEL } from "./look.ts";
import { clamp01, ramp } from "./math.ts";
import { AnalyticalSpring, AnalyticalSpringSpec } from "./spring.ts";

const spec = (dampingRatio: number, response: number) => new AnalyticalSpringSpec(dampingRatio, response);

const COME = /* @__PURE__ */ spec(0.88, 0.42);
const LEAVE = /* @__PURE__ */ spec(1, 0.36);
/** Between two heights, and back to one from a finger. */
const SNAP = /* @__PURE__ */ spec(0.84, 0.36);
const SNAP_STILL = /* @__PURE__ */ spec(1, 0.3);
const APPEAR = /* @__PURE__ */ spec(1, 0.24);
const VANISH = /* @__PURE__ */ spec(1, 0.18);

/** It is bound for a place this much further down than it has to be, so that it is still quick as it goes out of sight. */
const BEYOND = 160;
/** px/s from which a finger that lets go has thrown it: to the next height in that direction, or further. */
const THROW = 500;
/** How far it gives, at most, where there is no further to go, and how readily. */
const GIVE = 48;
const YIELD = 0.55;

const resist = (over: number) => GIVE * Math.tanh((YIELD * over) / GIVE);

export interface SheetStage {
  /** The heights it can rest at, the lowest first. */
  readonly rests: readonly number[];
  /** The `rise` at which nothing of it can be seen. */
  readonly away: number;
  /** Whether the last of them is the whole window. */
  readonly fills: boolean;
}

export class SheetMotion {
  feel = NEUTRAL_FEEL;
  isReduced = false;
  /** The height it rests at or is bound for, or -1 for none. */
  at = -1;
  isHeld = false;
  private stage: SheetStage = { rests: [0], away: 0, fills: false };
  private readonly place = new AnalyticalSpring(0.2, 6);
  private readonly shown = new AnalyticalSpring(0.002, 0.02);
  /** Where the finger took hold of it. */
  private hold = 0;
  private slack = 0;

  constructor() {
    this.shown.reset(1);
  }

  get rise(): number {
    return this.place.value;
  }

  get opacity(): number {
    return clamp01(this.shown.value);
  }

  private get lowest(): number {
    return this.stage.rests[0];
  }

  get height(): number {
    return Math.max(this.rise, this.lowest);
  }

  /** How far below its place it is. */
  get drop(): number {
    return Math.max(this.lowest - this.rise, 0);
  }

  /** How much of it has come, 0..1. */
  get share(): number {
    return clamp01(this.rise / this.lowest) * this.opacity;
  }

  /** Whether it fills the window where it is bound for, or for now, under a finger. */
  get isFull(): boolean {
    if (this.isHeld) return this.fullness > 0.5;
    return this.stage.fills && this.at === this.stage.rests.length - 1;
  }

  /** 1 where it fills the window, 0 at every height below that. */
  get fullness(): number {
    const { rests, fills } = this.stage;
    if (!fills) return 0;
    return rests.length < 2 ? 1 : ramp(this.rise, rests[rests.length - 2], rests[rests.length - 1]);
  }

  get isSettled(): boolean {
    return !this.isHeld && this.place.isSettled && this.shown.isSettled;
  }

  get isGone(): boolean {
    if (this.at >= 0 || this.isHeld) return false;
    return this.place.value <= this.stage.away || (this.shown.targetValue === 0 && this.shown.isSettled);
  }

  /** The window or what is on it has changed. At rest it changes along, and on its way it goes elsewhere. */
  setStage(stage: SheetStage): void {
    const { rests } = stage;
    const { at, place, isHeld } = this;
    const height = at < 0 ? 0 : this.stage.rests[at];
    this.stage = stage;
    if (at < 0) {
      if (place.isSettled) place.reset(stage.away);
      return;
    }
    if (rests[at] === undefined) this.at = this.nearest(height, rests);
    if (isHeld) return;
    if (place.isSettled) place.reset(rests[this.at]);
    else place.target(rests[this.at], this.feel.of(SNAP));
  }

  /** Sets out for one of its heights, or with -1 for out of sight, from wherever it is and as fast as it is. */
  go(rest: number): void {
    const { place, shown, stage, feel } = this;
    const wasGone = this.isGone;
    const wasAway = this.at < 0;
    this.isHeld = false;
    this.at = Math.min(rest, stage.rests.length - 1);
    if (this.isReduced) {
      if (wasGone) shown.reset(0);
      if (rest < 0) place.reset(place.value);
      else if (wasAway) place.reset(stage.rests[this.at]);
      else place.target(stage.rests[this.at], SNAP_STILL);
      shown.target(rest < 0 ? 0 : 1, rest < 0 ? VANISH : APPEAR);
      return;
    }
    if (wasGone) place.reset(stage.away);
    shown.reset(1);
    if (rest < 0) place.target(stage.away - BEYOND, LEAVE);
    else place.target(stage.rests[this.at], feel.of(wasAway ? COME : SNAP));
  }

  /** A finger takes hold of it where it is, moving or not. */
  grab(): void {
    this.isHeld = true;
    this.hold = this.place.value;
    this.slack = this.hold - this.bounded(this.hold);
  }

  /** The finger is `up` px above where it took hold. */
  drag(up: number): void {
    this.place.reset(this.bounded(this.hold + up) + this.slack);
  }

  /** The finger lets go at `speed` px/s upwards. Returns the height it is going to, or -1 if it leaves. */
  release(speed: number): number {
    const { place, stage } = this;
    const { rests } = stage;
    const stops = [0, ...rests];
    const lands = stops[this.nearest(place.value + projectFlick(speed), stops)];
    let to = lands;
    if (speed > THROW) to = Math.max(lands, stops.find((stop) => stop > place.value) ?? stops[stops.length - 1]);
    else if (speed < -THROW) to = Math.min(lands, [...stops].reverse().find((stop) => stop < place.value) ?? stops[0]);
    const rest = rests.indexOf(to);
    // It is still on the page, so with Reduce Motion it moves back, and doesn't fade.
    if (this.at < 0) this.at = 0;
    this.go(rest);
    if (!(this.isReduced && rest < 0)) place.velocity = speed;
    return rest;
  }

  advance(seconds: number): void {
    if (!this.isHeld) this.place.advance(seconds);
    this.shown.advance(seconds);
  }

  private bounded(rise: number): number {
    const { rests } = this.stage;
    const highest = rests[rests.length - 1];
    return rise > highest ? highest + resist(rise - highest) : rise;
  }

  private nearest(height: number, stops: readonly number[]): number {
    let best = 0;
    for (let i = 1; i < stops.length; i++) if (Math.abs(stops[i] - height) < Math.abs(stops[best] - height)) best = i;
    return best;
  }
}
