// The glass sidebar in real browsers, on the public page /lab/panels: it is turned around as it moves, swiped
// away, used from the keyboard and with the back button, and looked at with every accessibility setting.
//
//  Opens:  a dialog with a named navigation in it; the page behind dims, stays where it is, and can't be used.
//  Closes: by a swipe to its side, a press beside it, Escape, or the back button, and gives the focus back.
//  Leaves: the page that was chosen comes once the sidebar is out of sight, and takes its entry in the history.
//
// Usage: BASE_URL=http://127.0.0.1:3010 node scripts/verify-sidebar.mjs [chrome-srgb chrome-p3 webkit firefox]

import { createReport, engines } from "./lib/browsers.mjs";
import { HARD_PAGES, PHONE, film, focused, gone, idle, landing, leap, log, isPoured, looks, openBench, rest, runParts, settingCases, sideBySide, slow, tapBeside } from "./lib/bench.mjs";
import { contrastOf } from "./lib/contrast.mjs";

const names = process.argv.slice(2).length ? process.argv.slice(2) : ["chrome-srgb", "webkit", "firefox"];
const { check, finish } = createReport("verify-sidebar");
const HAND = { viewport: { width: 390, height: 780 } };
const open = (browser, query, options) => openBench(browser, "/lab/panels", "#nav", query, { ...HAND, ...options });

const BAR = ".sklo-sidebar__content";
const click = (page, selector) => page.locator(selector).evaluate((element) => element.click());
const row = (name) => `${BAR} .sklo-sidebar__item:has-text("${name}")`;

async function opened(page) {
  await page.locator("#nav").click();
  await page.waitForSelector(`${BAR}[data-glass-mode="gl"]`);
  await rest(page, BAR);
}

/** What a screen reader and the keyboard find. */
async function opens(engine, browser) {
  const { page, errors, close } = await open(browser);
  await page.locator("#nav").focus();
  await page.keyboard.press("Enter");
  await page.waitForSelector(`${BAR}[data-glass-mode="gl"]`);
  await rest(page, BAR);
  const state = await page.evaluate((q) => {
    const panel = document.querySelector(q);
    const nav = panel.querySelector("nav");
    const by = (element) => element.getAttribute("aria-label") ?? document.getElementById(element.getAttribute("aria-labelledby"))?.ariaLabel ?? document.getElementById(element.getAttribute("aria-labelledby"))?.textContent;
    const { left, top, bottom } = panel.getBoundingClientRect();
    return {
      role: [panel.getAttribute("role"), panel.getAttribute("aria-modal")].join(),
      names: [by(panel), by(nav), ...[...nav.querySelectorAll("section")].map(by)].join(),
      rows: [...nav.querySelectorAll("ul > li > :is(a, button)")].length,
      focus: [document.activeElement.textContent, document.activeElement.getAttribute("aria-current")].join(),
      place: [left, top - document.querySelector("#nav").getBoundingClientRect().bottom, innerHeight - bottom].map(Math.round).join(),
      held: document.querySelector("main").inert,
    };
  }, BAR);
  check(engine, "It is a dialog with a navigation, both named after its button, in named sections", state.role === "dialog,true" && state.names === "All notes,All notes,Library,Folders,More" && state.rows === 12, JSON.stringify(state));
  check(engine, "Opened from the keyboard, the focus is on the page that people are on", state.focus === "Notes,page", state.focus);
  check(engine, "It is as tall as the window, under its button", state.place === "12,8,16", state.place);

  // Safari's Tab leaves out links, unless people ask for them in its settings. WebKit on Linux stops at them.
  const next = engine === "webkit" && process.platform !== "linux" ? "Empty bin" : "Notes";
  const at = [];
  for (const key of ["ArrowDown", "End", "ArrowDown", "ArrowUp", "Home", "Shift+Tab", "Shift+Tab", "Tab", "Tab", "Tab"]) {
    await page.keyboard.press(key);
    at.push(await focused(page));
  }
  check(engine, "Arrow keys go through the pages, and Tab goes around", at.join() === `Archive,Help,Notes,Help,Notes,nav-find,Help,nav-find,Cancel,${next}`, at.join());

  await page.mouse.move(340, 600);
  await page.mouse.wheel(0, 400);
  await page.keyboard.press("PageDown");
  await page.waitForTimeout(150);
  check(engine, "The page behind it stays where it is and can't be used", state.held && (await page.evaluate(() => scrollY)) === 0);
  await page.keyboard.press("Escape");
  const left = await gone(page, BAR);
  await page.waitForTimeout(60);
  const free = await page.evaluate(() => !document.querySelector("main").inert);
  check(engine, "Escape closes it, gives the focus back, and the page is free", left && free && (await focused(page)) === "nav", await focused(page));
  const seen = await looks(page, BAR, () => page.locator("#nav").click());
  check(engine, "It is glass from its first frame", isPoured(seen), seen);
  await page.keyboard.press("Escape");
  await gone(page, BAR);
  check(engine, "Nothing moves at rest", await idle(page));
  check(engine, "Opens: no errors", errors.length === 0, errors.slice(0, 2).join("; "));
  await close();
}

async function drag(page, from, by, { frames = 8, still = 0 } = {}) {
  const [x, y] = from;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= frames; i++) {
    await page.mouse.move(x + (by * i) / frames, y);
    await page.waitForTimeout(12);
  }
  if (still) await page.waitForTimeout(still);
  await page.mouse.up();
}

/** Every way out, and out again before it is in. */
async function closes(engine, browser) {
  const { page, errors, close } = await open(browser);
  const said = async () => (await log(page)).filter((word) => !word.startsWith("nav"));
  const on = async (name) => {
    const { x, y, height } = await page.locator(row(name)).boundingBox();
    return [x + 180, y + height / 2];
  };

  await opened(page);
  await drag(page, await on("Archive"), -40, { still: 120 });
  await page.waitForTimeout(400 * slow);
  const stays = (await page.locator(BAR).count()) === 1 && (await page.locator("#nav").getAttribute("aria-expanded")) === "true";
  check(engine, "A short push leaves it open, and what is under it is not chosen", stays && (await said()).length === 0, (await said()).join());
  await drag(page, await on("Archive"), 150);
  check(engine, "Nor does a push away from its side close it", (await page.locator("#nav").getAttribute("aria-expanded")) === "true" && (await said()).length === 0);
  await drag(page, await on("Archive"), -130);
  check(engine, "A swipe to its side closes it, and chooses nothing", (await gone(page, BAR)) && (await said()).length === 0, (await said()).join());

  await opened(page);
  await page.mouse.click(350, 600);
  check(engine, "A press beside it closes it", (await gone(page, BAR)) && (await said()).length === 0);

  const phone = await open(browser, "", { hasTouch: true });
  await opened(phone.page);
  const tapped = await tapBeside(phone.page, BAR, [340, 600]);
  check(engine, "A tap there presses nothing on the page", tapped === "gone 0 1", tapped);
  await phone.close();

  await opened(page);
  const button = await page.locator("#nav").boundingBox();
  const middle = [button.x + button.width / 2, button.y + button.height / 2];
  await page.mouse.click(...middle);
  check(engine, "So does one on its button, and it doesn't come back for that", await gone(page, BAR));
  await page.waitForTimeout(200);
  check(engine, "It has told so once each time", (await log(page)).filter((word) => word === "nav closed").length === 3 && (await page.locator(BAR).count()) === 0, (await log(page)).join(" "));

  // The veil goes with the panel, from wherever that is.
  await page.evaluate(() => window.hold());
  await click(page, "#nav");
  const veil = () => Number(document.querySelector(".sklo-sidebar__veil")?.style.opacity ?? 0);
  const seen = await film(page, 9, veil);
  for (const wait of [5, 6, 4, 90]) {
    if ((await page.locator("#nav").getAttribute("aria-expanded")) === "true") await page.keyboard.press("Escape");
    else await click(page, "#nav");
    seen.push(...(await film(page, wait, veil)));
  }
  check(engine, "Turned around five times on its way, the page never dims or clears at once", leap(seen) < 0.24 && Math.max(...seen) > 0.3, `${leap(seen).toFixed(2)} of ${Math.max(...seen).toFixed(2)}`);
  await page.evaluate(() => window.release());
  const isOpen = (await page.locator("#nav").getAttribute("aria-expanded")) === "true";
  check(engine, "And it ends as the last of them says", isOpen === ((await page.locator(BAR).count()) === 1), String(isOpen));
  check(engine, "Closes: no errors", errors.length === 0, errors.slice(0, 2).join("; "));
  await close();

  for (const [colorScheme, backdrop] of [["light", "white"], ["light", "feed"], ["dark", "white"]]) {
    const other = await open(browser, `backdrop=${backdrop}`, { colorScheme });
    const most = await landing(other.page, "#nav", BAR);
    check(engine, `Nothing on it changes on the frame where it lands (${colorScheme}, ${backdrop})`, most.by < 16, JSON.stringify(most));
    await other.close();
  }
}

/** Links, the history, and the back button. */
async function leaves(engine, browser) {
  const { page, errors, close } = await open(browser, "back=1");
  const length = () => page.evaluate(() => history.length);
  const marked = () => page.evaluate(() => Boolean(history.state?.skloPanel));
  const start = page.url();
  const before = await length();
  await opened(page);
  const [added, isMarked] = [(await length()) - before, await marked()];
  await page.goBack();
  check(engine, "The back button closes it and leaves the page alone", added === 1 && isMarked && (await gone(page, BAR)) && page.url() === start && !(await marked()), `${added} ${page.url()}`);
  await page.goForward();
  await page.waitForSelector(BAR);
  check(engine, "And forward opens it again", await marked());
  await rest(page, BAR);
  await page.keyboard.press("Escape");
  await gone(page, BAR);
  await page.waitForFunction(() => !history.state?.skloPanel);
  check(engine, "Closed in any other way, its entry goes too", page.url() === start);

  // Faster than the history can follow.
  for (let i = 0; i < 3; i++) {
    await click(page, "#nav");
    await page.waitForTimeout(30);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(30);
  }
  await opened(page);
  await page.waitForTimeout(200);
  check(engine, "Opened and closed four times in a row, there is one entry", (await marked()) && (await length()) - before === 1, `${(await length()) - before}`);

  // From in the page, as the sidebar may be gone before a second step from here gets there.
  await page.locator(row("Archive")).evaluate((link) =>
    link.addEventListener("click", () => setTimeout(() => document.querySelector("#nav").click()), { once: true }),
  );
  await page.locator(row("Archive")).click();
  await page.waitForURL(/page=archive/);
  const words = (await log(page)).slice(-3);
  check(engine, "The page that was chosen comes once it is out of sight, though its button was pressed again", words.join() === "nav false,nav closed,go /lab/panels?page=archive replace", words.join());
  check(engine, "It takes the place of the entry", (await length()) - before === 1 && !(await marked()));
  await gone(page, BAR);
  await page.goBack();
  await page.waitForURL(start);
  await page.waitForTimeout(150);
  check(engine, "From there the back button goes to the page before, with nothing open on it", (await page.locator(BAR).count()) === 0);

  await page.evaluate(() => window.scrollTo(0, 200));
  await opened(page);
  await page.locator(row("Notes")).click();
  await gone(page, BAR);
  await page.waitForFunction(() => scrollY === 0);
  check(engine, "The page that people are on goes up to its top", page.url() === start && !(await log(page)).at(-1).startsWith("go"));
  await opened(page);
  await page.locator(row("Empty bin")).click();
  await gone(page, BAR);
  check(engine, "What is no page is done, and closes it", (await log(page)).slice(-3).join() === "empty,nav false,nav closed", (await log(page)).slice(-3).join());

  await opened(page);
  const popup = page.context().waitForEvent("page");
  await page.locator(row("Work")).click({ modifiers: [process.platform === "darwin" ? "Meta" : "Control"] });
  await (await popup).close();
  check(engine, "One that is opened in a tab of its own leaves it open", (await page.locator("#nav").getAttribute("aria-expanded")) === "true" && page.url() === start);
  check(engine, "Leaves: no errors", errors.length === 0, errors.slice(0, 2).join("; "));
  await close();

  const plain = await open(browser, "plain=1&back=1");
  await opened(plain.page);
  await plain.page.locator(row("Archive")).click();
  await plain.page.waitForURL(/page=archive/);
  check(engine, "Without a router the browser loads the page", (await log(plain.page)).length === 0);
  await plain.close();
}

const LABELS = {
  title: ".sklo-sidebar__title",
  "last title": ".sklo-sidebar__section:nth-of-type(2) .sklo-sidebar__title",
  current: ".sklo-sidebar__item[aria-current] .sklo-sidebar__label",
  page: row("Archive"),
  "last page": row("Ideas"),
  "no page": row("Empty bin"),
};

async function readable(page) {
  const found = {};
  for (const [name, selector] of Object.entries(LABELS)) found[name] = (await contrastOf(page, page.locator(selector).first())).ratio;
  return found;
}

async function reads(engine, browser) {
  await sideBySide(browser, HARD_PAGES, async ([colorScheme, backdrop]) => {
    const { page, close } = await open(browser, `backdrop=${backdrop}`, { colorScheme });
    await opened(page);
    // A plate under it is what a finger or a mouse would bring.
    await page.mouse.move(100, await page.locator(row("Work")).evaluate((element) => element.getBoundingClientRect().top + 20));
    await page.waitForTimeout(400 * slow);
    const found = { ...(await readable(page)), "under the mouse": (await contrastOf(page, page.locator(row("Work")))).ratio };
    const weak = Object.entries(found).filter(([, ratio]) => ratio < 4.5);
    check(engine, `Every row reads over a ${backdrop} page in ${colorScheme} mode (contrast ≥ 4.5)`, weak.length === 0, JSON.stringify(weak.length ? Object.fromEntries(weak) : Math.min(...Object.values(found))));
    await close();
  });
}

async function narrow(engine, browser) {
  await sideBySide(browser, ["ltr", "rtl"], async (dir) => {
    const { page, errors, close } = await open(browser, `long=1&dir=${dir}`, { viewport: PHONE });
    await opened(page);
    const state = await page.evaluate((q) => {
      const panel = document.querySelector(q);
      const at = panel.getBoundingClientRect();
      const parts = [...panel.querySelectorAll("a, button, h2, input, .sklo-sidebar__label")].map((element) => element.getBoundingClientRect()).filter(({ width }) => width > 0);
      return {
        side: at.left < innerWidth - at.right ? "left" : "right",
        inside: at.left >= 0 && at.right <= innerWidth && at.bottom <= innerHeight,
        out: parts.filter(({ left, right }) => left < at.left - 0.5 || right > at.right + 0.5).length,
        low: Math.min(...[...panel.querySelectorAll(".sklo-sidebar__item")].map((element) => element.offsetHeight)),
      };
    }, BAR);
    check(engine, `320 px, ${dir}, long texts: it stays on the screen, at the side its button is on`, state.inside && state.out === 0 && state.low >= 44 && state.side === (dir === "rtl" ? "right" : "left"), JSON.stringify(state));
    await page.mouse.move(160, 400);
    await page.mouse.wheel(0, 900);
    // Some browsers take a moment for that, so it is over at the end and not on the way there.
    await page.waitForFunction((q) => {
      const { scrollTop, scrollHeight, clientHeight } = document.querySelector(q);
      return scrollTop > 100 && scrollTop + clientHeight >= scrollHeight - 1;
    }, BAR);
    const last = await page.locator(row("Help")).boundingBox();
    check(engine, `320 px, ${dir}: its last page can be scrolled to`, last.y + last.height <= PHONE.height - 16, String(last.y));
    await drag(page, [160, 300], dir === "rtl" ? 130 : -130);
    check(engine, `320 px, ${dir}: it is swiped to its own side`, await gone(page, BAR));
    check(engine, `320 px, ${dir}: no errors`, errors.length === 0, errors.slice(0, 2).join("; "));
    await close();
  });

  // Its button can be anywhere: the panel has most of the window all the same.
  await sideBySide(browser, [["in the middle", "inset: 50% auto auto 12px", "12,16"], ["at the bottom", "inset: auto auto 12px 12px", "12,64"]], async ([where, css, expected]) => {
    const { page, close } = await open(browser, "", HAND);
    await page.evaluate((css) => (document.querySelector("#nav").style.cssText = `position: fixed; ${css}`), css);
    await idle(page);
    await page.locator("#nav").evaluate((button) => button.click());
    await rest(page, BAR);
    const at = await page.evaluate((q) => {
      const { top, bottom } = document.querySelector(q).getBoundingClientRect();
      return [top, innerHeight - bottom].map(Math.round).join();
    }, BAR);
    check(engine, `With its button ${where}, it still has the height of the window`, at === expected, at);
    await close();
  });

  // Beside it or not, the panel lies at an edge: the one its button is nearer to, or where reading starts.
  const sides = [
    ["in the middle", "ltr", "calc(50vw - 22px)", "left 12"],
    ["in the middle, right to left", "rtl", "calc(50vw - 22px)", "right 12"],
    ["a third of the way in", "ltr", "33vw", "left 12"],
    ["past the middle", "ltr", "66vw", "right 12"],
    ["in the page's margin", "ltr", "36px", "left 36"],
    ["in the margin on the right", "ltr", "calc(100vw - 80px)", "right 36"],
  ];
  await sideBySide(browser, sides, async ([where, dir, left, expected]) => {
    const { page, close } = await open(browser, `dir=${dir}`, HAND);
    await page.evaluate((left) => (document.querySelector("#nav").style.cssText = `position: fixed; inset: 12px auto auto ${left}`), left);
    await idle(page);
    await page.locator("#nav").evaluate((button) => button.click());
    await rest(page, BAR);
    const at = await page.evaluate((q) => {
      const { left, right } = document.querySelector(q).getBoundingClientRect();
      const end = document.documentElement.clientWidth - right;
      return left < end ? `left ${Math.round(left)}` : `right ${Math.round(end)}`;
    }, BAR);
    check(engine, `With its button ${where}, it lies at the edge`, at === expected, at);
    await close();
  });
}

async function settings(engine, browser) {
  await sideBySide(browser, settingCases(engine), async ([name, options, backdrop]) => {
    const { page, errors, close } = await open(browser, `backdrop=${backdrop}`, options);
    await page.locator("#nav").click();
    await rest(page, BAR);
    const found = await readable(page);
    const { height } = await page.locator(BAR).boundingBox();
    const veil = await page.evaluate(() => Number(getComputedStyle(document.querySelector(".sklo-sidebar__veil")).opacity));
    await page.keyboard.press("Escape");
    const left = await gone(page, BAR);
    const weak = Object.entries(found).filter(([, ratio]) => ratio < 4.5);
    check(engine, `${name}: it opens, closes and can be read`, left && height > 600 && veil === 1 && weak.length === 0, JSON.stringify({ height, veil, weak }));
    check(engine, `${name}: no errors`, errors.length === 0, errors.slice(0, 2).join("; "));
    await close();
  });
}

async function leaks(engine, browser) {
  const { page, errors, close } = await open(browser, "back=1");
  const counted = () => page.evaluate(() => ({ nodes: document.querySelectorAll("*").length, layers: window.__skloEngine.stats().layers }));
  await idle(page);
  const before = await counted();
  await page.evaluate(async () => {
    await window.hold();
    const later = () => new Promise((resolve) => setTimeout(resolve));
    for (let i = 0; i < 50; i++) {
      document.querySelector("#nav").click();
      await later();
      await window.step(i % 9);
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }));
      await later();
      await window.step(i % 5);
    }
    await window.step(80);
    window.release();
  });
  await page.waitForTimeout(700 * slow);
  const after = await counted();
  check(engine, "Opened and closed 50 times, halfway and all the way: nothing is left", after.nodes === before.nodes && after.layers === before.layers && (await idle(page)), JSON.stringify({ before, after }));
  check(engine, "50 times: no errors", errors.length === 0, errors.slice(0, 2).join("; "));
  await close();
}

const parts = { opens, closes, leaves, reads, narrow, settings, leaks };
await runParts(parts, { engines, names, check, finish });
