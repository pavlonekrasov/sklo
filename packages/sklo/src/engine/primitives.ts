/**
 * What the engine and its layers build on: `Box`, compiled programs (`GlProgram` and the caches that
 * share them), and textures to draw from (`LayerTexture`) and into (`TargetPair`, `MipTarget`).
 */

import { styledShader } from "../shaders/common.ts";

/** Side of the largest texture to draw into, capped so that a huge page can't take all the memory. */
export function largestTexture(gl: WebGL2RenderingContext): number {
  const viewport = (gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array | null) ?? [8192, 8192];
  return Math.min((gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) || 4096, viewport[0], viewport[1], 8192);
}

/** Whether there is nothing to draw: not laid out, hidden, or not a pixel large. */
export const isEmpty = ({ width, height }: { readonly width: number; readonly height: number }): boolean =>
  width < 1 || height < 1;

/** A rectangle by its centre and size, which is how springs move it and shaders take it. */
export class Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;

  constructor(x: number, y: number, width: number, height: number) {
    this.x = x;
    this.y = y;
    this.width = width;
    this.height = height;
  }

  static ofEdges(left: number, top: number, right: number, bottom: number): Box {
    return new Box((left + right) / 2, (top + bottom) / 2, right - left, bottom - top);
  }

  /** `rect` in px `scale` times as fine. */
  static ofRect(rect: DOMRect, scale: number): Box {
    return Box.ofEdges(rect.left * scale, rect.top * scale, rect.right * scale, rect.bottom * scale);
  }

  get left(): number {
    return this.x - this.width / 2;
  }
  get right(): number {
    return this.x + this.width / 2;
  }
  get top(): number {
    return this.y - this.height / 2;
  }
  get bottom(): number {
    return this.y + this.height / 2;
  }

  /** The smallest box around both. */
  around(other: Box): Box {
    return Box.ofEdges(
      Math.min(this.left, other.left),
      Math.min(this.top, other.top),
      Math.max(this.right, other.right),
      Math.max(this.bottom, other.bottom),
    );
  }

  /** `margin` larger on every side and out to whole px. */
  grown(margin: number): Box {
    return Box.ofEdges(
      Math.floor(this.left - margin),
      Math.floor(this.top - margin),
      Math.ceil(this.right + margin),
      Math.ceil(this.bottom + margin),
    );
  }

  /** The part of it inside `limits`; without one, its size isn't positive. */
  within(limits: Box): Box {
    return Box.ofEdges(
      Math.max(this.left, limits.left),
      Math.max(this.top, limits.top),
      Math.min(this.right, limits.right),
      Math.min(this.bottom, limits.bottom),
    );
  }
}

/** `KHR_parallel_shader_compile`: whether a link is done, without waiting for it. */
const COMPLETION_STATUS = 0x91b1;
/** Past this long a program is used, and waited for, whatever the browser says about it. */
const COMPILE_LIMIT_MS = 10_000;
/** Firefox warns about a fence that was polled 100 times. */
const FENCE_POLL_MS = 120;

/**
 * A linked program. Building one only starts the compiler, which takes seconds for all of the glass
 * on a cold cache; the first use waits for the result, so poll `ready` to keep the page responsive.
 */
export class GlProgram {
  private readonly handle: WebGLProgram;
  /** Held until the link has been checked. */
  private fragment: WebGLShader | null;
  /** Signals after the link, for browsers without the extension (Firefox): see `queueBlocked`. */
  private readonly fence: WebGLSync | null;
  private signaled = false;
  private polledAt = -Infinity;
  private readonly startedAt = performance.now();
  private readonly uniforms = new Map<string, WebGLUniformLocation | null>();
  readonly gl: WebGL2RenderingContext;

  constructor(gl: WebGL2RenderingContext, vertex: WebGLShader, fragmentSource: string) {
    this.gl = gl;
    const frag = gl.createShader(gl.FRAGMENT_SHADER);
    if (!frag) throw new Error("Failed to create fragment shader");
    gl.shaderSource(frag, fragmentSource);
    gl.compileShader(frag);
    const program = gl.createProgram();
    if (!program) {
      gl.deleteShader(frag);
      throw new Error("Failed to create WebGLProgram");
    }
    gl.attachShader(program, vertex);
    gl.attachShader(program, frag);
    gl.linkProgram(program);
    this.handle = program;
    this.fragment = frag;
    this.fence = gl.getExtension("KHR_parallel_shader_compile")
      ? null
      : gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    GlProgram.unchecked.add(this);
    gl.flush();
  }

  /** Whether it can draw without waiting for the compiler. */
  get ready(): boolean {
    if (this.compiling) return false;
    this.check();
    return true;
  }

  private get compiling(): boolean {
    const { gl, fence } = this;
    if (!this.fragment || gl.isContextLost()) return false;
    const now = performance.now();
    if (now - this.startedAt > COMPILE_LIMIT_MS) return false;
    if (!fence) return !gl.getProgramParameter(this.handle, COMPLETION_STATUS);
    if (!this.signaled && now - this.polledAt >= FENCE_POLL_MS) {
      this.polledAt = now;
      // Not clientWaitSync: with a flush, that waits for the compiler.
      this.signaled = gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.SIGNALED;
    }
    return !this.signaled;
  }

  private static readonly unchecked = new Set<GlProgram>();

  /** Their context is gone. A restored one is the same object, and it would report an error for each. */
  static forgetAll(): void {
    GlProgram.unchecked.clear();
  }

  /** Whether any program is still being compiled. */
  static get compiling(): boolean {
    for (const program of GlProgram.unchecked) if (program.compiling) return true;
    return false;
  }

  /**
   * Without the extension, GL calls run in order behind the compiler: a call that returns something,
   * or a canvas copy, would freeze the page until it is done.
   */
  static get queueBlocked(): boolean {
    for (const program of GlProgram.unchecked) if (program.fence && program.compiling) return true;
    return false;
  }

  get program(): WebGLProgram {
    this.check();
    return this.handle;
  }

  /** Waits for the compiler once and throws its error, if any. */
  private check(): void {
    const { gl, handle, fragment } = this;
    if (!fragment) return;
    if (!gl.getProgramParameter(handle, gl.LINK_STATUS) && !gl.isContextLost()) {
      const compiled = gl.getShaderParameter(fragment, gl.COMPILE_STATUS);
      const log = compiled ? gl.getProgramInfoLog(handle) : gl.getShaderInfoLog(fragment);
      throw new Error(`GLSL ${compiled ? "program link" : "fragment compile"} failed: ${log ?? "unknown error"}`);
    }
    gl.deleteShader(fragment);
    gl.deleteSync(this.fence);
    GlProgram.unchecked.delete(this);
    this.fragment = null;
  }

  u(name: string): WebGLUniformLocation | null {
    if (this.uniforms.has(name)) return this.uniforms.get(name) ?? null;
    const loc = this.gl.getUniformLocation(this.program, name);
    this.uniforms.set(name, loc);
    return loc;
  }

  use(): this {
    this.gl.useProgram(this.program);
    return this;
  }

  /** Sets a float or a vec2, vec3 or vec4: whichever takes this many numbers. */
  set(name: string, ...v: number[]): this {
    const { gl } = this;
    const at = this.u(name);
    if (v.length === 1) gl.uniform1f(at, v[0]);
    else if (v.length === 2) gl.uniform2fv(at, v);
    else if (v.length === 3) gl.uniform3fv(at, v);
    else gl.uniform4fv(at, v);
    return this;
  }

  /** Sets a uniform array of floats, vec2s, vec4s or mat4s, by how many numbers each takes. */
  fill(name: string, each: 1 | 2 | 4 | 16, values: Float32Array): this {
    const { gl } = this;
    const at = this.u(name);
    if (each === 1) gl.uniform1fv(at, values);
    else if (each === 2) gl.uniform2fv(at, values);
    else if (each === 4) gl.uniform4fv(at, values);
    else gl.uniformMatrix4fv(at, false, values);
    return this;
  }

  /** Puts `texture` on `unit` for a sampler. */
  sample(name: string, unit: number, texture: WebGLTexture | null): this {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(this.u(name), unit);
    return this;
  }

  /** Covers the target with the triangle of `VERT_FULLSCREEN`. */
  draw(): void {
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 3);
  }

  dispose(): void {
    this.uniforms.clear();
    GlProgram.unchecked.delete(this);
    if (this.gl.isContextLost()) return;
    this.gl.deleteShader(this.fragment);
    this.gl.deleteSync(this.fence);
    this.gl.deleteProgram(this.handle);
  }
}

export function compileVertexShader(gl: WebGL2RenderingContext, source: string): WebGLShader {
  const vs = gl.createShader(gl.VERTEX_SHADER);
  if (!vs) throw new Error("Failed to create vertex shader");
  gl.shaderSource(vs, source);
  gl.compileShader(vs);
  if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS) && !gl.isContextLost()) {
    const log = gl.getShaderInfoLog(vs) ?? "unknown vertex error";
    gl.deleteShader(vs);
    throw new Error(`GLSL vertex compile failed: ${log}`);
  }
  return vs;
}

/** A program with a vertex shader of its own (the layers all share the fullscreen triangle). */
export function buildProgram(
  gl: WebGL2RenderingContext,
  vertexSource: string,
  fragmentSource: string,
): GlProgram {
  const vertex = compileVertexShader(gl, vertexSource);
  try {
    return new GlProgram(gl, vertex, fragmentSource);
  } finally {
    gl.deleteShader(vertex);
  }
}

/** A program, or several that are used together. */
export interface Compiled {
  readonly ready: boolean;
  dispose(): void;
}

/**
 * Things built once per GL context (compiled programs) and shared by every layer that uses them.
 * A restored context is the same object with everything in it gone, so the shared vertex shader,
 * which the engine recompiles on recovery, tells a live build from a dead one.
 */
export class ContextCache<T extends Compiled> {
  private readonly built = new WeakMap<WebGL2RenderingContext, { value: T; vertex: WebGLShader; used: boolean }>();
  private readonly build: (gl: WebGL2RenderingContext, vertex: WebGLShader) => T;

  constructor(build: (gl: WebGL2RenderingContext, vertex: WebGLShader) => T) {
    this.build = build;
  }

  get(gl: WebGL2RenderingContext, vertex: WebGLShader): T {
    const current = this.built.get(gl);
    if (current?.vertex === vertex) return current.value;
    const value = this.build(gl, vertex);
    this.built.set(gl, { value, vertex, used: false });
    return value;
  }

  /**
   * The value if something already asked for it and it has compiled. Its first use also waits for
   * every other program, so that the controls on a page turn from frost to glass together.
   */
  peek(gl: WebGL2RenderingContext, vertex: WebGLShader): T | null {
    const current = this.built.get(gl);
    if (current?.vertex !== vertex || !current.value.ready) return null;
    current.used ||= !GlProgram.compiling;
    return current.used ? current.value : null;
  }

  drop(gl: WebGL2RenderingContext): void {
    this.built.get(gl)?.value.dispose();
    this.built.delete(gl);
  }
}

/** Programs to draw a frame with, and which build of the shaders they are. */
export interface Picked<T> {
  readonly programs: T;
  readonly styled: boolean;
  /** False while they only stand in for the build that was asked for. */
  readonly settled: boolean;
}

/** The default and the styled build of a layer's programs, each compiled when first needed. */
export class StyledPrograms<T extends Compiled> {
  private readonly plain: ContextCache<T>;
  private readonly styled: ContextCache<T>;

  /** `build` runs every shader it compiles through `variant`. */
  constructor(
    build: (
      gl: WebGL2RenderingContext,
      vertex: WebGLShader,
      variant: (source: string) => string,
    ) => T,
  ) {
    this.plain = new ContextCache((gl, vertex) => build(gl, vertex, (source) => source));
    this.styled = new ContextCache((gl, vertex) => build(gl, vertex, styledShader));
  }

  /**
   * Never waits for the compiler: until the build asked for is ready this is the other one, if that
   * has been in use, and otherwise null. Also null while a compiler holds up every GL call.
   */
  pick(gl: WebGL2RenderingContext, vertex: WebGLShader, styled: boolean): Picked<T> | null {
    const [wanted, other] = styled ? [this.styled, this.plain] : [this.plain, this.styled];
    wanted.get(gl, vertex);
    if (GlProgram.queueBlocked) return null;
    const programs = wanted.peek(gl, vertex);
    if (programs) return { programs, styled, settled: true };
    const standIn = other.peek(gl, vertex);
    return standIn && { programs: standIn, styled: !styled, settled: false };
  }

  drop(gl: WebGL2RenderingContext): void {
    this.plain.drop(gl);
    this.styled.drop(gl);
  }
}

/** Reads the bound texture through `filter`, and repeats its edge beyond it. */
export function setSampling(gl: WebGL2RenderingContext, filter: GLenum, minFilter = filter): void {
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, minFilter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  for (const axis of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) {
    gl.texParameteri(gl.TEXTURE_2D, axis, gl.CLAMP_TO_EDGE);
  }
}

/** A new texture, bound, that is smooth between its texels. */
function newTexture(gl: WebGL2RenderingContext, mipmapped = false): WebGLTexture {
  const texture = gl.createTexture();
  if (!texture) throw new Error("Failed to create a texture");
  gl.bindTexture(gl.TEXTURE_2D, texture);
  setSampling(gl, gl.LINEAR, mipmapped ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
  return texture;
}

/** An RGBA8 texture of a fixed size, unbound again, with `pixels` in it if there are any. */
export function createTexture(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
  { levels = 1, pixels }: { readonly levels?: number; readonly pixels?: Uint8Array } = {},
): WebGLTexture {
  const texture = newTexture(gl, levels > 1);
  gl.texStorage2D(gl.TEXTURE_2D, levels, gl.RGBA8, width, height);
  if (pixels) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return texture;
}

/** A framebuffer that draws into `texture`. */
export function framebufferFor(gl: WebGL2RenderingContext, texture: WebGLTexture): WebGLFramebuffer {
  const framebuffer = gl.createFramebuffer();
  if (!framebuffer) throw new Error("Failed to create a framebuffer");
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return framebuffer;
}

/**
 * Pixels on their way from the GPU. No frame waits for the GPU to draw them, as it would for a plain
 * `readPixels`. Fetching them still waits for whatever Chrome's GPU process has to do first, up to
 * version 160: 0.3 ms if that is nothing, 10 ms with a canvas moving on a 240 Hz screen, and 200 ms
 * while it builds a program for the page.
 */
export class Readback {
  /** Whether pixels stay on the GPU for now: the engine says so while glass moves. */
  static held = false;

  private readonly gl: WebGL2RenderingContext;
  private readonly bytes: number;
  private readonly buffer: WebGLBuffer | null;
  private readonly arrived: WebGLSync | null;

  /** Asks for the first `width` x `height` pixels of the framebuffer that is bound. */
  constructor(gl: WebGL2RenderingContext, width: number, height: number) {
    this.gl = gl;
    this.bytes = width * height * 4;
    this.buffer = gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.buffer);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, this.bytes, gl.STREAM_READ);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.arrived = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
  }

  /** The pixels, once: null while they are on their way, or held and not needed `atOnce`. */
  take(atOnce = false): Uint8Array | null {
    if (Readback.held && !atOnce) return null;
    const { gl, arrived } = this;
    if (!arrived || gl.getSyncParameter(arrived, gl.SYNC_STATUS) !== gl.SIGNALED) return null;
    const pixels = new Uint8Array(this.bytes);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.buffer);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, pixels);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.dispose();
    return pixels;
  }

  dispose(): void {
    this.gl.deleteBuffer(this.buffer);
    this.gl.deleteSync(this.arrived);
  }
}

const maxLodOf = (width: number, height: number): number => Math.floor(Math.log2(Math.max(width, height, 1)));

/** Textures grow in steps of this many px, so that a control that changes size keeps its own. */
const TARGET_STEP = 64;
export const stepped = (px: number): number => Math.max(1, Math.ceil(px / TARGET_STEP)) * TARGET_STEP;

interface PairSide {
  readonly texture: WebGLTexture;
  readonly framebuffer: WebGLFramebuffer;
}

/** Two targets of one size, for passes that read what the one before drew. */
export class TargetPair {
  /** Size of the textures, of which a smaller part may be in use. */
  width = 0;
  height = 0;
  private sides: readonly [PairSide, PairSide] | null = null;

  get ready(): boolean {
    return this.sides !== null;
  }

  texture(side: 0 | 1): WebGLTexture | null {
    return this.sides?.[side].texture ?? null;
  }

  /** Room for `width` x `height`; returns whether what was drawn before is gone. */
  fit(gl: WebGL2RenderingContext, width: number, height: number): boolean {
    const w = stepped(width);
    const h = stepped(height);
    const fits = (has: number, needs: number) => has >= needs && has <= needs * 2;
    if (this.sides && fits(this.width, w) && fits(this.height, h)) return false;
    this.release(gl);
    const side = (): PairSide => {
      const texture = createTexture(gl, w, h);
      return { texture, framebuffer: framebufferFor(gl, texture) };
    };
    this.sides = [side(), side()];
    this.width = w;
    this.height = h;
    return true;
  }

  /** Sends drawing to one side, into its lower left `width` x `height`. */
  drawTo(gl: WebGL2RenderingContext, side: 0 | 1, width: number, height: number): void {
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sides?.[side].framebuffer ?? null);
    gl.viewport(0, 0, width, height);
  }

  release(gl: WebGL2RenderingContext): void {
    if (!gl.isContextLost()) {
      for (const { texture, framebuffer } of this.sides ?? []) {
        gl.deleteFramebuffer(framebuffer);
        gl.deleteTexture(texture);
      }
    }
    this.sides = null;
    this.width = this.height = 0;
  }
}

/** An RGBA8 texture filled from a canvas, image or video, reallocated only when the size changes. */
export class LayerTexture {
  texture: WebGLTexture | null = null;
  width = 0;
  height = 0;

  get maxLod(): number {
    return maxLodOf(this.width, this.height);
  }

  /** Throws when the browser refuses `source` (cross-origin media without CORS). */
  upload(
    gl: WebGL2RenderingContext,
    source: HTMLCanvasElement | HTMLImageElement | HTMLVideoElement,
    mipmapped = false,
    width = source.width,
    height = source.height,
  ): void {
    if (isEmpty({ width, height })) return;
    const resized = !this.texture || this.width !== width || this.height !== height;
    if (this.texture) gl.bindTexture(gl.TEXTURE_2D, this.texture);
    else this.texture = newTexture(gl, mipmapped);
    const format = [gl.RGBA, gl.UNSIGNED_BYTE, source] as const;
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    try {
      if (resized) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, ...format);
      else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, ...format);
    } finally {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    }
    this.width = width;
    this.height = height;
    if (mipmapped) gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  release(gl: WebGL2RenderingContext | null): void {
    if (this.texture && gl && !gl.isContextLost()) gl.deleteTexture(this.texture);
    this.texture = null;
    this.width = 0;
    this.height = 0;
  }
}

/** A texture to draw into that has mip levels, for `generateMipmap()` to fill. */
export interface MipTarget {
  readonly texture: WebGLTexture;
  readonly framebuffer: WebGLFramebuffer;
  readonly width: number;
  readonly height: number;
  readonly maxLod: number;
}

export function createMipTarget(gl: WebGL2RenderingContext, width: number, height: number): MipTarget | null {
  const maxLod = maxLodOf(width, height);
  let texture: WebGLTexture | null = null;
  try {
    texture = createTexture(gl, width, height, { levels: maxLod + 1 });
    return { texture, framebuffer: framebufferFor(gl, texture), width, height, maxLod };
  } catch {
    gl.deleteTexture(texture);
    return null;
  }
}

export function deleteMipTarget(gl: WebGL2RenderingContext, target: MipTarget | null): void {
  if (!target || gl.isContextLost()) return;
  gl.deleteFramebuffer(target.framebuffer);
  gl.deleteTexture(target.texture);
}
