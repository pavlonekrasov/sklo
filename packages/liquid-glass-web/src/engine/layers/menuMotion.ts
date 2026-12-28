/**
 * How a menu moves. `MenuMorph` pours it out of its trigger and back: the panel grows from a drop, the
 * trigger's end of the glass shrinks into it, and a neck joins the two until they are one. `MenuJelly`
 * is the give of the open panel under a finger. Lengths are in device px.
 */

import { NEUTRAL_FEEL } from "../../core/look.ts";
import { clamp, clamp01, lerp } from "../../core/math.ts";
import { AnalyticalSpring, AnalyticalSpringSpec, advanceAll, allSettled, appleRubberBand } from "../../core/spring.ts";
import { Box } from "../primitives.ts";
import { TouchLight } from "../touch.ts";

const spec = (dampingRatio: number, response: number) => new AnalyticalSpringSpec(dampingRatio, response);

// ---------------------------------------------------------------------------
// The open panel under a finger
// ---------------------------------------------------------------------------

/** A pull this long, in CSS px, is nearly as much as the panel gives. */
const PULL_REACH = 260;
/** CSS px the panel gains along the pull, loses across it, and goes with it. */
const STRETCH = 16;
const SQUASH = 21;
const SHIFT = 21;

const LET_GO = spec(0.5, 0.45);
const FOLLOW_DRAG = spec(0.65, 0.18);

export class MenuJelly {
  feel = NEUTRAL_FEEL;
  /** Under the finger. */
  readonly light = new TouchLight(0.3);
  private readonly pullX = new AnalyticalSpring(0.3, 6);
  private readonly pullY = new AnalyticalSpring(0.3, 6);
  private readonly pulls = [this.pullX, this.pullY];
  private start = { x: 0, y: 0 };

  get isSettled(): boolean {
    return this.light.isSettled && allSettled(this.pulls);
  }

  advance(seconds: number): void {
    this.light.advance(seconds);
    advanceAll(this.pulls, seconds);
  }

  down(x: number, y: number, lit = true): void {
    this.start = { x, y };
    if (lit) this.light.on(x, y);
  }

  move(x: number, y: number): void {
    const follow = this.feel.of(FOLLOW_DRAG);
    this.pullX.target(x - this.start.x, follow);
    this.pullY.target(y - this.start.y, follow);
    this.light.follow(x, y);
  }

  release(): void {
    this.light.off();
    for (const pull of this.pulls) pull.target(0, this.feel.of(LET_GO));
  }

  /**
   * `panel` as the pull deforms it, `amount` times as much as usual. `awayX` and `awayY` (1 or -1)
   * point away from the trigger: pulled that way it stretches, towards the trigger it squashes.
   */
  deform(panel: Box, awayX: number, awayY: number, density: number, amount: number): Box {
    const x = Math.tanh(this.pullX.value / (PULL_REACH * density));
    const y = Math.tanh(this.pullY.value / (PULL_REACH * density));
    const px = density * Math.max(amount, 0);
    return new Box(
      panel.x + SHIFT * x * px,
      panel.y + SHIFT * y * px,
      panel.width + (STRETCH * x * awayX - SQUASH * y * awayY) * px,
      panel.height + (STRETCH * y * awayY - SQUASH * x * awayX) * px,
    );
  }
}

// ---------------------------------------------------------------------------
// Opening and closing
// ---------------------------------------------------------------------------

const OPEN = spec(0.75, 0.32);
const CLOSE = spec(0.78, 0.51);
const GATHER = spec(1, 0.21);
/** The trigger's end of the glass on its way back, which must not pass the trigger. */
const HOME = spec(1, 0.32);

/** The trigger's end is a drop this much smaller while the menu is open, a quarter of the way over. */
const LOBE_SCALE = 0.25;
const LOBE_LEAD = 0.25;
/** A closing panel narrows by this much on top of shrinking. */
const PINCH = 0.92;
/** The drop may overshoot its way to the panel by this much. */
const MAX_GROWTH = 1.2;

/** CSS px that a panel as tall as the window may swing past its place: it lies 12 from the edge. */
const GIVE = 12;

/** The page behind stays this sharp while the glass is on the move. */
const CLEARED = 0.85;
/** CSS px: reach of the neck, depth of the rim's lens on a large panel, blurs of what is printed. */
const NECK = 20;
const LENS = 75;
const LENS_FULL_SIZE = 250;
const ROWS_BLUR = 18;
const PRINT_BLUR = 6;
/** CSS px from the edge of a panel to the text of its rows. */
const ROWS_INSET = 18;
/** CSS px of it that they keep on the move, where the rim bends. */
const ROWS_ROOM = 7;
/** How far the rim bends what is printed, as a share of its depth. With much more it folds: mirrors it. */
const BEND = 0.24;

/** What else happens in a morph, and how many seconds in. */
const OPENING = { unveil: 0.06, round: 0.07, focus: 0.084, detach: 0.21 } as const;
const CLOSING = { detach: 0.07, focus: 0.07, unveil: 0.15 } as const;
type Moment = keyof typeof OPENING | keyof typeof CLOSING;

/** How much smaller what is on a box has to be for its corners to stay `inset` px within round ones. */
function fitWithin(width: number, height: number, radius: number, inset: number): number {
  const [x, y] = [Math.max(width / 2 - inset, 1), Math.max(height / 2 - inset, 1)];
  const [roundX, roundY] = [width / 2 - radius, height / 2 - radius];
  // Where the line from the middle to that corner leaves the round one.
  const [a, b, c] = [x * x + y * y, x * roundX + y * roundY, roundX * roundX + roundY * roundY - radius * radius];
  return Math.min((b + Math.sqrt(Math.max(b * b - a * c, 0))) / a, 1);
}

type Springs<K extends string> = Readonly<Record<K, AnalyticalSpring>>;

function aim<K extends string>(springs: Springs<K>, to: Partial<Record<K, number>>, how: AnalyticalSpringSpec): void {
  for (const name in to) springs[name].target(to[name] as number, how);
}

function put<K extends string>(springs: Springs<K>, at: Partial<Record<K, number>>): void {
  for (const name in at) springs[name].reset(at[name] as number);
}

const lengths = <K extends string>(...names: K[]) =>
  Object.fromEntries(names.map((name) => [name, new AnalyticalSpring()])) as Springs<K>;
const shares = <K extends string>(...names: K[]) =>
  Object.fromEntries(names.map((name) => [name, new AnalyticalSpring(0.0005, 0.01)])) as Springs<K>;

/** One frame of a morph. */
export interface MorphPose {
  readonly panel: Box;
  readonly radius: number;
  /** The trigger's end of the glass, a rounded box. */
  readonly lobe: Box;
  /** How far apart the two still join. */
  readonly neck: number;
  /** 0 closed to 1 open. */
  readonly progress: number;
  readonly rowsAlpha: number;
  readonly rowsBlur: number;
  /** How much of the trigger's label shows through the glass over it. */
  readonly triggerAlpha: number;
  /** The rows are smaller while the panel is round, and everything on the glass blurs. */
  readonly zoom: number;
  readonly blur: number;
  /** How clear the frost has become. */
  readonly clarity: number;
  /** Depth of the lens around the rim, and how far it bends what is printed on the glass. */
  readonly lens: number;
  readonly bend: number;
}

export class MenuMorph {
  feel = NEUTRAL_FEEL;
  /** As tall as the window, a panel would swing past the end of it: there its edges give like a rubber band. */
  fillsWindow = false;
  expanded = false;
  pose: MorphPose | null = null;

  private trigger = new Box(0, 0, 1, 1);
  private target = new Box(0, 0, 1, 1);
  private targetRadius = 0;
  private density = 1;
  private reduced = false;
  private elapsed = 0;
  private readonly ahead = new Map<Moment, number>();

  private readonly panel = {
    ...lengths("x", "y", "width", "height", "radius", "kick"),
    ...shares("scale"),
  };
  private readonly lobe = { ...lengths("x", "y", "width", "height"), ...shares("scale") };
  private readonly look = {
    ...shares("progress", "rows", "trigger", "lens", "print", "clarity"),
    neck: new AnalyticalSpring(0.05, 1),
  };
  private readonly springs = [this.panel, this.lobe, this.look].flatMap((group) => Object.values(group));

  /** Closing, and with nothing left to see past the trigger, though it has yet to settle. */
  get outOfSight(): boolean {
    const { pose, trigger, density } = this;
    if (this.expanded || !pose || pose.progress >= 0.02) return false;
    const { panel } = pose;
    const past = Math.max(
      trigger.left - panel.left,
      trigger.top - panel.top,
      panel.right - trigger.right,
      panel.bottom - trigger.bottom,
    );
    return this.reduced || past <= density / 2;
  }

  /** Starts closed, as a drop inside the trigger. */
  start(trigger: Box, target: Box, radius: number, density: number): void {
    this.density = density;
    this.aimAt(trigger, target, radius);
    this.begin(false);
    put(this.panel, { ...this.drop(), kick: 0 });
    put(this.lobe, this.triggerLobe());
    put(this.look, { progress: 0, rows: 0, trigger: 1, lens: 1, print: 0, clarity: 0, neck: 0 });
    this.updatePose();
  }

  /** Follows a trigger or panel that has moved: at once when at rest, under way when morphing. */
  follow(trigger: Box, target: Box, radius: number): void {
    const resting = allSettled(this.springs);
    if (!resting && !this.moved(trigger, target)) return;
    this.aimAt(trigger, target, radius);
    if (this.reduced && !resting) this.hold();
    else if (this.expanded) this.open();
    else this.close();
    if (resting) for (const spring of this.springs) spring.finish();
    this.updatePose();
  }

  turn(expanded: boolean, reducedMotion = false): void {
    this.begin(expanded);
    this.reduced = reducedMotion;
    if (reducedMotion) {
      this.hold();
      put(this.look, { lens: 0, print: 0, clarity: 0, neck: 0 });
      const shown = expanded ? 1 : 0;
      aim(this.look, { progress: shown, rows: shown, trigger: 1 - shown }, spec(1, 0.16));
    } else {
      for (const [moment, at] of Object.entries(expanded ? OPENING : CLOSING)) {
        this.ahead.set(moment as Moment, at);
      }
      aim(this.look, { clarity: CLEARED }, spec(1, 0.1));
      aim(this.look, { print: 1 }, spec(1, 0.21));
      aim(this.look, { lens: 1 }, spec(1, 0.14));
      if (expanded) {
        this.open();
        aim(this.look, { progress: 1, trigger: 0 }, this.feel.of(OPEN));
        aim(this.look, { rows: 1 }, spec(1, 0.3));
        aim(this.look, { neck: NECK * this.density }, GATHER);
      } else {
        this.close();
      }
    }
    this.updatePose();
  }

  /** Moves on by `seconds`; returns whether it has arrived. */
  advance(seconds: number): boolean {
    let left = Number.isFinite(seconds) ? Math.max(seconds, 0) : 0;
    while (left > 0) {
      this.act();
      const next = Math.min(...this.ahead.values());
      const step = Math.min(left, next - this.elapsed);
      advanceAll(this.springs, step);
      this.elapsed += step;
      left -= step;
    }
    this.act();
    this.updatePose();
    if (!this.expanded && this.looksClosed()) {
      for (const spring of this.springs) spring.finish();
      this.updatePose();
      return true;
    }
    return !this.ahead.has("detach") && allSettled(this.springs);
  }

  private begin(expanded: boolean): void {
    this.expanded = expanded;
    this.elapsed = 0;
    this.ahead.clear();
  }

  private aimAt(trigger: Box, target: Box, radius: number): void {
    this.trigger = trigger;
    this.target = target;
    this.targetRadius = Math.min(radius, target.width / 2, target.height / 2);
  }

  /** A pressed trigger swells a little without going anywhere; that isn't a move. */
  private moved(trigger: Box, target: Box): boolean {
    const [from, to, px] = [this.trigger, this.target, this.density];
    return (
      Math.max(Math.abs(trigger.x - from.x), Math.abs(trigger.y - from.y)) > 2 * px ||
      Math.max(
        Math.abs(target.left - to.left),
        Math.abs(target.top - to.top),
        Math.abs(target.right - to.right),
        Math.abs(target.bottom - to.bottom),
      ) >
        px / 2
    );
  }

  /** The closed panel: a circle in the middle of the trigger. */
  private drop() {
    const { trigger, target } = this;
    const { width, height } = target;
    const diameter = Math.max((0.5 * width * trigger.height) / Math.max(width, height, 1), 1);
    return { x: trigger.x, y: trigger.y, width, height: width, radius: width / 2, scale: diameter / Math.max(width, 1) };
  }

  private triggerLobe() {
    const { x, y, width, height } = this.trigger;
    return { x, y, width, height, scale: 1 };
  }

  private open(): void {
    const { trigger, target, ahead } = this;
    const { x, y, width, height } = target;
    const open = this.feel.of(OPEN);
    const early = ahead.has("round");
    aim(this.panel, { x, y, width, height, scale: 1, radius: early ? width : this.targetRadius }, open);
    this.kick(this.panel.kick, early ? -80 : 0, spec(1, 0.14));

    const side = Math.min(trigger.width, trigger.height);
    const within = (from: number, to: number, middle: number, size: number) => {
      const room = Math.max(size / 2 - side / 8, 0);
      return clamp(lerp(from, to, LOBE_LEAD), middle - room, middle + room);
    };
    aim(this.lobe, { width: side, height: side }, GATHER);
    aim(this.lobe, { x: within(trigger.x, x, x, width), y: within(trigger.y, y, y, height), scale: LOBE_SCALE }, open);
  }

  private close(): void {
    const { ahead } = this;
    const close = this.feel.of(CLOSE);
    const drop = this.drop();
    aim(this.panel, { ...drop, width: drop.width * PINCH }, close);
    aim(this.lobe, this.triggerLobe(), HOME);
    this.kick(this.panel.kick, 0, spec(1, 0.14));

    aim(this.look, { progress: 0, rows: 0 }, spec(1, 0.15));
    aim(this.look, { trigger: 1 }, close);
    if (ahead.has("detach")) aim(this.look, { neck: NECK * this.density }, spec(1, 0.07));
    else aim(this.look, { neck: 0 }, spec(1, 0.28));
  }

  /** Reduced motion: the menu fades where it is, and the glass doesn't flow. */
  private hold(): void {
    const { target, trigger } = this;
    const { x, y } = this.expanded ? target : trigger;
    put(this.panel, { x, y, width: target.width, height: target.height, radius: this.targetRadius, scale: 1, kick: 0 });
    put(this.lobe, this.triggerLobe());
  }

  /** Does what is due. */
  private act(): void {
    const { ahead, expanded, look } = this;
    for (const [moment, at] of ahead) {
      if (at > this.elapsed + 1e-6) continue;
      ahead.delete(moment);
      if (moment === "unveil") aim(look, { clarity: 0 }, spec(1, expanded ? 0.2 : 0.24));
      if (moment === "detach") aim(look, { neck: 0 }, spec(1, expanded ? 0.42 : 0.28));
      if (moment === "focus") {
        aim(look, { print: 0 }, this.feel.of(spec(0.8, 0.315)));
        aim(look, { lens: 0 }, spec(1, expanded ? 0.42 : 0.28));
      }
      if (moment === "round") {
        aim(this.panel, { radius: this.targetRadius }, this.feel.of(OPEN));
        this.kick(this.panel.kick, 0, spec(1, 0.14));
      }
    }
  }

  /** Throws a shape away from the trigger (negative) or towards it, by CSS px: a small menu less far. */
  private kick(spring: AnalyticalSpring, px: number, how: AnalyticalSpringSpec): void {
    const { target, trigger, density } = this;
    const size = clamp((target.height / density - 60) / 140, 0.5, 1);
    const side = 2 * clamp01((trigger.y - target.top) / Math.max(target.height, 1)) - 1;
    spring.target(px * density * size * side, how);
  }

  /** Whether what is left of a closing morph can't be seen. */
  private looksClosed(): boolean {
    const { pose, trigger, look, density } = this;
    if (!pose) return true;
    const { lobe } = pose;
    const off = [
      lobe.left - trigger.left,
      lobe.top - trigger.top,
      lobe.right - trigger.right,
      lobe.bottom - trigger.bottom,
      this.panel.kick.value,
      pose.neck,
    ];
    const seen = [look.progress.value, 1 - look.trigger.value, look.lens.value, look.clarity.value];
    return off.every((px) => Math.abs(px) <= density / 2) && seen.every((share) => share < 0.02);
  }

  /** `box` without most of what swings past where the panel and its trigger are. */
  private keptIn(box: Box): Box {
    const { left, top, right, bottom } = this.trigger.around(this.target);
    const give = (past: number) => (past > 0 ? appleRubberBand(past, GIVE * this.density) : past);
    return Box.ofEdges(
      left - give(left - box.left),
      top - give(top - box.top),
      right + give(box.right - right),
      bottom + give(box.bottom - bottom),
    );
  }

  /** Works out the pose from where the springs are. */
  private updatePose(): void {
    const { panel, lobe, look, trigger, density } = this;
    const scale = Math.max(panel.scale.value, 0.001);
    const width = Math.max(panel.width.value * scale, 1);
    const height = Math.max(panel.height.value * scale, 1);
    // It moves out as it grows, so that it never leaves the trigger behind as a drop.
    const from = this.drop().scale;
    const growth = clamp((scale - from) / Math.max(1 - from, 0.001), 0, MAX_GROWTH);

    const lobeScale = Math.max(lobe.scale.value, 0.01);
    const lens = clamp01(look.lens.value) * Math.min((LENS * Math.min(width, height)) / LENS_FULL_SIZE, LENS * density);
    const rows = clamp01(look.rows.value);
    // Rounder than round, its corners would meet in a point.
    const radius = clamp(panel.radius.value * scale, 0, Math.min(width, height) / 2);
    const px = (density * width) / Math.max(this.target.width, 1);
    const room = ROWS_ROOM * px;
    const box = new Box(
      lerp(trigger.x, panel.x.value, growth),
      lerp(trigger.y, panel.y.value + panel.kick.value * scale, growth),
      width,
      height,
    );
    this.pose = {
      panel: this.fillsWindow ? this.keptIn(box) : box,
      radius,
      lobe: new Box(
        lobe.x.value,
        lobe.y.value,
        Math.max(lobe.width.value * lobeScale, 1),
        Math.max(lobe.height.value * lobeScale, 1),
      ),
      neck: Math.max(look.neck.value, 0),
      progress: clamp01(look.progress.value),
      rowsAlpha: rows,
      rowsBlur: ROWS_BLUR * density * (1 - rows),
      triggerAlpha: clamp01(look.trigger.value),
      zoom: fitWithin(width - 2 * room, height - 2 * room, Math.max(radius - room, 0), ROWS_INSET * px - room),
      blur: PRINT_BLUR * density * Math.max(look.print.value, 0),
      clarity: clamp01(look.clarity.value),
      lens,
      bend: BEND * lens,
    };
  }
}
