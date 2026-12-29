/**
 * Glass under a finger: it lights up there, swells while it is pressed and gives when it is pulled. Under
 * a mouse it does all but light up: a cursor is on the screen, not on the glass.
 * `TouchLight` is the light alone; `TouchDriver` does all of it for one element, by its own `scale`
 * and `translate`, which it puts back when it is done.
 */

import { NEUTRAL_FEEL, type SpringFeel } from "../core/look.ts";
import { touchLightGain } from "../core/material.ts";
import { clamp01, ramp } from "../core/math.ts";
import {
  AnalyticalSpring,
  AnalyticalSpringSpec,
  advanceAll,
  allSettled,
  computeTactilePress,
  frameSeconds,
  tactileSwellRatio,
} from "../core/spring.ts";
import { isReducedMotion } from "./capabilities.ts";

const PRESS = new AnalyticalSpringSpec(0.61, 0.255);
const PULL = new AnalyticalSpringSpec(0.65, 0.25);
const RELEASE_RESPONSE = 0.37;
const LIGHT_FOLLOWS = new AnalyticalSpringSpec(0.8, 0.16);
const LIGHT_UP = new AnalyticalSpringSpec(1, 0.1);
const LIGHT_DOWN = new AnalyticalSpringSpec(1, 0.5);
/** How far the light reaches, CSS px. */
export const FINGER_REACH = 80;
/** Below this the light is out. */
const DARK = 0.02;

export interface LightSample {
  readonly x: number;
  readonly y: number;
  readonly amount: number;
}

/** A light that follows a finger, in whatever unit it is given. */
export class TouchLight {
  private readonly x: AnalyticalSpring;
  private readonly y: AnalyticalSpring;
  private readonly glow = new AnalyticalSpring(0.002, 0.02);
  private readonly springs: readonly AnalyticalSpring[];

  constructor(tolerance: number) {
    this.x = new AnalyticalSpring(tolerance, 20 * tolerance);
    this.y = new AnalyticalSpring(tolerance, 20 * tolerance);
    this.springs = [this.glow, this.x, this.y];
  }

  get sample(): LightSample {
    return { x: this.x.value, y: this.y.value, amount: clamp01(this.glow.value) };
  }

  get isSettled(): boolean {
    return allSettled(this.springs);
  }

  /** One that is still lit slides to its new place; one that is out lights up there. */
  on(x: number, y: number): void {
    if (this.glow.value < DARK) {
      this.x.reset(x);
      this.y.reset(y);
    }
    this.follow(x, y);
    this.glow.target(1, LIGHT_UP);
  }

  follow(x: number, y: number): void {
    this.x.target(x, LIGHT_FOLLOWS);
    this.y.target(y, LIGHT_FOLLOWS);
  }

  off(): void {
    this.glow.target(0, LIGHT_DOWN);
  }

  advance(seconds: number): void {
    advanceAll(this.springs, seconds);
  }
}

/** Whether what presses the glass lights it up. */
export const lightsUp = ({ pointerType }: PointerEvent): boolean => pointerType !== "mouse";

/** What glass does with a press. */
interface FingerHandlers {
  down(x: number, y: number, lit: boolean): unknown;
  move(x: number, y: number): void;
  up(): void;
}

/**
 * Follows one finger, or the main mouse button, from where it goes down on `element` until it is gone.
 * It is not captured, so that a click still reaches what lies on the glass.
 */
export function followFinger(element: HTMLElement, signal: AbortSignal, finger: FingerHandlers): void {
  let held: number | null = null;
  const release = ({ pointerId }: PointerEvent) => {
    if (pointerId !== held) return;
    held = null;
    finger.up();
  };
  const move = (event: PointerEvent) => {
    if (event.pointerId !== held) return;
    // The button came up where the page couldn't hear it.
    if (event.pointerType === "mouse" && !(event.buttons & 1)) release(event);
    else finger.move(event.clientX, event.clientY);
  };
  element.addEventListener(
    "pointerdown",
    (event) => {
      if (held !== null || event.button !== 0) return;
      held = event.pointerId;
      finger.down(event.clientX, event.clientY, lightsUp(event));
    },
    { signal },
  );
  window.addEventListener("pointermove", move, { passive: true, signal });
  window.addEventListener("pointerup", release, { signal });
  window.addEventListener("pointercancel", release, { signal });
}

interface Finger {
  x: number;
  y: number;
  /** Where on the glass it went down, from the centre: known from the first frame on. */
  grip: { readonly x: number; readonly y: number } | null;
}

/** The element's own transform, which the give is added to. */
interface OwnTransform {
  readonly inline: { readonly scale: string; readonly translate: string };
  readonly scale: readonly [number, number];
  readonly translate: readonly [string, string];
}

function ownTransform(element: HTMLElement): OwnTransform {
  const { scale, translate } = getComputedStyle(element);
  const parts = (value: string) => (value && value !== "none" ? value.split(" ") : []);
  const [sx = 1, sy = sx] = parts(scale).map(Number).filter(Number.isFinite);
  const [tx = "0px", ty = "0px"] = parts(translate);
  const { style } = element;
  return { inline: { scale: style.scale, translate: style.translate }, scale: [sx, sy], translate: [tx, ty] };
}

export class TouchDriver {
  private feel = NEUTRAL_FEEL;
  private swells = true;
  private readonly element: HTMLElement;
  private readonly wake: () => void;
  private readonly listeners = new AbortController();

  private readonly press = new AnalyticalSpring(0.002, 0.02);
  private readonly pullX = new AnalyticalSpring(0.2, 4);
  private readonly pullY = new AnalyticalSpring(0.2, 4);
  private readonly springs = [this.press, this.pullX, this.pullY];
  private readonly glow = new TouchLight(0.2);
  private finger: Finger | null = null;
  private lastFrame = 0;
  private own: OwnTransform | null = null;
  private shift = { x: 0, y: 0 };

  /** `answers` is asked at the start of each press. */
  constructor(element: HTMLElement, wake: () => void, answers: () => boolean = () => true) {
    this.element = element;
    this.wake = wake;
    followFinger(element, this.listeners.signal, {
      down: (x, y, lit) => answers() && this.down(x, y, lit),
      move: (x, y) => this.follow(x, y),
      up: () => this.release(),
    });
  }

  /** Spring character, and whether a press swells the glass (`optics.pressCompression`). */
  setFeel(feel: SpringFeel, swells = true): void {
    this.feel = feel;
    this.swells = swells;
  }

  get active(): boolean {
    return this.finger !== null || !allSettled(this.springs) || !this.glow.isSettled;
  }

  /** In CSS px of the window, and dimmer on large glass. */
  get light(): LightSample {
    const { x, y, amount } = this.glow.sample;
    return { x, y, amount: amount * touchLightGain(this.element.offsetWidth, this.element.offsetHeight) };
  }

  /** The engine stops asking once nothing moves, so any frame may be the last one for a while. */
  advance(now: number): void {
    if (this.active) this.move(now);
    if (this.active) return;
    this.lastFrame = 0;
    this.putBack();
  }

  destroy(): void {
    this.listeners.abort();
    this.putBack();
  }

  private down(x: number, y: number, lit: boolean): void {
    this.finger = { x, y, grip: null };
    this.press.target(1, this.feel.of(PRESS));
    if (lit) this.glow.on(x, y);
    this.wake();
  }

  private follow(x: number, y: number): void {
    if (!this.finger) return;
    Object.assign(this.finger, { x, y });
    this.glow.follow(x, y);
    this.wake();
  }

  private release(): void {
    this.finger = null;
    // The more it swelled, the more it bounces.
    const swell = tactileSwellRatio(this.element.offsetWidth, this.element.offsetHeight);
    const back = this.feel.of(new AnalyticalSpringSpec(0.6 - 0.22 * ramp(swell, 0.08, 0.19), RELEASE_RESPONSE));
    for (const spring of this.springs) spring.target(0, back);
    this.glow.off();
    this.wake();
  }

  private move(now: number): void {
    const seconds = frameSeconds(now, this.lastFrame) / this.feel.pace;
    this.lastFrame = now;
    if (this.finger) this.pull(this.finger);
    advanceAll(this.springs, seconds);
    this.glow.advance(seconds);
    if (isReducedMotion() || this.feel.elasticity <= 0.001) this.putBack();
    else this.give();
  }

  /** Measured from where the glass would be without the give, or it would chase its own shift. */
  private pull(finger: Finger): void {
    const { left, top, width, height } = this.element.getBoundingClientRect();
    const x = finger.x + this.shift.x - (left + width / 2);
    const y = finger.y + this.shift.y - (top + height / 2);
    finger.grip ??= { x, y };
    const follow = this.feel.of(PULL);
    this.pullX.target(x - finger.grip.x, follow);
    this.pullY.target(y - finger.grip.y, follow);
  }

  private give(): void {
    const { element, pullX, pullY } = this;
    const { scaleX, scaleY, shiftX, shiftY } = computeTactilePress(
      pullX.value,
      pullY.value,
      this.swells ? this.press.value : 0,
      element.offsetWidth,
      element.offsetHeight,
      this.feel.elasticity,
    );
    const { scale, translate } = (this.own ??= ownTransform(element));
    this.shift = { x: shiftX, y: shiftY };
    element.style.scale = `${(scale[0] * scaleX).toFixed(5)} ${(scale[1] * scaleY).toFixed(5)}`;
    element.style.translate = [shiftX, shiftY].map((by, i) => `calc(${translate[i]} + ${by.toFixed(3)}px)`).join(" ");
  }

  private putBack(): void {
    if (!this.own) return;
    Object.assign(this.element.style, this.own.inline);
    this.own = null;
    this.shift = { x: 0, y: 0 };
  }
}
