/**
 * The atlas's textures, premultiplied RGBA8. Some WebKits upload a canvas with straight alpha however
 * they are asked, which gives text dark fringes: they are found by trying, and premultiplied here.
 */

import { Readback, buildProgram, createTexture, framebufferFor, setSampling, type GlProgram } from "../primitives.ts";
import type { CompactionPlan, Placement } from "./atlasPlanner.ts";
import type { GL } from "./gl.ts";

const PREMULTIPLY_VERTEX = /* glsl */ `#version 300 es
void main() {
  vec2 corner = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}`;
const PREMULTIPLY_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uImage;
uniform vec2 uOrigin;
out vec4 color;
void main() {
  vec4 c = texelFetch(uImage, ivec2(gl_FragCoord.xy - uOrigin), 0);
  color = vec4(c.rgb * c.a, c.a);
}`;

export type AtlasSource = HTMLCanvasElement | HTMLImageElement | HTMLVideoElement;

/** A page's size, or null for an index the planner no longer uses. */
export type AtlasPageSize = { readonly width: number; readonly height: number } | null;

/** The side of the copy that `glance` makes. */
const GLANCE = 32;

export class AtlasPages {
  private readonly gl: GL;
  private textures: (WebGLTexture | null)[] = [];
  /** Whether this engine uploads canvas sources with straight alpha. */
  private readonly straightUploads: boolean;
  private premultiplier: {
    program: GlProgram;
    scratch: WebGLTexture;
    framebuffer: WebGLFramebuffer;
  } | null = null;
  private readFramebuffer: WebGLFramebuffer | null = null;
  private drawFramebuffer: WebGLFramebuffer | null = null;
  private small: WebGLFramebuffer | null = null;

  constructor(gl: GL) {
    this.gl = gl;
    // Read back now: once the glass shaders are compiling, Firefox would wait for all of them.
    this.straightUploads = this.probeStraight();
  }

  texture(page: number): WebGLTexture | null {
    return this.textures[page] ?? null;
  }

  /** Make textures for pages the planner added; delete those it dropped. */
  sync(pages: readonly AtlasPageSize[]): void {
    const gl = this.gl;
    const count = Math.max(this.textures.length, pages.length);
    for (let index = 0; index < count; index += 1) {
      const page = pages[index] ?? null;
      const texture = this.textures[index] ?? null;
      if (!page) {
        if (texture) gl.deleteTexture(texture);
        this.textures[index] = null;
        continue;
      }
      if (!texture) this.textures[index] = this.makePage(page.width, page.height);
    }
    this.textures.length = pages.length;
  }

  /** Copy every live bitmap to its spot in fresh pages, then swap the pages in. */
  execute(plan: CompactionPlan): boolean {
    const gl = this.gl;
    if (gl.isContextLost()) return false;
    const fresh = plan.pages.map((page) => this.makePage(page.width, page.height));
    if (fresh.some((texture) => !texture)) {
      for (const texture of fresh) if (texture) gl.deleteTexture(texture);
      return false;
    }
    this.readFramebuffer ??= gl.createFramebuffer();
    this.drawFramebuffer ??= gl.createFramebuffer();
    const previousRead = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    const previousDraw = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    const scissor = gl.isEnabled(gl.SCISSOR_TEST);
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.readFramebuffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.drawFramebuffer);
    let boundFrom = -1;
    let boundTo = -1;
    for (const move of plan.moves) {
      const from = this.textures[move.from.page];
      const to = fresh[move.to.page];
      if (!from || !to) continue;
      if (move.from.page !== boundFrom) {
        gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, from, 0);
        boundFrom = move.from.page;
      }
      if (move.to.page !== boundTo) {
        gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, to, 0);
        boundTo = move.to.page;
      }
      const { x: fx, y: fy, width, height } = move.from;
      const { x: tx, y: ty } = move.to;
      gl.blitFramebuffer(fx, fy, fx + width, fy + height, tx, ty, tx + width, ty + height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    }
    // One that is still attached somewhere outlives its deletion.
    for (const target of [gl.READ_FRAMEBUFFER, gl.DRAW_FRAMEBUFFER]) {
      gl.framebufferTexture2D(target, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, previousRead);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, previousDraw);
    if (scissor) gl.enable(gl.SCISSOR_TEST);
    for (const texture of this.textures) if (texture) gl.deleteTexture(texture);
    this.textures = fresh;
    return true;
  }

  upload(place: Placement, source: AtlasSource): void {
    const gl = this.gl;
    const page = this.textures[place.page];
    if (!page) return;
    if (this.straightUploads) {
      this.premultiplied(page, place, source);
      return;
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, page);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, place.x, place.y, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  }

  /** Asks for a small copy of what is at `place`. */
  glance({ page, x, y, width, height }: Placement): Readback | null {
    const texture = this.textures[page];
    if (!texture) return null;
    const { gl } = this;
    this.small ??= framebufferFor(gl, createTexture(gl, GLANCE, GLANCE));
    this.readFramebuffer ??= gl.createFramebuffer();
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.readFramebuffer);
    gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.small);
    gl.blitFramebuffer(x, y, x + width, y + height, 0, 0, GLANCE, GLANCE, gl.COLOR_BUFFER_BIT, gl.LINEAR);
    gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.small);
    const pixels = new Readback(gl, GLANCE, GLANCE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return pixels;
  }

  private makePage(width: number, height: number): WebGLTexture | null {
    const gl = this.gl;
    const texture = gl.createTexture();
    if (!texture) return null;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height);
    setSampling(gl, gl.LINEAR);
    return texture;
  }

  /** Upload a 1 px canvas of 10% white and read it back: 26 is premultiplied, 255 straight. */
  private probeStraight(): boolean {
    const gl = this.gl;
    let straight = false;
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext("2d");
    const texture = gl.createTexture();
    const framebuffer = gl.createFramebuffer();
    if (context && texture && framebuffer) {
      context.fillStyle = "rgba(255, 255, 255, 0.1)";
      context.fillRect(0, 0, 1, 1);
      const previous = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      setSampling(gl, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      const pixel = new Uint8Array(4);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      straight = pixel[0] > 128;
      gl.bindFramebuffer(gl.FRAMEBUFFER, previous);
    }
    if (texture) gl.deleteTexture(texture);
    if (framebuffer) gl.deleteFramebuffer(framebuffer);
    return straight;
  }

  /** Upload `source` straight to a scratch texture and draw it, premultiplied, into its place. */
  private premultiplied(target: WebGLTexture, place: Placement, source: AtlasSource): void {
    const gl = this.gl;
    if (!this.premultiplier) {
      const scratch = gl.createTexture();
      const framebuffer = gl.createFramebuffer();
      if (!scratch || !framebuffer) return;
      this.premultiplier = {
        program: buildProgram(gl, PREMULTIPLY_VERTEX, PREMULTIPLY_FRAGMENT),
        scratch,
        framebuffer,
      };
    }
    const { program, scratch, framebuffer } = this.premultiplier;
    const previousFramebuffer = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    const previousArray = gl.getParameter(gl.VERTEX_ARRAY_BINDING) as WebGLVertexArrayObject | null;
    const viewport = gl.getParameter(gl.VIEWPORT) as Int32Array;
    const scissor = gl.isEnabled(gl.SCISSOR_TEST);
    const blend = gl.isEnabled(gl.BLEND);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, scratch);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    // No mipmaps: without this the texture is incomplete and reads as transparent.
    setSampling(gl, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
    gl.viewport(place.x, place.y, place.width, place.height);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    gl.useProgram(program.program);
    gl.bindVertexArray(null);
    gl.uniform1i(program.u("uImage"), 0);
    gl.uniform2f(program.u("uOrigin"), place.x, place.y);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, previousFramebuffer);
    gl.bindVertexArray(previousArray);
    gl.viewport(viewport[0], viewport[1], viewport[2], viewport[3]);
    if (scissor) gl.enable(gl.SCISSOR_TEST);
    if (blend) gl.enable(gl.BLEND);
  }
}
