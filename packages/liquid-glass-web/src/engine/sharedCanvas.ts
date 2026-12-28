/**
 * The page's one WebGL2 context. All glass is drawn on its canvas, one piece after the other, and
 * copied from there to the piece's own canvas in the same frame, so glass never trails the page.
 */

import { GPU_CANVAS_STEP, quantizeCanvasDim } from "../core/gpuLayout.ts";
import { VERT_FULLSCREEN } from "../shaders/common.ts";
import { FrostPipeline } from "./frost.ts";
import { GpuLegibilityMeter } from "./legibilityMeter.ts";
import { AtlasPages } from "./page/atlasPages.ts";
import { ItemPainter } from "./page/itemPainter.ts";
import { GlProgram, compileVertexShader, createTexture, largestTexture } from "./primitives.ts";

const MAX_SIDE = 4096;
/** Frames a side has to be longer than needed before it shrinks: resizing costs more than it saves. */
const SHRINK_HYSTERESIS_FRAMES = 60;
/** How long the browser gets to bring a lost context back before there is a new one. */
const RESTORE_MS = 1000;
const RETRY_MS = 4 * RESTORE_MS;

const CONTEXT: WebGLContextAttributes = {
  alpha: true,
  antialias: false,
  depth: false,
  powerPreference: "high-performance",
};

/** What the page and every layer are drawn with. It lives and dies with the context. */
export interface GpuTools {
  readonly gl: WebGL2RenderingContext;
  readonly vertexShader: WebGLShader;
  /** A transparent pixel, for a sampler with nothing to read. */
  readonly blank: WebGLTexture;
  readonly frost: FrostPipeline;
  readonly legibility: GpuLegibilityMeter;
  readonly pages: AtlasPages;
  readonly painter: ItemPainter;
}

function createTools(gl: WebGL2RenderingContext): GpuTools {
  // Dithering would make the same glass come out differently each time (Rule W8).
  gl.disable(gl.DITHER);
  const vertexShader = compileVertexShader(gl, VERT_FULLSCREEN);
  return {
    gl,
    vertexShader,
    blank: createTexture(gl, 1, 1),
    frost: new FrostPipeline(gl, vertexShader),
    legibility: new GpuLegibilityMeter(gl, vertexShader),
    pages: new AtlasPages(gl),
    painter: new ItemPainter(gl),
  };
}

/** One side of the canvas: grows at once, and shrinks to what the last second needed. */
class Side {
  private readonly needed: number[] = [];

  fit(current: number, px: number, longest: number): number {
    const { needed } = this;
    const step = quantizeCanvasDim(px, longest);
    if (needed.push(step) > SHRINK_HYSTERESIS_FRAMES) needed.shift();
    return needed.length < SHRINK_HYSTERESIS_FRAMES ? Math.max(current, step) : Math.max(...needed);
  }
}

export class SharedCanvas {
  tools: GpuTools;
  maxTextureSize = 0;
  /** Between losing a context and having one again. */
  lost = false;
  private canvas!: HTMLCanvasElement;
  private width!: Side;
  private height!: Side;
  private retry = 0;
  private readonly onLost: () => void;
  private readonly onBack: () => void;

  /**
   * `onLost` drops everything made with the context; `onBack` says there is one to draw with again.
   * Throws where there is no WebGL2.
   */
  constructor(onLost: () => void, onBack: () => void) {
    this.onLost = onLost;
    this.onBack = onBack;
    this.tools = this.start(this.open());
  }

  /** Sends drawing to a corner of `width` x `height` px. */
  target(width: number, height: number): void {
    const { canvas } = this;
    const { gl } = this.tools;
    const longest = Math.min(this.maxTextureSize, MAX_SIDE);
    const w = this.width.fit(canvas.width, width, longest);
    const h = this.height.fit(canvas.height, height, longest);
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
  }

  /**
   * Copies that corner to a piece of glass. Always straight there: with a 2D canvas in between, the
   * copies of a scrolling page took WebKit 9 ms a frame instead of 0.2, and Firefox 16 instead of 14.
   */
  present(to: CanvasRenderingContext2D, width: number, height: number): void {
    to.globalCompositeOperation = "copy";
    to.drawImage(this.canvas, 0, this.canvas.height - height, width, height, 0, 0, width, height);
  }

  private open(): WebGL2RenderingContext {
    const canvas = document.createElement("canvas");
    canvas.width = GPU_CANVAS_STEP;
    canvas.height = GPU_CANVAS_STEP;
    const gl = canvas.getContext("webgl2", CONTEXT);
    if (!gl) throw new Error("WebGL2 unavailable");
    this.canvas = canvas;
    // Both only matter while this is still the canvas in use.
    canvas.addEventListener("webglcontextlost", (event) => {
      if (canvas !== this.canvas) return;
      event.preventDefault();
      this.lost = true;
      // Now, not once it is back: WebKit reports an error for deleting what a dead context made.
      this.onLost();
      GlProgram.forgetAll();
      this.replaceIn(RESTORE_MS);
    });
    canvas.addEventListener("webglcontextrestored", () => {
      if (canvas === this.canvas) this.resume(gl);
    });
    return gl;
  }

  private start(gl: WebGL2RenderingContext): GpuTools {
    this.maxTextureSize = largestTexture(gl);
    this.width = new Side();
    this.height = new Side();
    return createTools(gl);
  }

  private resume(gl: WebGL2RenderingContext): void {
    window.clearTimeout(this.retry);
    this.tools = this.start(gl);
    this.lost = false;
    this.onBack();
  }

  private replaceIn(ms: number): void {
    window.clearTimeout(this.retry);
    this.retry = window.setTimeout(() => {
      try {
        this.resume(this.open());
      } catch {
        this.replaceIn(RETRY_MS);
      }
    }, ms);
  }
}
