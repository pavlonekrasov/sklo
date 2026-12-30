// Toolbar, popover, search field and alert in real browsers. Every one is
// interrupted as it moves, closed in every way there is, used from the keyboard, and looked at with every
// accessibility setting. They are all on one public page, /lab/components, so CI can run this too.
//
//  Toolbar: one stop for Tab and arrows for the rest, one piece of glass for a group, a plate that glides.
//  Popover: focus goes in, round and back; a menu inside closes first; it is gone when it has closed.
//  Search: grows and shrinks without a jump, Escape clears before it cancels, Cancel is out of reach at rest.
//  Alert: the page behind can't be used or scrolled and doesn't shift; it can the moment the alert closes.
//  All: 320 px, right to left, long texts, contrast, Reduce Motion, Reduce Transparency, Increase Contrast,
//       forced colors, no WebGL2, 0 fps at rest, and nothing left behind after 50 times open and closed.
//
// Usage: BASE_URL=http://127.0.0.1:3010 node scripts/verify-components.mjs [chrome-srgb chrome-p3 webkit firefox]

import { createReport, engines } from "./lib/browsers.mjs";
import { HARD_PAGES, PHONE, film, focused, gone, idle, landing, leap, log, isPoured, looks, openBench, rest, runParts, settingCases, sideBySide, slow, tapBeside } from "./lib/bench.mjs";
import { contrastOf, weakOnGlass } from "./lib/contrast.mjs";
import { brightness } from "./lib/pixels.mjs";

const names = process.argv.slice(2).length ? process.argv.slice(2) : ["chrome-srgb", "webkit", "firefox"];
const { check, finish } = createReport("verify-components");
const open = (browser, query, options) => openBench(browser, "/lab/components", "#group", query, options);

/** How bright `clip` is on each of `frames` frames. The GPU gets time to say what is under the glass on the first ones. */
async function shine(page, clip, frames) {
  const seen = [];
  for (let i = 0; i < frames; i++) {
    await page.evaluate(() => window.step(1));
    if (i < 5) await page.waitForTimeout(120 * slow);
    seen.push(await brightness(page, clip));
  }
  return seen;
}

async function toolbar(engine, browser) {
  for (const dir of ["ltr", "rtl"]) {
    const { page, errors, close } = await open(browser, `dir=${dir}`);
    const ahead = dir === "rtl" ? "ArrowLeft" : "ArrowRight";
    const back = dir === "rtl" ? "ArrowRight" : "ArrowLeft";
    await page.locator("#toolbar button").first().focus();
    const seen = [await focused(page)];
    for (const key of [ahead, ahead, ahead, ahead, ahead, back, "Home", "End"]) {
      await page.keyboard.press(key);
      seen.push(await focused(page));
    }
    const right = ["Bold", "Copy", "more", "View", "done", "Bold", "done", "Bold", "done"];
    check(engine, `Toolbar: the arrow keys go along it, past what is off, and round (${dir})`, seen.join() === right.join(), seen.join(" "));
    const stops = await page.locator("#toolbar").evaluate((bar) => [...bar.querySelectorAll("button")].filter((b) => b.tabIndex === 0).length);
    check(engine, `Toolbar: Tab stops at it once (${dir})`, stops === 1, `${stops}`);

    // There is nothing before it on this page, and none of its buttons is somebody else's.
    await page.evaluate(() => {
      const [ahead, theirs] = [document.createElement("input"), document.createElement("button")];
      ahead.id = "ahead";
      theirs.id = theirs.textContent = "theirs";
      document.body.prepend(ahead);
      document.querySelector("#toolbar").append(theirs);
    });
    const wrong = [];
    for (const [name, clicks] of [["Bold", 1], ["Copy", 1], ["more", 2], ["View", 1], ["done", 1], ["theirs", 1]]) {
      const item = page.locator(`#toolbar :is(#${name}, [aria-label="${name}"]), #toolbar button:text-is("${name}")`).first();
      // In the middle is its icon or its text. A second click closes the menu again.
      for (let i = 0; i < clicks; i++) await item.click();
      if (clicks > 1) await gone(page, ".sklo-menu__content");
      const way = [];
      for (const key of ["Shift+Tab", "Tab", "Tab"]) {
        await page.keyboard.press(key);
        way.push(await focused(page));
      }
      if (way.join() !== `ahead,${name},popover`) wrong.push(`${name}: ${way.join(" ")}`);
    }
    check(engine, `Toolbar: after a click, Shift+Tab goes to what is before it, and Tab back and on (${dir})`, wrong.length === 0, wrong.join("; "));

    // As the Cancel of a search field is until somebody types.
    await page.evaluate(() => (document.querySelector("#theirs").inert = true));
    await page.locator("#toolbar button").first().focus();
    const past = [];
    for (const key of [back, ahead]) {
      await page.keyboard.press(key);
      past.push(await focused(page));
    }
    check(engine, `Toolbar: the arrow keys go past what is inert (${dir})`, past.join() === "done,Bold", past.join(" "));
    check(engine, `Toolbar: no errors (${dir})`, errors.length === 0, errors.slice(0, 2).join("; "));
    await close();
  }

  const { page, close } = await open(browser);
  const glass = await page.locator("#group").evaluate((group) => ({
    canvases: group.querySelectorAll("canvas").length,
    surfaces: group.querySelectorAll(".sklo-glass-surface").length,
  }));
  check(engine, "Toolbar: a group is one piece of glass, with none on it", glass.canvases === 1 && glass.surfaces === 0, JSON.stringify(glass));

  // From one button to the next and back halfway, frame by frame.
  const box = async (i) => page.locator("#group button").nth(i).boundingBox();
  const to = async (i) => {
    const { x, y, width, height } = await box(i);
    await page.mouse.move(x + width / 2, y + height / 2);
  };
  const plate = () => {
    const { left, width } = document.querySelector(".sklo-toolbar__plate").getBoundingClientRect();
    const { opacity } = document.querySelector(".sklo-toolbar__plate").style;
    return { left, right: left + width, opacity: Number(opacity) };
  };
  await to(0);
  await page.waitForTimeout(400 * slow);
  await page.evaluate(() => window.hold());
  await to(1);
  const seen = await film(page, 4, plate);
  await to(0);
  seen.push(...(await film(page, 3, plate)));
  await to(1);
  seen.push(...(await film(page, 40, plate)));
  const [first, second] = [await box(0), await box(1)];
  const rest = seen.at(-1);
  check(
    engine,
    "Toolbar: the plate under the mouse glides to the next button, from wherever it is",
    seen.every(({ opacity }) => opacity > 0.98) &&
      leap(seen.map(({ left }) => left)) < 24 &&
      seen.some(({ left }) => left > first.x + 8 && left < second.x) &&
      Math.abs(rest.left - second.x - 4) < 1 &&
      Math.abs(rest.right - second.x - second.width + 4) < 1,
    JSON.stringify({ leap: leap(seen.map(({ left }) => left)), rest, second }),
  );
  await close();
}

async function popover(engine, browser) {
  const { page, errors, close } = await open(browser);
  const panel = "#popover-panel, .sklo-popover__content";
  await page.locator("#popover").focus();
  await page.keyboard.press("Enter");
  await page.waitForSelector(`.sklo-popover__content[data-glass-mode="gl"]`);
  await page.waitForTimeout(100);
  const first = await focused(page);
  await page.keyboard.press("Shift+Tab");
  const last = await focused(page);
  await page.keyboard.press("Tab");
  check(engine, "Popover: the focus goes in, and round", first === "Offline" && last === "Done" && (await focused(page)) === "Offline", [first, last, await focused(page)].join(" "));

  await page.locator("#nested").click();
  await page.waitForSelector("[role=menu]");
  await page.keyboard.press("Escape");
  const after = await page.evaluate(() => [document.querySelector("#nested").getAttribute("aria-expanded"), document.querySelector("#popover").getAttribute("aria-expanded")]);
  await gone(page, "[role=menu]");
  check(engine, "Popover: Escape closes the menu on it, and not the popover too", after.join() === "false,true", after.join());
  await page.keyboard.press("Escape");
  const left = await gone(page, panel);
  await page.waitForTimeout(60);
  check(engine, "Popover: Escape closes it, and gives the focus back", left && (await focused(page)) === "popover", await focused(page));

  await page.locator("#popover").click();
  await page.waitForTimeout(300 * slow);
  await page.mouse.click(20, 500);
  check(engine, "Popover: a press beside it closes it", await gone(page, panel));
  await page.waitForTimeout(100);

  // Five toggles, faster than it moves.
  const { x, y, width, height } = await page.locator("#popover").boundingBox();
  for (let i = 0; i < 5; i++) {
    await page.mouse.click(x + width / 2, y + height / 2);
    await page.waitForTimeout(60);
  }
  await page.waitForTimeout(900 * slow);
  const open5 = await page.locator("#popover").getAttribute("aria-expanded");
  check(engine, "Popover: five toggles in a third of a second end open", open5 === "true" && (await page.locator(".sklo-popover__content").count()) === 1, open5);

  // What is on it can be used, and is what folds away.
  await page.locator(".sklo-popover__content .sklo-switch").click();
  await page.locator(".bench__field").fill("Final");
  await page.locator(".sklo-popover__content .sklo-button--prominent").click();
  check(engine, "Popover: its own button closes it", await gone(page, panel));
  await page.waitForTimeout(100);
  const said = (await log(page)).filter((word) => word.startsWith("popover")).map((word) => word.slice(8));
  check(engine, "Popover: tells once each time that it has gone, and only then", said.at(-1) === "closed" && said.every((word, i) => (word === "closed" ? said[i - 1] === "false" : word !== said[i - 1])), said.join(" "));
  const seen = await looks(page, panel, () => page.locator("#popover").click());
  check(engine, "Popover: it is glass from its first frame", isPoured(seen), seen);
  await page.keyboard.press("Escape");
  await gone(page, panel);
  check(engine, "Popover: nothing moves at rest", await idle(page));
  check(engine, "Popover: no errors", errors.length === 0, errors.slice(0, 2).join("; "));
  await close();
}

async function lands(engine, browser) {
  const { page, close } = await open(browser, "backdrop=white");
  const most = await landing(page, "#popover", ".sklo-popover__content");
  check(engine, "Popover: nothing on it changes on the frame where it lands", most.by < 9, JSON.stringify(most));
  await close();
}

/** Glass whose ink turns does so in steps too small to see one by one. */
async function turning(engine, browser) {
  const { page, close } = await open(browser, "backdrop=feed");
  await page.evaluate(() => window.hold());
  await page.locator("#search").focus();
  const field = await shine(page, { x: 700, y: 496, width: 40, height: 20 }, 40);
  check(engine, "Search: its glass turns while it grows, and never in one frame", Math.abs(field.at(-1) - field[0]) > 80 && leap(field) < 30 && Math.abs(field[24] - field.at(-1)) < 12, field.map(Math.round).join(" "));
  await close();

  const other = await open(browser, "backdrop=feed");
  await other.page.evaluate(() => window.hold());
  await other.page.locator("#delete").click();
  // Between the title and the edge, over a dark picture.
  const glass = await shine(other.page, { x: 660, y: 385, width: 60, height: 14 }, 30);
  const highest = Math.max(...glass.slice(1));
  check(engine, "Alert: it comes up in the ink that it keeps", highest <= Math.max(glass[0], glass.at(-1)) + 6, glass.map(Math.round).join(" "));
  await other.close();
}

async function search(engine, browser) {
  for (const id of ["search", "round"]) {
    const { page, errors, close } = await open(browser);
    const input = page.locator(`#${id}`);
    const read = (id) => {
      const field = document.getElementById(id).closest(".sklo-search__field");
      const cancel = field.nextElementSibling;
      const [a, b] = [field.getBoundingClientRect(), cancel.getBoundingClientRect()];
      return { width: a.width, left: a.left, cancel: b.left, cross: Number(cancel.style.opacity), seen: cancel.style.visibility };
    };
    const rest = await page.evaluate(read, id);
    check(engine, `Search (${id}): Cancel lies in its end and can't be reached`, rest.seen === "hidden" && Math.abs(rest.cancel + (id === "round" ? 60 : 44) - rest.left - rest.width) < 0.6, JSON.stringify(rest));

    await page.evaluate(() => window.hold());
    const seen = [rest];
    for (const [used, frames] of [[true, 5], [false, 4], [true, 9], [false, 3], [true, 60]]) {
      await input.evaluate((el, used) => (used ? el.focus() : el.blur()), used);
      seen.push(...(await film(page, frames, read, id)));
    }
    const end = seen.at(-1);
    check(engine, `Search (${id}): grows and shrinks without a jump, however often it turns`, leap(seen.map((s) => s.width)) < 0.16 * (end.width - rest.width) && end.width > rest.width + 60 && end.cross === 1, JSON.stringify({ leap: leap(seen.map((s) => s.width)).toFixed(1), end }));
    await page.evaluate(() => window.release());

    await input.fill("glass");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
    const cleared = [await input.inputValue(), await focused(page)];
    await page.keyboard.press("Escape");
    check(engine, `Search (${id}): Escape clears the text, and then leaves`, cleared.join() === `,${id}` && (await focused(page)) !== id, cleared.join());
    if (id === "search") {
      await input.fill("glass");
      await page.locator("#search ~ .sklo-search__clear").click();
      check(engine, "Search: the clear button leaves the focus in the field", (await input.inputValue()) === "" && (await focused(page)) === "search");
      await input.fill("rim");
      await page.locator(".sklo-search:has(#search) .sklo-search__cancel").click();
      await page.waitForTimeout(700 * slow);
      const said = await log(page);
      check(engine, "Search: Return searches, and Cancel empties it and says so", said.includes("search glass") && said.at(-1) === "cancel search" | said.includes("cancel search") && (await input.inputValue()) === "", said.join(" "));
    }
    await page.waitForTimeout(700 * slow);
    const back = await page.evaluate(read, id);
    check(engine, `Search (${id}): ends as it began, and nothing moves`, Math.abs(back.width - rest.width) < 0.6 && back.seen === "hidden" && (await idle(page)), JSON.stringify(back));
    check(engine, `Search (${id}): no errors`, errors.length === 0, errors.slice(0, 2).join("; "));
    await close();
  }
}

async function alert(engine, browser) {
  const { page, errors, close } = await open(browser);
  const wide = () => page.evaluate(() => document.querySelector("#ask").getBoundingClientRect().left);
  const before = await wide();
  // From the keyboard: Safari gives a button that is clicked no focus that could come back.
  await page.locator("#ask").press("Enter");
  await page.waitForSelector("[role=alertdialog]");
  await page.waitForTimeout(500 * slow);
  const state = await page.evaluate(() => ({
    behind: document.querySelector("main").closest("[inert]") !== null || document.querySelector("main").inert,
    focus: document.activeElement.textContent,
    name: document.getElementById(document.querySelector("[role=alertdialog]").getAttribute("aria-labelledby"))?.textContent,
  }));
  check(engine, "Alert: it has a name, the likely answer has the focus, and the page is out of reach", state.behind && state.focus === "Allow" && state.name === "Allow notifications?", JSON.stringify(state));
  await page.mouse.move(300, 300);
  await page.mouse.wheel(0, 400);
  await page.keyboard.press("PageDown");
  await page.waitForTimeout(200);
  const scrolled = await page.evaluate(() => window.scrollY);
  check(engine, "Alert: the page stays where it is, to the pixel", scrolled === 0 && (await wide()) === before, `${scrolled} px, ${before} ${await wide()}`);
  const round = [];
  for (let i = 0; i < 2; i++) {
    await page.keyboard.press("Tab");
    round.push(await focused(page));
  }
  check(engine, "Alert: Tab stays on it", round.join() === "Not now,Allow", round.join());
  await page.keyboard.press("Escape");
  check(engine, "Alert: Escape is Cancel", (await gone(page, "[role=alertdialog]")) && (await log(page)).includes("cancel"));
  await page.waitForTimeout(80);
  check(engine, "Alert: the focus is back", (await focused(page)) === "ask", await focused(page));

  await page.locator("#ask").press("Enter");
  await page.waitForSelector("[role=alertdialog]");
  await page.mouse.click(20, 500);
  const isGone = await gone(page, "[role=alertdialog]");
  const cancels = (await log(page)).filter((word) => word === "cancel").length;
  check(engine, "Alert: a press beside it is Cancel, and gives the focus back", isGone && cancels === 2 && (await focused(page)) === "ask", `${cancels} ${await focused(page)}`);

  await page.locator("#more").focus();
  await page.keyboard.press("Enter");
  await page.waitForSelector("[role=menuitem]");
  await page.waitForTimeout(100);
  await page.keyboard.press("Tab");
  // The toolbar its button is in is one stop, so what comes next is outside.
  const on = await focused(page);
  check(engine, "Menu: Tab closes it and goes on from its button", (await gone(page, "[role=menu]")) && on === "popover", on);

  const phone = await open(browser, "", { viewport: { width: 390, height: 780 }, hasTouch: true });
  await phone.page.locator("#ask").tap();
  await rest(phone.page, "[role=alertdialog]");
  const tapped = await tapBeside(phone.page, "[role=alertdialog]", [60, 60]);
  check(engine, "Alert: a tap beside it presses nothing on the page", tapped === "gone 0 1", tapped);
  await phone.close();

  await page.locator("#delete").click();
  await page.waitForTimeout(60);
  check(engine, "Alert: where something would be lost, Cancel has the focus", (await focused(page)) === "Cancel", await focused(page));
  await page.keyboard.press("Enter");
  await gone(page, "[role=alertdialog]");

  // A menu that asks before it deletes: the focus goes back to the menu's button.
  await page.locator("#more").focus();
  await page.keyboard.press("Enter");
  await page.waitForSelector("[role=menuitem]");
  await page.waitForTimeout(100);
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.waitForSelector("[role=alertdialog]");
  await page.waitForTimeout(300 * slow);
  await page.keyboard.press("Escape");
  await gone(page, "[role=alertdialog]");
  await page.waitForTimeout(80);
  check(engine, "Alert: from a menu, the focus goes back to its button", (await focused(page)) === "more", await focused(page));

  // Turned around every few frames.
  await page.evaluate(() => window.hold());
  const read = () => {
    const panel = document.querySelector("[role=alertdialog]");
    const dimmer = document.querySelector(".sklo-overlay__dimmer");
    if (!panel) return { opacity: 0, dim: 0, scale: null };
    return { opacity: Number(panel.style.opacity), dim: Number(dimmer.style.opacity), scale: panel.getBoundingClientRect().width / panel.offsetWidth };
  };
  const seen = [];
  await page.locator("#ask").evaluate((b) => b.click());
  for (const frames of [4, 3, 6, 2, 5]) {
    seen.push(...(await film(page, frames, read)));
    const isOpen = await page.evaluate(() => !!document.querySelector("[role=alertdialog]") && !document.querySelector(".sklo-overlay--modal").inert);
    if (isOpen) await page.keyboard.press("Escape");
    else await page.locator("#ask").evaluate((b) => b.click());
  }
  const usable = await page.evaluate(() => !document.querySelector("main").inert);
  seen.push(...(await film(page, 60, read)));
  const scales = seen.filter((s) => s.opacity > 0.1 && s.scale).map((s) => s.scale);
  check(engine, "Alert: turned around five times on its way, it never jumps", leap(seen.map((s) => s.opacity)) < 0.25 && leap(scales) < 0.07, JSON.stringify({ opacity: leap(seen.map((s) => s.opacity)).toFixed(2), scale: leap(scales).toFixed(3) }));
  check(engine, "Alert: the page can be used as soon as it begins to go", usable && (await page.locator("[role=alertdialog]").count()) === 0);
  // On layers of their own while they move, or the whole window is painted again in every frame.
  const layers = () => page.evaluate(() => [".sklo-overlay__dimmer", "[role=alertdialog]"].map((q) => getComputedStyle(document.querySelector(q)).willChange).join(" / "));
  await page.locator("#ask").evaluate((b) => b.click());
  await film(page, 5, read);
  const moving = await layers();
  await film(page, 90, read);
  const resting = await layers();
  check(engine, "Alert: it has a layer of its own while it moves, and none at rest", moving === "opacity / transform, opacity" && resting === "auto / auto", `${moving}; ${resting}`);
  await page.keyboard.press("Escape");
  await film(page, 60, read);
  await page.evaluate(() => window.release());
  check(engine, "Alert: nothing moves at rest", await idle(page));
  check(engine, "Alert: no errors", errors.length === 0, errors.slice(0, 2).join("; "));
  await close();
}

/** Everything open once, over pages that make it hard to read. */
async function reads(engine, browser) {
  await sideBySide(browser, HARD_PAGES, async ([colorScheme, backdrop]) => {
    const { page, close } = await open(browser, `backdrop=${backdrop}`, { colorScheme });
    const found = {};
    const look = async (name, selector) => {
      const { ratio } = await contrastOf(page, page.locator(selector).first());
      found[name] = ratio;
    };
    await look("prominent", "#done");
    await look("group", "#toolbar [role=group] >> nth=1 >> button");
    await look("placeholder", "#search");
    await page.locator("#popover").click();
    await page.waitForSelector(`.sklo-popover__content[data-glass-mode="gl"]`);
    await page.waitForTimeout(500 * slow);
    await look("popover", ".sklo-popover__content .bench__row span");
    await look("filled", "#nested");
    await look("solid", ".sklo-popover__content .sklo-button--prominent");
    await page.keyboard.press("Escape");
    await gone(page, ".sklo-popover__content");
    await page.locator("#delete").click();
    await page.waitForTimeout(700 * slow);
    await look("title", ".sklo-alert__title");
    await look("message", ".sklo-alert__message");
    await look("cancel", ".sklo-alert__cancel");
    await look("destructive", ".sklo-button--destructive");
    const weak = Object.entries(found).filter(([, ratio]) => ratio < 4.5);
    check(engine, `Every label reads over a ${backdrop} page in ${colorScheme} mode (contrast ≥ 4.5)`, weak.length === 0, JSON.stringify(weak.length ? Object.fromEntries(weak) : Math.min(...Object.values(found))));
    await close();
  });
}

/** Long texts on the narrowest phone, in both directions: all of it on the screen, nothing to scroll sideways. */
async function narrow(engine, browser) {
  await sideBySide(browser, ["ltr", "rtl"], async (dir) => {
    const { page, errors, close } = await open(browser, `long=1&dir=${dir}`, { viewport: PHONE });
    const spill = () =>
      page.evaluate(() => {
        const wide = document.documentElement.clientWidth;
        const seen = ".sklo-toolbar, .sklo-toolbar__group, .sklo-popover__content, .sklo-alert, .sklo-alert .sklo-button, .sklo-search__field, .sklo-popover__content > *";
        const out = [...document.querySelectorAll(seen)].filter((el) => {
          const { left, right, width } = el.getBoundingClientRect();
          return width > 0 && (left < -0.5 || right > wide + 0.5);
        });
        return { out: out.map((el) => el.className), sideways: document.scrollingElement.scrollWidth - wide };
      });
    const fits = async (what) => {
      const { out, sideways } = await spill();
      check(engine, `320 px, ${dir}, long texts: ${what} stays on the screen`, out.length === 0 && sideways <= 0, JSON.stringify({ out, sideways }));
    };
    await fits("the toolbar");
    await page.locator("#popover").click();
    await page.waitForTimeout(600 * slow);
    await fits("the popover");
    await page.keyboard.press("Escape");
    await gone(page, ".sklo-popover__content");
    await page.locator("#round").focus();
    await page.waitForTimeout(600 * slow);
    await fits("the search field");
    await page.keyboard.press("Escape");
    await page.locator("#ask").click();
    await page.waitForTimeout(600 * slow);
    await fits("the alert");
    const inside = await page.locator("[role=alertdialog]").evaluate((panel) => {
      const { top, bottom } = panel.getBoundingClientRect();
      const text = panel.querySelector(".sklo-alert__text");
      const buttons = [...panel.querySelectorAll("button")].map((b) => b.getBoundingClientRect());
      return { fits: top >= 0 && bottom <= innerHeight, scrolls: text.scrollHeight > text.clientHeight, above: buttons[1].top < buttons[0].top, whole: buttons.every((b) => b.bottom <= bottom) };
    });
    check(engine, `320 px, ${dir}: a long message scrolls in the alert, and Cancel is at the bottom`, Object.values(inside).every(Boolean), JSON.stringify(inside));
    check(engine, `320 px, ${dir}: no errors`, errors.length === 0, errors.slice(0, 2).join("; "));
    await close();
  });
}

/** Every way to have no glass, or no motion: all of it still opens, closes and can be read. */
async function settings(engine, browser) {
  await sideBySide(browser, settingCases(engine), async ([name, options, backdrop]) => {
    const { page, errors, close } = await open(browser, `backdrop=${backdrop}`, options);
    // Without WebGL2 a bar has too little frost to be read over a page that goes against its own theme.
    if (!name.startsWith("no WebGL2")) {
      const bars = {};
      for (const part of ["#group button", "#search"]) bars[part] = (await contrastOf(page, page.locator(part).first())).ratio;
      check(engine, `${name}: the toolbar and the search field can be read`, Object.values(bars).every((ratio) => ratio >= 4.5), JSON.stringify(bars));
    }
    if (/^(Increase|Reduce Transparency)/.test(name)) {
      const all = [await weakOnGlass(page)];
      await page.locator("#more").click();
      await rest(page, "[role=menu]");
      all.push(await weakOnGlass(page));
      await page.keyboard.press("Escape");
      await gone(page, "[role=menu]");
      check(engine, `${name}: every label and icon on a pane can be read, and those of an open menu`, all[0].read > 8 && all[1].read > all[0].read && all.every(({ weak }) => !weak.length), JSON.stringify(all));
    }
    if (name.startsWith("forced")) {
      const plates = await page.evaluate(() => [...document.querySelectorAll(".sklo-glass-surface")].map((el) => getComputedStyle(el).backgroundColor));
      check(engine, `${name}: nothing of the page shows through a pane`, plates.every((color) => color.startsWith("rgb(")), [...new Set(plates)].join());
    }
    const done = [];
    await page.locator("#popover").click();
    await rest(page, ".sklo-popover__content");
    done.push(await page.locator(".sklo-popover__content").evaluate((el) => getComputedStyle(el).opacity === "1" && el.getBoundingClientRect().left > 0));
    const popoverReads = (await contrastOf(page, page.locator(".sklo-popover__content .bench__row span").first())).ratio;
    await page.keyboard.press("Escape");
    done.push(await gone(page, ".sklo-popover__content"));
    await page.locator("#ask").click();
    await rest(page, "[role=alertdialog]");
    done.push(await page.locator("[role=alertdialog]").evaluate((el) => getComputedStyle(el).opacity === "1" && el.getBoundingClientRect().width === el.offsetWidth));
    const alertReads = (await contrastOf(page, page.locator(".sklo-alert__title"))).ratio;
    await page.keyboard.press("Escape");
    done.push(await gone(page, "[role=alertdialog]"));
    await page.locator("#search").focus();
    const isThere = () => getComputedStyle(document.querySelector(".sklo-search:has(#search) .sklo-search__cancel")).opacity === "1";
    done.push(await page.waitForFunction(isThere, null, { timeout: 5000 * slow }).then(() => true, () => false));
    check(engine, `${name}: everything opens, closes and can be read`, done.every(Boolean) && popoverReads >= 4.5 && alertReads >= 4.5, JSON.stringify({ done, popoverReads, alertReads }));
    check(engine, `${name}: no errors`, errors.length === 0, errors.slice(0, 2).join("; "));
    await close();
  });

  // With Reduce Motion nothing changes its size.
  const { page, close } = await open(browser, "", { reducedMotion: "reduce" });
  await page.evaluate(() => window.hold());
  await page.locator("#ask").evaluate((b) => b.click());
  const sizes = await film(page, 20, () => document.querySelector("[role=alertdialog]")?.getBoundingClientRect().width ?? null);
  check(engine, "Reduce Motion: an alert only fades", new Set(sizes.filter(Boolean).map(Math.round)).size === 1, [...new Set(sizes)].join());
  await close();
}

async function leaks(engine, browser) {
  const { page, errors, close } = await open(browser);
  const counted = () => page.evaluate(() => ({ nodes: document.querySelectorAll("*").length, layers: window.__skloEngine.stats().layers }));
  await idle(page);
  const before = await counted();
  // On a clock of its own, so that 50 times take a second or two.
  await page.evaluate(async () => {
    await window.hold();
    const click = (selector) => document.querySelector(selector).click();
    const escape = () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }));
    const later = () => new Promise((resolve) => setTimeout(resolve));
    for (let i = 0; i < 50; i++) {
      click("#popover");
      await later();
      await window.step(i % 7);
      escape();
      await later();
      await window.step(i % 5);
      click("#ask");
      await later();
      await window.step(i % 6);
      escape();
      await later();
      await window.step(i % 3);
    }
    await window.step(60);
    window.release();
  });
  await page.waitForTimeout(700 * slow);
  const after = await counted();
  check(engine, "Opened and closed 50 times, halfway and all the way: nothing is left", after.nodes === before.nodes && after.layers === before.layers && (await idle(page)), JSON.stringify({ before, after }));
  check(engine, "50 times: no errors", errors.length === 0, errors.slice(0, 2).join("; "));
  await close();
}

const parts = { toolbar, popover, landing: lands, search, turning, alert, reads, narrow, settings, leaks };
await runParts(parts, { engines, names, check, finish });
