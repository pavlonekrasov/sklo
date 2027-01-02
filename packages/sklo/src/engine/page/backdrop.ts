/**
 * The page behind the glass as one texture, for every piece of glass on it. Scrolling only draws it
 * again from what has been read; when the page itself changes, it is read again a slice per frame, so
 * that nothing that moves ever waits for it.
 */

import { DisplayList, type Moved, type Rect } from "../../core/displayList.ts";
import { createMipTarget, deleteMipTarget, type GlProgram, type MipTarget } from "../primitives.ts";
import type { GpuTools } from "../sharedCanvas.ts";
import { GpuAtlas } from "./atlas.ts";
import { GLASS_SELECTOR, SceneCapture } from "./capture.ts";
import { isScrollDriven, ScrollMotion } from "./scrollMotion.ts";

export interface PageBox {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** The page behind the glass as a mipmapped texture. */
export interface PageTexture {
  readonly texture: WebGLTexture;
  readonly width: number;
  readonly height: number;
  readonly maxLod: number;
  readonly version: number;
  /** Goes up when what is behind the glass changed by itself, and not for a scroll or live media. */
  readonly scene: number;
  /** Goes up with another theme, which what is on the glass has to follow in the same frame. */
  readonly theme: number;
  /** The part of the viewport it shows, CSS px. */
  readonly box: PageBox;
  /** Whether part of `rect` (CSS px) could not be read, so that glass there has nothing to bend. */
  isBlind(rect: Rect): boolean;
}

/** Gives a program that includes `GLSL_PAGE` this frame's page. */
export function bindPage(program: GlProgram, unit: number, page: PageTexture, density: number): GlProgram {
  const { box } = page;
  const w = Math.max(box.w, 1);
  const h = Math.max(box.h, 1);
  return program
    .sample("uPage", unit, page.texture)
    .set("uPageMap", -box.x / w, -box.y / h, 1 / (w * density), 1 / (h * density))
    .set("uPageMips", page.width / (w * density), page.maxLod);
}

export interface PageStats {
  readonly items: number;
  readonly atlasBytes: number;
  /** Complete readings so far. */
  readonly readings: number;
  readonly reading: boolean;
}

/** A texture size is a multiple of this, so that a window being resized doesn't make a new one each frame. */
const TARGET_STEP = 64;
const MAX_DENSITY = 2;
/** What is drawn beyond the edges of the window, for glass there to bend: CSS px, or a tenth of it. */
const MARGIN = 96;
/** How often a canvas that stands still is looked at. */
const WATCH_MS = 250;
/** Share of the window it may scroll before what is beyond it is read. */
const READ_AFTER = 0.35;
/** After this much, the end of what was read is near. */
const HURRY_AFTER = 0.75;

/** How far around it glass sees, at most, CSS px. */
const REACH = 64;

/** How long a slice is, ms. */
const SLICE = 4;
/** When there is nothing to show yet, or what shows is wrong. */
const HURRIED_SLICE = 10;
/** A page that adds this many elements at once has turned over. */
const TURNOVER = 40;
/** After this many attempts, a page that keeps changing its structure is read in one go. */
const MAX_RESTARTS = 2;

/** What happens out of sight of all glass is read once there has been none of it for this long, ms. */
const CALM_MS = 180;
/** What these change stays within the element. */
const PAINT_ONLY = /^(color|fill|stroke|opacity|box-shadow|background-color|border-.*color|outline-color|text-decoration-color)$/;

const isGlass = (node: Node): boolean => {
  const element = node instanceof Element ? node : node.parentElement;
  return !!element?.closest(GLASS_SELECTOR);
};

/** What glass sees on screen now, CSS px. */
function aroundGlass(): Rect[] {
  const spots: Rect[] = [];
  for (const canvas of document.querySelectorAll(".sklo-gl-canvas")) {
    const { left, top, right, bottom, width, height } = canvas.getBoundingClientRect();
    if (width === 0 || right < 0 || bottom < 0 || left > window.innerWidth || top > window.innerHeight) continue;
    spots.push({ x: left - REACH, y: top - REACH, width: width + 2 * REACH, height: height + 2 * REACH });
  }
  return spots;
}

/** Whether none of `spots`, which glass sees, is anywhere near `element`. */
function isAside(element: Element, spots: readonly Rect[]): boolean {
  const { left, top, right, bottom } = element.getBoundingClientRect();
  return spots.every(({ x, y, width, height }) => right < x || left > x + width || bottom < y || top > y + height);
}

/** Whether a new `style` can only show where the element itself is: nothing is laid out around it or in it. */
function isLoose(element: Element): boolean {
  if (element.childElementCount > 0 || element.shadowRoot) return false;
  return /^(absolute|fixed)$/.test(getComputedStyle(element).position);
}

/** Whether a transition of `property` can't show in glass, because all it does is recolor what is aside. */
const isHidden = (element: Element, property: string, spots: readonly Rect[]): boolean =>
  PAINT_ONLY.test(property) && isAside(element, spots);

/** What but glass is on its way to somewhere: in sight of glass, or not. What never ends, or only moves with a scroll, is not waited for. */
function pageMotion(): { inSight: boolean; aside: boolean } {
  const motion = { inSight: false, aside: false };
  let spots: Rect[] | undefined;
  for (const animation of document.getAnimations?.() ?? []) {
    const { playState, effect } = animation;
    if (playState !== "running" || !(effect instanceof KeyframeEffect) || !effect.target) continue;
    if (isScrollDriven(animation) || effect.getComputedTiming().endTime === Infinity || isGlass(effect.target)) continue;
    const property = animation instanceof CSSTransition ? animation.transitionProperty : "";
    motion[isHidden(effect.target, property, (spots ??= aroundGlass())) ? "aside" : "inSight"] = true;
  }
  return motion;
}

/** What everything on the page takes its look from. */
function themeOf(): string {
  const [html, body] = [document.documentElement, document.body].map((element) => getComputedStyle(element));
  return `${html.backgroundColor}|${html.color}|${body.backgroundColor}|${body.color}`;
}

/** What it knows of the page, read again when a context is lost. */
interface Gpu {
  readonly tools: GpuTools;
  readonly atlas: GpuAtlas;
  readonly list: DisplayList;
  readonly capture: SceneCapture;
}

export class PageBackdrop {
  private readonly wake: () => void;
  private readonly stop = new AbortController();
  private gpu: Gpu | null = null;
  private target: MipTarget | null = null;

  /** The page is not what it was when the last reading started. */
  private changed = true;
  /** Elements came or went, which a walk through them doesn't survive. */
  private restructured = false;
  /** Another page, or another theme: what is on show is wrong. */
  private turnedOver = false;
  /** That happened since the reading under way started. */
  private outdated = false;
  /** It has another theme since the last frame. */
  private rethemed = false;
  /** It is another page, which has yet to be read. */
  private replaced = false;
  private restarts = 0;
  private moving = false;
  /** What glass sees now, until the next frame. */
  private spots: readonly Rect[] | undefined;
  private readonly scrollMotion = new ScrollMotion(isGlass, (element) => isAside(element, (this.spots ??= aroundGlass())));
  private theme = "";
  private density = 0;
  private live = false;
  private watching: ReturnType<typeof setTimeout> | undefined;
  /** Runs out once it is calm out of sight of all glass. */
  private calming: ReturnType<typeof setTimeout> | undefined;
  /** What was out of sight when its style last changed. */
  private readonly aside = new WeakSet<Element>();
  /** The reading under way is of a page that changed, not only of more of it. */
  private news = false;

  private drawn = "";
  private version = 0;
  private scene = 0;
  private themes = 0;
  private readings = 0;

  constructor(wake: () => void) {
    this.wake = wake;
    this.listen();
  }

  /** It has more to do, or what it shows moves by itself. */
  get busy(): boolean {
    return this.live || !!this.gpu?.capture.running;
  }

  /** The page as of this frame, or null until it has been read once. */
  read(tools: GpuTools, maxTextureSize: number): PageTexture | null {
    if (tools.gl.isContextLost()) return null;
    const gpu = this.gpu?.tools === tools ? this.gpu : this.begin(tools, maxTextureSize);
    this.capture(gpu.capture, gpu.list);
    const { shown } = gpu.capture;
    if (!shown) return null;
    this.live = gpu.capture.refreshLive();
    this.watch(gpu.capture);
    const moved = gpu.capture.moved();
    const box = this.draw(gpu, moved, maxTextureSize, shown.floor);
    if (!this.target) return null;
    const { texture, width, height, maxLod } = this.target;
    return {
      texture,
      width,
      height,
      maxLod,
      version: this.version,
      scene: this.scene,
      theme: this.themes,
      box,
      isBlind: (rect) => gpu.capture.isBlind(rect, moved),
    };
  }

  /** Looks after canvases that stand still, which the engine isn't kept running for. */
  private watch(capture: SceneCapture): void {
    if (this.live || this.watching || !capture.hasCanvas) return;
    this.watching = setTimeout(() => {
      this.watching = undefined;
      if (this.gpu?.capture !== capture) return;
      if (!document.hidden && capture.stirs()) this.wake();
      else this.watch(capture);
    }, WATCH_MS);
  }

  /** Forgets everything it made with the context. */
  reset(): void {
    const { gpu } = this;
    if (gpu && !gpu.tools.gl.isContextLost()) {
      deleteMipTarget(gpu.tools.gl, this.target);
      gpu.atlas.dispose();
    }
    this.gpu = null;
    this.target = null;
    this.drawn = "";
    this.changed = true;
  }

  stats(): PageStats {
    return {
      items: this.gpu?.list.items.size ?? 0,
      atlasBytes: this.gpu?.atlas.bytes ?? 0,
      readings: this.readings,
      reading: !!this.gpu?.capture.running,
    };
  }

  destroy(): void {
    clearTimeout(this.watching);
    clearTimeout(this.calming);
    this.stop.abort();
    this.reset();
  }

  private listen(): void {
    const { signal } = this.stop;
    const change = () => {
      this.changed = true;
      this.wake();
    };
    const mutations = new MutationObserver((records) => this.onMutations(records));
    mutations.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    let height = document.body.offsetHeight;
    const sizes = new ResizeObserver(() => {
      if (document.body.offsetHeight === height) return;
      height = document.body.offsetHeight;
      change();
    });
    sizes.observe(document.body);
    signal.addEventListener("abort", () => {
      mutations.disconnect();
      sizes.disconnect();
    });

    const passive = { capture: true, passive: true, signal };
    window.addEventListener("resize", change, passive);
    // A theme that is all CSS changes nothing in the page.
    const onScheme = () => {
      this.checkTheme();
      change();
    };
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", onScheme, { signal });
    for (const type of ["load", "loadeddata"]) document.addEventListener(type, change, passive);
    for (const type of ["play", "seeked"]) document.addEventListener(type, this.wake, passive);
    for (const type of ["transitionrun", "animationstart"]) {
      document.addEventListener(
        type,
        (event) => {
          const { target } = event;
          if (!(target instanceof Node) || isGlass(target)) return;
          if (event instanceof AnimationEvent && this.followsScroll(target, event.animationName)) return this.wake();
          const property = event instanceof TransitionEvent ? event.propertyName : "";
          if (target instanceof Element && isHidden(target, property, aroundGlass())) return this.readWhenCalm();
          this.moving = true;
          change();
        },
        passive,
      );
    }
    const onFonts = () => {
      this.gpu?.capture.fontsChanged();
      change();
    };
    document.fonts?.addEventListener("loadingdone", onFonts, { signal });
  }

  /** Whether the animation that started is one that is looked at every frame anyway. */
  private followsScroll(target: Node, name: string): boolean {
    if (!(target instanceof Element)) return false;
    return target.getAnimations().some((animation) => (animation as CSSAnimation).animationName === name && this.scrollMotion.has(animation));
  }

  /** For a change that no glass shows now, but may once the page has scrolled. */
  private readWhenCalm(): void {
    clearTimeout(this.calming);
    this.calming = setTimeout(() => {
      this.changed = true;
      this.wake();
      if (pageMotion().aside) this.readWhenCalm();
    }, CALM_MS);
  }

  private onMutations(records: readonly MutationRecord[]): void {
    let added = 0;
    let restyled = false;
    let spots: Rect[] | undefined;
    for (const { type, target, attributeName, addedNodes, removedNodes } of records) {
      // The engine's own canvases change as it draws, which is no reason to draw.
      if (target instanceof Element && target.matches(".sklo-gl-canvas")) continue;
      if (attributeName === "style" && target instanceof Element && isLoose(target) && !isGlass(target)) {
        const before = this.aside.has(target);
        const now = isAside(target, (spots ??= aroundGlass()));
        this.aside[now ? "add" : "delete"](target);
        // One that has just left still shows in the glass.
        if (before && now) {
          this.readWhenCalm();
          continue;
        }
      }
      this.wake();
      if (isGlass(target)) continue;
      if (type === "childList") {
        const nodes = [...addedNodes, ...removedNodes];
        if (nodes.every((node) => node instanceof Element && node.matches(GLASS_SELECTOR))) continue;
        this.restructured = true;
        for (const node of addedNodes) if (node instanceof Element) added += 1 + node.getElementsByTagName("*").length;
      }
      restyled ||= target === document.documentElement || target === document.body;
      this.changed = true;
    }
    if (added >= TURNOVER) {
      this.replaced = true;
      this.turnOver();
    }
    if (restyled) this.checkTheme();
  }

  private checkTheme(): void {
    if (themeOf() === this.theme) return;
    // One that comes with another page shows along with it.
    this.rethemed = !this.replaced;
    this.turnOver();
  }

  private turnOver(): void {
    this.turnedOver = true;
    this.outdated = true;
  }

  private begin(tools: GpuTools, maxTextureSize: number): Gpu {
    this.reset();
    const atlas = new GpuAtlas(maxTextureSize, tools.pages);
    const list = new DisplayList();
    const capture = new SceneCapture(atlas, list, (where) => {
      // An icon whose color fades is another picture at every reading, which must not lead to the next one.
      if (where && isAside(where, aroundGlass())) return this.readWhenCalm();
      this.changed = true;
      this.wake();
    });
    // WebKit translates a shader when it first draws, which had better not be when something shows.
    tools.painter.warm();
    this.gpu = { tools, atlas, list, capture };
    return this.gpu;
  }

  /** Reads the page for one slice, if there is anything to read. */
  private capture(capture: SceneCapture, list: DisplayList): void {
    const density = Math.min(window.devicePixelRatio || 1, MAX_DENSITY);
    const extent = Math.min(window.innerWidth, window.innerHeight) || 1;
    const drift = capture.drift() / extent;
    if (this.rethemed && capture.shown) {
      capture.recolor(aroundGlass());
      this.scene += 1;
      this.themes += 1;
    }
    this.rethemed = false;
    this.spots = undefined;
    if (!capture.running) {
      this.changed ||= this.scrollMotion.moved;
      this.news = !capture.shown || this.changed || density !== this.density;
      if (!this.news && drift < READ_AFTER) return;
      this.restarts = 0;
      this.density = density;
      this.start(capture);
    } else if (this.outdated || (this.restructured && capture.walking)) {
      this.restarts += 1;
      this.start(capture);
    }

    const hurried = !capture.shown || this.turnedOver || drift > HURRY_AFTER;
    const before = list.version;
    const atOnce = capture.walking && this.restarts > MAX_RESTARTS;
    if (!capture.advance(atOnce ? Infinity : hurried ? HURRIED_SLICE : SLICE)) return;
    this.readings += 1;
    this.turnedOver = false;
    this.replaced = false;
    if (this.news && list.version !== before) this.scene += 1;
    if (this.moving) {
      // Once more after it has arrived.
      this.moving = pageMotion().inSight;
      this.changed = true;
    }
  }

  private start(capture: SceneCapture): void {
    this.changed = false;
    this.restructured = false;
    this.outdated = false;
    this.theme = themeOf();
    this.scrollMotion.record(document.getAnimations?.() ?? []);
    capture.start(this.density, this.turnedOver && capture.shown !== null);
  }

  /** Draws the part of the page in the window, unless it already shows that. */
  private draw(gpu: Gpu, moved: Moved, maxTextureSize: number, floor: readonly [number, number, number, number]): PageBox {
    const { list, capture, atlas } = gpu;
    const { gl, painter, pages } = gpu.tools;
    const { innerWidth, innerHeight } = window;
    const x = Math.min(MARGIN, Math.round(innerWidth / 10));
    const y = Math.min(MARGIN, Math.round(innerHeight / 10));
    const box: PageBox = { x: -x, y: -y, w: innerWidth + 2 * x, h: innerHeight + 2 * y };
    const scale = Math.min(this.density, maxTextureSize / box.w, maxTextureSize / box.h);
    const stepped = (size: number) => Math.min(maxTextureSize, Math.ceil((size * scale) / TARGET_STEP) * TARGET_STEP);
    const width = stepped(box.w);
    const height = stepped(box.h);

    if (this.target?.width !== width || this.target.height !== height) {
      deleteMipTarget(gl, this.target);
      this.target = createMipTarget(gl, width, height);
      this.drawn = "";
    }
    const offsets = list.scrollData(moved);
    const state = [box.w, box.h, list.version, capture.pictures.version, atlas.generation, floor, ...offsets.map((v) => Math.round(v * 100))];
    const key = state.join();
    if (!this.target || key === this.drawn) return box;

    const { data, runs, rebuilt } = list.instances(atlas);
    if (rebuilt) {
      const clips = list.clipData();
      painter.setInstances(data, runs);
      painter.setClips(clips.data, clips.count);
      painter.setScroll(list.scrollData(moved));
    } else {
      painter.setScroll(offsets);
    }
    painter.paint(this.target, { originX: x, originY: y, scaleX: width / box.w, scaleY: height / box.h, clear: floor }, pages);
    gl.bindTexture(gl.TEXTURE_2D, this.target.texture);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.drawn = key;
    this.version += 1;
    return box;
  }
}
