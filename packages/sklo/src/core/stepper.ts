/** What a stepper does to its number, and how it goes on while it is held down. */

export interface StepRange {
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
}

/** Digits after the point of `n`, which may be written as `1e-7`. */
function digits(n: number): number {
  const [number, power = "0"] = String(n).split("e");
  return Math.max(0, (number.split(".")[1]?.length ?? 0) - Number(power));
}

/** `value` and so many steps, within the range and without the crumbs of binary fractions. */
export function stepBy(value: number, steps: number, { min = -Infinity, max = Infinity, step = 1 }: StepRange): number {
  const from = Number.isNaN(value) ? Math.min(Math.max(0, min), max) : value;
  const size = step > 0 ? step : 1;
  const to = from + steps * size;
  // All the way to an end that isn't there is nowhere.
  const next = Math.min(Math.max(Number.isFinite(to) ? Number(to.toFixed(Math.min(100, Math.max(digits(from), digits(size))))) : to, min), max);
  return Number.isFinite(next) ? next : from;
}

/** ms until the first repeat, longer than a click; then between two, from slow to fast. */
const FIRST = 420;
const SLOW = 130;
const FAST = 40;
const FASTER = 0.92;

interface Timer {
  set(run: () => void, ms: number): void;
  clear(): void;
}

function windowTimer(): Timer {
  let id = 0;
  return {
    set: (run, ms) => void (id = window.setTimeout(run, ms)),
    clear: () => window.clearTimeout(id),
  };
}

/** Does something again and again until it is stopped, or `act` says that there is no more to do. */
export class Repeat {
  /** How often it has since it was started. */
  count = 0;
  private readonly act: () => boolean;
  private readonly timer: Timer;

  constructor(act: () => boolean, timer: Timer = windowTimer()) {
    this.act = act;
    this.timer = timer;
  }

  start(): void {
    this.stop();
    this.count = 0;
    this.wait(FIRST);
  }

  stop(): void {
    this.timer.clear();
  }

  private wait(ms: number): void {
    this.timer.set(() => {
      this.count += 1;
      if (this.act()) this.wait(Math.max(FAST, SLOW * FASTER ** (this.count - 1)));
    }, ms);
  }
}
