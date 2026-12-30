// Tries to break the controls while they move, in real browsers. The springs themselves are covered by
// tests/motion-*.test.mjs; this covers what only a page can show: hit testing, focus, layout and idling.
//
//  Tabs (/lab): taps faster than the pill, a flick, right-to-left pages, Reduce Motion switched on
//       during a drag. The bar ends on the right tab, the tab under the mouse is the one that lights
//       up, and the engine goes idle.
//  Tab key (/lab): from a tab or a segment that was clicked it goes on to the next control, and with Shift
//       to the one before. The arrow keys still go from one to the other.
//  Menu: the button's label shows once, a row can be clicked while the menu opens, nothing in it once it closes, a click outside
//       keeps the focus it gave, five toggles end where the last one says.
//  One outline: a panel and the button it pours out of are one piece of glass. On no frame is there a line inside the
//       button or a bump on its far side, however it is turned around, and it leaves without a jump. One that comes
//       out of a toolbar is one piece with all of the group, whose other icons stay. The glass of one that comes
//       out of a button on a panel is under all of the button at once. With Reduce Motion it fades where it is,
//       and the button keeps its label.
//  Rest: a button that has been pressed, however briefly, comes to rest exactly where its glass was before.
//  Closing: once a menu has folded into its button, no frame paints its panel again, however it was closed.
//       Over a canvas that is being drawn on, no frame of it fetches pixels from the GPU: in Chrome each fetch
//       waits for all the GPU has to do, which costs a 240 Hz screen two or three frames.
//  Leaving: a menu that closes onto another page never makes a frame wait for the GPU, which has the
//       new page to draw.
//  Sections: on phones the button at the bottom goes to the parts of the page, and leaves the history alone.
//  Icons: the glass that pours out of a button prints its icons from the first frame on, turned as they are on
//       the page while the chevron turns.
//  Plates: what marks a row of the sidebar or the chosen tab glides to the next one with the menu's springs,
//       from wherever it is.
//  Slider: the thumb of the frost fallback lands under the finger; the glass one follows it.
//  Switch: five fast taps, five changes.
//
//  Edges (/lab, as wide as a phone): glass at the side of the window doesn't let the page scroll
//       sideways, in either reading direction, and lies exactly on its control.
//
// The menu, slider and switch pages are private: a public checkout runs the tab checks only.
//
// Usage: BASE_URL=http://127.0.0.1:3010 node scripts/verify-motion.mjs [chrome-srgb webkit firefox]

import { sideBySide } from "./lib/bench.mjs";
import { baseUrl, collectErrors, createReport, diffPng, engines, glassReady } from "./lib/browsers.mjs";

const timeout = Number(process.env.VERIFY_TIMEOUT_MS ?? 30_000);
const names = process.argv.slice(2).length ? process.argv.slice(2) : ["chrome-srgb", "webkit", "firefox"];
const { check, finish } = createReport("verify-motion");
const FRAME = ".component-workbench__frame";
/** Lets things settle; longer where VERIFY_TIMEOUT_MS says the machine is slow. */
const settle = (page, ms) => page.waitForTimeout((ms * timeout) / 30_000);
/** Until what has just changed is drawn. A runner without a GPU can leave a page without a frame for over 2 s. */
const drawn = (page) =>
  page.evaluate((most) => new Promise((resolve) => {
    let left = 3;
    const next = () => (left-- > 0 ? requestAnimationFrame(next) : resolve());
    next();
    setTimeout(resolve, most);
  }), timeout / 6);

async function open(browser, route, { before, ...options } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, colorScheme: "light", ...options });
  const page = await context.newPage();
  await page.addInitScript(clock);
  if (before) await page.addInitScript(before);
  page.setDefaultTimeout(timeout);
  const errors = collectErrors(page);
  const response = await page.goto(baseUrl + route, { waitUntil: "load" });
  return { page, errors, found: response?.ok() ?? false, close: () => context.close() };
}

/** Lets the page run frame by frame: `window.hold()` stops its clock, `window.step(frames)` moves it on. */
const clock = () => {
  const real = window.requestAnimationFrame.bind(window);
  const cancel = window.cancelAnimationFrame.bind(window);
  const OURS = 1e6;
  let waiting = new Map();
  let id = OURS;
  let held = false;
  let now = 0;
  window.requestAnimationFrame = (callback) => {
    if (!held) return real(callback);
    waiting.set(++id, callback);
    return id;
  };
  window.cancelAnimationFrame = (which) => (which > OURS ? void waiting.delete(which) : cancel(which));
  window.hold = () =>
    new Promise((resolve) =>
      real((time) => {
        held = true;
        now = time;
        resolve();
      }),
    );
  window.step = async (frames) => {
    for (let i = 0; i < frames; i++) {
      now += 1000 / 60;
      const due = waiting;
      waiting = new Map();
      for (const callback of due.values()) callback(now);
      await new Promise((resolve) => setTimeout(resolve));
    }
  };
};

const middle = (box) => [box.x + box.width / 2, box.y + box.height / 2];
const tap = async (page, [x, y]) => {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.up();
};

/** How long the engine takes to stop asking for frames, or null if it never does. It may read the page first, which takes a busy machine seconds. */
const idles = async (page) => {
  const start = Date.now();
  let read = start;
  while (Date.now() - read < timeout / 6 && Date.now() - start < timeout) {
    const { fps, page: { reading } } = await page.evaluate(() => window.__skloEngine.stats());
    if (fps === 0) return Date.now() - start;
    if (reading) read = Date.now();
    await page.waitForTimeout(100);
  }
  return null;
};
const took = (ms) => (ms === null ? `still drawing after ${timeout / 6000} s` : `${ms} ms`);

async function tabs(engine, browser) {
  const { page, errors, close } = await open(browser, "/lab?paused=1");
  await glassReady(page, timeout);
  const bar = page.locator(".sklo-tabbar").first();
  const tab = (i) => bar.locator("[role=tab]").nth(i);
  const count = await bar.locator("[role=tab]").count();
  const selected = () => bar.locator("[role=tab]").evaluateAll((all) => all.findIndex((t) => t.ariaSelected === "true"));
  const at = async (i) => middle(await tab(i).boundingBox());
  await bar.scrollIntoViewIfNeeded();

  for (const i of [count - 1, 0, 2, 1]) {
    await tap(page, await at(i));
    await page.waitForTimeout(50);
  }
  await settle(page, 900);
  check(engine, "Tabs: four taps in 200 ms end on the last one", (await selected()) === 1, `tab ${await selected()}`);

  // A flick that stays inside its tab. A busy machine would make a slow drag of it, which rightly stays
  // put, so its events come 8 ms after each other whatever the machine takes.
  const wide = (await tab(1).boundingBox()).width;
  const [x, y] = await at(1);
  await tap(page, [x, y]);
  await settle(page, 700);
  await page.evaluate(() => {
    const real = Object.getOwnPropertyDescriptor(Event.prototype, "timeStamp");
    const times = new WeakMap();
    let now = performance.now();
    const get = function () {
      if (!times.has(this)) times.set(this, (now += 8));
      return times.get(this);
    };
    Object.defineProperty(Event.prototype, "timeStamp", { ...real, get });
    window.realTime = () => Object.defineProperty(Event.prototype, "timeStamp", real);
  });
  await page.mouse.down();
  for (const part of [0.15, 0.3, 0.45]) await page.mouse.move(x + wide * part, y);
  await page.mouse.up();
  await page.evaluate(() => window.realTime());
  await settle(page, 500);
  check(engine, "Tabs: a flick goes to the next one", (await selected()) === 2, `tab ${await selected()}`);

  await page.evaluate(() => (document.documentElement.dir = "rtl"));
  await settle(page, 400);
  const wrong = [];
  for (let i = 0; i < count; i++) {
    await tap(page, await at(i));
    await settle(page, 120);
    if ((await selected()) !== i) wrong.push(`${i} -> ${await selected()}`);
  }
  check(engine, "Tabs: on a right-to-left page, the tab you tap is the one you get", wrong.length === 0, wrong.join(", "));

  const away = async () => {
    await page.mouse.move(2, 2);
    await settle(page, 700);
    // On a busy machine the droplet may still be on its way from the last tap.
    await idles(page);
  };
  const clip = await bar.boundingBox();
  const lit = async (i) => {
    await away();
    const dark = await page.screenshot({ clip });
    await page.mouse.move(...(await at(i)));
    await settle(page, 500);
    const { from, to } = await diffPng(page, dark, await page.screenshot({ clip }), { raw: true });
    const { x, width } = await tab(i).boundingBox();
    const inside = to >= from && clip.x + from >= x - 2 && clip.x + to <= x + width + 2;
    return inside ? null : `tab ${i} at ${(x - clip.x).toFixed(0)}, light at ${to < 0 ? "none" : `${from}..${to}`}`;
  };
  const strays = [await lit(0), await lit(1), await lit(1)].filter(Boolean);
  check(engine, "Tabs: on a right-to-left page, the tab under the mouse lights up", strays.length === 0, strays.join("; "));
  await page.evaluate(() => (document.documentElement.dir = "ltr"));
  await settle(page, 400);

  const from = await at(0);
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move((await at(2))[0], from[1], { steps: 6 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(60);
  await page.mouse.up();
  const rest = await idles(page);
  check(engine, "Tabs: Reduce Motion switched on during a drag, then the engine idles", rest !== null, took(rest));
  check(engine, "Tabs: no page errors", errors.length === 0, errors[0]);
  await close();
}

async function tabKey(engine, browser) {
  const { page, errors, close } = await open(browser, "/lab?paused=1");
  await glassReady(page, timeout);
  for (const dir of ["ltr", "rtl"]) {
    await page.evaluate((to) => (document.documentElement.dir = to), dir);
    await settle(page, 400);
    for (const [name, selector] of [["Tabs", ".sklo-tabbar"], ["Segments", ".sklo-segmented"]]) {
      const bar = page.locator(selector).first();
      const items = bar.getByRole(name === "Tabs" ? "tab" : "radio");
      const count = await items.count();
      const focus = () =>
        bar.evaluate((el) => {
          const at = document.activeElement;
          if (el.contains(at)) return `on ${[...el.querySelectorAll("button")].indexOf(at)}`;
          if (at === document.body) return "nowhere";
          return el.compareDocumentPosition(at) & Node.DOCUMENT_POSITION_PRECEDING ? "before" : "after";
        });
      const wrong = [];
      for (let i = 0; i < count; i++) {
        // The second click is on what is selected by then.
        for (const [key, side] of [["Shift+Tab", "before"], ["Shift+Tab", "before"], ["Tab", "after"]]) {
          // In the middle is its icon or its label, and not the button itself.
          await page.mouse.click(...middle(await items.nth(i).boundingBox()));
          await page.keyboard.press(key);
          if ((await focus()) !== side) wrong.push(`${key} from ${i}: ${await focus()}`);
        }
      }
      check(engine, `${name}: after a click, Tab leaves them forwards and Shift+Tab backwards (${dir})`, count > 1 && wrong.length === 0, wrong.join(", "));

      const ahead = dir === "rtl" ? "ArrowLeft" : "ArrowRight";
      const back = dir === "rtl" ? "ArrowRight" : "ArrowLeft";
      await page.mouse.click(...middle(await items.nth(0).boundingBox()));
      const seen = [];
      for (const key of [ahead, back, back, "Home", "Shift+Tab"]) {
        await page.keyboard.press(key);
        seen.push(await focus());
      }
      check(engine, `${name}: after a click, the arrow keys go along them, and Shift+Tab leaves (${dir})`, seen.join() === `on 1,on 0,on ${count - 1},on 0,before`, seen.join(", "));
    }
  }
  check(engine, "Tab key: no page errors", errors.length === 0, errors[0]);
  await close();
}

async function edges(engine, browser) {
  const { page, errors, close } = await open(browser, "/lab?paused=1", { viewport: { width: 390, height: 844 } });
  await glassReady(page, timeout);
  for (const dir of ["ltr", "rtl"]) {
    await page.evaluate((to) => (document.documentElement.dir = to), dir);
    await settle(page, 500);
    await drawn(page);
    const { over, beside, off } = await page.evaluate(() => {
      const { scrollWidth, clientWidth } = document.documentElement;
      const canvases = [...document.querySelectorAll(".sklo-gl-canvas")].filter((c) => c.style.width);
      const rects = canvases.map((c) => [c.getBoundingClientRect(), c.parentElement.getBoundingClientRect(), c]);
      // A control's canvas has the same margin above as below, but for the steps of 16 device px that it grows in.
      const step = 16 / devicePixelRatio;
      const controls = rects.filter(([, , c]) => c.parentElement.matches(".sklo-tabbar, .sklo-segmented, .sklo-slider, .sklo-switch"));
      return {
        over: scrollWidth - clientWidth,
        beside: rects.filter(([r]) => r.left < -0.5 || r.right > clientWidth + 0.5).map(([r, , c]) => `${c.className} ${r.left.toFixed(1)}..${r.right.toFixed(1)}`),
        off: controls.map(([r, p]) => r.bottom - p.bottom - (p.top - r.top)).filter((d) => d < -0.6 || d > step + 0.6),
      };
    });
    check(engine, `Edges (${dir}): the page doesn't scroll sideways`, over <= 0 && beside.length === 0, `${over} px; ${beside.join(", ")}`);
    check(engine, `Edges (${dir}): glass lies on its control`, off.length === 0, off.map((d) => `${d.toFixed(1)} px off`).join(", "));
  }
  check(engine, "Edges: no page errors", errors.length === 0, errors[0]);
  await close();
}

async function menu(engine, browser) {
  const { page, errors, found, close } = await open(browser, "/components/menu");
  if (!found) return close();
  await glassReady(page, timeout);
  const trigger = page.locator(`${FRAME} [aria-haspopup=menu]`);
  const panel = page.locator("[role=menu]");
  const isOpen = () => trigger.getAttribute("aria-expanded").then((v) => v === "true");
  await trigger.scrollIntoViewIfNeeded();
  const button = middle(await trigger.boundingBox());
  /** Whether a click at the middle of row `i` would reach the menu. */
  const reaches = (i) =>
    page.evaluate((n) => {
      const row = document.querySelectorAll("[role=menuitem]")[n];
      if (!row) return false;
      const r = row.getBoundingClientRect();
      return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest("[role=menu]") != null;
    }, i);
  const rest = () => settle(page, 1000);

  await tap(page, button);
  await page.waitForTimeout(90);
  check(engine, "Menu: rows can be clicked while it opens", await reaches(1));
  await rest();
  const row = middle(await page.locator("[role=menuitem]").nth(1).boundingBox());
  await page.keyboard.press("Escape");
  await page.waitForTimeout(60);
  check(engine, "Menu: rows can't be clicked while it closes", !(await reaches(1)));
  await rest();
  check(engine, "Menu: Escape gives focus back to the button", await trigger.evaluate((el) => el === document.activeElement));

  await tap(page, button);
  await rest();
  let clicks = 0;
  await page.exposeFunction("rowClicked", () => clicks++);
  await page.evaluate(() => document.querySelectorAll("[role=menuitem]").forEach((el) => el.addEventListener("click", () => window.rowClicked())));
  await tap(page, row);
  await tap(page, row);
  await rest();
  check(engine, "Menu: a double click chooses once", clicks === 1, `${clicks} times`);

  await page.evaluate(() => {
    const input = document.createElement("input");
    input.id = "outside";
    input.style.cssText = "position:fixed;left:20px;bottom:20px;z-index:99";
    document.body.append(input);
  });
  await tap(page, button);
  await rest();
  await tap(page, middle(await page.locator("#outside").boundingBox()));
  await settle(page, 300);
  const focused = await page.evaluate(() => document.activeElement?.id || document.activeElement?.className);
  check(engine, "Menu: clicking a field outside closes it and keeps the field focused", focused === "outside" && !(await isOpen()), focused);
  await rest();

  for (let i = 0; i < 5; i++) {
    await tap(page, button);
    await page.waitForTimeout(110);
  }
  await rest();
  check(engine, "Menu: five fast toggles end open", (await isOpen()) && (await panel.count()) === 1);
  await page.setViewportSize({ width: 900, height: 860 });
  // Within a second's worth of frames, however long a busy machine takes to draw them.
  const gap = await page.evaluate(async () => {
    const away = () => {
      const t = document.querySelector(".component-workbench__frame [aria-haspopup=menu]").getBoundingClientRect();
      const p = document.querySelector("[role=menu]").getBoundingClientRect();
      return Math.max(p.left - t.right, t.left - p.right, p.top - t.bottom, 0);
    };
    for (let i = 0; i < 60 && (innerWidth !== 900 || i < 3 || away() >= 20); i++) await new Promise(requestAnimationFrame);
    return away();
  });
  check(engine, "Menu: a resized window keeps the panel at its button", gap < 20, `${gap.toFixed(0)} px away`);
  await tap(page, [10, 400]);
  await rest();
  const idle = await idles(page);
  check(engine, "Menu: closed, and the engine idles", idle !== null && (await panel.count()) === 0, took(idle));
  check(engine, "Menu: no page errors", errors.length === 0, errors[0]);
  await close();
}

/** The mark behind the row under the mouse stretches on its way to another and springs back into shape. */
async function menuMark(engine, browser) {
  const { page, found, close } = await open(browser, "/components/menu", { colorScheme: "dark" });
  if (!found) return close();
  await glassReady(page, timeout);
  const trigger = page.locator(`${FRAME} [aria-haspopup=menu]`);
  await trigger.scrollIntoViewIfNeeded();
  await tap(page, middle(await trigger.boundingBox()));
  await settle(page, 1200);
  const rows = page.locator("[role=menuitem]");
  const first = await rows.first().boundingBox();
  const last = await rows.last().boundingBox();
  const all = await page.locator("[role=menu]").boundingBox();
  const shoot = async () => (await page.screenshot({ clip: all })).toString("base64");
  await page.mouse.move(10, 400);
  await settle(page, 600);
  await page.evaluate(() => {
    const pixels = async (png) => {
      const image = new Image();
      image.src = `data:image/png;base64,${png}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = [image.width, image.height];
      const ctx = canvas.getContext("2d");
      ctx.drawImage(image, 0, 0);
      return ctx.getImageData(0, 0, image.width, image.height);
    };
    window.quiet = async (png) => void (window.unmarked = await pixels(png));
    /** Height and width of what is marked, through a column right of the labels. */
    window.mark = async (png, column) => {
      const { data, width, height } = await pixels(png);
      const on = (x, y) => Math.abs(data[(y * width + x) * 4 + 1] - window.unmarked.data[(y * width + x) * 4 + 1]) > 5;
      const x = Math.round(width * column);
      const down = Array.from({ length: height }, (_, y) => y).filter((y) => on(x, y));
      if (!down.length) return null;
      const y = (down[0] + down.at(-1)) >> 1;
      const across = Array.from({ length: width }, (_, i) => i).filter((i) => on(i, y));
      return { top: down[0], height: down.at(-1) - down[0] + 1, width: across.at(-1) - across[0] + 1 };
    };
  });
  await page.evaluate((png) => window.quiet(png), await shoot());
  const look = async () => page.evaluate((png) => window.mark(png, 0.84), await shoot());

  await page.mouse.move(first.x + first.width * 0.75, first.y + first.height / 2);
  await settle(page, 700);
  const rest = await look();
  await page.evaluate(() => window.hold());
  await page.mouse.move(last.x + last.width * 0.75, last.y + last.height / 2);
  const way = [];
  for (let i = 0; i < 40; i++) {
    await page.evaluate(() => window.step(1));
    way.push(await look());
  }
  const [longest, shortest] = [Math.max(...way.map((m) => m.height)), Math.min(...way.map((m) => m.height))];
  const slimmest = Math.min(...way.map((m) => m.width));
  const end = way.at(-1);
  const there = way.findIndex((m) => m.top + m.height >= last.y - all.y + last.height - 2) + 1;
  check(
    engine,
    "Menu: the mark stretches on its way to another row and springs back into shape",
    longest >= rest.height + 10 && longest <= rest.height * 2 && shortest >= rest.height * 0.75 && slimmest <= rest.width - 4 &&
      Math.abs(end.height - rest.height) <= 1 && Math.abs(end.width - rest.width) <= 1,
    `${rest.width}x${rest.height} at rest, ${shortest} to ${longest} high and ${slimmest} wide on the way, ${end.width}x${end.height} at the end`,
  );
  check(engine, "Menu: the mark's front is at the new row within 0.12 s", there > 0 && there <= 8, `${there} frames`);
  await close();
}

/** A mouse that passes over an open menu marks the row it is on; only a finger lights glass up. */
async function menuUnderMouse(engine, browser) {
  // On dark glass, where white light shows best.
  const { page, found, close } = await open(browser, "/components/menu", { colorScheme: "dark" });
  if (!found) return close();
  await glassReady(page, timeout);
  const trigger = page.locator(`${FRAME} [aria-haspopup=menu]`);
  await trigger.scrollIntoViewIfNeeded();
  await tap(page, middle(await trigger.boundingBox()));
  await settle(page, 1200);
  const away = [10, 400];
  const all = await page.locator("[role=menu]").boundingBox();
  const row = await page.locator("[role=menuitem]").nth(1).boundingBox();
  const end = row.y + row.height;
  const above = { x: all.x, y: all.y, width: all.width, height: row.y - 2 - all.y };
  const below = { x: all.x, y: end + 2, width: all.width, height: all.y + all.height - end - 2 };
  const shoot = async (...clips) => {
    const shots = [];
    for (const clip of clips) shots.push(await page.screenshot({ clip }));
    return shots;
  };
  const most = async (before, after) => {
    let max = 0;
    for (const [i, shot] of before.entries()) max = Math.max(max, (await diffPng(page, shot, after[i], { raw: true })).maxDelta);
    return max;
  };

  await page.mouse.move(...away);
  await settle(page, 800);
  const quiet = await shoot(above, below, row);
  await page.mouse.move(row.x + row.width * 0.3, row.y + row.height / 2, { steps: 4 });
  await settle(page, 800);
  const pointed = await shoot(above, below, row);
  const [rest, marked] = [await most(quiet.slice(0, 2), pointed.slice(0, 2)), await most(quiet.slice(2), pointed.slice(2))];
  check(engine, "Menu: a mouse that only passes marks its row and lights up nothing else", rest <= 2 && marked >= 6, `row Δ ${marked}, the rest Δ ${rest}`);
  await page.mouse.move(row.x + row.width * 0.8, row.y + row.height / 2, { steps: 4 });
  await settle(page, 800);
  const along = await most(pointed.slice(2), await shoot(row));
  check(engine, "Menu: the mark stays the same as the mouse moves along its row", along <= 2, `Δ ${along}`);

  await page.mouse.down();
  await settle(page, 400);
  const pressed = await most(pointed, await shoot(above, below, row));
  check(engine, "Menu: a mouse that presses it doesn't light it up", pressed <= 2, `Δ ${pressed}`);
  await page.mouse.move(all.x + all.width + 60, all.y + all.height + 60, { steps: 6 });
  await settle(page, 300);
  const pulled = await most(quiet, await shoot(above, below, row));
  await page.mouse.up();
  await page.mouse.move(...away);
  await settle(page, 1500);
  const back = await most(quiet, await shoot(above, below, row));
  check(engine, "Menu: pulled by a mouse it gives, and let go outside it is as it was", pulled >= 10 && back <= 2, `pulled Δ ${pulled}, after Δ ${back}`);

  const finger = (type) =>
    page.locator("[role=menuitem]").nth(1).evaluate((el, name) => {
      const r = el.getBoundingClientRect();
      const [clientX, clientY] = [r.left + r.width / 2, r.top + r.height / 2];
      el.dispatchEvent(new PointerEvent(name, { bubbles: true, pointerId: 7, pointerType: "touch", button: 0, buttons: 1, clientX, clientY }));
    }, type);
  await finger("pointerdown");
  await settle(page, 400);
  const lit = await most(quiet.slice(0, 2), await shoot(above, below));
  await finger("pointerup");
  await settle(page, 1500);
  const dark = await most(quiet.slice(0, 2), await shoot(above, below));
  check(engine, "Menu: a finger lights it up until it lets go", lit >= 10 && dark <= 2, `pressed Δ ${lit}, after Δ ${dark}`);
  await close();
}

/** The button's label stays in its place while the glass pours out of the button and back. */
async function menuLabel(engine, browser) {
  const { page, found, close } = await open(browser, "/components/menu", { deviceScaleFactor: 2 });
  if (!found) return close();
  await glassReady(page, timeout);
  // Without its rows, all that is dark near the button is the label.
  await page.addStyleTag({ content: "[role=menu] * { color: transparent !important; background: none !important }" });
  const trigger = page.locator(`${FRAME} [aria-haspopup=menu]`);
  await trigger.scrollIntoViewIfNeeded();
  await settle(page, 600);
  const box = await trigger.boundingBox();
  const clip = { x: box.x - 12, y: box.y - 6, width: box.width + 24, height: box.height + 36 };
  const shoot = async () => (await page.screenshot({ clip })).toString("base64");
  /** The part of `png` that is as dark as text: its bounds in CSS px, or null. */
  const ink = (png) =>
    page.evaluate(async (base64) => {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = [image.width, image.height];
      const ctx = canvas.getContext("2d");
      ctx.drawImage(image, 0, 0);
      const { data } = ctx.getImageData(0, 0, image.width, image.height);
      const rows = [];
      for (let y = 0; y < image.height; y++) {
        let dark = 0;
        for (let x = 0; x < image.width; x++) dark += data[4 * (y * image.width + x) + 1] < 120 ? 1 : 0;
        if (dark > 3) rows.push(y / 2);
      }
      return rows.length ? [rows[0], rows.at(-1)] : null;
    }, png);
  const [top, bottom] = await ink(await shoot());
  const strays = [];
  // Under the menu's glass the label is a copy, which has to be as large as the button's own, swollen as that is.
  // Its right half: that's where one of another size is off. Browsers put scaled text up to a px beside its place.
  const label = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + top - 8), width: Math.round(box.width / 4), height: Math.ceil(bottom - top) + 4 };
  let worst = [0, "none"];
  const compare = async (when) => {
    const under = await page.screenshot({ clip: label });
    await page.evaluate(() => (document.querySelector(".sklo-menu__canvas").style.visibility = "hidden"));
    const alone = await page.screenshot({ clip: label });
    await page.evaluate(() => (document.querySelector(".sklo-menu__canvas").style.visibility = ""));
    const off = await page.evaluate(async (shots) => {
      const [one, other] = await Promise.all(
        shots.map(async (png) => {
          const image = new Image();
          image.src = `data:image/png;base64,${png}`;
          await image.decode();
          const { width, height } = image;
          const ctx = Object.assign(document.createElement("canvas"), { width, height }).getContext("2d");
          ctx.drawImage(image, 0, 0);
          return ctx.getImageData(0, 0, width, height);
        }),
      );
      const { width, height } = one;
      const at = ({ data }, x, y) => data[4 * (Math.round(y) * width + Math.round(x)) + 1];
      let least = 255;
      for (let right = -1; right <= 1; right++) {
        for (let down = -1; down <= 1; down++) {
          let sum = 0;
          for (let y = 2; y < height - 2; y++) for (let x = 2; x < width - 2; x++) sum += Math.abs(at(one, x, y) - at(other, x - right, y - down));
          least = Math.min(least, sum / ((width - 4) * (height - 4)));
        }
      }
      return least;
    }, [under, alone].map((png) => png.toString("base64")));
    if (off > worst[0]) worst = [off, when];
  };
  await page.evaluate(() => window.hold());
  for (const phase of ["open", "close"]) {
    if (phase === "open") await tap(page, middle(box));
    else await tap(page, [10, 400]);
    await page.mouse.move(2, 2);
    for (let frame = 2; frame <= 24; frame += 2) {
      await page.evaluate(() => window.step(2));
      const seen = await ink(await shoot());
      if (seen && (seen[0] < top - 3 || seen[1] > bottom + 3)) strays.push(`${phase} ${frame}: ${seen.join("..")}`);
    }
    await page.evaluate(() => window.step(60));
  }
  for (const phase of ["open", "close"]) {
    // Pressed for a few frames, the button swells.
    await page.mouse.move(...middle(box));
    await page.mouse.down();
    await page.evaluate(() => window.step(4));
    await page.mouse.up();
    await page.mouse.move(2, 2);
    for (let frame = 2; frame <= 14; frame += 2) {
      await page.evaluate(() => window.step(2));
      await compare(`${phase} ${frame}`);
    }
    await page.evaluate(() => window.step(60));
  }
  check(engine, "Menu: its button's label shows once, in its place", strays.length === 0, `${strays.join(", ")} (label ${top}..${bottom})`);
  check(engine, "Menu: its button's label is the same under the menu's glass as on the button", worst[0] < 30, `Δ ${worst[0].toFixed(1)} on average, ${worst[1]}`);
  await close();
}

/** Leaves nothing on the page but the glass of a panel and its button, without what is written on them. */
const onlyGlass = (glass) => `
  body *, body *::before, body *::after { visibility: hidden !important; transition: none !important; }
  ${glass}, ${glass} *, :is(.sklo-menu__canvas, .sklo-popover__canvas, .sklo-sidebar__canvas, .sklo-sheet > .sklo-gl-canvas, .sklo-sheet__solid) { visibility: visible !important; }
  ${glass}, ${glass} * { outline: none !important; color: transparent !important; text-shadow: none !important; }
  ${glass} * { background: none !important; }`;

/**
 * What a shot of the button and `room` CSS px around it shows: the strongest line inside the button, where its own rim
 * has ended, how far its tones are apart there, and how much the strip on either side of it differs from `rest`. At the
 * window's edge there is less room.
 */
const readButton = (page, png, rest, { box, room, scale }) =>
  page.evaluate(
    async ({ pngs, box, room, scale }) => {
      const [now, before] = await Promise.all(
        pngs.map(async (png) => {
          const image = new Image();
          image.src = `data:image/png;base64,${png}`;
          await image.decode();
          const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height });
          const ctx = canvas.getContext("2d");
          ctx.drawImage(image, 0, 0);
          const { data, width, height } = ctx.getImageData(0, 0, image.width, image.height);
          const at = (x, y) => (data[4 * (y * width + x)] + data[4 * (y * width + x) + 1] + data[4 * (y * width + x) + 2]) / 3;
          return { at, width, height };
        }),
      );
      const { width, height, at } = now;
      const [w, h] = [box.width * scale, box.height * scale];
      const [cx, cy] = [box.x * scale + w / 2, box.y * scale + h / 2];
      const RIM = 5 * scale;
      const D = scale + 1;
      let line = 0;
      let where = "";
      const tones = [];
      for (let y = Math.ceil(cy - h / 2 + RIM); y < cy + h / 2 - RIM; y++) {
        for (let x = Math.ceil(cx - w / 2 + RIM); x < cx + w / 2 - RIM; x++) {
          const dx = Math.max(Math.abs(x + 0.5 - cx) - (w - h) / 2, 0);
          if (Math.hypot(dx, y + 0.5 - cy) > h / 2 - RIM) continue;
          tones.push(at(x, y));
          const bend = Math.max(
            Math.abs(at(x - D, y) + at(x + D, y) - 2 * at(x, y)),
            Math.abs(at(x, y - D) + at(x, y + D) - 2 * at(x, y)),
          );
          if (bend > line) [line, where] = [bend, `${Math.round((x - cx) / scale)},${Math.round((y - cy) / scale)}`];
        }
      }
      const strip = (from, to) => {
        let most = 0;
        for (let y = Math.round(from * scale); y < Math.round(to * scale); y++) {
          for (let x = 0; x < width; x++) most = Math.max(most, Math.abs(at(x, y) - before.at(x, y)));
        }
        return most;
      };
      const end = box.y + box.height;
      tones.sort((a, b) => a - b);
      const tone = (share) => tones[Math.floor(share * (tones.length - 1))];
      return { line, where, tones: tone(0.95) - tone(0.05), above: strip(1, box.y - 1.5), below: strip(end + 1.5, end + room - 1), all: strip(0, height / scale) };
    },
    { pngs: [png, rest], box, room, scale },
  );

/** Where each panel is, and its button. `glass` is what that lies on if it has none, `on` opens the panel that it is on. */
const PANELS = [
  { name: "the page menu", route: "/", button: ".docs-page-menu .sklo-menu__trigger", viewport: { width: 645, height: 784 } },
  { name: "a menu", route: "/lab?paused=1", button: ".sklo-menu__trigger" },
  { name: "a menu on a toolbar", route: "/lab/components", button: "#more", glass: "#group" },
  { name: "a menu on a popover", route: "/lab/components", button: "#nested", on: "#popover" },
  { name: "a menu on a sheet", route: "/lab/panels", button: "#font", on: "#sheet" },
  { name: "a popover", route: "/lab/components", button: "#popover" },
  { name: "a select", route: "/lab/choices", button: "#city" },
  { name: "an action sheet", route: "/lab/panels", button: "#ask" },
  { name: "the sidebar", route: "/lab/panels", button: "#nav", viewport: { width: 645, height: 784 } },
];

/** Every panel there is, as one piece of glass with its button on every frame. */
async function oneOutline(engine, browser) {
  for (const { name, route, button: selector, viewport, glass: under = selector, on } of PANELS) {
    const scale = 2;
    const { page, errors, found, close } = await open(browser, route, { deviceScaleFactor: scale, colorScheme: "dark", ...(viewport && { viewport }) });
    if (!found || !(await page.locator(on ?? selector).count())) {
      await close();
      continue;
    }
    await page.waitForFunction((q) => document.querySelector(q).dataset.glassMode === "gl" && !window.__skloEngine.stats().compiling, on ?? under);
    if (on) {
      await page.locator(on).click();
      await settle(page, 1000);
    }
    const trigger = page.locator(selector).first();
    const glass = page.locator(under).first();
    await trigger.scrollIntoViewIfNeeded();
    await page.addStyleTag({ content: onlyGlass(under) });
    await settle(page, 700);
    const at = await trigger.boundingBox();
    const button = middle(at);
    const panels = page.locator(":is(.sklo-menu__content, .sklo-popover__content, .sklo-sidebar__content)");
    const others = await panels.count();
    const panel = panels.nth(others);
    // Beside the window's edge there is nothing to press, and far from any panel. That would close what it is on too.
    const outside = () => (on ? page.keyboard.press("Escape") : tap(page, [page.viewportSize().width - 4, 420]));
    const press = async () => {
      await page.mouse.move(...button);
      await page.mouse.down();
      await page.evaluate(() => window.step(4));
      await page.mouse.up();
    };
    // Once with the clock running, so that nothing is left to compile.
    await tap(page, button);
    await settle(page, 1000);
    const isAbove = (await panel.boundingBox()).y < at.y;
    await outside();
    await settle(page, 1000);
    const room = 12;
    const shoot = async () => {
      const { x, y, width, height } = await glass.boundingBox();
      const [left, top] = [x - room, y - room].map((v) => Math.max(Math.round(v * scale) / scale, 0));
      const clip = { x: left, y: top, width: Math.round((width + 2 * room) * scale) / scale, height: Math.round((height + 2 * room) * scale) / scale };
      return { png: (await page.screenshot({ clip })).toString("base64"), box: { x: x - left, y: y - top, width, height } };
    };
    await page.waitForFunction((q) => !document.querySelector(q).style.scale, under);
    const rest = await shoot();
    const lines = [];
    const bumps = [];
    const tones = [];
    let last = null;
    let leap = 0;
    const film = async (what, frames) => {
      for (let frame = 1; frame <= frames; frame++) {
        await page.evaluate(() => window.step(1));
        const shot = await shoot();
        const same = Math.abs(shot.box.width - rest.box.width) < 0.02;
        const seen = await readButton(page, shot.png, same ? rest.png : shot.png, { box: shot.box, room, scale });
        lines.push([seen.line, `${what} ${frame} at ${seen.where}`]);
        tones.push([seen.tones, `${what} ${frame}`]);
        if (same) bumps.push([isAbove ? seen.below : seen.above, `${what} ${frame}`]);
        const there = (await panel.count()) > 0;
        if (same && last && last.there && !there) leap = Math.max(leap, (await readButton(page, shot.png, last.png, { box: shot.box, room, scale })).all);
        last = { there, png: shot.png };
      }
    };
    await page.evaluate(() => window.hold());
    await press();
    await film("opening", 12);
    await page.evaluate(() => window.step(70));
    await outside();
    await film("closing", 27);
    const gone = (await panel.count()) === 0;
    if (name === "the page menu") {
      // Turned around again and again, and held down in the end.
      for (const [what, frames] of [["reopened", 5], ["closed at 30 %", 4], ["reopened at 30 %", 9], ["closed at 70 %", 7], ["reopened late", 3]]) {
        await press();
        await film(what, frames);
      }
      await page.keyboard.press("Escape");
      await film("Escape", 5);
      await page.mouse.down();
      await film("held down as it closes", 14);
      await page.mouse.up();
      await film("let go", 6);
    }
    const worst = (all) => all.reduce((a, b) => (b[0] > a[0] ? b : a), [0, "none"]);
    const [line, whereLine] = worst(lines);
    const [bump, whenBump] = worst(bumps);
    // Two outlines were 60 or more. Where glass over a dimmed page goes on as the button's there is a soft change of tone.
    check(engine, `One outline: no line inside the button of ${name} on any frame`, line <= 8, `Δ ${line.toFixed(1)}, ${whereLine}, ${lines.length} frames`);
    if (on) {
      // It has no glass of its own, so that of the menu has to come under all of it at once, and not from one side.
      const [tone, whenTone] = worst(tones);
      check(engine, `One outline: the button of ${name} has the same tone all over on every frame`, tone <= 6, `Δ ${tone.toFixed(1)}, ${whenTone}`);
    }
    check(engine, `One outline: ${name} never comes out on the far side of its button`, bumps.length > 9 && bump <= 5, `Δ ${bump.toFixed(1)}, ${whenBump}`);
    check(engine, `One outline: ${name} is gone without a jump`, gone && leap <= 5, gone ? `Δ ${leap.toFixed(1)}` : "still there");
    check(engine, `One outline: no page errors (${name})`, errors.length === 0, errors[0]);
    await close();
  }
}

/** The tones in a part of the page, from the darkest to the brightest. */
const tonesIn = async (page, clip) =>
  page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height });
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0);
    const px = ctx.getImageData(0, 0, image.width, image.height).data;
    return Array.from({ length: px.length / 4 }, (_, i) => (px[4 * i] + px[4 * i + 1] + px[4 * i + 2]) / 3).sort((a, b) => a - b);
  }, (await page.screenshot({ clip })).toString("base64"));

/** What else is on a toolbar can be seen on every frame of a menu that comes out of it. */
async function neighbours(engine, browser) {
  const { page, found, close } = await open(browser, "/lab/components", { deviceScaleFactor: 2, colorScheme: "dark" });
  if (!found) return close();
  await page.waitForFunction(() => document.querySelector("#group")?.dataset.glassMode === "gl" && !window.__skloEngine.stats().compiling);
  // The menu passes over the icon beside its button when it lies to the left of that.
  await page.addStyleTag({ content: "#toolbar { justify-content: flex-end; } #toolbar .sklo-toolbar__spacer { flex: 0; }" });
  await settle(page, 700);
  const button = middle(await page.locator("#more").boundingBox());
  const icon = page.locator("#group [aria-label=Copy]");
  /** How many px of the icon are as bright as it is. */
  const lit = async () => {
    const { x, y, width, height } = await icon.boundingBox();
    const tones = await tonesIn(page, { x: x + width / 2 - 11, y: y + height / 2 - 11, width: 22, height: 22 });
    return tones.filter((tone) => tone > 190).length;
  };
  await tap(page, button);
  await settle(page, 1000);
  await page.keyboard.press("Escape");
  await settle(page, 1000);
  const rest = await lit();
  let least = [Infinity, ""];
  await page.evaluate(() => window.hold());
  for (const what of ["opening", "closing"]) {
    await tap(page, button);
    for (let frame = 1; frame <= 16; frame++) {
      await page.evaluate(() => window.step(1));
      const now = await lit();
      if (now < least[0]) least = [now, `${what} ${frame}`];
    }
    await page.evaluate(() => window.step(60));
  }
  check(engine, "One outline: the other icons on a toolbar show on every frame of its menu", rest > 60 && least[0] > 0.6 * rest, `${least[0]} px of ${rest}, ${least[1]}`);
  await close();
}

/** The label of a button on a sheet is as bright on every frame of its menu, which comes out from under it. */
async function flatLabel(engine, browser) {
  const { page, found, close } = await open(browser, "/lab/panels", { deviceScaleFactor: 2, colorScheme: "dark" });
  if (!found) return close();
  await page.waitForFunction(() => document.querySelector("#sheet")?.dataset.glassMode === "gl" && !window.__skloEngine.stats().compiling);
  await page.locator("#sheet").click();
  await settle(page, 1000);
  const { x, y, width, height } = await page.locator("#font").boundingBox();
  const button = [x + width / 2, y + height / 2];
  /** The middle of the strokes. */
  const bright = async () => (await tonesIn(page, { x: Math.round(button[0] - 16), y: Math.round(button[1] - 8), width: 32, height: 16 })).at(-60);
  await tap(page, button);
  await settle(page, 1000);
  await page.keyboard.press("Escape");
  await settle(page, 1000);
  const rest = await bright();
  let least = [Infinity, ""];
  await page.evaluate(() => window.hold());
  for (const what of ["opening", "closing"]) {
    if (what === "opening") await tap(page, button);
    else await page.keyboard.press("Escape");
    for (let frame = 1; frame <= 16; frame++) {
      await page.evaluate(() => window.step(1));
      const now = await bright();
      if (now < least[0]) least = [now, `${what} ${frame}`];
    }
    await page.evaluate(() => window.step(60));
  }
  check(engine, "One outline: the label of a button on a sheet is as bright on every frame of its menu", rest > 190 && rest - least[0] < 12, `${least[0].toFixed(0)} of ${rest.toFixed(0)}, ${least[1]}`);
  await close();
}

/** Reduce Motion: the panel fades where it is, and its button stays as it is all the time. */
async function calmMenu(engine, browser) {
  const { page, found, close } = await open(browser, "/components/menu", { deviceScaleFactor: 2, colorScheme: "dark", reducedMotion: "reduce" });
  if (!found) return close();
  await glassReady(page, timeout);
  const trigger = page.locator(`${FRAME} [aria-haspopup=menu]`);
  await trigger.scrollIntoViewIfNeeded();
  await settle(page, 700);
  const box = await trigger.boundingBox();
  const inside = { x: box.x + 4, y: box.y + 4, width: box.width - 8, height: box.height - 8 };
  const rest = await page.screenshot({ clip: inside });
  const seen = [];
  const film = async (what, frames) => {
    for (let frame = 1; frame <= frames; frame++) {
      await page.evaluate(() => window.step(1));
      const { meanDelta } = await diffPng(page, rest, await page.screenshot({ clip: inside }), { raw: true });
      seen.push([meanDelta, `${what} ${frame}`]);
    }
  };
  await tap(page, middle(box));
  await settle(page, 700);
  await tap(page, [10, 400]);
  await settle(page, 700);
  await page.evaluate(() => window.hold());
  await tap(page, middle(box));
  await film("opening", 8);
  await page.evaluate(() => window.step(60));
  await film("open", 1);
  await tap(page, [10, 400]);
  await film("closing", 12);
  const [most, when] = seen.reduce((a, b) => (b[0] > a[0] ? b : a));
  check(engine, "One outline: with Reduce Motion the button stays as it is while its menu comes and goes", most < 2.5, `Δ ${most.toFixed(1)} on average, ${when}`);
  await close();
}

/** Notes for every frame what it paints of the menu's own panel, whose glass and rows are on the canvas while it closes. */
const watchPanel = () => {
  window.painted = [];
  // Its observer runs after everything else in a frame, right before that is painted. The engine reads no shadow roots.
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;width:0;height:0";
  const box = document.createElement("div");
  host.attachShadow({ mode: "open" }).append(box);
  document.body.append(host);
  new ResizeObserver(() => {
    const panel = document.querySelector("[role=menu]");
    if (panel?.inert) window.painted.push([panel.dataset.glassMode ?? "no mode", Number(getComputedStyle(panel).opacity)]);
  }).observe(box);
  let frames = 0;
  const next = () => {
    box.style.width = `${1 + (++frames % 2)}px`;
    requestAnimationFrame(next);
  };
  next();
};

/** The button lies on the pixels it lay on, however briefly it was pressed. */
async function atRest(engine, browser) {
  for (const { name, route, button: selector, viewport, glass: under = selector } of PANELS.filter(({ on }) => !on)) {
    const { page, found, close } = await open(browser, route, { colorScheme: "dark", ...(viewport && { viewport }) });
    const button = page.locator(selector).first();
    if (!found || !(await button.count())) {
      await close();
      continue;
    }
    await button.scrollIntoViewIfNeeded();
    await page.waitForFunction((q) => document.querySelector(q).dataset.glassMode === "gl" && !window.__skloEngine.stats().compiling, under);
    await settle(page, 700);
    const at = middle(await button.boundingBox());
    const lies = () => page.locator(under).first().evaluate((element) => element.querySelector("canvas").getAttribute("style"));
    const before = await lies();
    await page.evaluate(() => window.hold());
    const off = [];
    const holds = [1, 2, 3, 5, 8, 12];
    for (const frames of holds) {
      await page.mouse.move(...at);
      await page.mouse.down();
      await page.evaluate((count) => window.step(count), frames);
      // Let go beside it, so that nothing opens, and in the window, or Firefox doesn't hear of it.
      await page.mouse.move(at[0], at[1] + (at[1] > page.viewportSize().height / 2 ? -120 : 120));
      await page.mouse.up();
      await page.evaluate(() => window.step(110));
      const now = await lies();
      if (now !== before) off.push(`${frames} frames: ${now}`);
    }
    // A tenth of a px is enough to smear the rim of glass that is still.
    check(engine, `Rest: however briefly it was pressed, the button of ${name} lies on the pixels it lay on`, off.length === 0, off.length ? `${off.length} of ${holds.length}, ${off[0]}, was ${before}` : "");
    await close();
  }
}

/** Closes a menu in every way there is. React takes the panel away a moment after the glass is back in its button. */
async function closing(engine, browser) {
  const { page, errors, found, close } = await open(browser, "/components/menu");
  if (!found) return close();
  await glassReady(page, timeout);
  const trigger = page.locator(`${FRAME} [aria-haspopup=menu]`);
  await trigger.scrollIntoViewIfNeeded();
  await settle(page, 600);
  const button = middle(await trigger.boundingBox());
  await page.evaluate(watchPanel);
  const ways = {
    "its button": () => tap(page, button),
    "a click outside": () => tap(page, [10, 400]),
    Escape: () => page.keyboard.press("Escape"),
    "a row": async () => tap(page, middle(await page.locator("[role=menuitem]").nth(1).boundingBox())),
    "its button, halfway open": () => tap(page, button),
  };
  const seen = [];
  for (const [way, act] of Object.entries(ways)) {
    await tap(page, button);
    await settle(page, way.includes("halfway") ? 130 : 900);
    await page.evaluate(() => (window.painted = []));
    await act();
    // For as long as that takes, and then it must not come back.
    await page.waitForFunction(() => !document.querySelector("[role=menu]"), null, { timeout: timeout / 2 }).catch(() => {});
    await settle(page, 300);
    const frames = await page.evaluate(() => window.painted);
    const shown = frames.filter(([, opacity]) => opacity > 0);
    const gone = (await page.locator("[role=menu]").count()) === 0;
    if (shown.length || !gone || frames.length < 3) {
      seen.push(`${way}: ${shown.length} of ${frames.length} frames (${shown[0]?.[0] ?? "hidden"})${gone ? "" : ", still there"}`);
    }
  }
  check(engine, "Closing: the panel never shows again once it has folded away", seen.length === 0, seen.join("; "));
  check(engine, "Closing: no page errors", errors.length === 0, errors[0]);
  await close();
}

/** Counts what makes a frame wait for the GPU, the most answers a frame picks up, and shaders that are compiled again. */
const gpuWaits = () => {
  window.waits = window.trips = window.again = 0;
  let frame = null;
  let picked = 0;
  const { readPixels, getBufferSubData, shaderSource } = WebGL2RenderingContext.prototype;
  const { getImageData } = CanvasRenderingContext2D.prototype;
  CanvasRenderingContext2D.prototype.getImageData = function (...args) {
    window.waits += 1;
    return getImageData.apply(this, args);
  };
  const compiled = new Set();
  Object.assign(WebGL2RenderingContext.prototype, {
    readPixels(...args) {
      if (typeof args[6] !== "number") window.waits += 1;
      return readPixels.apply(this, args);
    },
    getBufferSubData(...args) {
      picked = document.timeline.currentTime === frame ? picked + 1 : 1;
      frame = document.timeline.currentTime;
      window.trips = Math.max(window.trips, picked);
      return getBufferSubData.apply(this, args);
    },
    shaderSource(shader, source) {
      if (compiled.has(source)) window.again += 1;
      compiled.add(source);
      return shaderSource.call(this, shader, source);
    },
  });
};

/** When a row was last chosen, when the page changed after that, and the longest frame in between. */
const watchLeaving = () => {
  for (const name of ["pushState", "replaceState"]) {
    const change = history[name];
    history[name] = function (...args) {
      const from = location.pathname;
      change.apply(this, args);
      if (location.pathname !== from) window.left = performance.now();
    };
  }
  let last = 0;
  addEventListener("click", ({ target }) => {
    if (!target.closest(".sklo-sidebar__item")) return;
    window.chosen = performance.now();
    window.left = NaN;
    window.gap = 0;
  }, true);
  const next = (now) => {
    if (Number.isNaN(window.left)) window.gap = Math.max(window.gap, now - last);
    last = now;
    requestAnimationFrame(next);
  };
  requestAnimationFrame(next);
};

/** Notes when the page fetches pixels from the GPU, and when it draws a menu that is opening or closing. */
const watchFetches = () => {
  window.fetches = [];
  window.drawn = [];
  const { drawImage } = CanvasRenderingContext2D.prototype;
  CanvasRenderingContext2D.prototype.drawImage = function (...args) {
    if (this.canvas.classList.contains("sklo-menu__canvas")) {
      // One that stands still is drawn as well, when what is behind it moves.
      const { glassMode } = document.querySelector(".sklo-menu__content")?.dataset ?? {};
      if (glassMode === "gl-morph") window.drawn.push(performance.now());
    }
    return drawImage.apply(this, args);
  };
  const { prototype } = WebGL2RenderingContext;
  const { getBufferSubData, readPixels } = prototype;
  prototype.getBufferSubData = function (...args) {
    window.fetches.push(performance.now());
    return getBufferSubData.apply(this, args);
  };
  prototype.readPixels = function (...args) {
    if (ArrayBuffer.isView(args[6])) window.fetches.push(performance.now());
    return readPixels.apply(this, args);
  };
};

async function closingOverCanvas(engine, browser) {
  const { page, errors, close } = await open(browser, "/lab", { before: watchFetches });
  await glassReady(page, timeout);
  const trigger = page.locator(".sklo-menu__trigger").first();
  await trigger.scrollIntoViewIfNeeded();
  await settle(page, 600);
  const button = middle(await trigger.boundingBox());
  const during = [];
  for (let i = 0; i < 4; i++) {
    await tap(page, button);
    await page.locator(".sklo-menu__content").waitFor();
    // Every other one is closed while the glass is still coming to rest from opening.
    await settle(page, i % 2 ? 900 : 600);
    await page.evaluate(() => {
      window.fold = new Promise((resolve) => {
        const pressed = () => {
          const from = performance.now();
          new MutationObserver((_, observer) => {
            if (document.querySelector(".sklo-menu__content")) return;
            observer.disconnect();
            // The first frame starts the fold, and may still fetch what was asked before. React removes the
            // panel some time after the last.
            const frames = window.drawn.filter((at) => at > from);
            const [first, last] = [frames[0], frames.at(-1)];
            resolve([frames.length, window.fetches.filter((at) => at > first && at < last).length]);
          }).observe(document.body, { childList: true, subtree: true });
        };
        addEventListener("keydown", pressed, { capture: true, once: true });
      });
    });
    await page.keyboard.press("Escape");
    during.push(await page.evaluate(() => window.fold));
    await settle(page, 300);
  }
  const none = during.every(([frames, fetches]) => frames > 1 && fetches === 0);
  const told = during.map(([frames, fetches]) => `${fetches} in ${frames} frames`).join(", ");
  check(engine, "Closing over a moving canvas: the frames that fold the menu fetch no pixels", none, told);
  // Held for the fold, not for good: the canvas still moves, and text on glass has to keep up with it.
  const later = await page.evaluate(async () => {
    const from = performance.now();
    await new Promise((resolve) => setTimeout(resolve, 1500));
    return window.fetches.filter((at) => at > from).length;
  });
  check(engine, "Closing over a moving canvas: the glass goes on reading the page afterwards", later > 1, `${later} in 1.5 s`);
  // A slow machine, where opening and closing the menu takes several seconds.
  const slowly = (frames) =>
    page.evaluate(async (most) => {
      for (let i = 0; i < most; i++) {
        await window.step(1);
        await new Promise((resolve) => setTimeout(resolve, 60));
      }
    }, frames);
  await page.evaluate(() => window.hold());
  await tap(page, button);
  await slowly(35);
  await page.evaluate(() => (window.drawn = []));
  await page.keyboard.press("Escape");
  await slowly(30);
  const [frames, fetches] = await page.evaluate(() => {
    const [first, last] = [window.drawn[0], window.drawn.at(-1)];
    return [window.drawn.length, window.fetches.filter((at) => at > first && at < last).length];
  });
  check(engine, "Closing over a moving canvas: nor do they at 15 frames a second", frames > 9 && fetches === 0, `${fetches} in ${frames} frames`);
  check(engine, "Closing over a moving canvas: no page errors", errors.length === 0, errors[0]);
  await close();
}

/** Picks pages in the glass sidebar on phones. The lab is laid out apart from the rest, so all glass goes and comes back. */
async function leaving(engine, browser) {
  const { page, errors, found, close } = await open(browser, "/components/menu", {
    viewport: { width: 645, height: 784 },
    before: gpuWaits,
  });
  if (!found) return close();
  await glassReady(page, timeout);
  await settle(page, 1500);
  const button = async () => middle(await page.locator(".docs-glass-nav__toggle").boundingBox());
  const row = (name) => page.locator(".sklo-sidebar__item", { hasText: new RegExp(`^${name}$`) });
  await page.evaluate(watchLeaving);
  const waits = [];
  const moves = [];
  for (const name of ["Slider", "Button", "Overview", "Material Lab"]) {
    await tap(page, await button());
    await settle(page, 700);
    await page.evaluate(() => (window.waits = window.trips = 0));
    await row(name).click();
    await page.waitForFunction(() => !Number.isNaN(window.left), null, { timeout: 5000 }).catch(() => {});
    await settle(page, 1200);
    waits.push([name, ...(await page.evaluate(() => [window.waits, window.trips]))]);
    moves.push([name, ...(await page.evaluate(() => [window.left - window.chosen, window.gap]))]);
    if (name !== "Overview") continue;
    // Changing your mind about the menu doesn't change the page you asked for.
    await tap(page, await button());
    await settle(page, 700);
    await row("Switch").click();
    await settle(page, 60);
    await tap(page, await button());
    await settle(page, 900);
    const { pathname } = new URL(page.url());
    check(engine, "Leaving: the page chosen still comes when the menu is opened again at once", pathname === "/components/switch", pathname);
    await page.keyboard.press("Escape");
    await settle(page, 600);
  }
  // Until then the panel is on its way, and a new page takes several frames.
  check(
    engine,
    "Leaving: the page changes once the menu is back in its button, and soon after",
    moves.every(([, ms]) => ms > 200 && ms < 2000),
    moves.map(([to, ms, gap]) => `${to}: after ${Math.round(ms)} ms, longest frame before that ${Math.round(gap)} ms`).join("; "),
  );
  check(
    engine,
    "Leaving: no frame waits for the GPU",
    waits.every(([, n, trips]) => n === 0 && trips <= 2),
    waits.map(([to, n, trips]) => `${to}: ${n} waits, ${trips} answers on a frame`).join("; "),
  );
  const again = await page.evaluate(() => window.again);
  check(engine, "Leaving: no shader is compiled twice", again === 0, `${again} again`);
  const frost = await page.locator('.sklo-button:visible:not([data-glass-mode="gl"])').count();
  check(engine, "Leaving: the new page's buttons are glass", frost === 0, `${frost} still frost`);
  check(engine, "Leaving: no page errors", errors.length === 0, errors[0]);
  await close();
}

/** Until a heading has the focus and the page has stood still for ten frames: it glides there, for as long as that takes. */
const arrived = (page) =>
  page.evaluate(async (most) => {
    const until = performance.now() + most;
    for (let calm = 0, last = NaN; calm < 10 && performance.now() < until; last = scrollY) {
      await new Promise(requestAnimationFrame);
      calm = scrollY === last && /^H[12]$/.test(document.activeElement.tagName) ? calm + 1 : 0;
    }
  }, timeout / 2);

/** The button at the bottom of phones: the parts of the page that is open. */
async function sections(engine, browser) {
  const { page, errors, found, close } = await open(browser, "/components", { viewport: { width: 390, height: 780 } });
  if (!found) return close();
  const pill = page.locator(".docs-page-menu .sklo-menu__trigger");
  const rows = page.getByRole("menuitem");
  const wrong = [];
  const widths = new Set();
  for (const [route, names] of [
    ["/components", ["All components", "Shared props", "Accessibility"]],
    ["/components/scroll-edge", ["Preview", "Usage", "Props"]],
    ["/", ["Overview", "Installation"]],
  ]) {
    if (route !== "/components") await page.goto(baseUrl + route, { waitUntil: "load" });
    await glassReady(page, timeout);
    const entries = await page.evaluate(() => history.length);
    widths.clear();
    for (const name of [...names.slice(1), names[0]]) {
      await tap(page, middle(await pill.boundingBox()));
      await settle(page, 700);
      const listed = await rows.allInnerTexts();
      if (listed.join() !== names.join()) {
        wrong.push(`${route} lists ${listed}`);
        break;
      }
      await rows.filter({ hasText: name }).click();
      await arrived(page);
      const at = await page.evaluate(() => {
        const { scrollY, innerHeight } = window;
        const heading = document.activeElement;
        return {
          scrollY,
          heading: /^H[12]$/.test(heading.tagName) ? heading.innerText : heading.tagName,
          top: Math.round(heading.getBoundingClientRect().top),
          end: scrollY + innerHeight >= document.documentElement.scrollHeight - 2,
        };
      });
      // The first part is the top of the page. The others stop 88 px down, clear of the buttons up there.
      const first = name === names[0];
      const there = first ? at.scrollY === 0 : at.heading === name && (Math.abs(at.top - 88) < 6 || (at.end && at.top > 0));
      const label = (await pill.innerText()).trim();
      widths.add(Math.round((await pill.boundingBox()).width));
      if (!there || !/^[A-Z][a-z]/.test(at.heading) || label !== name) wrong.push(`${route} ${name}: ${JSON.stringify({ ...at, label })}`);
    }
    const added = (await page.evaluate(() => history.length)) - entries;
    if (added) wrong.push(`${route} adds ${added} to the history`);
    if (widths.size > 1) wrong.push(`${route}: its button is ${[...widths].join(", then ")} px wide`);
  }
  check(engine, "Sections: each row goes to its part of the page, and the button says where you are without changing its width", wrong.length === 0, wrong.join("; "));
  check(engine, "Sections: no page errors", errors.length === 0, errors[0]);
  await close();
}

/**
 * Notes every picture of a button that goes to the GPU: the ink of its first and last icon, and which way
 * the last one points there and on the page, in degrees.
 */
const watchPrints = () => {
  const ink = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const inkOf = (sheet, from, to) => {
    const [left, width] = [Math.round(sheet.width * from), Math.round(sheet.width * (to - from))];
    Object.assign(ink.canvas, { width, height: sheet.height });
    ink.drawImage(sheet, -left, 0);
    const { data } = ink.getImageData(0, 0, width, sheet.height);
    let [sum, x, y, xx, yy, xy] = [0, 0, 0, 0, 0, 0];
    for (let i = 3; i < data.length; i += 4) {
      const [px, py, weight] = [((i - 3) / 4) % width, Math.floor((i - 3) / 4 / width), data[i] / 255];
      sum += weight;
      x += weight * px;
      y += weight * py;
      xx += weight * px * px;
      yy += weight * py * py;
      xy += weight * px * py;
    }
    const [mx, my] = [x / sum, y / sum];
    const long = Math.atan2(2 * (xy / sum - mx * my), xx / sum - mx * mx - (yy / sum - my * my)) / 2;
    return { sum, long: (long * 180) / Math.PI };
  };
  window.prints = [];
  for (const name of ["texImage2D", "texSubImage2D"]) {
    const upload = WebGL2RenderingContext.prototype[name];
    WebGL2RenderingContext.prototype[name] = function (...args) {
      const sheet = args.at(-1);
      const button = document.querySelector(".docs-page-menu .sklo-menu__trigger");
      const box = button?.getBoundingClientRect();
      // A word of the page may have the button's proportions, but not its size.
      if (
        sheet instanceof HTMLCanvasElement &&
        box &&
        sheet.height > box.height * 0.8 &&
        Math.abs(sheet.width / sheet.height - box.width / box.height) < 0.05
      ) {
        const { a, b } = new DOMMatrix(getComputedStyle(button.querySelector(".sklo-button__icon--trailing svg")).transform);
        const last = inkOf(sheet, 0.755, 0.9);
        window.prints.push({ first: inkOf(sheet, 0.1, 0.26).sum, last: last.sum, long: last.long, turned: (Math.atan2(b, a) * 180) / Math.PI });
      }
      return upload.apply(this, args);
    };
  }
};

/** The plates of the page itself: under the mouse in the sidebar, and under the chosen one of a row of tabs. */
/**
 * Notes when a reading of the page begins and when something in the sidebar changes, by the page's own clock. Seen
 * from out here a busy browser may have paused when it hadn't, and the other way round.
 */
const watchReadings = () => {
  const seen = (window.readings = { began: [], changed: [], news: [] });
  let last = { readings: 0, reading: false };
  const request = window.requestAnimationFrame;
  window.requestAnimationFrame = (callback) =>
    request((time) => {
      const now = performance.now();
      callback(time);
      const page = window.__skloEngine?.stats().page;
      if (!page) return;
      if (!last.reading && (page.reading || page.readings > last.readings)) seen.began.push(now);
      last = page;
    });
  const inSidebar = (node) => node instanceof Element && !!node.closest(".docs-sidebar");
  document.addEventListener("transitionrun", ({ target }) => inSidebar(target) && seen.changed.push(performance.now()), true);
  new MutationObserver((records) => {
    if (records.some(({ target }) => inSidebar(target))) seen.changed.push(performance.now());
    if (records.some(({ attributeName }) => attributeName === "data-changed")) seen.news.push(performance.now());
  }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
};
/** How long nothing out of the glass's sight may have changed before it is read: the engine's CALM_MS, less what clocks round off. */
const CALM = 175;

async function plates(engine, browser) {
  const { page, errors, found, close } = await open(browser, "/components/tab-bar", { colorScheme: "dark", before: watchReadings });
  if (!found) return close();
  await settle(page, 1200);
  await glassReady(page, timeout);
  await idles(page);
  // No glass is near the sidebar, so what moves there is no reason to read the page all the time.
  const links = await page.locator(".docs-sidebar a").evaluateAll((all) =>
    all.map((a) => a.getBoundingClientRect()).map(({ left, top, height }) => [left + 60, top + height / 2]),
  );
  await page.mouse.move(...links[0]);
  await settle(page, 700);
  /** Runs along the rows, and says how many readings began without a reason. */
  const hover = async (from, change) => {
    const start = await page.evaluate(() => performance.now());
    for (let i = from; i < from + 14; i++) {
      await page.mouse.move(...links[(i * 3) % links.length]);
      await page.waitForTimeout(40);
      // As the texts of the rows fade from one color to another.
      if (change && i === from + 2) await page.evaluate(() => document.body.toggleAttribute("data-changed"));
      await page.waitForTimeout(40);
    }
    const { began, changed, news, now } = await page.evaluate(() => ({ ...window.readings, now: performance.now() }));
    // On a slow machine it may be still in between, and is read then.
    const reasons = [...news];
    changed.forEach((at, i) => {
      for (let calm = at + CALM; calm <= (changed[i + 1] ?? now); calm += CALM) reasons.push(calm);
    });
    // One reason is good for one reading.
    const needless = began.filter((at, i) => at > start && !reasons.some((reason) => reason <= at && reason > (began[i - 1] ?? 0)));
    return { needless: needless.length, all: began.filter((at) => at > start).length };
  };
  const during = await hover(1);
  await settle(page, 700);
  // One reading under way, for a change that may well show, must not lead to the next.
  const more = await hover(2, true);
  check(engine, "Plates: the glass doesn't read the page over and over for one it can't see", during.needless === 0 && more.needless === 0, `${during.needless} of ${during.all} readings for nothing, ${more.needless} of ${more.all} with another change`);
  const read = await page.waitForFunction((calm) => window.readings.began.at(-1) >= window.readings.changed.at(-1) + calm, CALM).then(() => true, () => false);
  check(engine, "Plates: it does once that is still", read);
  await idles(page);
  /** Where the plate in `list` is, and the row or tab in it that `row` says, on each of `frames` frames. */
  const watch = (list, row, frames) =>
    page.evaluate(
      async ([list, row, frames]) => {
        const parent = document.querySelector(list);
        /** What shows of it. */
        const boxOf = (el) => {
          const { left, top, right, bottom } = el.getBoundingClientRect();
          const clip = getComputedStyle(el).clipPath.match(/^inset\(([^r)]*)/)?.[1].trim().split(/\s+/).map(Number.parseFloat) ?? [0];
          const [up, end = up, down = up, start = end] = clip;
          return { left: left + start, top: top + up, width: right - end - left - start, height: bottom - down - top - up };
        };
        const seen = [];
        for (let i = 0; i <= frames; i++) {
          if (i) await window.step(1);
          const plate = parent.querySelector(":scope > .gliding-plate");
          const shown = plate && getComputedStyle(plate).display !== "none";
          const own = getComputedStyle(parent.querySelector(row)).backgroundColor;
          seen.push({
            ...(shown ? boxOf(plate) : null),
            shown: shown ? Number(getComputedStyle(plate).opacity) : 0,
            own: !/^(rgba\(0, 0, 0, 0\)|transparent)$/.test(own),
            room: parent.scrollWidth - parent.clientWidth,
          });
        }
        return { seen, end: boxOf(parent.querySelector(row)) };
      },
      [list, row, frames],
    );
  const off = (a, b) => Math.max(...["left", "top", "width", "height"].map((side) => Math.abs(a[side] - b[side])));
  /** How far an edge gets in one frame at most, where nothing should start from somewhere else. */
  const leap = (seen, side, size) =>
    Math.max(0, ...seen.slice(1).map((now, i) => Math.max(Math.abs(now[side] - seen[i][side]), Math.abs(now[side] + now[size] - seen[i][side] - seen[i][size]))));

  const SIDEBAR = ".docs-sidebar";
  const rows = page.locator(`${SIDEBAR} a`);
  const at = async (i) => middle(await rows.nth(i).boundingBox());
  const nth = (i) => `a[href="${hrefs[i]}"]`;
  const hrefs = await rows.evaluateAll((all) => all.map((a) => a.getAttribute("href")));
  await page.mouse.move(...(await at(1)));
  await settle(page, 600);
  await page.evaluate(() => window.hold());
  const rest = await watch(SIDEBAR, nth(1), 0);
  await page.mouse.move(...(await at(6)));
  const down = await watch(SIDEBAR, nth(6), 45);
  const heights = down.seen.map((s) => s.height);
  const good = rest.seen[0].shown === 1 && off(rest.seen[0], rest.end) < 0.6;
  check(engine, "Plates: the sidebar's row under the mouse has one", good, JSON.stringify(rest.seen[0]));
  check(
    engine,
    "Plates: it stretches and slims on its way to another row, also of the other group, and springs back into shape",
    Math.max(...heights) > 44 && Math.max(...heights) < 68 && Math.min(...down.seen.map((s) => s.width)) < down.end.width - 4 &&
      off(down.seen.at(-1), down.end) < 0.6 && down.seen.every((s) => s.shown > 0.95 && !s.own),
    `${Math.min(...heights).toFixed(0)} to ${Math.max(...heights).toFixed(0)} px high, ${off(down.seen.at(-1), down.end).toFixed(1)} px off at the end`,
  );
  // Turned around halfway, five times.
  const turns = [];
  for (const [row, frames] of [[2, 3], [8, 4], [1, 5], [6, 2], [3, 40]]) {
    await page.mouse.move(...(await at(row)));
    const { seen, end } = await watch(SIDEBAR, nth(row), frames);
    const last = turns.at(-1)?.seen.at(-1) ?? down.seen.at(-1);
    turns.push({ seen, end, start: off(seen[0], last) });
  }
  const jumps = Math.max(...turns.map((t) => t.start));
  const settled = off(turns.at(-1).seen.at(-1), turns.at(-1).end);
  check(engine, "Plates: turned around on its way it goes on from where it is", jumps < 0.6 && settled < 0.6, `${jumps.toFixed(1)} px of a jump, ${settled.toFixed(1)} px off at the end`);
  await page.mouse.move(700, 30);
  const gone = await watch(SIDEBAR, nth(3), 30);
  check(engine, "Plates: it fades in its place when the mouse leaves", gone.seen.at(-1).shown === 0 && gone.seen[2].shown > 0.2 && leap(gone.seen.filter((s) => s.shown), "top", "height") < 1, gone.seen.slice(0, 8).map((s) => s.shown.toFixed(2)).join(" "));

  const TABS = ".material-bench__tabs";
  const tabs = page.locator(TABS).first().locator("button");
  const tab = async (i) => middle(await tabs.nth(i).boundingBox());
  const still = await watch(TABS, ".is-active", 0);
  await tap(page, await tab(3));
  const first = await watch(TABS, ".is-active", 6);
  await tap(page, await tab(0));
  const back = await watch(TABS, ".is-active", 45);
  const widths = first.seen.map((s) => s.width);
  check(engine, "Plates: a tab at rest has its own", still.seen[0].own && !still.seen[0].shown, JSON.stringify(still.seen[0]));
  check(
    engine,
    "Plates: the chosen tab's glides over from the last one, and turns around on its way",
    // The label it comes from is regular again, and a little narrower for that.
    off(first.seen[0], still.end) < 1.2 && Math.max(...widths) > still.end.width + 10 && off(back.seen[0], first.seen.at(-1)) < 0.6 &&
      first.seen.every((s) => s.shown === 1 && !s.own) && back.seen.at(-1).own && !back.seen.at(-1).shown,
    `starts ${off(first.seen[0], still.end).toFixed(1)} px off, ${Math.max(...widths).toFixed(0)} px long, turns with ${off(back.seen[0], first.seen.at(-1)).toFixed(1)} px of a jump`,
  );
  const lastShown = back.seen.filter((s) => s.shown).at(-1) ?? back.seen[0];
  check(engine, "Plates: it hands over to the tab where that has its own, and never makes the row scroll", off(lastShown, back.end) < 0.6 && [...first.seen, ...back.seen].every((s) => s.room <= 0), `${off(lastShown, back.end).toFixed(1)} px off`);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.mouse.move(...(await at(1)));
  await watch(SIDEBAR, nth(1), 30);
  await page.mouse.move(...(await at(5)));
  const calm = (await watch(SIDEBAR, nth(5), 45)).seen.map((s) => s.height);
  check(engine, "Plates: with less motion it keeps its shape", Math.max(...calm) - Math.min(...calm) < 1.2, `${Math.min(...calm).toFixed(1)} to ${Math.max(...calm).toFixed(1)} px high`);
  check(engine, "Plates: no page errors", errors.length === 0, errors[0]);
  await close();
}

async function menuIcons(engine, browser) {
  const viewport = { width: 390, height: 780 };
  const { page, errors, found, close } = await open(browser, "/components/button", { viewport, before: watchPrints });
  if (!found) return close();
  await glassReady(page, timeout);
  await settle(page, 1200);
  const pill = page.locator(".docs-page-menu .sklo-menu__trigger");
  const chevron = pill.locator(".sklo-button__icon--trailing svg");
  const angle = () =>
    chevron.evaluate((svg) => {
      const { a, b } = new DOMMatrix(getComputedStyle(svg).transform);
      return Math.round((Math.atan2(b, a) * 180) / Math.PI);
    });
  const missing = [];
  const pointing = [];
  let angles = [];
  for (const round of [1, 2, 3]) {
    // The ring in the button fills up as the page scrolls, so it is another icon every time.
    await page.evaluate((top) => window.scrollTo({ top, behavior: "instant" }), round * 90);
    await settle(page, 500);
    const closed = await angle();
    await page.evaluate(() => (window.prints.length = 0));
    await tap(page, middle(await pill.boundingBox()));
    await settle(page, 700);
    const opened = await angle();
    await page.keyboard.press("Escape");
    await settle(page, 700);
    angles = [closed, opened, await angle()];
    const prints = await page.evaluate(() => window.prints);
    if (prints.length === 0) missing.push(`round ${round}: no print at all`);
    prints.forEach(({ first, last, long, turned }, i) => {
      if (first < 12 || last < 12) missing.push(`round ${round}, print ${i + 1}: ink ${first.toFixed(0)} and ${last.toFixed(0)}`);
      pointing.push([turned, long]);
    });
  }
  check(engine, "Icons: the glass prints a button with all its icons from the first frame on", missing.length === 0, missing.join("; "));
  const [closed, opened, again] = angles;
  check(engine, "Icons: the chevron turns by 90° with the menu, and back", Math.abs(opened - closed) === 90 && again === closed, angles.join("°, then ") + "°");
  // Turned on the page and not on the glass, it would jump as the glass lets go of the button.
  const [, upright] = pointing.find(([turned]) => turned === closed) ?? [];
  // A line looks the same after half a turn.
  const off = pointing.map(([turned, long]) => Math.abs(((((long - upright - (turned - closed)) % 180) + 270) % 180) - 90));
  const between = pointing.filter(([turned]) => Math.abs(turned - closed) > 5 && Math.abs(turned - opened) > 5).length;
  check(
    engine,
    "Icons: on the glass it is turned as on the page",
    between >= 3 && Math.max(...off) < 12,
    `${between} of ${pointing.length} prints on its way, up to ${Math.max(...off).toFixed(0)}° off`,
  );
  check(engine, "Icons: no page errors", errors.length === 0, errors[0]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await tap(page, middle(await pill.boundingBox()));
  const at = [];
  for (let i = 0; i < 4; i++) at.push(await angle());
  check(engine, "Icons: with less motion the chevron doesn't travel", at.every((now) => now === opened), at.join("°, ") + "°");
  await close();
}

async function slider(engine, browser) {
  for (const [name, options] of [["glass", {}], ["frost", { forcedColors: "active" }]]) {
    const { page, errors, found, close } = await open(browser, "/components/slider", options);
    if (!found) return close();
    if (name === "glass") await glassReady(page, timeout);
    else await settle(page, 800);
    const el = page.locator(`${FRAME} [role=slider]`);
    await el.scrollIntoViewIfNeeded();
    const box = await el.boundingBox();
    const y = box.y + box.height / 2;
    const value = () => el.getAttribute("aria-valuenow").then(Number);
    const off = [];
    for (const part of [0.25, 0.5, 0.8]) {
      await tap(page, [box.x + box.width * part, y]);
      await settle(page, 500);
      // 37 px is the resting thumb; a lifted one stops 2 px earlier at each end.
      const thumb = 18.5 + (await value()) * (box.width - 37);
      if (Math.abs(thumb - box.width * part) > 3) off.push(`${(box.width * part).toFixed(0)} -> ${thumb.toFixed(0)}`);
    }
    check(engine, `Slider (${name}): a tap lands under the finger`, off.length === 0, off.join(", "));
    const before = await value();
    await page.mouse.move(box.x + 18.5 + before * (box.width - 37), y);
    await page.mouse.down();
    await page.mouse.move(box.x + 18.5 + before * (box.width - 37) - 40, y, { steps: 8 });
    await settle(page, 200);
    await page.mouse.up();
    const moved = (before - (await value())) * (box.width - 37);
    check(engine, `Slider (${name}): the thumb moves as far as the finger`, Math.abs(moved - 40) < 3, `${moved.toFixed(1)} of 40 px`);
    check(engine, `Slider (${name}): no page errors`, errors.length === 0, errors[0]);
    await close();
  }
}

async function toggle(engine, browser) {
  const { page, errors, found, close } = await open(browser, "/components/switch");
  if (!found) return close();
  await glassReady(page, timeout);
  const el = page.locator(`${FRAME} [role=switch]`);
  await el.scrollIntoViewIfNeeded();
  const before = await el.getAttribute("aria-checked");
  const at = middle(await el.boundingBox());
  for (let i = 0; i < 5; i++) {
    await tap(page, at);
    await page.waitForTimeout(70);
  }
  await settle(page, 300);
  const rest = await idles(page);
  check(engine, "Switch: five fast taps are five changes", (await el.getAttribute("aria-checked")) !== before);
  check(engine, "Switch: then the engine idles", rest !== null, took(rest));
  check(engine, "Switch: no page errors", errors.length === 0, errors[0]);
  await close();
}

for (const name of names) {
  const browser = await engines[name]();
  const run = (control) =>
    control(name, browser).catch((error) => check(name, `${control.name}: runs to the end`, false, error.message.split("\n")[0]));
  // All at once they take each other's frames, and some of them time what they see.
  await sideBySide(browser, [tabs, edges, menu, menuUnderMouse, menuMark, menuLabel, oneOutline, neighbours, flatLabel, calmMenu, atRest, closing, closingOverCanvas, sections, menuIcons, plates, slider, toggle], run);
  // Not beside any: here the time counts most, and Firefox has enough to do.
  await run(leaving);
  await run(tabKey);
  await browser.close();
}
finish();
