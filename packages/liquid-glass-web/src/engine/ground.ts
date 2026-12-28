/**
 * What lies on a panel, or above it, sees the panel, and not the page it covers. For as long as there is
 * such glass, the panel is laid over the page in a texture of its own, which it takes for the page. A group in a
 * toolbar is a panel too, for what lies on it.
 */

import type { RgbaTuple } from "../core/squircle.ts";
import { FRAG_GROUND } from "../shaders/ground.ts";
import type { GlassLayerFrame } from "./glassEngine.ts";
import { bindPage, type PageBox, type PageTexture } from "./page/backdrop.ts";
import {
  ContextCache,
  GlProgram,
  createMipTarget,
  createTexture,
  deleteMipTarget,
  type Box,
  type MipTarget,
} from "./primitives.ts";

/** Textures grow in steps of this many px, so that a sheet that is pulled up doesn't need a new one each frame. */
const STEP = 256;
/** CSS px around a panel that glass on it may reach. */
const MARGIN = 16;

/** Nothing lies over the page around it. */
const BARE: RgbaTuple = [0, 0, 0, 0];

const stepped = (px: number) => Math.ceil(px / STEP) * STEP;

/** The panels on the page, the lowest first. */
const panels: PanelGround[] = [];
/** All other glass, and whether it lies above the page, and so may reach past the panel under it. */
const others = new Map<HTMLElement, boolean>();
/** No two textures have the same version, nor one of them that of a page. */
let versions = 0;

/** Compiled along with what a panel is drawn with. */
export const groundPrograms = /* @__PURE__ */ new ContextCache((gl, vertex) => new GlProgram(gl, vertex, FRAG_GROUND));

/** Says that there is glass on `element`, until the function it returns is called. */
export function standOnGround(element: HTMLElement, isAbove: boolean): () => void {
  others.set(element, isAbove);
  return () => void others.delete(element);
}

/** The panel that glass on `element` lies on, if there is one. */
function groundUnder(element: HTMLElement, isAbove: boolean): PanelGround | undefined {
  const own = panels.findIndex((panel) => panel.element === element);
  const lower = own < 0 ? panels : panels.slice(0, own);
  return lower.filter((panel) => (isAbove ? panel.isAbove : panel.element.contains(element))).pop();
}

/** Whether glass on `element` lies on a panel that is frost, through which it would see the page. */
export function isOnFrost(element: HTMLElement): boolean {
  return groundUnder(element, false)?.isFrost === true;
}

/** What the glass on `element` has behind it: the page, or that with panels on it. Null while there is none yet. */
export function pageUnder(element: HTMLElement, isAbove: boolean, frame: GlassLayerFrame): PageTexture | null {
  const ground = panels.length > 0 && groundUnder(element, isAbove);
  return ground ? ground.read(frame) : frame.page;
}

export class PanelGround {
  readonly element: HTMLElement;
  /** Whether it lies above the page, with everything that is on that. */
  readonly isAbove: boolean;
  private gl: WebGL2RenderingContext | null = null;
  private image: { readonly texture: WebGLTexture; readonly width: number; readonly height: number } | null = null;
  private target: MipTarget | null = null;
  /** The panel as it was drawn last, and on what. */
  private last: { readonly page: PageTexture; readonly surface: Box; readonly density: number; readonly veil: RgbaTuple } | null = null;
  private made: PageTexture | null = null;

  constructor(element: HTMLElement, isAbove: boolean) {
    this.element = element;
    this.isAbove = isAbove;
  }

  get isFrost(): boolean {
    return this.element.dataset.glassMode === "frost";
  }

  /** It comes onto the page, above the panels that are there already. Returns how to leave. */
  enter(): () => void {
    panels.push(this);
    return () => {
      panels.splice(panels.indexOf(this), 1);
      this.release();
    };
  }

  /** Whether any glass lies on it, or above it. */
  get use(): "none" | "on" | "above" {
    let use: "none" | "on" = "none";
    for (const [element, isAbove] of others) {
      if (groundUnder(element, isAbove) !== this) continue;
      if (isAbove) return "above";
      use = "on";
    }
    return panels.some((panel) => panel.isAbove && groundUnder(panel.element, true) === this) ? "above" : use;
  }

  /** Keeps what has just been drawn on the shared canvas, which shows `surface` of the viewport, and what veils the rest. */
  keep({ gl }: GlassLayerFrame, page: PageTexture, surface: Box, density: number, veil: RgbaTuple = BARE): void {
    if (this.use === "none") {
      this.release();
      return;
    }
    if (this.gl !== gl) this.release();
    this.gl = gl;
    const [width, height] = [stepped(surface.width), stepped(surface.height)];
    if (this.image?.width !== width || this.image.height !== height) {
      gl.deleteTexture(this.image?.texture ?? null);
      this.image = { texture: createTexture(gl, width, height), width, height };
    }
    gl.bindTexture(gl.TEXTURE_2D, this.image.texture);
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, surface.width, surface.height);
    this.last = { page, surface, density, veil };
    this.made = null;
  }

  /** The context is gone, or nobody looks any more. */
  release(): void {
    const { gl } = this;
    if (gl && !gl.isContextLost()) {
      gl.deleteTexture(this.image?.texture ?? null);
      deleteMipTarget(gl, this.target);
    }
    this.gl = null;
    this.image = this.target = this.last = this.made = null;
  }

  read(frame: GlassLayerFrame): PageTexture | null {
    // One that the engine can't draw shows the page through frost of the browser's.
    if (this.isFrost) return frame.page;
    if (this.gl !== frame.gl || !this.last || !this.image) return null;
    this.made ??= this.make(frame);
    return this.made;
  }

  private make(frame: GlassLayerFrame): PageTexture | null {
    const { gl } = frame;
    const { last, image } = this;
    if (!last || !image) return null;
    const program = groundPrograms.get(gl, frame.vertexShader);
    if (!program.ready) return null;
    const { page, surface, density, veil } = last;
    // As fine as the page is.
    const scale = page.width / page.box.w;
    const box = this.use === "above" ? page.box : this.regionOf(surface, density, scale);
    const [width, height] = [Math.round(box.w * scale), Math.round(box.h * scale)];
    if (this.target?.width !== width || this.target.height !== height) {
      deleteMipTarget(gl, this.target);
      this.target = createMipTarget(gl, width, height);
    }
    const { target } = this;
    if (!target) return page;

    program.use();
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.viewport(0, 0, width, height);
    bindPage(program, 0, page, density)
      .sample("uPanel", 1, image.texture)
      .set("uRegion", box.x * density, box.y * density, density / scale)
      .set("uPanelBox", surface.left, surface.top, surface.width, surface.height)
      .set("uPanelPart", surface.width / image.width, surface.height / image.height)
      .set("uVeil", ...veil)
      .draw();
    gl.bindTexture(gl.TEXTURE_2D, target.texture);
    gl.generateMipmap(gl.TEXTURE_2D);

    const { texture, maxLod } = target;
    const { left, top, right, bottom } = surface;
    versions -= 1;
    return {
      ...page,
      texture,
      width,
      height,
      maxLod,
      box,
      version: versions,
      isBlind: (rect) => {
        const [r, b] = [(rect.x + rect.width) * density, (rect.y + rect.height) * density];
        const isInside = rect.x * density >= left && rect.y * density >= top && r <= right && b <= bottom;
        return !isInside && page.isBlind(rect);
      },
    };
  }

  /** The panel and a little around it, in whole steps. */
  private regionOf(surface: Box, density: number, scale: number): PageBox {
    const x = Math.floor(surface.left / density) - MARGIN;
    const y = Math.floor(surface.top / density) - MARGIN;
    const w = stepped((surface.width / density + 2 * MARGIN) * scale) / scale;
    const h = stepped((surface.height / density + 2 * MARGIN) * scale) / scale;
    return { x, y, w, h };
  }
}
