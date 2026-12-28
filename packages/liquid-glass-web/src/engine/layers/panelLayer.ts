/** Panels that stand over a page which has been dimmed: the same glass, and as dark behind it as around it. */

import type { LegibilityPolarity } from "../../core/legibility.ts";
import { SpringFeel } from "../../core/look.ts";
import { GLASS_MOTION_PRESETS } from "../../core/motion.ts";
import type { RgbaTuple } from "../../core/squircle.ts";
import { GlassEngine, type GlassLayerFrame } from "../glassEngine.ts";
import { groundPrograms } from "../ground.ts";
import { ButtonLayer, type ButtonLayerOptions } from "./buttonLayer.ts";
import { glassPrograms } from "./glass.ts";
import { over } from "./shared.ts";

/** What makes the panel a page of its own, 0..1: right now, and once it has come to rest. */
export interface Coat {
  now: number;
  atRest: number;
  isDark: boolean;
}

/** How dark the page is under a panel, 0..1: right now, and once the panel has come to rest. */
export interface Veil {
  now: number;
  atRest: number;
  /** Where the panel is on its way to, if that is somewhere else. */
  goal?: DOMRect | null;
  coat?: Coat;
}

export interface PanelLayerOptions extends ButtonLayerOptions {
  /** Whoever dims the page writes it here, before the glass is drawn on that frame. */
  readonly veil: Veil;
}

/** Starts compiling what a panel is drawn with, so that the first one to come up doesn't wait. */
export function preparePanel(styled: boolean): (() => void) | undefined {
  return GlassEngine.get()?.prepare((gl, vertex) => {
    glassPrograms.pick(gl, vertex, styled);
    groundPrograms.get(gl, vertex);
  });
}

/** It lights up under a finger, but text that is being read keeps its shape. */
const STILL = /* @__PURE__ */ new SpringFeel({ ...GLASS_MOTION_PRESETS.snappy, elasticity: 0 });

/** As light or dark as a page of its own would be, with a little of what is behind it left. */
const COAT = { light: [0.98, 0.984, 0.99, 0.95], dark: [0.125, 0.129, 0.141, 0.95] } as const;

/** `top` painted on `base`. */
export class PanelLayer extends ButtonLayer {
  protected readonly isAbove = true;
  private readonly veil: Veil;
  private goal: DOMRect | null = null;

  constructor(element: HTMLElement, canvas: HTMLCanvasElement, options: PanelLayerOptions) {
    super(element, canvas, options);
    this.veil = options.veil;
    this.ink.isNew = true;
  }

  render(frame: GlassLayerFrame): boolean {
    const { goal = null } = this.veil;
    if (goal !== this.goal) this.ink.headFor(goal);
    this.goal = goal;
    return super.render(frame);
  }

  get isPanel(): boolean {
    return true;
  }

  protected get feel(): SpringFeel {
    return STILL;
  }

  protected get dim(): number {
    return this.veil.atRest;
  }

  protected get state(): string {
    const { now, coat } = this.veil;
    return [now.toFixed(3), coat?.now.toFixed(3)].join();
  }

  /** One that is about to come is drawn before it can be seen. */
  protected isOut(rect: DOMRect, margin: number): boolean {
    return !this.goal && super.isOut(rect, margin);
  }

  /** Where it is a page of its own, it is as light or dark as the page is. */
  protected get fixedInk(): LegibilityPolarity | null {
    const { coat } = this.veil;
    if (this.options.foreground || !coat || coat.atRest < 0.5) return null;
    return coat.isDark ? "light" : "dark";
  }

  /** Black over the page, the scrim over that, and the coat over both. */
  protected shade(scrim: RgbaTuple): RgbaTuple {
    const { now, coat } = this.veil;
    const dimmed = over(scrim, [0, 0, 0, now]);
    if (!coat || coat.now <= 0) return dimmed;
    const [r, g, b, a] = COAT[coat.isDark ? "dark" : "light"];
    return over([r, g, b, a * coat.now], dimmed);
  }

  protected get shadeAround(): number {
    return this.veil.now;
  }
}
