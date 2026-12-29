/**
 * Reads the page into a display list: every box, text and picture glass may show, where it lay before
 * anything scrolled, so that scrolling only moves what has been read. A page is read in slices, one a
 * frame, and until that is complete the last reading stays on show.
 */

import { type ParsedBackgroundLayer, parseCssBackgroundLayers } from "../../core/backdrop.ts";
import { type ParsedCssColor, parseCssColor } from "../../core/cssColor.ts";
import type { Blend, Clip, DisplayList, Moved, Place, Point, Radii, Rect, Rgba, SceneItem } from "../../core/displayList.ts";
import { assignOrders, type OrderElement, paintSequence } from "../../core/paintOrder.ts";
import {
  backgroundChunks,
  bitmapScale,
  clipPathBox,
  composeFloor,
  cornerRadii,
  parseBoxShadows,
  snapRectToDevice,
} from "../../core/sceneCaptureMath.ts";
import { isIosWebKit } from "../../core/proMotion.ts";
import { isSystemDark } from "../capabilities.ts";
import type { GpuAtlas } from "./atlas.ts";
import { CanvasWatch } from "./canvasWatch.ts";
import { ATLAS_BUDGET_BYTES, ATLAS_MAX_BITMAP } from "./atlasPlanner.ts";
import {
  boxesIntersect,
  drawnMediaBox,
  drawTextRuns,
  gradientTile,
  inlineSvgImage,
  isForeign,
  isMedia,
  loadImage,
  type MediaElement,
  measureTextNodes,
  mediaSize,
  paintBackgroundLayer,
  px,
} from "./paint.ts";
import { Pictures } from "./pictures.ts";

/** What glass doesn't see: itself, and what the page asks it to overlook. */
export const GLASS_SELECTOR =
  ".sklo-glass-surface, .sklo-switch, .sklo-slider, .sklo-scroll-edge, .sklo-gl-canvas, [data-sklo-ignore]";

type WithoutOrder<T> = T extends unknown ? Omit<T, "order"> & { order: number } : never;
type Draft = WithoutOrder<SceneItem>;
/** A draft without what it has in common with the rest of its element. */
type Look<T = SceneItem> = T extends unknown ? Omit<T, "key" | "order" | "scroller" | "clip" | "opacity" | "blend"> : never;

interface Node extends OrderElement<Draft> {
  readonly drafts: Draft[];
  readonly children: Node[];
}

/** What an element takes from the ones around it. */
interface Surroundings {
  /** Where it is, by its `position`. */
  readonly flow: Place;
  readonly absolute: Place;
  readonly fixed: Place;
  readonly opacity: number;
  readonly blend: Blend;
  /** `z-index` applies to the children of flex and grid containers whatever their position. */
  readonly flexItem: boolean;
  /** An element off screen cuts off everything in it but `position: fixed`. */
  readonly onlyFixed: boolean;
}

/** An element that shows, and how. */
interface Seen {
  readonly el: Element;
  readonly cs: CSSStyleDeclaration;
  readonly node: Node;
  readonly box: Rect;
  readonly radii: Radii;
  readonly place: Place;
  readonly opacity: number;
  readonly blend: Blend;
}

/** An element on show, and where the text in it is. */
interface Sight {
  readonly seen: Seen;
  readonly inside: Place;
}

/** Something that moves what is in it: the window, a scroller, or a sticky element. */
interface Scroller {
  readonly id: number;
  /** null for the window. */
  readonly el: Element | null;
  readonly sticky: boolean;
  /** Its scroll position when it was first seen; where it was in its parent, for a sticky element. */
  readonly origin: Point;
}

interface PlacedScroller extends Scroller {
  readonly parent: number;
  /** Its scroll position when this reading began. */
  readonly from: Point;
}

interface LiveMedia {
  readonly el: HTMLVideoElement | HTMLCanvasElement;
  readonly picture: number;
  readonly width: number;
  readonly height: number;
  /** Where in a video the picture on show is from. */
  time: number;
}

interface Reading {
  /** What there is behind everything, premultiplied. */
  readonly floor: Rgba;
  /** What the page may show but not read. */
  readonly blind: readonly (Place & { readonly rect: Rect })[];
  readonly live: readonly LiveMedia[];
  readonly scrollers: readonly PlacedScroller[];
  readonly clips: readonly Clip[];
  readonly sights: readonly Sight[];
}

const WINDOW = 1;
/** How large a piece of a background may be, CSS px, and that of a pattern, device px. */
const CHUNK = 500;
const PATTERN_CHUNK = 512;
/** Texels one background may take up. */
const BACKGROUND_TEXELS = ATLAS_BUDGET_BYTES / 16;
const MIN_DETAIL = 1 / 8;
/** Below this many texels, twice the detail fits, next to what is then still on show. */
const ROOMY_TEXELS = ATLAS_BUDGET_BYTES / 30;

/** Drafts of one element, by the last part of their key. */
const [BOX, MEDIA, BORDER, TEXT, PIECES, PARTS] = [0, 1, 2, 3, 8, 256];
/** Clips of one element, likewise. */
const [CUT_OVERFLOW, CUT_ROUNDED, CUT_FIXED, CUT_SHAPE, CUTS] = [0, 1, 2, 3, 4];

/** The blend modes there are, as those the GPU can do: the ones that share one agree on black and white. */
const BLENDS: Readonly<Record<string, Blend>> = {
  normal: "normal",
  multiply: "multiply",
  darken: "multiply",
  screen: "screen",
  lighten: "screen",
  exclusion: "exclusion",
  difference: "exclusion",
  "plus-lighter": "add",
};

const HOLDS_FIXED = /\b(?:paint|layout|strict|content)\b/;
const CLEAR: Rgba = [0, 0, 0, 0];
const SQUARE: Radii = [0, 0, 0, 0];
const SEALED = /^(?:iframe|object|embed)$/;

const toRgba = (c: ParsedCssColor | null): Rgba => (c ? [c.r / 255, c.g / 255, c.b / 255, c.alpha] : CLEAR);
const isSet = (value: string) => value !== "" && value !== "none";
const scrolls = (value: string) => value === "auto" || value === "scroll";
const isEmptyRect = ({ width, height }: Rect) => !(width > 0 && height > 0);

const scrollOf = (el: Element | null): Point =>
  el ? [el.scrollLeft, el.scrollTop] : [window.scrollX, window.scrollY];

function intersection(a: Rect, b: Rect): Rect {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return {
    x,
    y,
    width: Math.min(a.x + a.width, b.x + b.width) - x,
    height: Math.min(a.y + a.height, b.y + b.height) - y,
  };
}

function union(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}

/** Whether it is a picture or another page, not a box with things in it. */
const isReplaced = (el: Element): boolean => el instanceof SVGSVGElement || isMedia(el) || SEALED.test(el.localName);

/** Whether `position: fixed` is relative to this element for what is in it. */
const holdsFixed = ({ transform, filter, perspective, contain }: CSSStyleDeclaration): boolean =>
  isSet(transform) || isSet(filter) || isSet(perspective) || HOLDS_FIXED.test(contain);

function isOnTop(el: Element): boolean {
  try {
    return (el.localName === "dialog" && el.matches(":modal")) || (el.hasAttribute("popover") && el.matches(":popover-open"));
  } catch {
    // Older WebKit throws on selectors it doesn't know.
    return false;
  }
}

const radiiOf = (cs: CSSStyleDeclaration, { width, height }: Rect): Radii =>
  cornerRadii(
    [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius],
    width,
    height,
  );

/** The page's own color, which is that of an empty page where it has none. */
function floorOf(ground: Element): Rgba {
  const { colorScheme } = getComputedStyle(document.documentElement);
  const dark = /dark/.test(colorScheme) && (!/light/.test(colorScheme) || isSystemDark());
  const empty = dark ? { r: 18, g: 18, b: 18, alpha: 1 } : { r: 255, g: 255, b: 255, alpha: 1 };
  return composeFloor([empty, parseCssColor(getComputedStyle(ground).backgroundColor)]);
}

/** Layers of a background that can be cut into the same pieces: device px of the pattern they repeat, or null. */
interface LayerGroup {
  readonly pattern: readonly [width: number, height: number] | null;
  readonly layers: ParsedBackgroundLayer[];
}

function groupLayers(layers: readonly ParsedBackgroundLayer[], scale: number): LayerGroup[] {
  const groups: LayerGroup[] = [];
  for (const layer of layers) {
    const tile = layer.repeatX && layer.repeatY ? gradientTile(layer) : null;
    const pattern = tile && ([Math.max(1, Math.round(tile[0] * scale)), Math.max(1, Math.round(tile[1] * scale))] as const);
    const last = groups.at(-1);
    if (last && last.pattern?.join() === pattern?.join()) last.layers.push(layer);
    else groups.push({ pattern, layers: [layer] });
  }
  return groups;
}

export class SceneCapture {
  /** The last complete reading. */
  shown: Reading | null = null;
  /** Between two elements: what it knows so far is wrong if the page changes its structure now. */
  walking = false;
  readonly pictures: Pictures;
  private readonly list: DisplayList;
  private readonly onChange: (where?: Element) => void;
  private readonly range = document.createRange();

  private readonly nodeIds = new WeakMap<Element, number>();
  private lastNodeId = 0;
  private readonly scrollerOf = new WeakMap<Element, Scroller>();
  private readonly stickyOf = new WeakMap<Element, Scroller>();
  private readonly windowScroller: Scroller = { id: WINDOW, el: null, sticky: false, origin: scrollOf(null) };
  private lastScrollerId = WINDOW;
  /** How finely it paints pictures: less when they would not fit in the atlas. */
  private detail = 1;
  /** Goes up when fonts arrive, which can change a text that keeps its size. */
  private fonts = 0;

  // The reading under way.
  private reading: Generator<void, void> | null = null;
  private deadline = 0;
  /** What it read is on show, but some of its pictures are still to come. */
  private filling = false;
  private scale = 1;
  private area: Rect = { x: 0, y: 0, width: 0, height: 0 };
  private areaAtStart = this.area;
  private scrollers: PlacedScroller[] = [];
  private moves = new Map<number, Point>();
  private clips: Clip[] = [];
  private blind: (Place & { rect: Rect })[] = [];
  private live: LiveMedia[] = [];
  private sights: Sight[] = [];
  private readonly canvases: CanvasWatch;
  /** The element whose background is the page's own. */
  private ground: Element = document.documentElement;
  private bodyScrollsWindow = true;

  /** `onChange` hears that something it needs has finished loading, and `where` that shows if it is an icon. */
  constructor(atlas: GpuAtlas, list: DisplayList, onChange: (where?: Element) => void) {
    this.pictures = new Pictures(atlas);
    this.canvases = new CanvasWatch((picture) => atlas.glance(picture));
    this.list = list;
    this.onChange = onChange;
  }

  get running(): boolean {
    return this.reading !== null;
  }

  /**
   * Starts to read the page at `scale` device px per CSS px, instead of what it may be reading. An
   * `eager` reading is on show before its pictures are painted.
   */
  start(scale: number, eager = false): void {
    this.filling = false;
    this.reading = this.read(scale, eager);
  }

  /** Reads on for about `budget` ms. Returns whether that completed it. */
  advance(budget: number): boolean {
    if (!this.reading) return true;
    this.deadline = performance.now() + budget;
    const { done = false } = this.reading.next();
    if (done) this.reading = null;
    if (this.filling) this.list.refresh();
    if (done) this.filling = false;
    return done;
  }

  /**
   * The page has another theme: gives what is on show around `spots` (CSS px, on screen) its new look
   * at once. The rest of the page, and what the theme moved, takes the next reading.
   */
  recolor(spots: readonly Rect[]): void {
    const { shown } = this;
    if (!shown || spots.length === 0) return;
    this.pictures.begin();
    this.clips = [];
    this.moves = this.track(shown.scrollers, new Map());
    this.area = spots.reduce(union);
    const near = new Set<number>();
    const fresh = new Map<number, SceneItem>();
    for (const { seen, inside } of shown.sights) {
      const { el, cs, node } = seen;
      const { left: x, top: y, width, height } = el.getBoundingClientRect();
      const box = { x, y, width, height };
      if (!spots.some((spot) => boxesIntersect(box, spot))) continue;
      const now: Seen = { ...seen, box, radii: radiiOf(cs, box), node: { ...node, drafts: [] } };
      this.paintBox(now);
      if (!isReplaced(el)) this.paintText(now, inside);
      near.add(this.nodeId(el));
      for (const draft of now.node.drafts) fresh.set(draft.key, draft);
    }
    this.pictures.paint(() => false, true).next();
    const items = [...this.list.items].flatMap(([key, item]) => {
      if (!near.has(Math.floor(key / PARTS))) return item;
      // An icon in its new color may still be loading.
      return fresh.get(key) ?? (key % PARTS === MEDIA ? item : []);
    });
    this.clips = [...new Map([...shown.clips, ...this.clips].map((clip) => [clip.id, clip])).values()];
    this.blind = [...shown.blind];
    this.live = [...shown.live];
    this.scrollers = [...shown.scrollers];
    this.sights = [...shown.sights];
    this.show(items);
  }

  fontsChanged(): void {
    this.fonts += 1;
  }

  /** How far everything on show has moved. */
  moved(): Moved {
    return this.track(this.shown?.scrollers ?? [], new Map());
  }

  /** The farthest that anything has scrolled since what is on show was read, CSS px. */
  drift(): number {
    let most = 0;
    for (const { el, sticky, from } of this.shown?.scrollers ?? []) {
      if (sticky) continue;
      const [x, y] = scrollOf(el);
      most = Math.max(most, Math.abs(x - from[0]), Math.abs(y - from[1]));
    }
    return most;
  }

  /** Whether part of `rect` can't be read. */
  isBlind(rect: Rect, moved: Moved): boolean {
    return !!this.shown?.blind.some((spot) => {
      const seen = this.list.visible(spot.rect, spot, moved);
      return seen !== null && boxesIntersect(seen, rect);
    });
  }

  /** Paints the videos and canvases on screen that have changed. Returns whether any still changes. */
  refreshLive(): boolean {
    let any = false;
    for (const media of this.onScreen()) {
      const { el, picture, width, height } = media;
      if (el instanceof HTMLVideoElement) {
        any ||= !el.paused && !el.ended;
        if (el.currentTime === media.time) continue;
        media.time = el.currentTime;
      } else {
        if (!this.canvases.moves(el, picture)) continue;
        any = true;
      }
      this.pictures.repaint(picture, width, height, el);
    }
    return any;
  }

  /** Whether a canvas on screen that had stopped changing has changed. */
  stirs(): boolean {
    return this.onScreen().some(({ el, picture, width, height }) => {
      if (!(el instanceof HTMLCanvasElement)) return false;
      this.pictures.repaint(picture, width, height, el);
      return this.canvases.stirs(el, picture);
    });
  }

  /** Whether there is a canvas to keep an eye on. */
  get hasCanvas(): boolean {
    return !!this.shown?.live.some(({ el }) => el instanceof HTMLCanvasElement);
  }

  private onScreen(): readonly LiveMedia[] {
    const screen = { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight };
    return (this.shown?.live ?? []).filter(({ el }) => {
      const { left, top, width, height } = el.getBoundingClientRect();
      return boxesIntersect({ x: left, y: top, width, height }, screen);
    });
  }

  // -------------------------------------------------------------------------------------------
  // The reading
  // -------------------------------------------------------------------------------------------

  private *read(scale: number, eager: boolean): Generator<void, void> {
    for (;;) {
      this.begin(scale);
      this.walking = true;
      const onPage: Place = { scroller: WINDOW, clip: 0 };
      const root = yield* this.walk(document.documentElement, {
        flow: onPage,
        absolute: onPage,
        fixed: { scroller: 0, clip: 0 },
        opacity: 1,
        blend: "normal",
        flexItem: false,
        onlyFixed: false,
      });
      this.walking = false;
      const drafts = root ? paintSequence(root) : [];
      assignOrders(drafts);
      if (eager) {
        this.show(drafts);
        this.filling = true;
      }
      if (yield* this.pictures.paint(() => this.late(), this.detail <= MIN_DETAIL)) {
        this.show(drafts);
        return;
      }
      this.detail /= 2;
      this.filling = false;
      eager = false;
    }
  }

  private begin(scale: number): void {
    this.scale = scale;
    this.pictures.begin();
    this.clips = [];
    this.blind = [];
    this.live = [];
    this.sights = [];
    this.scrollers = [];
    this.moves = new Map();
    this.enter(this.windowScroller, 0);
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.areaAtStart = { x: -width, y: -height, width: 3 * width, height: 3 * height };
    this.area = this.areaAtStart;
    const html = document.documentElement;
    const { backgroundColor, backgroundImage, overflowX, overflowY } = getComputedStyle(html);
    const own = isSet(backgroundImage) || (parseCssColor(backgroundColor)?.alpha ?? 0) > 0;
    this.ground = own ? html : (document.body ?? html);
    this.bodyScrollsWindow = overflowX === "visible" && overflowY === "visible";
  }

  /** Puts what has been read on show. */
  private show(items: readonly SceneItem[]): void {
    const pictures = new Set<number>();
    const blind = [...this.blind];
    for (const item of items) {
      if (item.kind !== "bitmap") continue;
      pictures.add(item.bitmap);
      if (this.pictures.isMissing(item.bitmap)) blind.push(item);
    }
    const { live, scrollers, clips, sights } = this;
    this.shown = { floor: floorOf(this.ground), blind, live, scrollers, clips, sights };
    this.list.show(items, this.clips);
    const texels = this.pictures.show(pictures);
    if (this.detail < 1 && texels < ROOMY_TEXELS) this.detail *= 2;
  }

  private late(): boolean {
    return performance.now() >= this.deadline;
  }

  /** Time has passed since the last element was read: the page may have scrolled. */
  private resume(): void {
    const [x, y] = this.at(WINDOW);
    this.track(this.scrollers, this.moves);
    const [nowX, nowY] = this.at(WINDOW);
    this.area = { ...this.area, x: this.area.x + nowX - x, y: this.area.y + nowY - y };
  }

  // -------------------------------------------------------------------------------------------
  // Where things are
  // -------------------------------------------------------------------------------------------

  /** Fills `into` with how far each scroller has moved what is in it. Parents come before children. */
  private track(scrollers: readonly PlacedScroller[], into: Map<number, Point>): Map<number, Point> {
    for (const { id, el, sticky, origin, parent } of scrollers) {
      if (sticky && el) {
        const { left, top } = el.getBoundingClientRect();
        into.set(id, [left - origin[0], top - origin[1]]);
        continue;
      }
      const [px, py] = into.get(parent) ?? [0, 0];
      const [x, y] = scrollOf(el);
      into.set(id, [px + origin[0] - x, py + origin[1] - y]);
    }
    return into;
  }

  private at(scroller: number): Point {
    return this.moves.get(scroller) ?? [0, 0];
  }

  /** A rect on screen now, where it would be had nothing scrolled. */
  private unscrolled({ x, y, width, height }: Rect, scroller: number): Rect {
    const [dx, dy] = this.at(scroller);
    return { x: x - dx, y: y - dy, width, height };
  }

  private enter(scroller: Scroller, parent: number): number {
    const placed = { ...scroller, parent, from: scrollOf(scroller.el) };
    this.scrollers.push(placed);
    this.track([placed], this.moves);
    return scroller.id;
  }

  /** The scroller that `el` is, or the one that moves it while it sticks. */
  private scrollerFor(el: Element, parent: number, sticky = false): number {
    const known = sticky ? this.stickyOf : this.scrollerOf;
    let scroller = known.get(el);
    if (!scroller) {
      const { left, top } = el.getBoundingClientRect();
      const [dx, dy] = this.at(parent);
      scroller = { id: ++this.lastScrollerId, el, sticky, origin: sticky ? [left - dx, top - dy] : scrollOf(el) };
      known.set(el, scroller);
    }
    return this.enter(scroller, parent);
  }

  private nodeId(el: Element): number {
    let id = this.nodeIds.get(el);
    if (id === undefined) {
      id = ++this.lastNodeId;
      this.nodeIds.set(el, id);
    }
    return id;
  }

  /** Cuts off what is in `place` outside of `rect`. */
  private cut(el: Element, which: number, { scroller, clip }: Place, rect: Rect, radii: Radii): Place {
    const id = this.nodeId(el) * CUTS + which;
    this.clips.push({ id, parent: clip, scroller, rect: this.unscrolled(rect, scroller), radii });
    return { scroller, clip: id };
  }

  // -------------------------------------------------------------------------------------------
  // The walk
  // -------------------------------------------------------------------------------------------

  private *walk(el: Element, around: Surroundings): Generator<void, Node | null> {
    if (this.late()) {
      yield;
      this.resume();
    }
    if (el.matches(GLASS_SELECTOR)) return null;
    const cs = getComputedStyle(el);
    if (cs.display === "none") return null;
    const alpha = Number.parseFloat(cs.opacity);
    const opacity = around.opacity * alpha;
    const ownBlend = BLENDS[cs.mixBlendMode || "normal"];
    if (opacity < 0.005 || !ownBlend) return null;
    const blend = ownBlend === "normal" ? around.blend : ownBlend;

    const { left: x, top: y, width, height } = el.getBoundingClientRect();
    const box: Rect = { x, y, width, height };
    const { position } = cs;
    let place = position === "fixed" ? around.fixed : position === "absolute" ? around.absolute : around.flow;
    if (position === "sticky") place = { ...place, scroller: this.scrollerFor(el, place.scroller, true) };
    let { absolute, fixed } = around;
    const shape = clipPathBox(cs.clipPath, box);
    if (shape) {
      if (isEmptyRect(shape.rect)) return null;
      place = this.cut(el, CUT_SHAPE, place, shape.rect, shape.radii);
      absolute = { ...absolute, clip: place.clip };
      fixed = { ...fixed, clip: place.clip };
    }

    const positioned = position !== "static";
    const holds = holdsFixed(cs);
    const z = cs.zIndex !== "auto" && (positioned || around.flexItem) ? Number.parseInt(cs.zIndex, 10) : null;
    const context =
      z !== null ||
      alpha < 1 ||
      holds ||
      ownBlend !== "normal" ||
      position === "fixed" ||
      position === "sticky" ||
      cs.isolation === "isolate" ||
      isSet(cs.clipPath);
    const node: Node = { drafts: [], children: [], layered: positioned || context, context, z: z ?? 0, top: isOnTop(el) };

    const inArea = boxesIntersect(box, this.area);
    const cuts = (cs.overflowX !== "visible" || cs.overflowY !== "visible") && !this.scrollsWindow(el);
    // What an element off screen cuts off can't be seen, but `position: fixed` gets out of it.
    if (!inArea && cuts && (holds || !el.firstElementChild)) return null;
    const onlyFixed = (around.onlyFixed && position !== "fixed") || (!inArea && cuts);

    const seen: Seen = { el, cs, node, box, radii: radiiOf(cs, box), place, opacity, blend };
    const shows = !onlyFixed && cs.visibility === "visible";
    if (shows && inArea && !isEmptyRect(box)) this.paintBox(seen);
    if (isReplaced(el)) {
      if (shows) this.sights.push({ seen, inside: place });
      return node;
    }

    let inside = place;
    if (cuts && inArea && !isEmptyRect(box)) inside = this.cutOverflow(seen);
    const moves = cuts && (scrolls(cs.overflowX) || scrolls(cs.overflowY) || el.scrollTop !== 0 || el.scrollLeft !== 0);
    if (moves) inside = { ...inside, scroller: this.scrollerFor(el, place.scroller) };
    const within: Surroundings = {
      flow: inside,
      absolute: positioned || holds ? inside : absolute,
      fixed: holds ? inside : fixed,
      opacity,
      blend,
      flexItem: /flex|grid/.test(cs.display),
      onlyFixed,
    };
    for (let child = el.firstElementChild; child; child = child.nextElementSibling) {
      const inner = yield* this.walk(child, within);
      if (inner) node.children.push(inner);
    }
    if (shows) {
      this.paintText(seen, inside);
      this.sights.push({ seen, inside });
    }
    return node;
  }

  /** The overflow of the page itself is the window's, which cuts off nothing that could be seen. */
  private scrollsWindow(el: Element): boolean {
    return el === document.documentElement || (el === document.body && this.bodyScrollsWindow);
  }

  private cutOverflow({ el, cs, box, radii, place }: Seen): Place {
    const [top, right, bottom, left] = [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth].map(px);
    const [tl, tr, br, bl] = radii;
    const rect = {
      x: box.x + left,
      y: box.y + top,
      width: Math.max(0, box.width - left - right),
      height: Math.max(0, box.height - top - bottom),
    };
    return this.cut(el, CUT_OVERFLOW, place, rect, [
      Math.max(0, tl - Math.max(top, left)),
      Math.max(0, tr - Math.max(top, right)),
      Math.max(0, br - Math.max(bottom, right)),
      Math.max(0, bl - Math.max(bottom, left)),
    ]);
  }

  // -------------------------------------------------------------------------------------------
  // What an element paints
  // -------------------------------------------------------------------------------------------

  private add({ el, node, opacity, blend }: Seen, part: number, { scroller, clip }: Place, look: Look): void {
    const key = this.nodeId(el) * PARTS + part;
    const rect = this.unscrolled(look.rect, scroller);
    node.drafts.push({ ...look, key, order: this.list.orderOf(key), scroller, clip, opacity, blend, rect });
  }

  /** The page may show this, but not read it. */
  private overlook({ box, place }: Seen): void {
    this.blind.push({ ...place, rect: this.unscrolled(box, place.scroller) });
  }

  private paintBox(seen: Seen): void {
    const { el, cs, box, radii, place } = seen;
    const asText = /text/.test(cs.backgroundClip || cs.webkitBackgroundClip);
    const fill = asText || el === this.ground ? CLEAR : toRgba(parseCssColor(cs.backgroundColor));
    const shadows = parseBoxShadows(cs.boxShadow);
    const sides = [
      [cs.borderTopStyle, cs.borderTopWidth, cs.borderTopColor],
      [cs.borderRightStyle, cs.borderRightWidth, cs.borderRightColor],
      [cs.borderBottomStyle, cs.borderBottomWidth, cs.borderBottomColor],
      [cs.borderLeftStyle, cs.borderLeftWidth, cs.borderLeftColor],
    ] as const;
    const [top, right, bottom, left] = sides.map(([style, width]) => (style === "none" || style === "hidden" ? 0 : px(width)));
    const border = [top, right, bottom, left] as const;
    const widest = border.findIndex((width) => width > 0.25);
    const borderColor = widest < 0 ? CLEAR : toRgba(parseCssColor(sides[widest][2]));
    const bordered = borderColor[3] > 0.01;
    const hasImages = isSet(cs.backgroundImage) && !asText;
    const replaced = isReplaced(el);
    const borderOnTop = bordered && (hasImages || replaced);
    const borderless = { border: SQUARE, borderColor: CLEAR };

    if (fill[3] > 0.005 || shadows.length > 0 || (bordered && !borderOnTop)) {
      const edge = bordered && !borderOnTop ? { border, borderColor } : borderless;
      this.add(seen, BOX, place, { kind: "box", rect: box, radii, fill, shadows, ...edge });
    }
    if (hasImages) this.paintBackgrounds(seen);
    if (el instanceof SVGSVGElement) this.paintSvg(seen, el);
    else if (isMedia(el)) this.paintMedia(seen, el);
    else if (replaced) this.overlook(seen);
    if (borderOnTop) {
      this.add(seen, BORDER, place, { kind: "box", rect: box, radii, fill: CLEAR, shadows: [], border, borderColor });
    }
  }

  /** Background images, bottom to top, in pieces: a page-sized one doesn't fit in the atlas. */
  private paintBackgrounds(seen: Seen): void {
    const { el, cs, box, radii } = seen;
    const { backgroundImage, backgroundSize, backgroundPosition, backgroundRepeat } = cs;
    const parsed = parseCssBackgroundLayers(backgroundImage, backgroundSize, backgroundPosition, backgroundRepeat);
    const layers = parsed.filter((layer) => {
      const refused = layer.kind === "url" && isForeign(layer.url) && loadImage(layer.url, this.onChange).state === "failed";
      if (refused) this.overlook(seen);
      return !refused;
    });

    let { place } = seen;
    let area = box;
    const isGround = el === this.ground;
    const rounded = radii.some((radius) => radius > 0.25);
    // iOS lets fixed backgrounds scroll.
    if (cs.backgroundAttachment.includes("fixed") && !isIosWebKit()) {
      area = { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight };
      place = { scroller: 0, clip: isGround ? 0 : this.cut(el, CUT_FIXED, place, box, radii).clip };
    } else if (isGround) {
      const { left: x, top: y, width, height } = document.documentElement.getBoundingClientRect();
      area = { x, y, width, height: Math.max(height, window.innerHeight) };
    } else if (rounded) {
      place = this.cut(el, CUT_ROUNDED, place, box, radii);
    }

    // Browsers snap a box to device pixels before they paint its background. Pieces that are snapped the
    // same way keep every picture 1:1 with the device grid, so that a hard edge in it stays hard.
    const { scale } = this;
    const snapped = snapRectToDevice(area, scale);
    const look = `${backgroundImage}|${backgroundSize}|${backgroundPosition}|${backgroundRepeat}|${snapped.deviceWidth}x${snapped.deviceHeight}@${scale}`;
    const groups = groupLayers(layers, scale);
    let part = PIECES;
    for (let index = groups.length - 1; index >= 0; index -= 1) {
      const { pattern, layers: group } = groups[index];
      let across = pattern ? (pattern[0] * Math.max(1, Math.floor(PATTERN_CHUNK / pattern[0]))) / scale : CHUNK;
      let down = pattern ? (pattern[1] * Math.max(1, Math.floor(PATTERN_CHUNK / pattern[1]))) / scale : CHUNK;
      let pieces = backgroundChunks(snapped, this.area, across, down);
      while (part + pieces.length > PARTS - index) {
        across *= 2;
        down *= 2;
        pieces = backgroundChunks(snapped, this.area, across, down);
      }
      let density = pattern ? scale : scale * this.detail;
      const size = pieces.reduce((sum, { width, height }) => sum + width * height, 0);
      while (!pattern && size * density * density > BACKGROUND_TEXELS) density /= 2;

      const painted = (width: number, height: number, w: number, h: number, dx: number, dy: number) =>
        this.pictures.ask(`background|${look}|${index}|${dx},${dy}|${w}x${h}`, w, h, null, () => (ctx) => {
          let loading = false;
          ctx.setTransform(w / width, 0, 0, h / height, 0, 0);
          for (const layer of [...group].reverse()) {
            const waits = paintBackgroundLayer(ctx, layer, -dx, -dy, snapped.width, snapped.height, this.onChange);
            loading ||= waits;
          }
          return loading;
        });
      for (const { x, y, width, height } of pieces) {
        const cell = snapRectToDevice({ x: snapped.x + x, y: snapped.y + y, width, height }, scale);
        if (cell.deviceWidth < 1 || cell.deviceHeight < 1) continue;
        if (pattern) {
          // Every piece of a pattern is part of the same picture.
          const w = Math.min(snapped.deviceWidth, Math.round(across * scale));
          const h = Math.min(snapped.deviceHeight, Math.round(down * scale));
          const source = { x: 0, y: 0, width: cell.deviceWidth, height: cell.deviceHeight };
          const bitmap = painted(w / scale, h / scale, w, h, 0, 0);
          this.add(seen, part++, place, { kind: "bitmap", rect: cell, radii: SQUARE, bitmap, source });
          continue;
        }
        const fine = bitmapScale(cell.width, cell.height, density, ATLAS_MAX_BITMAP);
        const w = fine >= scale ? cell.deviceWidth : Math.max(1, Math.round(cell.width * fine));
        const h = fine >= scale ? cell.deviceHeight : Math.max(1, Math.round(cell.height * fine));
        const bitmap = painted(cell.width, cell.height, w, h, cell.x - snapped.x, cell.y - snapped.y);
        this.add(seen, part++, place, { kind: "bitmap", rect: cell, radii: SQUARE, bitmap, source: { x: 0, y: 0, width: w, height: h } });
      }
    }
  }

  private paintMedia(seen: Seen, el: MediaElement): void {
    const { cs, box, radii, place } = seen;
    let source = el;
    if (el instanceof HTMLImageElement) {
      const url = el.currentSrc || el.src;
      if (el.crossOrigin === null && isForeign(url)) {
        // The page can't read this image, but it may be allowed a copy.
        const copy = loadImage(url, this.onChange);
        if (copy.state !== "ready") return this.overlook(seen);
        source = copy.img;
      }
    }
    if (this.pictures.isUnreadable(source)) return this.overlook(seen);
    const [mediaWidth, mediaHeight] = mediaSize(source);
    if (!(mediaWidth > 0 && mediaHeight > 0)) return;
    const drawn = drawnMediaBox(el, cs, mediaWidth, mediaHeight);
    const visible = drawn && intersection(drawn, box);
    if (!drawn || !visible || isEmptyRect(visible)) return;

    // No more texels than are shown (a 4000 px photo in a 200 px card).
    const shown = Math.max(drawn.width / mediaWidth, drawn.height / mediaHeight) * this.scale * this.detail;
    const s = bitmapScale(mediaWidth, mediaHeight, Math.min(1, shown), ATLAS_MAX_BITMAP);
    const width = Math.max(1, Math.round(mediaWidth * s));
    const height = Math.max(1, Math.round(mediaHeight * s));
    const key = source instanceof HTMLImageElement ? `image|${source.currentSrc || source.src}` : `live|${this.nodeId(el)}`;
    const picture = this.pictures.ask(`${key}|${width}x${height}`, width, height, source, () => {
      if (width === mediaWidth && height === mediaHeight) return source;
      return (ctx) => {
        ctx.drawImage(source, 0, 0, width, height);
        return false;
      };
    });
    if (!(el instanceof HTMLImageElement)) this.live.push({ el, picture, width, height, time: -1 });
    const fillsBox = Math.abs(visible.width - box.width) < 0.5 && Math.abs(visible.height - box.height) < 0.5;
    this.add(seen, MEDIA, place, {
      kind: "bitmap",
      rect: visible,
      radii: fillsBox ? radii : SQUARE,
      bitmap: picture,
      source: {
        x: ((visible.x - drawn.x) / drawn.width) * width,
        y: ((visible.y - drawn.y) / drawn.height) * height,
        width: (visible.width / drawn.width) * width,
        height: (visible.height / drawn.height) * height,
      },
    });
  }

  private paintSvg(seen: Seen, svg: SVGSVGElement): void {
    const { box, radii, place } = seen;
    const image = inlineSvgImage(svg, () => this.onChange(svg));
    if (!image) return;
    const s = bitmapScale(box.width, box.height, this.scale * this.detail, ATLAS_MAX_BITMAP);
    const width = Math.max(1, Math.round(box.width * s));
    const height = Math.max(1, Math.round(box.height * s));
    const bitmap = this.pictures.ask(`svg|${this.nodeId(image)}|${width}x${height}`, width, height, null, () => (ctx) => {
      ctx.drawImage(image, 0, 0, width, height);
      return false;
    });
    this.add(seen, MEDIA, place, { kind: "bitmap", rect: box, radii, bitmap, source: { x: 0, y: 0, width, height } });
  }

  /** The text directly in the element, as one picture. It scrolls with the rest of what is `inside`. */
  private paintText(seen: Seen, inside: Place): void {
    const { el, cs } = seen;
    const { range } = this;
    const gradient = /text/.test(cs.backgroundClip || cs.webkitBackgroundClip) ? cs.backgroundImage : "";
    let text = "";
    let lines = 0;
    let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let child = el.firstChild; child; child = child.nextSibling) {
      if (child.nodeType !== 3 || !child.textContent?.trim()) continue;
      range.selectNodeContents(child);
      for (const line of range.getClientRects()) {
        if (!(line.width > 0 && line.height > 0)) continue;
        left = Math.min(left, line.left);
        top = Math.min(top, line.top);
        right = Math.max(right, line.right);
        bottom = Math.max(bottom, line.bottom);
        lines += 1;
      }
      text += `${child.textContent}\u0000`;
    }
    if (lines === 0 || (!isSet(gradient) && !((parseCssColor(cs.color)?.alpha ?? 0) > 0.01))) return;
    // Room for what sticks out of a line: italics, descenders, accents.
    const pad = Math.ceil((px(cs.fontSize) || 16) / 2);
    const area = { x: left - pad, y: top - pad, width: right - left + 2 * pad, height: bottom - top + 2 * pad };
    if (!boxesIntersect(area, this.area)) return;
    const s = bitmapScale(area.width, area.height, this.scale * this.detail, ATLAS_MAX_BITMAP);
    const width = Math.max(1, Math.round(area.width * s));
    const height = Math.max(1, Math.round(area.height * s));
    const font = `${cs.fontStyle}|${cs.fontWeight}|${cs.fontSize}|${cs.fontFamily}|${cs.letterSpacing}|${cs.textTransform}|${this.fonts}`;
    const size = `${(right - left).toFixed(2)}x${(bottom - top).toFixed(2)}|${lines}|${width}x${height}`;
    const bitmap = this.pictures.ask(`text|${text}|${font}|${cs.color}|${gradient}|${size}`, width, height, null, () => {
      // Where the words are is read now, while they are there; they may have moved when it is painted.
      const runs = measureTextNodes(el, cs, area);
      const layers = parseCssBackgroundLayers(gradient, cs.backgroundSize, cs.backgroundPosition, cs.backgroundRepeat);
      const from = [seen.box.x - area.x, seen.box.y - area.y, seen.box.width, seen.box.height] as const;
      return (ctx) => {
        ctx.setTransform(width / area.width, 0, 0, height / area.height, 0, 0);
        if (!runs) return false;
        if (layers.length === 0) {
          drawTextRuns(ctx, runs);
          return false;
        }
        drawTextRuns(ctx, runs, "#000");
        ctx.globalCompositeOperation = "source-in";
        return paintBackgroundLayer(ctx, layers[layers.length - 1], ...from, this.onChange);
      };
    });
    this.add(seen, TEXT, inside, { kind: "bitmap", rect: area, radii: SQUARE, bitmap, source: { x: 0, y: 0, width, height } });
  }
}
