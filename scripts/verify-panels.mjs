// Sheet and action sheet in real browsers, on the public page /lab/panels. They are pulled, thrown,
// caught again and turned around as they move, used from the keyboard, and looked at with every accessibility
// setting.
//
//  Sheet: goes with the finger, on to where it is thrown, and back if its owner keeps it; what is on it scrolls
//         only once it is up; the page behind can't be used, and can the moment it leaves.
//  Action sheet: pours out of its button, what destroys comes first and Cancel last, and Cancel has the focus.
//
// Usage: BASE_URL=http://127.0.0.1:3010 node scripts/verify-panels.mjs [chrome-srgb chrome-p3 webkit firefox]

import { createReport, engines } from "./lib/browsers.mjs";
import { HARD_PAGES, PHONE, film, focused, gone, idle, landing, leap, log, isPoured, looks, openBench, rest, runParts, settingCases, sideBySide, slow, tapBeside } from "./lib/bench.mjs";
import { contrastOf } from "./lib/contrast.mjs";
import { apart } from "./lib/pixels.mjs";

const names = process.argv.slice(2).length ? process.argv.slice(2) : ["chrome-srgb", "webkit", "firefox"];
const { check, finish } = createReport("verify-panels");
const open = (browser, query, options) => openBench(browser, "/lab/panels", "#sheet", query, options);

const HAND = { viewport: { width: 390, height: 780 }, hasTouch: true };
const SHEET = ".sklo-sheet";
const box = (page, selector = SHEET) =>
  page.evaluate((q) => {
    const at = document.querySelector(q)?.getBoundingClientRect();
    return at ? { left: at.left, top: at.top, right: at.right, bottom: at.bottom, width: at.width, height: at.height } : null;
  }, selector);
const tops = () => document.querySelector(".sklo-sheet")?.getBoundingClientRect().top ?? innerHeight;
const press = (page, selector) => page.locator(selector).evaluate((element) => element.click());
const near = (a, b, by = 1) => Math.abs(a - b) <= by;

/** Until a panel that was opened with the clock stopped has its glass, with which it sets out. */
async function made(page) {
  for (let i = 0; i < 100; i++) {
    if (await page.evaluate(() => !!document.querySelector(".sklo-sheet")?.dataset.glassMode)) return;
    await page.waitForTimeout(20);
    await page.evaluate(() => window.step(1));
  }
}

/** Opens a sheet on the page's own clock and lets it come to rest. */
async function up(page, which) {
  await page.evaluate(() => window.hold());
  await press(page, `#${which}`);
  await page.waitForSelector(SHEET);
  return film(page, 100, tops);
}

/** Lets some ms go by, on the page's own clock too if that stands still. */
async function pause(page, ms) {
  await page.waitForTimeout(ms);
  await film(page, Math.ceil((ms * 60) / 1000), tops);
}

/**
 * Moves the mouse, or in Chrome a finger, from `x`, `y` by `dy` px in steps of a frame each. Lets go unless it `stays`. If it stands
 * `still` for some ms before that, it throws nothing, and otherwise it lets go right after its last step.
 */
async function pull(page, x, y, dy, { frames = 10, finger = null, stays = false, still = 0 } = {}) {
  const seen = [];
  const touch = (type, at) =>
    finger.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y: at }] });
  if (finger) await touch("touchStart", y);
  else {
    await page.mouse.move(x, y);
    await page.mouse.down();
  }
  for (let i = 1; i <= frames; i++) {
    const at = y + (dy * i) / frames;
    if (finger) await touch("touchMove", at);
    else await page.mouse.move(x, at);
    if (i < frames || stays || still) seen.push(...(await film(page, 1, tops)));
  }
  if (still) await pause(page, still);
  if (stays) return seen;
  if (finger) await touch("touchEnd", 0);
  else await page.mouse.up();
  return seen;
}

async function sheet(engine, browser) {
  const { page, errors, close } = await open(browser, "", HAND);
  const rose = await up(page, "sheet");
  const state = await page.evaluate(() => {
    const panel = document.querySelector(".sklo-sheet");
    return {
      role: panel.getAttribute("role"),
      name: document.getElementById(panel.getAttribute("aria-labelledby"))?.textContent,
      behind: document.querySelector("main").inert,
      focus: panel.contains(document.activeElement),
    };
  });
  check(engine, "Sheet: it is a dialog with a name, has the focus, and the page is out of reach", state.role === "dialog" && state.name === "Notes" && state.behind && state.focus, JSON.stringify(state));
  const half = await box(page);
  check(engine, "Sheet: at half the window it lies inside its edges", near(half.height, 390) && near(half.left, 8) && near(half.right, 382) && near(half.bottom, 772), JSON.stringify(half));
  check(engine, "Sheet: comes up in one movement", leap(rose) < 75 && rose.at(-1) === rose.at(-10), rose.slice(0, 24).map(Math.round).join(" "));

  // With its handle.
  const handle = page.locator(".sklo-sheet__handle");
  const expanded = () => handle.getAttribute("aria-expanded");
  const before = await expanded();
  await handle.evaluate((element) => element.click());
  await film(page, 100, tops);
  const full = await box(page);
  check(engine, "Sheet: at full height it reaches the edges of the window, and its lower corners are past them", near(full.left, 0) && near(full.right, 390) && near(full.top, 10) && full.bottom >= 780 + 30, JSON.stringify(full));
  check(engine, "Sheet: the handle says whether it is all the way up", before === "false" && (await expanded()) === "true", `${before} ${await expanded()}`);
  await handle.focus();
  await page.keyboard.press("ArrowDown");
  await film(page, 100, tops);
  const lowered = await box(page);
  check(engine, "Sheet: the arrow keys on the handle do so too", near(lowered.height, 390), `${lowered.height}`);
  check(engine, "Sheet: says which height it goes to", (await log(page)).join() === "detent large,detent medium", (await log(page)).join());

  // Pulled by its title.
  const { top } = lowered;
  let seen = await pull(page, 195, top + 40, -120, { frames: 8, stays: true });
  check(engine, "Sheet: goes with the finger, px by px, once that has gone 8 px", near(seen.at(-1), top - 112), `${top} ${seen.at(-1)}`);
  await pause(page, 150);
  await page.mouse.up();
  let back = await film(page, 90, tops);
  check(engine, "Sheet: let go near a height, it goes back there", near(back.at(-1), top) && leap([seen.at(-1), ...back]) < 40, back.slice(0, 14).map(Math.round).join(" "));
  seen = await pull(page, 195, top + 40, -90, { frames: 3 });
  back = await film(page, 90, tops);
  check(engine, "Sheet: thrown up, it goes all the way", near(back.at(-1), 10), `${back.at(-1)}`);
  check(engine, "Sheet: and goes on as fast as it was thrown", back[0] - seen.at(-1) < 0 && leap([...seen, ...back]) < 110, [...seen, "|", ...back.slice(0, 8)].map((v) => (v === "|" ? v : Math.round(v))).join(" "));
  seen = await pull(page, 195, 62, -58, { frames: 6, stays: true });
  check(engine, "Sheet: past the top it gives a little, and no more", seen.at(-1) < 0 && seen.at(-1) > -40, `${seen.at(-1)}`);
  await pause(page, 150);
  await page.mouse.up();
  await film(page, 60, tops);

  // A press on a button that turns into a pull is no click.
  await pull(page, 36, 50, 60, { frames: 6, still: 150 });
  await film(page, 60, tops);
  check(engine, "Sheet: a pull that sets out from a button doesn't press it", (await page.locator(SHEET).count()) === 1 && !(await log(page)).includes("sheet false"), (await log(page)).join());

  // Down, and gone.
  seen = await pull(page, 195, 50, 500, { frames: 3 });
  const usable = await page.evaluate(() => !document.querySelector("main").inert);
  back = await film(page, 60, tops);
  check(engine, "Sheet: thrown down hard, it leaves", (await page.locator(SHEET).count()) === 0 && [...seen, ...back].filter((t) => t < 780).every((t, i, all) => i === 0 || t >= all[i - 1]), [...seen, ...back].slice(0, 14).map(Math.round).join(" "));
  check(engine, "Sheet: the page can be used as soon as it begins to go", usable);
  check(engine, "Sheet: it tells that it has gone, once", (await log(page)).filter((word) => word === "sheet closed").length === 1);

  await up(page, "sheet");
  await page.evaluate(() => window.release());
  const tapped = await tapBeside(page, SHEET, [195, 200]);
  check(engine, "Sheet: a tap beside it closes it, and presses nothing on the page", tapped === "gone 0 1", tapped);
  await up(page, "sheet");
  const anew = await box(page);
  check(engine, "Sheet: opened anew it is at its first height, though it was at full height before", near(anew.height, 390), JSON.stringify(anew));
  await handle.evaluate((element) => element.click());
  await film(page, 100, tops);
  await page.keyboard.press("Escape");
  await film(page, 5, tops);
  await press(page, "#sheet");
  await film(page, 100, tops);
  check(engine, "Sheet: opened again on its way out, it goes back to the height it had", near((await box(page)).top, 10), JSON.stringify(await box(page)));
  await page.evaluate(() => window.release());
  check(engine, "Sheet: nothing moves at rest", await idle(page));
  check(engine, "Sheet: no errors", errors.length === 0, errors.slice(0, 2).join("; "));
  await close();
}

/** Turned around on its way, by keys, clicks and the finger. */
async function turned(engine, browser) {
  const { page, errors, close } = await open(browser, "", HAND);
  await page.evaluate(() => window.hold());
  const seen = [];
  await press(page, "#sheet");
  for (const frames of [5, 4, 7, 3, 6, 2]) {
    seen.push(...(await film(page, frames, tops)));
    const isOpen = await page.evaluate(() => !!document.querySelector(".sklo-sheet") && !document.querySelector(".sklo-overlay--modal").inert);
    if (isOpen) await page.keyboard.press("Escape");
    else await press(page, "#sheet");
  }
  seen.push(...(await film(page, 80, tops)));
  check(engine, "Sheet: turned around six times on its way, it never jumps", leap(seen) < 75, `${leap(seen).toFixed(0)}: ${seen.slice(0, 34).map(Math.round).join(" ")}`);

  // Caught as it comes up, held, and let go.
  if ((await page.locator(SHEET).count()) === 0) await press(page, "#sheet");
  await film(page, 100, tops);
  await page.keyboard.press("Escape");
  await film(page, 60, tops);
  await press(page, "#sheet");
  await made(page);
  await film(page, 6, tops);
  const caught = await page.evaluate(tops);
  const held = await pull(page, 195, caught + 40, -30, { frames: 6, stays: true });
  check(engine, "Sheet: caught on its way up, it stays under the finger", near(held.at(-1), caught - 30) && leap([caught, ...held]) < 6, [caught, ...held].map(Math.round).join(" "));
  await pause(page, 150);
  await page.mouse.up();
  const on = await film(page, 90, tops);
  check(engine, "Sheet: and goes on from there", leap([held.at(-1), ...on]) < 75, on.slice(0, 12).map(Math.round).join(" "));
  check(engine, "Sheet: turned around: no errors", errors.length === 0, errors.slice(0, 2).join("; "));
  await close();
}

/** What is on it scrolls once it is all the way up, and pulls it down from its own top. */
async function scrolling(engine, browser) {
  const { page, errors, close } = await open(browser, "", HAND);
  await up(page, "sheet");
  const scrolled = () => page.evaluate(() => document.querySelector(".sklo-sheet__content").scrollTop);
  if (engine.startsWith("chrome")) {
    const finger = await page.context().newCDPSession(page);
    await pull(page, 100, 700, -300, { frames: 12, finger, still: 150 });
    await film(page, 60, tops);
    check(engine, "Sheet: a finger on its text pulls it up before anything scrolls", near((await box(page)).top, 10) && (await scrolled()) === 0, `${(await box(page)).top} ${await scrolled()}`);
    await page.evaluate(() => window.release());
    await pull(page, 100, 700, -300, { frames: 12, finger, still: 150 });
    await page.waitForTimeout(500);
    const far = await scrolled();
    check(engine, "Sheet: and from there on the text scrolls", far > 200 && near((await box(page)).top, 10), `${far} ${(await box(page)).top}`);
    await pull(page, 100, 300, 100, { frames: 8, finger, still: 150 });
    await page.waitForTimeout(500);
    check(engine, "Sheet: back down, the text goes first", (await scrolled()) < far && near((await box(page)).top, 10), `${await scrolled()} ${(await box(page)).top}`);
    await page.evaluate(() => (document.querySelector(".sklo-sheet__content").scrollTop = 0));
    await page.waitForTimeout(200);
    await pull(page, 100, 300, 330, { frames: 12, finger, still: 150 });
    await page.waitForTimeout(900);
    check(engine, "Sheet: from the top of the text the finger pulls the sheet", near((await box(page)).height, 390), `${(await box(page)).height}`);
    // A slider goes where the finger goes, and the sheet stays.
    const before = await box(page);
    const slider = await box(page, ".sklo-sheet [role=slider]");
    await pull(page, slider.left + 10, (slider.top + slider.bottom) / 2, -120, { frames: 6, finger, still: 150 });
    await page.waitForTimeout(500);
    check(engine, "Sheet: a finger on a slider leaves the sheet where it is", near((await box(page)).top, before.top), `${before.top} ${(await box(page)).top}`);
  } else {
    await page.evaluate(() => window.release());
    await page.locator(".sklo-sheet__handle").evaluate((element) => element.click());
    await page.waitForTimeout(900 * slow);
    // WebKit has no wheel on a page for phones.
    await page.locator(".sklo-sheet__content").evaluate((content) => (content.scrollTop = 200));
    check(engine, "Sheet: its text scrolls at full height", (await scrolled()) === 200);
  }
  check(engine, "Sheet: scrolling: no errors", errors.length === 0, errors.slice(0, 2).join("; "));
  await close();
}

/** Its owner decides whether it closes, and at which height it is. */
async function kept(engine, browser) {
  const { page, errors, close } = await open(browser, "", HAND);
  await up(page, "kept");
  const start = await box(page);
  // Not out of the window: Firefox wouldn't hear of it.
  await pull(page, 195, start.top + 40, 770 - start.top - 40, { frames: 3 });
  const back = (await film(page, 100, tops)).map((at) => Math.min(at, 780));
  check(engine, "Kept sheet: pulled away, it comes back", near(back.at(-1), start.top) && leap(back) < 100, back.slice(0, 16).map(Math.round).join(" "));
  check(engine, "Kept sheet: and its owner is asked, once", (await page.locator("[role=alertdialog]").count()) === 1);
  await page.evaluate(() => window.release());
  await page.waitForTimeout(500 * slow);
  const inside = () => page.evaluate(() => document.querySelector("[role=alertdialog]")?.contains(document.activeElement) ?? false);
  check(engine, "Kept sheet: the alert over it has the focus", await inside(), await focused(page));
  await page.keyboard.press("Escape");
  check(engine, "Kept sheet: Escape closes the alert and not the sheet", (await gone(page, "[role=alertdialog]")) && (await page.locator(SHEET).count()) === 1);
  check(engine, "Kept sheet: and the focus is back on it", await page.evaluate(() => document.querySelector(".sklo-sheet").contains(document.activeElement)), await focused(page));
  await page.keyboard.press("Escape");
  await page.waitForSelector("[role=alertdialog]");
  await page.waitForTimeout(400 * slow);
  await page.locator("[role=alertdialog] .sklo-button--destructive").click();
  check(engine, "Kept sheet: thrown away, both are gone", (await gone(page, SHEET)) && (await gone(page, "[role=alertdialog]")));
  check(engine, "Kept sheet: no errors", errors.length === 0, errors.slice(0, 2).join("; "));
  await close();
}

const ASK = ".sklo-action-sheet";

/** The choices an action has: they come out of its button, and the page around stays in use. */
async function ask(engine, browser) {
  const { page, errors, close } = await open(browser);
  await page.locator("#ask").press("Enter");
  await page.waitForSelector(`${ASK}[data-glass-mode="gl"]`);
  await rest(page, ASK);
  const state = await page.evaluate((q) => {
    const panel = document.querySelector(q);
    const say = (by) => document.getElementById(panel.getAttribute(by))?.textContent;
    return {
      role: panel.getAttribute("role"),
      name: say("aria-labelledby"),
      more: say("aria-describedby"),
      buttons: [...panel.querySelectorAll("button")].map((button) => button.textContent).join(),
      focus: document.activeElement.textContent,
      isModal: document.querySelector("main").inert,
    };
  }, ASK);
  check(engine, "Action sheet: it has a name, what destroys comes first and Cancel last", state.role === "dialog" && state.name === "Keep this draft?" && state.more === "It has not been sent yet." && state.buttons === "Delete draft,Save draft,Cancel", JSON.stringify(state));
  check(engine, "Action sheet: opened from the keyboard, Cancel has the focus, and the page stays in use", state.focus === "Cancel" && !state.isModal, JSON.stringify(state));
  await page.keyboard.press("Enter");
  check(engine, "Action sheet: Cancel does nothing but close it", (await gone(page, ASK)) && (await log(page)).join() === "ask true,ask false,ask closed" && (await focused(page)) === "ask", (await log(page)).join());

  // Turned around on its way, by its button and by Escape.
  const { x, y, width, height } = await page.locator("#ask").boundingBox();
  for (let i = 0; i < 5; i++) {
    await page.mouse.click(x + width / 2, y + height / 2);
    await page.waitForTimeout(60);
  }
  await page.waitForSelector(`${ASK}[data-glass-mode="gl"]`);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(50);
  await page.locator("#ask").click();
  await page.waitForSelector(`${ASK}[data-glass-mode="gl"]`);
  check(engine, "Action sheet: five presses and an Escape on its way later there is one", (await page.locator(ASK).count()) === 1 && (await page.locator("#ask").getAttribute("aria-expanded")) === "true");
  await page.locator(`${ASK} .sklo-button--destructive`).click();
  check(engine, "Action sheet: a choice is made and closes it", (await gone(page, ASK)) && (await log(page)).filter((word) => word === "delete").length === 1);
  await page.locator("#ask").click();
  await page.waitForSelector(`${ASK}[data-glass-mode="gl"]`);
  await page.mouse.click(30, 700);
  check(engine, "Action sheet: a press beside it is Cancel", await gone(page, ASK));
  const seen = await looks(page, ASK, () => page.locator("#ask").click());
  check(engine, "Action sheet: it is glass from its first frame", isPoured(seen), seen);
  await page.keyboard.press("Escape");
  await gone(page, ASK);

  // On a sheet.
  await page.locator("#sheet").click();
  await rest(page, SHEET);
  await page.locator("#last").scrollIntoViewIfNeeded();
  await page.locator("#last").click();
  await page.waitForSelector(`${ASK}[data-glass-mode="gl"]`);
  const over = await page.evaluate((q) => {
    const at = document.querySelector(q).getBoundingClientRect();
    return at.top >= 0 && at.bottom <= innerHeight && document.elementFromPoint((at.left + at.right) / 2, at.top + 20)?.closest(q) !== null;
  }, ASK);
  await page.keyboard.press("Escape");
  check(engine, "Action sheet: on a sheet it lies above that, and Escape closes only it", over && (await gone(page, ASK)) && (await page.locator(SHEET).count()) === 1, String(over));
  await page.keyboard.press("Escape");
  await gone(page, SHEET);
  check(engine, "Action sheet: nothing moves at rest", await idle(page));
  check(engine, "Action sheet: no errors", errors.length === 0, errors.slice(0, 2).join("; "));
  await close();

  for (const [colorScheme, backdrop] of [["light", "white"], ["light", "feed"], ["dark", "white"]]) {
    const other = await open(browser, `backdrop=${backdrop}`, { colorScheme });
    const most = await landing(other.page, "#ask", ASK);
    // Firefox draws the page's text a pixel narrower than the picture's at 1x, which comes to 13. A colour that jumps comes to 25 and more.
    check(engine, `Action sheet: nothing on it changes on the frame where it lands (${colorScheme}, ${backdrop})`, most.by < 16, JSON.stringify(most));
    await other.close();
  }
}

/** On a wide window it is a card in the middle, and used with keys and a mouse. */
async function wide(engine, browser) {
  const { page, errors, close } = await open(browser);
  const shift = () => page.evaluate(() => document.querySelector("#sheet").getBoundingClientRect().left);
  const before = await shift();
  await page.locator("#sheet").press("Enter");
  await page.waitForSelector(SHEET);
  await rest(page, SHEET);
  const card = await box(page);
  check(engine, "Wide sheet: a card in the middle of the window", near(card.left + card.right, 1280) && near(card.width, 560) && near(card.top + card.bottom, 860, 2), JSON.stringify(card));
  check(engine, "Wide sheet: the page doesn't shift", (await shift()) === before, `${before} ${await shift()}`);
  // Round and round, and never out.
  const stops = [];
  for (let i = 0; i < 24; i++) {
    await page.keyboard.press("Tab");
    stops.push(await page.evaluate(() => document.querySelector(".sklo-sheet").contains(document.activeElement) && document.activeElement.checkVisibility?.() !== false));
  }
  check(engine, "Wide sheet: Tab stays on it", stops.every(Boolean), stops.map(Number).join(""));
  // Text can be selected, and that is no pull. Tab may have scrolled away from it.
  await page.locator(".sklo-sheet__page p").first().evaluate((p) => {
    for (let around = p.parentElement; around; around = around.parentElement) around.scrollTop = 0;
  });
  const text = await box(page, ".sklo-sheet__page p");
  await page.mouse.move(text.left + 10, text.top + 10);
  await page.mouse.down();
  await page.mouse.move(text.left + 200, text.top + 60, { steps: 6 });
  await page.mouse.up();
  const picked = await page.evaluate(() => getSelection().toString().length);
  check(engine, "Wide sheet: a mouse selects its text", picked > 10 && near((await box(page)).top, card.top), `${picked}`);
  await page.locator("#font").click();
  await page.waitForSelector("[role=menu]");
  await page.waitForSelector('[role=menu][data-glass-mode="gl"]');
  await rest(page, "[role=menu]");
  const over = await page.evaluate(() => {
    const at = document.querySelector("[role=menu]").getBoundingClientRect();
    return document.elementFromPoint((at.left + at.right) / 2, (at.top + at.bottom) / 2)?.closest("[role=menu]") !== null;
  });
  check(engine, "Wide sheet: a menu on it opens above it", over);
  await page.keyboard.press("Escape");
  check(engine, "Wide sheet: Escape closes the menu and not the sheet", (await gone(page, "[role=menu]")) && (await page.locator(SHEET).count()) === 1);
  await page.keyboard.press("Escape");
  check(engine, "Wide sheet: Escape closes it, and the focus goes back to what opened it", (await gone(page, SHEET)) && (await focused(page)) === "sheet", await focused(page));
  await page.locator("#sheet").click();
  await rest(page, SHEET);
  await page.mouse.click(40, 400);
  check(engine, "Wide sheet: a click beside it closes it", await gone(page, SHEET));
  check(engine, "Wide sheet: no errors", errors.length === 0, errors.slice(0, 2).join("; "));
  await close();
}

/**
 * From what was clicked on a panel, Shift+Tab goes to the stop before it, and Tab from the last one to the first.
 * In WebKit a click on a button leaves the focus on the panel, and a click on text does everywhere.
 */
async function tabKey(engine, browser) {
  const PANELS = [
    ["Sheet", "/lab/panels", "#sheet", SHEET, [["text=Notes", "Close"], ["text=Done", "Close"], ["#font", "find"], ["#last", "Name"], ["#last", "Close", "Tab"]]],
    ["Action sheet", "/lab/panels", "#ask", ASK, [["text=Save draft", "Delete draft"], ["text=Cancel", "Save draft"], ["text=Cancel", "Delete draft", "Tab"]]],
    // Between the field and the first heading is the field's Cancel, which can't be seen, and is no stop.
    ["Sidebar", "/lab/panels", "#nav", "#nav-panel", [["text=Library", "nav-find"], ["text=Empty bin", "Archive"], ["text=Help", "nav-find", "Tab"]]],
    ["Popover", "/lab/components", "#popover", "#popover-panel", [["text=Done", "nested"], ["text=Done", "Offline", "Tab"]]],
    ["Alert", "/lab/components", "#ask", "[role=alertdialog]", [["text=Allow >> nth=-1", "Not now"], ["text=Allow >> nth=-1", "Not now", "Tab"]]],
  ];
  await sideBySide(browser, PANELS, async ([name, path, opener, panel, ways]) => {
    const { page, errors, close } = await openBench(browser, path, opener);
    await page.locator(opener).click();
    await rest(page, panel);
    // Or the panel would close.
    await page.evaluate(() => window.addEventListener("click", (event) => (event.preventDefault(), event.stopImmediatePropagation()), true));
    const wrong = [];
    for (const [from, right, key = "Shift+Tab"] of ways) {
      await page.locator(`${panel} >> ${from}`).first().click();
      await page.keyboard.press(key);
      const to = await focused(page);
      if (to !== right) wrong.push(`${key} from ${from}: ${to.slice(0, 20)}, not ${right}`);
    }
    check(engine, `${name}: after a click on it, Shift+Tab goes to what is before that, and Tab goes round`, wrong.length === 0, wrong.join("; "));
    check(engine, `${name}: no errors with the Tab key`, errors.length === 0, errors[0]);
    await close();
  });
}

/** Everything on it can be read, at both heights, and what lies on it sees it and not the page. */
async function reads(engine, browser) {
  await sideBySide(browser, HARD_PAGES, async ([colorScheme, backdrop]) => {
    const { page, close } = await open(browser, `backdrop=${backdrop}`, { ...HAND, colorScheme });
    const found = {};
    const look = async (name, selector) => (found[name] = (await contrastOf(page, page.locator(selector).first())).ratio);
    await page.locator("#ask").click();
    await page.waitForSelector(`${ASK}[data-glass-mode="gl"]`);
    await rest(page, ASK);
    await look("ask title", `${ASK} .sklo-alert__title`);
    await look("ask message", `${ASK} .sklo-alert__message`);
    await look("destructive", `${ASK} .sklo-button--destructive`);
    await look("cancel", `${ASK} .sklo-alert__cancel`);
    await page.keyboard.press("Escape");
    await gone(page, ASK);
    await press(page, "#sheet");
    await rest(page, SHEET);
    const every = async (at) => {
      await look(`${at} title`, ".sklo-sheet__title");
      await look(`${at} text`, ".sklo-sheet .bench__row span");
      await look(`${at} button`, "#font");
      await look(`${at} solid`, ".sklo-sheet__action .sklo-button");
    };
    await every("half");
    await press(page, ".sklo-sheet__handle");
    await rest(page, SHEET);
    await every("full");
    await look("full paragraph", ".sklo-sheet__page p");
    const own = await page.evaluate(() => document.querySelector(".sklo-sheet").dataset.fg);
    await page.locator("#font").click();
    await page.waitForSelector('[role=menu][data-glass-mode="gl"]');
  await rest(page, "[role=menu]");
    await look("menu on it", "[role=menuitem]");
    const above = await page.evaluate(() => document.querySelector("[role=menu]").dataset.fg);
    const weak = Object.entries(found).filter(([, ratio]) => ratio < 4.5);
    check(engine, `Every label reads over a ${backdrop} page in ${colorScheme} mode (contrast ≥ 4.5)`, weak.length === 0, JSON.stringify(weak.length ? Object.fromEntries(weak) : Math.min(...Object.values(found))));
    const ink = colorScheme === "light" ? "dark" : "light";
    check(engine, `Sheet: full height is as ${colorScheme} as the page is, and so is a menu on it (${backdrop})`, own === ink && above === ink, `${own} ${above}`);
    await close();
  });
}

async function narrow(engine, browser) {
  await sideBySide(browser, ["ltr", "rtl"], async (dir) => {
    const { page, errors, close } = await open(browser, `long=1&dir=${dir}`, { viewport: PHONE });
    await page.locator("#ask").click();
    await page.waitForSelector(`${ASK}[data-glass-mode="gl"]`);
    await rest(page, ASK);
    const asked = await page.evaluate((q) => {
      const panel = document.querySelector(q);
      const at = panel.getBoundingClientRect();
      const buttons = [...panel.querySelectorAll("button")].map((button) => button.getBoundingClientRect());
      return { inside: at.left >= 0 && at.right <= innerWidth && at.top >= 0 && at.bottom <= innerHeight, spill: panel.scrollWidth - panel.clientWidth, buttons: buttons.every((b) => b.left >= at.left && b.right <= at.right) };
    }, ASK);
    check(engine, `320 px, ${dir}, long texts: the action sheet stays on the screen`, asked.inside && asked.spill <= 0 && asked.buttons, JSON.stringify(asked));
    await page.keyboard.press("Escape");
    await gone(page, ASK);
    for (const which of ["sheet", "short", "kept"]) {
      await press(page, `#${which}`);
      await rest(page, SHEET);
      const state = await page.evaluate(() => {
        const wide = document.documentElement.clientWidth;
        const panel = document.querySelector(".sklo-sheet");
        const shown = [panel, ...panel.querySelectorAll("button, h2, input, [role=slider], p")].map((el) => [el.className || el.tagName, el.getBoundingClientRect()]).filter(([, r]) => r.width > 0);
        const title = panel.querySelector("h2");
        const [close, action] = [panel.querySelector(".sklo-sheet__top .sklo-button"), panel.querySelector(".sklo-sheet__action")].map((el) => el.getBoundingClientRect());
        const at = title.getBoundingClientRect();
        const [first, last] = getComputedStyle(panel).direction === "rtl" ? [action, close] : [close, action];
        return {
          out: shown.filter(([, r]) => r.left < -0.5 || r.right > wide + 0.5).map(([name]) => name),
          sideways: document.scrollingElement.scrollWidth - wide,
          over: at.left < first.right - 1 || (last.width > 0 && at.right > last.left + 1),
        };
      });
      check(engine, `320 px, ${dir}, long texts: the ${which} sheet stays on the screen`, state.out.length === 0 && state.sideways <= 0 && !state.over, JSON.stringify(state));
      if (which === "kept") break;
      await page.keyboard.press("Escape");
      await gone(page, SHEET);
    }
    check(engine, `320 px, ${dir}: no errors`, errors.length === 0, errors.slice(0, 2).join("; "));
    await close();
  });
}

/** Without glass over every hard page, and with every setting. */
async function settings(engine, browser) {
  await sideBySide(browser, settingCases(engine), async ([name, options, backdrop]) => {
    const { page, errors, close } = await open(browser, `backdrop=${backdrop}`, { ...HAND, ...options });
    const done = [];
    const found = [];
    await page.locator("#ask").click();
    await rest(page, ASK);
    done.push((await box(page, ASK)).top > 0);
    for (const part of [".sklo-alert__title", ".sklo-button--destructive", ".sklo-alert__cancel"]) found.push((await contrastOf(page, page.locator(`${ASK} ${part}`))).ratio);
    await page.keyboard.press("Escape");
    done.push(await gone(page, ASK));
    await press(page, "#sheet");
    await rest(page, SHEET);
    done.push(near((await box(page)).height, 390));
    found.push((await contrastOf(page, page.locator(".sklo-sheet__title"))).ratio, (await contrastOf(page, page.locator("#font"))).ratio);
    await press(page, ".sklo-sheet__handle");
    await rest(page, SHEET);
    done.push(near((await box(page)).top, 10));
    found.push((await contrastOf(page, page.locator(".sklo-sheet__page p"))).ratio);
    await page.keyboard.press("Escape");
    done.push(await gone(page, SHEET));
    check(engine, `${name}: sheet and action sheet open, close and can be read`, done.every(Boolean) && found.every((ratio) => ratio >= 4.5), JSON.stringify({ done, found }));
    check(engine, `${name}: no errors`, errors.length === 0, errors.slice(0, 2).join("; "));
    await close();
  });

  const { page, close } = await open(browser, "", { ...HAND, reducedMotion: "reduce" });
  await page.evaluate(() => window.hold());
  await press(page, "#sheet");
  await page.waitForSelector(SHEET);
  const look = () => {
    const panel = document.querySelector(".sklo-sheet");
    return panel ? { top: panel.getBoundingClientRect().top, opacity: Number(getComputedStyle(panel).opacity) } : null;
  };
  const come = (await film(page, 40, look)).filter(Boolean);
  await page.keyboard.press("Escape");
  const leave = (await film(page, 40, look)).filter(Boolean);
  const still = (seen) => new Set(seen.map(({ top }) => Math.round(top))).size === 1;
  check(engine, "Reduce Motion: a sheet only fades", still(come) && still(leave) && come[0].opacity < 0.5 && come.at(-1).opacity === 1, JSON.stringify([come[0], come.at(-1), leave.at(-1)]));
  await close();
}

/** Two buttons that weigh the same look the same, though the page is not the same behind both of them. */
async function even(engine, browser) {
  await sideBySide(browser, [["light", "white", "rgb(236 214 160)"], ["dark", "black", "rgb(70 74 110)"]], async ([colorScheme, backdrop, band]) => {
    const { page, close } = await open(browser, `backdrop=${backdrop}`, { colorScheme });
    await page.locator("#ask").click();
    await page.waitForSelector(`${ASK}[data-glass-mode="gl"]`);
    await rest(page, ASK);
    const [save, cancel] = await Promise.all(["Save draft", "Cancel"].map((name) => page.locator(`${ASK} button:has-text("${name}")`).boundingBox()));
    await page.evaluate(([css, top, height]) => {
      const plain = Object.assign(document.createElement("div"), { style: `position: fixed; inset: 0; background: ${css}` });
      const other = Object.assign(document.createElement("div"), { style: `position: absolute; left: 0; right: 0; top: ${top}px; height: ${height}px; background: ${css[1]}` });
      plain.style.background = css[0];
      plain.append(other);
      document.querySelector(".bench__page").append(plain);
    }, [[backdrop, band], cancel.y - 6, cancel.height + 60]);
    await page.mouse.move(5, 5);
    await page.waitForTimeout(500 * slow);
    await idle(page);
    const end = (at) => page.screenshot({ clip: { x: Math.round(at.x) + 16, y: Math.round(at.y + at.height / 2) - 11, width: 20, height: 22 } });
    const by = await apart(page, await end(save), await end(cancel));
    check(engine, `Action sheet, ${colorScheme}: equal buttons have the same colour, whatever is behind them (≤ 12)`, by.by <= 12, JSON.stringify(by));
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/even-${engine}-${colorScheme}.png` });
    await close();
  });
}

async function leaks(engine, browser) {
  const { page, errors, close } = await open(browser, "", HAND);
  const counted = () => page.evaluate(() => ({ nodes: document.querySelectorAll("*").length, layers: window.__skloEngine.stats().layers }));
  await idle(page);
  const before = await counted();
  await page.evaluate(async () => {
    await window.hold();
    const click = (selector) => document.querySelector(selector)?.click();
    const later = () => new Promise((resolve) => setTimeout(resolve));
    for (let i = 0; i < 50; i++) {
      click(["#sheet", "#ask", "#short"][i % 3]);
      await later();
      await window.step(i % 7);
      if (i % 4 === 1) click(".sklo-sheet__handle");
      await window.step(i % 3);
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

const parts = { sheet, turned, scrolling, kept, wide, tabKey, ask, even, reads, narrow, settings, leaks };
await runParts(parts, { engines, names, check, finish });
