/** The frosted view: the page under a piece of glass, blurred. */

import { gaussianTaps } from "../core/material.ts";
import { FRAG_BLUR, FRAG_SHRINK } from "../shaders/blur.ts";
import { bindPage, type PageTexture } from "./page/backdrop.ts";
import { GlProgram, TargetPair, type Box } from "./primitives.ts";

/** Widest blur a pass makes, in texels. A wider one runs on a smaller copy of the page. */
const MAX_SIGMA = 5;
const MAX_SHRINK = 8;
/** A blur narrower than this can't be seen. */
const MIN_SIGMA = 0.3;

export class FrostPipeline {
  private readonly gl: WebGL2RenderingContext;
  private readonly shrink: GlProgram;
  private readonly blur: GlProgram;
  private readonly pair = new TargetPair();
  /** What the target shows, to skip a frame that would show the same. */
  private shown = "";
  private map: [x: number, y: number, scaleX: number, scaleY: number] = [0, 0, 1, 1];
  private last: [u: number, v: number] = [0, 0];

  constructor(gl: WebGL2RenderingContext, vertex: WebGLShader) {
    this.gl = gl;
    this.shrink = new GlProgram(gl, vertex, FRAG_SHRINK);
    this.blur = new GlProgram(gl, vertex, FRAG_BLUR);
  }

  /** Blurs what `page` shows in `area` of the viewport; both `area` and `sigma` in device px. */
  run(page: PageTexture, area: Box, sigma: number, density: number): void {
    const { gl, pair, shrink, blur } = this;
    let scale = 1;
    while (scale < MAX_SHRINK && sigma > MAX_SIGMA * scale) scale *= 2;
    const width = Math.max(1, Math.ceil(area.width / scale));
    const height = Math.max(1, Math.ceil(area.height / scale));
    const emptied = pair.fit(gl, width, height);
    const texel = [1 / pair.width, 1 / pair.height] as const;
    this.map = [
      (-area.left / scale) * texel[0],
      (-area.top / scale) * texel[1],
      texel[0] / scale,
      texel[1] / scale,
    ];
    this.last = [(width - 0.5) * texel[0], (height - 0.5) * texel[1]];

    const { box } = page;
    const view = [area.left, area.top, width, height, scale, sigma, page.version, box.x, box.y, box.w, box.h];
    const shown = view.map((n) => n.toFixed(2)).join();
    if (!emptied && shown === this.shown) return;
    this.shown = shown;

    pair.drawTo(gl, 0, width, height);
    bindPage(shrink.use(), 0, page, density).set("uRegion", area.left, area.top, scale).draw();

    if (sigma / scale < MIN_SIGMA) return;
    const taps = gaussianTaps(sigma / scale);
    blur.use().set("uLast", ...this.last);
    gl.uniform1i(blur.fill("uTaps", 2, taps).u("uCount"), taps.length / 2);
    for (const [from, to] of [[0, 1], [1, 0]] as const) {
      pair.drawTo(gl, to, width, height);
      blur.sample("uImage", 0, pair.texture(from));
      blur.set("uAxis", from === 0 ? texel[0] : 0, from === 1 ? texel[1] : 0).draw();
    }
  }

  /** Gives a program that includes `GLSL_PANE` the last blur. */
  bind(program: GlProgram, unit: number): void {
    program
      .sample("uFrost", unit, this.pair.texture(0))
      .set("uFrostMap", ...this.map)
      .set("uFrostLast", ...this.last);
  }
}
