/**
 * Draws the glass of a whole page. There is one loop, which runs while something moves and stops
 * when nothing does, and in each frame every layer draws in turn with the page's one WebGL2 context.
 */

import {
  pauseProMotionActivity,
  pulseProMotionActivity,
  recordProMotionRaf,
  recordProMotionWork,
} from "./proMotion.ts";
import { PageBackdrop, type PageStats, type PageTexture } from "./page/backdrop.ts";
import { GlProgram, Readback } from "./primitives.ts";
import { SharedCanvas, type GpuTools } from "./sharedCanvas.ts";
import { Steps } from "./steps.ts";

export interface GlassLayerFrame extends GpuTools {
  readonly now: number;
  readonly dpr: number;
  /** The page behind the glass, or null while it has yet to be read. */
  readonly page: PageTexture | null;
  /** Sends drawing to the shared canvas, into a corner of `width` x `height` px. */
  target(width: number, height: number): void;
  /** Copies that corner to the layer's own canvas. */
  present(to: CanvasRenderingContext2D, width: number, height: number): void;
}

export interface GlassLayer {
  /** Whether other glass lies on it, which is drawn after it. */
  readonly isPanel?: boolean;
  /** Draws if anything changed. Returns whether it wants another frame. */
  render(frame: GlassLayerFrame): boolean;
  /** Draws again on the next frame, even if nothing changed. */
  redraw(): void;
  /** Forgets what it drew, and everything it made with the context. */
  reset(): void;
}

export interface GlassEngineTelemetry {
  readonly contexts: number;
  /** Shaders are still compiling, so some glass may show its fallback or its previous look. */
  readonly compiling: boolean;
  readonly fps: number;
  readonly draws: number;
  readonly cpuMs: number;
  readonly layers: number;
  readonly maxTextureSize: number;
  readonly page: PageStats | null;
}

/** How long the loop goes on after the last sign of life, in ms. */
const LINGER_MS = 600;
/**
 * No frame fetches pixels until glass has stood still for a moment, because React only removes a menu's
 * panel after it has folded. A long drag can't hold them for more than this: a menu that is opened and
 * closed again at once moves for a little over a second, and for as many frames on a slow machine.
 */
const HOLD_MS = 2000;
const HOLD_FRAMES = 120;
const REST_MS = 100;
const TELEMETRY_MS = 400;
/** How often to look whether the glass on screen has compiled, before compiling anything ahead. */
const PREPARE_POLL_MS = 200;
const MAX_DENSITY = 3;

/** Whatever may move glass, or what is behind it. */
const STIRS =
  "resize scroll wheel keydown pointerdown pointermove pointerup transitionrun transitionend animationstart animationend";

const noTally = () => ({ frames: 0, draws: 0, ms: 0, since: performance.now() });

export class GlassEngine {
  private static shared: GlassEngine | null | undefined;

  /** The page's engine, or null where there is no WebGL2 or no page. */
  static get(): GlassEngine | null {
    if (typeof document === "undefined") return null;
    if (GlassEngine.shared === undefined) {
      try {
        GlassEngine.shared = new GlassEngine();
      } catch {
        GlassEngine.shared = null;
      }
    }
    return GlassEngine.shared;
  }

  private readonly layers = new Set<GlassLayer>();
  private readonly panels = new Set<GlassLayer>();
  /** Panels that are closed, for which the page is read ahead. */
  private awaited = 0;
  /** There while there is glass, or going to be. */
  private page: PageBackdrop | null = null;
  private readonly canvas = new SharedCanvas(
    () => {
      this.page?.reset();
      this.resetLayers();
    },
    () => this.wake(),
  );
  private request = 0;
  private awakeUntil = 0;
  /** When glass began to move, 0 while it stands still, for how many frames it has, and when it last did. */
  private movingSince = 0;
  private movingFrames = 0;
  private movedAt = 0;
  private tally = noTally();
  private stats: Pick<GlassEngineTelemetry, "contexts" | "fps" | "draws" | "cpuMs"> = {
    contexts: 1,
    fps: 0,
    draws: 0,
    cpuMs: 0,
  };

  private constructor() {
    this.listen();
    Object.assign(window, { __skloEngine: { stats: () => this.getTelemetry(), wake: () => this.wake() } });
  }

  /**
   * Gets ready for a layer that may come at any moment, until the returned function is called: the page is
   * read, and `start` runs on the current context to get programs compiling.
   */
  prepare(start: (gl: WebGL2RenderingContext, vertex: WebGLShader) => void): () => void {
    const stop = this.compileAhead(start);
    this.awaited += 1;
    this.begin();
    return () => {
      stop();
      this.awaited -= 1;
      this.end();
    };
  }

  /**
   * After the programs of the glass already on screen, which would otherwise wait for these too. Without the
   * extension it has to be at once, because every later compile would hold up the glass in use.
   */
  private compileAhead(start: (gl: WebGL2RenderingContext, vertex: WebGLShader) => void): () => void {
    const run = () => {
      const { lost, tools } = this.canvas;
      if (!lost) start(tools.gl, tools.vertexShader);
    };
    if (!this.canvas.tools.gl.getExtension("KHR_parallel_shader_compile")) {
      run();
      return () => {};
    }
    const timer = window.setInterval(() => {
      if (GlProgram.compiling) return;
      window.clearInterval(timer);
      run();
    }, PREPARE_POLL_MS);
    return () => window.clearInterval(timer);
  }

  addLayer(layer: GlassLayer): () => void {
    this.layers.add(layer);
    if (layer.isPanel) this.panels.add(layer);
    this.begin();
    return () => {
      this.layers.delete(layer);
      this.panels.delete(layer);
      this.end();
    };
  }

  private begin(): void {
    this.page ??= new PageBackdrop(() => this.wake());
    this.wake();
  }

  private end(): void {
    if (this.layers.size + this.awaited > 0) return;
    this.page?.destroy();
    this.page = null;
    cancelAnimationFrame(this.request);
    this.request = 0;
    pauseProMotionActivity();
  }

  /** Something may have moved: look, and keep looking for a while. */
  wake(): void {
    if (this.canvas.lost || !this.page) return;
    this.awakeUntil = performance.now() + LINGER_MS;
    this.next();
  }

  getTelemetry(): GlassEngineTelemetry {
    return {
      ...this.stats,
      page: this.page?.stats() ?? null,
      compiling: GlProgram.compiling,
      layers: this.layers.size,
      maxTextureSize: this.canvas.maxTextureSize,
    };
  }

  private listen(): void {
    const wake = () => this.wake();
    for (const type of STIRS.split(" ")) window.addEventListener(type, wake, { capture: true, passive: true });
    // A canvas may come back empty from a hidden tab (iOS 18, WebKit bug 267291) or from the
    // back-forward cache, so everything is drawn again. Its context, and what was made with it, is fine.
    const redraw = () => {
      for (const layer of this.layers) layer.redraw();
      this.wake();
    };
    document.addEventListener("visibilitychange", () => (document.hidden ? pauseProMotionActivity() : redraw()));
    window.addEventListener("pageshow", (event) => {
      if (event.persisted) redraw();
    });
  }

  private resetLayers(): void {
    for (const layer of this.layers) layer.reset();
  }

  /** Asks for another frame, unless one is on its way. */
  private next(): void {
    this.request ||= requestAnimationFrame((now) => {
      this.request = 0;
      recordProMotionRaf(now);
      this.frame(now);
    });
  }

  /** `between` two of the browser's frames there may be one more, on 120 Hz screens. */
  private frame(now: number, between = false): void {
    if (document.hidden || this.canvas.lost || !this.page) return;
    if (GlProgram.queueBlocked) {
      this.next();
      return;
    }
    const began = performance.now();
    Steps.run(now);
    const moving = this.drawLayers(now, this.readPage());
    const ended = performance.now();
    recordProMotionWork(ended - began);
    this.tally.frames += 1;
    this.tally.ms += ended - began;

    if (moving) {
      this.movingSince ||= ended;
      this.movingFrames += 1;
      this.movedAt = ended;
    } else if (ended - this.movedAt > REST_MS) {
      this.movingSince = this.movingFrames = 0;
    }
    Readback.held =
      this.movingSince > 0 && (ended - this.movingSince < HOLD_MS || this.movingFrames < HOLD_FRAMES);
    // From the end: a frame can take longer than this.
    if (moving) this.awakeUntil = ended + LINGER_MS;
    const goesOn = ended < this.awakeUntil || !!this.page?.busy;
    this.report(ended, goesOn);
    if (!goesOn || between) return;
    if (moving) pulseProMotionActivity(now, (at) => this.frame(at, true));
    this.next();
  }

  /** Without it glass is frost, which beats no frame at all when something on the page can't be read. */
  private readPage(): PageTexture | null {
    try {
      return this.page?.read(this.canvas.tools, this.canvas.maxTextureSize) ?? null;
    } catch {
      this.cleanState();
      return null;
    }
  }

  private drawLayers(now: number, page: PageTexture | null): boolean {
    const { canvas } = this;
    const frame: GlassLayerFrame = {
      ...canvas.tools,
      now,
      dpr: Math.min(window.devicePixelRatio || 1, MAX_DENSITY),
      page,
      target: (width, height) => canvas.target(width, height),
      present: (to, width, height) => {
        this.tally.draws += 1;
        canvas.present(to, width, height);
      },
    };
    let moving = false;
    this.cleanState();
    const draw = (layer: GlassLayer) => {
      try {
        if (layer.render(frame)) moving = true;
      } catch {
        // It may have stopped anywhere; the others must not notice.
        this.cleanState();
      }
    };
    this.panels.forEach(draw);
    for (const layer of this.layers) if (!layer.isPanel) draw(layer);
    canvas.tools.legibility.send();
    return moving;
  }

  /** What every layer finds, and leaves behind. The triangle they all draw needs no vertex data. */
  private cleanState(): void {
    const { gl } = this.canvas.tools;
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
  }

  private report(now: number, goesOn: boolean): void {
    const { frames, draws, ms, since } = this.tally;
    if (goesOn && now - since < TELEMETRY_MS) return;
    const perSecond = 1000 / Math.max(now - since, 1);
    this.stats = {
      contexts: 1,
      fps: goesOn ? Math.round(frames * perSecond) : 0,
      draws: Math.round(draws * perSecond),
      cpuMs: Number((ms / frames).toFixed(2)),
    };
    this.tally = noTally();
  }
}
