/**
 * Keeps text on glass readable: reads the page behind it at 16 points, picks dark or light text and
 * the least scrim it needs. It looks every 120 ms and changes its mind after 220 ms, which is for
 * scrolling. The GPU answers a frame or more later, and nothing waits for it: right after another page
 * has loaded that would take longer than a frame, for every control. Only another theme is answered
 * at once.
 */

import { relativeLuminance, type SRGB } from "../core/color.ts";
import {
  DEFAULT_POLARITY_DWELL_MS,
  solveAdaptiveLegibility,
  stabilizePolarity,
  type AdaptiveLegibilityResult,
  type PolarityStabilityState,
} from "../core/legibility.ts";
import { applyTone, type GlassTone } from "../core/look.ts";
import type { PageTexture } from "./page/backdrop.ts";
import { GlProgram, Readback, createTexture, framebufferFor } from "./primitives.ts";

/** What the glass does to the page, and what the text on it needs. */
interface MeteredLook {
  readonly baseTintAlpha: number;
  readonly tone?: GlassTone;
  readonly contrast?: number;
  readonly glass?: "regular" | "clear";
  readonly dim?: number;
  /** The glass is on its way to there, so neither the answer nor the ink can wait until it has arrived. */
  readonly isAhead?: boolean;
}

type Area = Pick<DOMRectReadOnly, "left" | "top" | "width" | "height">;

const METER_SAMPLES = 16;
const ROW_BYTES = METER_SAMPLES * 4;
/** Pieces of glass that can ask on one frame; more of them ask on the next. */
const MAX_ROWS = 63;
const SAMPLE_INTERVAL_MS = 120;
/** A change of mean luminance that is a cut to another scene, not a fade. */
const CUT_LUMINANCE = 0.4;

const FRAG_METER = `#version 300 es
precision highp float;
precision highp int;

uniform sampler2D uPage;
uniform vec2 uPoints[${METER_SAMPLES}];
uniform float uLod;

out vec4 outColor;

void main() {
  int i = clamp(int(gl_FragCoord.x), 0, ${METER_SAMPLES - 1});
  vec2 uv = clamp(uPoints[i], vec2(0.001), vec2(0.999));
  outColor = textureLod(uPage, uv, uLod);
}
`;

/** What all the glass of a page asked the GPU on one frame: a row of pixels for each piece. */
class Question {
  rows = 0;
  private readonly askers = new Set<LegibilityTracker>();
  private answer: Readback | null = null;
  private pixels: Uint8Array | null = null;

  /** Adds a piece of glass, and returns the row for what is behind it. */
  join(tracker: LegibilityTracker): number {
    this.askers.add(tracker);
    return this.rows++;
  }

  /** Whether the answer has been fetched. */
  get here(): boolean {
    return this.pixels !== null;
  }

  /** Asks for the rows that have been drawn into the framebuffer that is bound. */
  send(gl: WebGL2RenderingContext): void {
    if (this.askers.size > 0) this.answer = new Readback(gl, METER_SAMPLES, this.rows);
  }

  /**
   * One row of the answer, once it is there. Picking it up is a round trip to the browser's GPU
   * process, which may be busy with something else, so that happens once for all rows, and not while
   * glass moves unless it is needed `atOnce`.
   */
  row(index: number, atOnce: boolean): Uint8Array | null {
    if (!this.pixels) {
      this.pixels = this.answer?.take(atOnce) ?? null;
      if (!this.pixels) return null;
      this.answer = null;
    }
    return this.pixels.subarray(index * ROW_BYTES, (index + 1) * ROW_BYTES);
  }

  leave(tracker: LegibilityTracker): void {
    if (!this.askers.delete(tracker) || this.askers.size > 0) return;
    this.answer?.dispose();
    this.answer = null;
  }
}

/** One piece of glass's part in a question. */
interface Asked {
  readonly meter: GpuLegibilityMeter;
  readonly question: Question;
  readonly row: number;
  readonly scene: number;
  readonly theme: number;
  readonly view: string;
  /** For glass that leaves before the answer. */
  forget(): void;
}

/** From this height for its width on, a pane is looked at in more rows and fewer columns. */
const TALL = 1.6;

/**
 * Where in a pane the page behind it is looked at, as fractions of its size: a grid of 4 by 4, inset so that
 * the rim doesn't count. In a tall pane that leaves room for a bright stripe behind a whole row of text, so
 * one that asks for a contrast (`isStrict`) has its points in 8 rows of 2.
 */
export function meteredPoints({ width, height }: Pick<Area, "width" | "height">, isStrict: boolean): [number, number][] {
  const isTall = isStrict && height >= width * TALL;
  return Array.from({ length: METER_SAMPLES }, (_, i) =>
    isTall
      ? [((i % 2) + 0.5) / 2, (Math.floor(i / 2) + 0.5) / 8]
      : [0.15 + ((i % 4) / 3) * 0.7, 0.15 + (Math.floor(i / 4) / 3) * 0.7],
  );
}

export interface LegibilityTracker {
  state: PolarityStabilityState;
  lastSampleAt: number;
  question: Asked | null;
  /** The question is about a page it has not seen, so the engine has to run until it is answered. */
  waiting: boolean;
  /** The last answer, and what it was about: a view is a page as it was behind the glass where that was. */
  pixels: Uint8Array | null;
  view: string;
  /** Its scene and theme, and when a new scene last skipped the throttle. */
  scene: number;
  theme: number;
  skippedAt: number;
  luminance: number;
  /** The last reading jumped with the scene: glass should take it at once, without a spring. */
  cut: boolean;
  lastResult: AdaptiveLegibilityResult | null;
}

export function createLegibilityTracker(): LegibilityTracker {
  return {
    state: { committed: null, candidate: null, candidateSince: null },
    lastSampleAt: -Infinity,
    question: null,
    waiting: false,
    pixels: null,
    view: "",
    scene: -1,
    theme: 0,
    skippedAt: -Infinity,
    luminance: 0,
    cut: false,
    lastResult: null,
  };
}

export class GpuLegibilityMeter {
  private readonly gl: WebGL2RenderingContext;
  private readonly program: GlProgram;
  private readonly framebuffer: WebGLFramebuffer;
  private readonly points = new Float32Array(METER_SAMPLES * 2);
  /** What is being asked on this frame. */
  private question: Question | null = null;
  /** Whether an answer has been fetched on this frame. */
  private fetched = false;

  constructor(gl: WebGL2RenderingContext, vertex: WebGLShader) {
    this.gl = gl;
    this.program = new GlProgram(gl, vertex, FRAG_METER);
    // The last row is for what can't wait.
    this.framebuffer = framebufferFor(gl, createTexture(gl, METER_SAMPLES, MAX_ROWS + 1));
  }

  /**
   * What the text over `rectCss` (viewport CSS px) needs, going by the last answer: null before the
   * first. Asks again if `SAMPLE_INTERVAL_MS` has passed and something has moved. With `atOnce` it
   * waits for the first answer.
   */
  sample(
    tracker: LegibilityTracker,
    source: PageTexture,
    rectCss: Area,
    nowMs: number,
    look: MeteredLook & { readonly atOnce?: boolean },
  ): AdaptiveLegibilityResult | null {
    // A question from before the context was lost gets no answer.
    if (tracker.question && tracker.question.meter !== this) tracker.question = null;
    const urgent = tracker.lastResult ? tracker.theme !== source.theme : look.atOnce === true;
    const { question: asked } = tracker;
    if (asked && !urgent && !tracker.waiting && asked.scene !== source.scene) {
      // It is about a page that has gone. A first question about a new page is never dropped, so one always gets through.
      asked.forget();
    } else if (asked && !urgent) {
      const { question, row } = asked;
      const fetching = !question.here;
      // Answers that have piled up while glass moved come one a frame.
      if (fetching && this.fetched && !tracker.waiting) return tracker.lastResult;
      const pixels = question.row(row, tracker.waiting);
      if (!pixels) return tracker.lastResult;
      this.fetched ||= fetching;
      asked.forget();
      return this.conclude(tracker, pixels, asked, nowMs, look);
    }

    const changed = tracker.scene !== source.scene;
    if (!urgent && tracker.lastResult && nowMs - tracker.lastSampleAt < SAMPLE_INTERVAL_MS) {
      if (!changed || nowMs - tracker.skippedAt < SAMPLE_INTERVAL_MS) return tracker.lastResult;
      tracker.skippedAt = nowMs;
    }
    const { box, scene, theme } = source;
    if (box.w < 1 || box.h < 1 || rectCss.width < 1 || rectCss.height < 1) {
      return tracker.lastResult;
    }
    const view = [source.version, rectCss.left, rectCss.top, rectCss.width, rectCss.height].join();
    if (urgent) {
      asked?.forget();
      this.draw(source, rectCss, MAX_ROWS, look.contrast !== undefined);
      const { gl } = this;
      const pixels = new Uint8Array(ROW_BYTES);
      gl.readPixels(0, MAX_ROWS, METER_SAMPLES, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      tracker.lastSampleAt = nowMs;
      return this.conclude(tracker, pixels, { scene, theme, view }, nowMs, look);
    }
    if (tracker.pixels && !changed && view === tracker.view) {
      // Nothing to ask, but it may have yet to make up its mind.
      tracker.lastSampleAt = nowMs;
      return this.conclude(tracker, tracker.pixels, { scene, theme, view }, nowMs, look);
    }

    const question = (this.question ??= new Question());
    if (question.rows === MAX_ROWS) return tracker.lastResult;
    const row = question.join(tracker);
    this.draw(source, rectCss, row, look.contrast !== undefined);
    tracker.lastSampleAt = nowMs;
    tracker.waiting = changed || look.isAhead === true;
    const forget = () => {
      question.leave(tracker);
      tracker.question = null;
      tracker.waiting = false;
    };
    tracker.question = { meter: this, question, row, scene, theme, view, forget };
    return tracker.lastResult;
  }

  /** Asks the GPU for this frame, after every layer has had its turn. */
  send(): void {
    const { gl, question } = this;
    this.question = null;
    this.fetched = false;
    if (!question) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    question.send(gl);
  }

  /** Draws the page at points across `rectCss` into a row of pixels to read. */
  private draw(source: PageTexture, rectCss: Area, row: number, isStrict: boolean): void {
    const { box } = source;
    meteredPoints(rectCss, isStrict).forEach(([x, y], i) => {
      this.points[2 * i] = (rectCss.left + rectCss.width * x - box.x) / box.w;
      this.points[2 * i + 1] = (rectCss.top + rectCss.height * y - box.y) / box.h;
    });

    const { gl, program } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    gl.viewport(0, row, METER_SAMPLES, 1);
    program
      .use()
      .sample("uPage", 0, source.texture)
      .set("uLod", Math.min(2.5, source.maxLod))
      .fill("uPoints", 2, this.points)
      .draw();
  }

  /** Makes up its mind from `pixels`, which show what `seen` says. */
  private conclude(
    tracker: LegibilityTracker,
    pixels: Uint8Array,
    seen: { readonly scene: number; readonly theme: number; readonly view: string },
    nowMs: number,
    { baseTintAlpha, tone, contrast, glass, dim, isAhead }: MeteredLook,
  ): AdaptiveLegibilityResult {
    const changed = tracker.scene !== seen.scene;
    const samples: SRGB[] = [];
    for (let i = 0; i < METER_SAMPLES; i++) {
      const o = i * 4;
      const color: SRGB = [pixels[o], pixels[o + 1], pixels[o + 2]];
      samples.push(tone ? applyTone(color, tone) : color);
    }

    const solved = solveAdaptiveLegibility(samples, {
      baseTintAlpha,
      contrast,
      glass,
      dim,
      previousPolarity: tracker.state.committed ?? undefined,
    });
    const { state } = stabilizePolarity(
      tracker.state,
      solved.polarity,
      nowMs,
      changed || isAhead ? 0 : DEFAULT_POLARITY_DWELL_MS,
    );
    tracker.state = state;
    const luminance = samples.reduce((sum, rgb) => sum + relativeLuminance(rgb), 0) / METER_SAMPLES;
    tracker.cut = changed && Math.abs(luminance - tracker.luminance) > CUT_LUMINANCE;
    tracker.luminance = luminance;
    tracker.scene = seen.scene;
    tracker.theme = seen.theme;
    tracker.view = seen.view;
    tracker.pixels = pixels;
    const committed = state.committed ?? solved.polarity;
    const result =
      committed === solved.polarity
        ? solved
        : solveAdaptiveLegibility(samples, { baseTintAlpha, contrast, glass, dim, forcedPolarity: committed });

    tracker.lastResult = result;
    return result;
  }
}
