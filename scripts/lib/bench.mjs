// What the checks of the components have in common: a page with controls on it, whose clock they can stop.

import { baseUrl, collectErrors, pagesAtOnce } from "./browsers.mjs";
import { clock } from "./clock.mjs";
import { apart } from "./pixels.mjs";

export const timeout = Number(process.env.VERIFY_TIMEOUT_MS ?? 30_000);
/** How much longer than on a fast machine to wait for anything. */
export const slow = timeout / 30_000;
export const DESK = { width: 1280, height: 860 };
export const PHONE = { width: 320, height: 640 };

/**
 * Opens a page such as `/lab/components`. `glass` says what its controls are to be made of, and `first` is one
 * to wait for, which has none itself if that is "".
 */
export async function openBench(browser, path, first, query = "", { glass = "gl", before, features, ...options } = {}) {
  const context = await browser.newContext({ viewport: DESK, colorScheme: "light", ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(timeout);
  await page.addInitScript(clock);
  if (before) await page.addInitScript(before);
  // Playwright has no option for these, but Chrome has.
  if (features) {
    const devtools = await context.newCDPSession(page);
    await devtools.send("Emulation.setEmulatedMedia", { features: features.map((name) => ({ name, value: "reduce" })) });
  }
  const errors = collectErrors(page);
  await page.goto(`${baseUrl}${path}?${query}`, { waitUntil: "load" });
  await page.waitForFunction(([selector, mode]) => {
    const element = document.querySelector(selector);
    return !!element && (element.dataset.glassMode ?? "") === mode;
  }, [first, glass]);
  if (glass === "gl") await page.waitForFunction(() => window.__skloEngine.stats().compiling === false);
  await page.waitForTimeout(150 * slow);
  return { page, errors, close: () => context.close() };
}

/** What the controls on the page have said so far. */
export const log = (page) => page.evaluate(() => document.querySelector("#log").textContent.split("|").filter(Boolean));
export const focused = (page) =>
  page.evaluate(() => {
    const at = document.activeElement;
    return at?.id || at?.getAttribute("aria-label") || at?.labels?.[0]?.textContent || at?.textContent || at?.tagName;
  });
export const gone = (page, selector) =>
  page.waitForSelector(selector, { state: "detached", timeout: 5000 * slow }).then(() => true, () => false);

/** Waits until what `selector` finds stands still and can be seen, however slow the machine is. */
export async function rest(page, selector) {
  const look = () =>
    page.evaluate((q) => {
      const element = document.querySelector(q);
      const at = element?.getBoundingClientRect();
      return at && !element.style.willChange && element.dataset.glassMode !== "gl-morph" ? [at.left, at.top, at.width, at.height, getComputedStyle(element).opacity].join() : "";
    }, selector);
  // It sets out a frame after it was told to.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  let before = "";
  let same = 0;
  for (let i = 0; i < 200 * slow && same < 3; i++) {
    const now = await look();
    same = now !== "" && now === before ? same + 1 : 0;
    before = now;
    await page.waitForTimeout(60);
  }
}

/** Whether the engine stops drawing. */
export async function idle(page) {
  for (let i = 0; i < 50 * slow; i++) {
    if ((await page.evaluate(() => window.__skloEngine?.stats().fps ?? 0)) === 0) return true;
    await page.waitForTimeout(100);
  }
  return false;
}

/** Lets `read` look at the page after each of `frames` steps, and returns what it saw. */
export const film = (page, frames, read, ...given) =>
  page.evaluate(
    async ({ frames, read, given }) => {
      const look = new Function(`return (${read})`)();
      const seen = [];
      for (let i = 0; i < frames; i++) {
        await window.step(1);
        seen.push(look(...given));
      }
      return seen;
    },
    { frames, read: String(read), given },
  );

/**
 * What `selector` finds looks like while `act` opens it, for `ms`: "" as long as it can't be seen, or else what it is
 * made of. The same thing in a row counts once.
 */
export async function looks(page, selector, act, ms = 900) {
  await page.evaluate((q) => {
    const seen = (window.__looks = []);
    const look = () => {
      const panel = document.querySelector(q);
      const style = panel && getComputedStyle(panel);
      const mode = panel?.dataset.glassMode ?? "none";
      const now = !panel || panel.getBoundingClientRect().left < -1000 || (style.opacity === "0" && mode !== "gl-morph") ? "" : mode;
      if (now !== seen.at(-1)) seen.push(now);
      window.__looking = requestAnimationFrame(look);
    };
    look();
  }, selector);
  await act();
  await page.waitForTimeout(ms * slow);
  return page.evaluate(() => {
    cancelAnimationFrame(window.__looking);
    return window.__looks.join(" ").trim();
  });
}

/** Whether that is glass from beginning to end, which may still be on its way. */
export const isPoured = (seen) => /^gl-morph( gl)?$/.test(seen);

/** The largest change from one frame to the next. */
export const leap = (values) => Math.max(0, ...values.slice(1).map((value, i) => Math.abs(value - values[i])));

/**
 * What a panel shows as it pours out of its button is a picture of it. Returns how far that is from the panel
 * itself, which takes its place in one frame.
 */
export async function landing(page, trigger, content) {
  await page.evaluate(() => window.hold());
  const panel = page.locator(content);
  // The clock runs faster than the graphics card answers, and a panel that has waited for too long comes
  // without its way there. The next one has what it waited for.
  for (let i = 0; i < 4; i++) {
    await page.locator(trigger).click();
    await page.evaluate(() => window.step(12));
    if ((await panel.getAttribute("data-glass-mode")) === "gl-morph") break;
    await page.keyboard.press("Escape");
    await page.evaluate(() => window.step(90));
    await page.waitForTimeout(200);
  }
  const clip = await panel.boundingBox();
  let moving = null;
  for (let i = 0; i < 90; i++) {
    const png = await page.screenshot({ clip });
    if ((await panel.getAttribute("data-glass-mode")) === "gl") return apart(page, moving, png);
    moving = png;
    await page.evaluate(() => window.step(1));
  }
  return { by: Infinity };
}

/**
 * Taps beside `panel`, where a button of the page lies right under the finger, and then there again. Returns
 * whether the panel went, and how often that button had been pressed after each: "gone 0 1" is how it should be.
 */
export async function tapBeside(page, panel, [x, y]) {
  await page.evaluate(([x, y]) => {
    const under = document.createElement("button");
    let presses = 0;
    under.addEventListener("click", () => (under.dataset.presses = String(++presses)));
    under.style.cssText = `position: fixed; left: ${x - 30}px; top: ${y - 30}px; width: 60px; height: 60px`;
    under.dataset.presses = "0";
    under.id = "under";
    document.querySelector("main").append(under);
  }, [x, y]);
  const presses = () => page.locator("#under").getAttribute("data-presses");
  await page.touchscreen.tap(x, y);
  const left = await gone(page, panel);
  await page.waitForTimeout(100);
  const first = await presses();
  await page.touchscreen.tap(x, y);
  await page.waitForTimeout(100);
  const seen = `${left ? "gone" : "still there"} ${first} ${await presses()}`;
  await page.evaluate(() => document.querySelector("#under").remove());
  return seen;
}

/** Does `one`, which opens a page, for every entry of `list`, as many at a time as `browser` can: nothing in them is about time. */
export async function sideBySide(browser, list, one) {
  const left = [...list];
  await Promise.all(
    Array.from({ length: pagesAtOnce(browser) }, async () => {
      while (left.length > 0) await one(left.shift());
    }),
  );
}

/** Backdrops that make it hard to read. */
export const HARD_PAGES = [["light", "white"], ["dark", "black"], ["light", "ribbon"], ["dark", "grid"], ["light", "feed"], ["light", "black"], ["dark", "white"]];

/** Every way to have no glass, or no motion. */
const settingsFor = (engine) => [
  ["Reduce Motion", { reducedMotion: "reduce" }],
  ["forced colors", { forcedColors: "active", glass: "frost" }],
  ["no WebGL2", { glass: "frost", before: () => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
      return type === "webgl2" ? null : real.call(this, type, ...rest);
    };
    if (window.OffscreenCanvas) OffscreenCanvas.prototype.getContext = () => null;
  } }],
  ["Increase Contrast", { contrast: "more", glass: "frost" }],
  ...(engine.startsWith("chrome") ? [["Reduce Transparency", { glass: "frost", features: ["prefers-reduced-transparency"] }]] : []),
];

/** All of them in both modes, and no glass at all over every hard page: what to open a page with, and its backdrop. */
export function settingCases(engine) {
  const every = settingsFor(engine);
  const plain = every.find(([name]) => name === "no WebGL2")[1];
  return [
    ...every.flatMap(([name, options]) => [
      [name, options, "feed"],
      [`${name} in dark mode`, { ...options, colorScheme: "dark" }, "white"],
    ]),
    ...HARD_PAGES.map(([colorScheme, backdrop]) => [`no WebGL2 over a ${backdrop} page in ${colorScheme} mode`, { ...plain, colorScheme }, backdrop]),
  ];
}

/** Runs those of `parts` that `ONLY` names, or all of them, in every engine. */
export async function runParts(parts, { engines, names, check, finish }) {
  const only = process.env.ONLY?.split(",") ?? Object.keys(parts);
  for (const engine of names) {
    const browser = await engines[engine]();
    for (const part of only) {
      try {
        await parts[part](engine, browser);
      } catch (error) {
        check(engine, `${part} ran to its end`, false, error.message.split("\n").slice(0, 2).join(" "));
      }
    }
    await browser.close();
  }
  finish();
}
