// Selects, context menus, steppers and page controls in real browsers, and the tab bar that folds, on the
// public page /lab/choices: used by mouse, finger and keyboard, and turned around as they move.
//
//  Select:  a listbox that opens on what is chosen; letters, arrows, Escape and Tab; what the form is sent.
//  Context: opens where it is asked for, by a right click, a long press or the keyboard; one press can pick.
//  First:   the first panel on a page is glass from its first frame, or frost that glass takes the place of.
//  Stepper: one step a click, more while it is held, stops at its ends.
//  Pages:   a tap beside the dot, a click on one, a finger along them all; its mark glides.
//  Tab bar: folds as the page scrolls down and unfolds as it scrolls up, without a jump, however often.
//
// Usage: BASE_URL=http://127.0.0.1:3010 node scripts/verify-choices.mjs [chrome-srgb chrome-p3 webkit firefox]

import { createReport, engines } from "./lib/browsers.mjs";
import { HARD_PAGES, PHONE, film, focused, gone, idle, landing, leap, log, isPoured, looks, openBench, rest, runParts, settingCases, sideBySide, slow } from "./lib/bench.mjs";
import { contrastOf } from "./lib/contrast.mjs";

const names = process.argv.slice(2).length ? process.argv.slice(2) : ["chrome-srgb", "webkit", "firefox"];
const { check, finish } = createReport("verify-choices");
const open = (browser, query, options) => openBench(browser, "/lab/choices", "#order", query, options);

const LIST = "[role=listbox]";
const MENU = "#card-menu";
const isOpen = (page, selector) => page.locator(selector).first().getAttribute("data-glass-mode").then((mode) => mode === "gl", () => false);
const settled = async (page, selector) => {
  await page.waitForSelector(selector);
  await rest(page, selector);
};
const middle = async (page, selector) => {
  const { x, y, width, height } = await page.locator(selector).first().boundingBox();
  return [x + width / 2, y + height / 2];
};
/** A finger, which Playwright has only in Chrome: the same events in every engine. */
const touch = (page, type, x, y) =>
  page.evaluate(
    ({ type, x, y }) => {
      const on = type === "pointerdown" || !window.__on ? document.elementFromPoint(x, y) : window.__on;
      window.__on = type === "pointerup" ? null : on;
      on.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: "touch", isPrimary: true, button: type === "pointermove" ? -1 : 0, buttons: type === "pointerup" ? 0 : 1, clientX: x, clientY: y, bubbles: true, cancelable: true, composed: true }));
    },
    { type, x, y },
  );

async function select(engine, browser) {
  const { page, errors, close } = await open(browser);
  const width = async () => (await page.locator("#order").boundingBox()).width;
  const before = await width();
  await page.locator("#order").focus();
  await page.keyboard.press("Enter");
  await settled(page, LIST);
  const state = await page.evaluate(() => {
    const button = document.querySelector("#order");
    const list = document.getElementById(button.getAttribute("aria-controls"));
    const options = [...list.querySelectorAll("[role=option]")];
    return {
      button: ["role", "aria-haspopup", "aria-expanded"].map((name) => button.getAttribute(name)).join(),
      name: button.labels[0]?.textContent,
      list: list.getAttribute("role"),
      named: document.getElementById(list.getAttribute("aria-labelledby"))?.id,
      options: options.map((o) => `${o.textContent}:${o.getAttribute("aria-selected")}`).join(),
      focus: document.activeElement.textContent,
      checks: list.querySelectorAll(".sklo-select__check svg").length,
      wide: list.getBoundingClientRect().width >= button.getBoundingClientRect().width - 0.5,
    };
  });
  check(engine, "Select: a combobox with a listbox, one of whose options is selected and has the focus", state.button === "combobox,listbox,true" && state.name === "Sort by" && state.list === "listbox" && state.named === "order" && state.options === "Newest:true,Oldest:false,Name:false,Size:false" && state.focus === "Newest" && state.checks === 1 && state.wide, JSON.stringify(state));

  const at = [];
  for (const key of ["ArrowDown", "ArrowDown", "ArrowDown", "End", "Home", "o"]) {
    await page.keyboard.press(key);
    at.push(await focused(page));
  }
  check(engine, "Select: arrow keys and letters go to the options, past what is off, and round", at.join() === "Oldest,Name,Newest,Name,Newest,Oldest", at.join());
  await page.keyboard.press("Escape");
  await gone(page, LIST);
  check(engine, "Select: Escape changes nothing and gives the focus back", (await focused(page)) === "order" && !(await log(page)).some((what) => /^order (oldest|name)/.test(what)), (await log(page)).join());

  await page.keyboard.press("ArrowDown");
  await settled(page, LIST);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await gone(page, LIST);
  const shown = () => page.locator("#order [data-current]").textContent();
  check(engine, "Select: Return chooses; the button says it, and keeps its width", (await shown()) === "Oldest" && Math.abs((await width()) - before) < 0.1 && (await focused(page)) === "order", `${await shown()} ${before} ${await width()}`);

  // Letters open it, and a pause starts a new word.
  await page.keyboard.press("n");
  await settled(page, LIST);
  await page.keyboard.press("n");
  const letters = [await focused(page)];
  await page.keyboard.press("a");
  letters.push(await focused(page));
  await page.keyboard.press("Tab");
  await gone(page, LIST);
  // Safari's Tab leaves out buttons, unless people ask for them in its settings.
  const next = await focused(page);
  check(engine, "Select: letters open it and find an option by its first ones, and Tab goes on from the button", letters[0].startsWith("N") && letters[1] === "Name" && (engine === "webkit" ? next !== "order" : next === "city"), `${letters.join()} ${next}`);

  await page.locator("#city").click();
  await settled(page, LIST);
  await page.keyboard.type("lj");
  const typed = await focused(page);
  await page.keyboard.press("Enter");
  await gone(page, LIST);
  await page.locator("#city").click();
  await settled(page, LIST);
  const place = await page.evaluate((q) => {
    const list = document.querySelector(q).getBoundingClientRect();
    const row = document.querySelector(`${q} [aria-selected="true"]`).getBoundingClientRect();
    return { from: Math.abs((list.top + list.bottom) / 2 - (row.top + row.bottom) / 2), fits: list.top >= 0 && list.bottom <= innerHeight, scrolls: document.querySelector(q).scrollTop > 0 };
  }, LIST);
  check(engine, "Select: a long list opens with the chosen option in its middle", typed === "Ljubljana" && place.from < 24 && place.fits && place.scrolls, JSON.stringify({ typed, ...place }));
  await page.mouse.click(5, 400);
  await gone(page, LIST);

  await page.locator("#send").evaluate((button) => button.click());
  const sent = (await log(page)).at(-1);
  await page.evaluate(() => document.querySelector("#reset").click());
  await page.locator("#send").evaluate((button) => button.click());
  const after = (await log(page)).at(-1);
  check(engine, "Select and stepper: the form is sent what they show, and resets them", sent === "sent order=oldest&city=Ljubljana&copies=3&rows=2" && after === "sent order=oldest&city=&copies=3&rows=2", `${sent} ${after}`);
  check(engine, "Select: at rest nothing draws", await idle(page));
  check(engine, "Select: no errors", errors.length === 0, errors.slice(0, 2).join("; "));
  await close();
}

/** What moves is turned around halfway, several times in a row. */
async function turns(engine, browser) {
  const { page, close } = await open(browser);
  const press = () => page.locator("#order").evaluate((button) => button.click());
  // One that is closed before the page has been read was never there, so it says so at once. Here it is to be on its way.
  await press();
  await page.waitForSelector(`${LIST}[data-glass-mode="gl"]`);
  await press();
  await gone(page, LIST);
  const before = (await log(page)).length;
  await page.evaluate(() => window.hold());
  const seen = [];
  for (const frames of [6, 4, 9, 3, 12, 70]) {
    await press();
    seen.push(...(await film(page, frames, () => document.querySelector("#order").getAttribute("aria-expanded"))));
  }
  const said = (await log(page)).slice(before).filter((what) => /order (true|false|closed)/.test(what)).join();
  check(engine, "Select: turned around five times in a second it does what was asked last", said === "order true,order false,order true,order false,order true,order false,order closed" && (await page.locator(LIST).count()) === 0, said);
  await page.evaluate(() => window.release());
  await close();

  const other = await open(browser);
  const most = await landing(other.page, "#order", LIST);
  check(engine, "Select: nothing on the list changes on the frame where it lands", most.by < 9, JSON.stringify(most));
  await other.close();
}

async function context(engine, browser) {
  const { page, errors, close } = await open(browser);
  await page.evaluate(() => {
    window.__native = [];
    window.addEventListener("contextmenu", (event) => window.__native.push(event.defaultPrevented));
  });
  const { x, y, width, height } = await page.locator("#card").boundingBox();
  await page.locator("#link").focus();
  await page.mouse.click(x + 30, y + height - 6, { button: "right" });
  await settled(page, MENU);
  const at = await page.locator(MENU).boundingBox();
  const role = await page.locator(MENU).evaluate((menu) => [menu.getAttribute("role"), menu.getAttribute("aria-label"), menu.querySelectorAll("[role=menuitem]").length, menu.querySelectorAll("[role=separator]").length].join());
  check(engine, "Context menu: a right click opens it there, and not the browser's own", Math.abs(at.x - x - 30) < 14 && Math.abs(at.y - (y + height - 6)) < 14 && (await page.evaluate(() => window.__native.join())) === "true" && role === "menu,Letter,3,1", JSON.stringify({ at, x, y, height, role }));
  await page.keyboard.press("Escape");
  await gone(page, MENU);

  // Somewhere else while it is open: that one folds away, and this one opens.
  await page.mouse.click(x + 30, y + height - 6, { button: "right" });
  await settled(page, MENU);
  await page.mouse.click(x + width - 20, y + 8, { button: "right" });
  await page.waitForFunction((q) => document.querySelectorAll(q).length === 1 && document.querySelector(q).dataset.glassMode === "gl" && !document.querySelector(q).inert, MENU);
  await rest(page, MENU);
  const moved = await page.locator(MENU).boundingBox();
  check(engine, "Context menu: a right click elsewhere opens another one there", Math.abs(moved.y - y - 8) < 14 && Math.abs(moved.x + moved.width - (x + width - 20)) < 230, JSON.stringify(moved));
  await page.locator(`${MENU} >> text=Duplicate`).click();
  await gone(page, MENU);
  check(engine, "Context menu: an item is chosen once", (await log(page)).filter((what) => what === "copy").length === 1, (await log(page)).join());

  await page.evaluate(() => (window.__native = []));
  await page.locator("#field").click({ button: "right" });
  await page.waitForTimeout(200 * slow);
  check(engine, "Context menu: a text field keeps the browser's own", (await page.locator(MENU).count()) === 0 && (await page.evaluate(() => window.__native.join())) === "false", await page.evaluate(() => window.__native.join()));
  await page.keyboard.press("Escape");

  await page.locator("#link").focus();
  await page.evaluate(() => {
    // Playwright's keyboard doesn't open context menus: this is what a browser sends.
    const link = document.querySelector("#link");
    link.dispatchEvent(new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true, cancelable: true }));
    link.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 0, clientY: 0 }));
  });
  await settled(page, MENU);
  const keyed = await page.evaluate((q) => {
    const [menu, link] = [document.querySelector(q), document.querySelector("#link")].map((el) => el.getBoundingClientRect());
    return { focus: document.activeElement.textContent, below: menu.top - link.bottom, beside: menu.left - link.left };
  }, MENU);
  check(engine, "Context menu: Shift+F10 opens it at what has the focus, on its first item", keyed.focus === "Open" && Math.abs(keyed.below) < 14 && Math.abs(keyed.beside) < 14, JSON.stringify(keyed));
  await page.keyboard.press("Escape");
  await gone(page, MENU);
  check(engine, "Context menu: Escape gives the focus back to what had it", (await focused(page)) === "link", await focused(page));
  await page.mouse.click(x + 30, y + height - 6, { button: "right" });
  await settled(page, MENU);
  await page.mouse.move(640, 700);
  await page.mouse.wheel(0, 60);
  check(engine, "Context menu: it goes when the page scrolls away from under it", await gone(page, MENU));

  // Its last item asks first, and the menu is gone by the time that shows.
  // It has to stand still first: some browsers glide.
  await page.evaluate(() => scrollTo(0, 0));
  for (let still = 0, was = -1; still < 5; await page.waitForTimeout(50)) {
    const at = await page.evaluate(() => scrollY);
    still = at === 0 && was === 0 ? still + 1 : 0;
    was = at;
  }
  await page.mouse.click(x + 30, y + height - 6, { button: "right" });
  await settled(page, MENU);
  await page.locator(`${MENU} >> text=Delete`).click();
  await settled(page, "[role=alertdialog]");
  check(engine, "Context menu: an item can open an alert", (await page.locator(MENU).count()) === 0);
  await page.keyboard.press("Escape");
  await gone(page, "[role=alertdialog]");
  const said = await log(page);
  check(engine, "Context menu: it says when it opens, closes and is out of sight", said.filter((what) => what === "card true").length === said.filter((what) => what === "card closed").length && (await idle(page)), said.join());
  check(engine, "Context menu: no errors", errors.length === 0, errors.slice(0, 2).join("; "));
  await close();
}

/** For `addInitScript`: shaders are done once `window.__slow` is false. */
const slowCompiler = () => {
  window.__slow = true;
  const { getProgramParameter, getSyncParameter } = WebGL2RenderingContext.prototype;
  Object.assign(WebGL2RenderingContext.prototype, {
    getProgramParameter(program, what) {
      return what === 0x91b1 && window.__slow ? false : getProgramParameter.call(this, program, what);
    },
    getSyncParameter(sync, what) {
      return window.__slow ? 0x9118 : getSyncParameter.call(this, sync, what);
    },
  });
};

/** On a page that has no other panel, so that nothing has been drawn yet that this one can use. */
async function first(engine, browser) {
  for (const [how, before] of [["", undefined], [", before its shaders are ready", slowCompiler]]) {
    const { page, errors, close } = await openBench(browser, "/lab/choices", "#card", "alone=1", { glass: "", before });
    if (!before) {
      // The compiler starts a moment after the page has loaded.
      await page.waitForTimeout(1500 * slow);
      await page.waitForFunction(() => window.__skloEngine?.stats().compiling === false && window.__skloEngine.stats().page.readings > 0);
    }
    const { x, y, height } = await page.locator("#card").boundingBox();
    const seen = await looks(page, MENU, async () => {
      await page.mouse.click(x + 60, y + height - 6, { button: "right" });
      if (!before) return;
      await page.waitForTimeout(600 * slow);
      await page.evaluate(() => (window.__slow = false));
    }, 1300);
    check(engine, `Context menu, the first panel on a page${how}: ${before ? "frost, and glass in its place" : "glass from its first frame"}`, before ? seen === "frost gl" : isPoured(seen), seen);
    await page.keyboard.press("Escape");
    check(engine, `Context menu, the first panel on a page${how}: it goes, without errors`, (await gone(page, MENU)) && errors.length === 0, errors.slice(0, 2).join("; "));
    await close();
  }
}

/** With a finger: a long press opens it, and the same press can go on to an item. */
async function press(engine, browser) {
  const { page, errors, close } = await open(browser);
  const { x, y, height } = await page.locator("#card").boundingBox();
  const from = [x + 60, y + height - 6];
  await touch(page, "pointerdown", ...from);
  await page.waitForTimeout(250);
  await touch(page, "pointermove", from[0] + 30, from[1]);
  await page.waitForTimeout(600 * slow);
  await touch(page, "pointerup", from[0] + 30, from[1]);
  check(engine, "Context menu: a finger that moves on doesn't open it", (await page.locator(MENU).count()) === 0);

  await touch(page, "pointerdown", ...from);
  await settled(page, MENU);
  await touch(page, "pointerup", ...from);
  await page.waitForTimeout(150 * slow);
  const menu = await page.locator(MENU).boundingBox();
  check(engine, "Context menu: a long press opens it beside the finger, and letting go leaves it open", (await isOpen(page, MENU)) && (menu.y - from[1] > 12 || from[1] - menu.y - menu.height > 12), JSON.stringify({ menu, from }));
  await page.keyboard.press("Escape");
  await gone(page, MENU);

  await touch(page, "pointerdown", ...from);
  await settled(page, MENU);
  const [toX, toY] = await middle(page, `${MENU} [role=menuitem]:nth-of-type(2)`);
  await touch(page, "pointermove", toX, toY - 40);
  await touch(page, "pointermove", toX, toY);
  await touch(page, "pointerup", toX, toY);
  await gone(page, MENU);
  check(engine, "Context menu: the finger can go on to an item and choose it by letting go", (await log(page)).filter((what) => /^(open|copy)$/.test(what)).length === 1, (await log(page)).join());
  check(engine, "Context menu, touch: no errors", errors.length === 0, errors.slice(0, 2).join("; "));
  await close();
}

async function stepper(engine, browser) {
  const { page, errors, close } = await open(browser);
  const number = () => page.locator("#number").textContent().then(Number);
  const [less, more] = [0, 1].map((i) => page.locator("#amount button").nth(i));
  await more.click();
  await more.click();
  await less.click();
  const state = await page.locator("#amount").evaluate((el) => [el.getAttribute("role"), el.getAttribute("aria-valuenow"), el.getAttribute("aria-valuemin"), el.getAttribute("aria-valuemax"), el.querySelectorAll("canvas").length, [...el.querySelectorAll("button")].map((b) => b.tabIndex)].join());
  check(engine, "Stepper: a click is one step, and it is one piece of glass and one stop for Tab", (await number()) === 4 && state === "spinbutton,4,0,99,1,-1,-1", `${await number()} ${state}`);

  const [x, y] = await middle(page, "#amount button >> nth=1");
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForTimeout(200);
  const early = await number();
  await page.waitForTimeout(1400 * slow);
  const held = await number();
  await page.mouse.up();
  await page.waitForTimeout(250);
  const later = await number();
  await page.waitForTimeout(250);
  check(engine, "Stepper: held down it goes on, faster and faster, and stops when it is let go", early === 4 && held - early >= 9 && later - held <= 2 && (await number()) === later, `${early} ${held} ${later}`);

  await page.locator("#amount").focus();
  const seen = [];
  for (const key of ["Home", "ArrowUp", "ArrowRight", "ArrowDown", "PageUp", "Shift+ArrowUp", "End", "ArrowUp"]) {
    await page.keyboard.press(key);
    seen.push(await number());
  }
  const ends = await page.locator("#amount").evaluate((el) => [...el.querySelectorAll("button")].map((b) => b.disabled).join());
  check(engine, "Stepper: arrow, page, Home and End keys, and a button is off at its end", seen.join() === "0,1,2,1,11,21,99,99" && ends === "false,true", `${seen.join()} ${ends}`);

  const zoom = () => page.locator("#zoom").getAttribute("aria-valuenow").then(Number);
  const steps = [];
  for (let i = 0; i < 3; i++) {
    await page.locator("#zoom button").nth(1).click();
    steps.push(await zoom());
  }
  await page.locator("#sheet").focus();
  await page.keyboard.press("ArrowRight");
  const onto = await focused(page);
  await page.keyboard.press("ArrowUp");
  steps.push(await zoom());
  await page.keyboard.press("ArrowRight");
  const round = await focused(page);
  check(engine, "Stepper: tenths stay tenths, and in a toolbar the arrow keys go along that", steps.join() === "1.1,1.2,1.3,1.4" && onto === "zoom" && round === "look", `${steps.join()} ${onto} ${round}`);

  // On a sheet it is a fill on the glass that is there.
  await page.locator("#sheet").click();
  await settled(page, "[role=dialog]");
  const flat = await page.evaluate(() => ["#on-sheet", "#paper", "#sheet-pages"].map((q) => !document.querySelector(q).matches(".sklo-glass-surface")).join());
  await page.locator("#on-sheet button").nth(1).click();
  await page.locator("#paper").click();
  await settled(page, LIST);
  await page.keyboard.press("l");
  await page.keyboard.press("Enter");
  await gone(page, LIST);
  const paper = await page.locator("#paper [data-current]").textContent();
  check(engine, "On a sheet they have no glass of their own, and work the same", flat === "true,true,true" && paper === "Letter" && (await page.locator("#on-sheet").getAttribute("aria-valuenow")) === "2" && (await page.locator("[role=dialog]").count()) === 1, `${flat} ${paper}`);
  check(engine, "Stepper: no errors", errors.length === 0, errors.slice(0, 2).join("; "));
  await close();
}

/** Whether the mark of the page dots gets to `x` and stays there, however few frames a busy browser draws. */
const arrives = (page, x) =>
  page.evaluate(
    async ([x, most]) => {
      const mark = document.querySelector("#pages .sklo-pages__mark");
      const until = performance.now() + most;
      let there = 0;
      while (there < 10 && performance.now() < until) {
        await new Promise(requestAnimationFrame);
        const { left, width } = mark.getBoundingClientRect();
        there = Math.abs(left + width / 2 - x) < 0.6 && width > 7 ? there + 1 : 0;
      }
      return there === 10;
    },
    [x, 30_000 * slow],
  );

async function pages(engine, browser) {
  for (const dir of ["ltr", "rtl"]) {
    const { page, errors, close } = await open(browser, `dir=${dir}`);
    const now = () => page.locator("#pages").getAttribute("aria-valuenow").then(Number);
    const box = await page.locator("#pages .sklo-pages__row").boundingBox();
    const dot = (i) => (dir === "rtl" ? box.x + box.width - 8 - 16 * i : box.x + 8 + 16 * i);
    const y = box.y + box.height / 2;
    await page.mouse.click(dot(4), y);
    const clicked = await now();
    const on = await arrives(page, dot(4));
    await touch(page, "pointerdown", dot(0), y);
    await touch(page, "pointerup", dot(0), y);
    const tapped = await now();
    check(engine, `Pages: the mouse goes to a dot, a finger one page that way (${dir})`, clicked === 5 && on && tapped === 4, `${clicked} ${tapped} ${on}`);

    await page.locator("#pages").focus();
    const [ahead, back] = dir === "rtl" ? ["ArrowLeft", "ArrowRight"] : ["ArrowRight", "ArrowLeft"];
    const keys = [];
    for (const key of [back, "Home", ahead, ahead, "End", ahead]) {
      await page.keyboard.press(key);
      keys.push(await now());
    }
    const spoken = await page.locator("#pages").evaluate((el) => [el.getAttribute("role"), el.getAttribute("aria-valuetext"), el.getAttribute("aria-label")].join());
    check(engine, `Pages: the arrow keys, Home and End (${dir})`, keys.join() === "3,1,2,3,5,5" && spoken === "slider,5 of 5,Pages", `${keys.join()} ${spoken}`);

    await page.keyboard.press("Home");
    await page.waitForTimeout(500 * slow);
    const said = (await log(page)).length;
    await touch(page, "pointerdown", dot(0), y);
    for (const i of [0.8, 1.6, 2.4, 3.2, 4, 6, 9]) await touch(page, "pointermove", dot(i), y);
    const glass = await page.locator("#pages .sklo-gl-canvas").evaluate((canvas) => getComputedStyle(canvas.parentElement).getPropertyValue("cursor") && canvas.parentElement.hasAttribute("data-active"));
    await touch(page, "pointerup", dot(9), y);
    const scrubbed = (await log(page)).slice(said).join();
    check(engine, `Pages: a finger along them opens every page once (${dir})`, scrubbed === "page 1 scrub,page 2 scrub,page 3 scrub,page 4 scrub" && glass, scrubbed);

    const many = await page.evaluate(() => {
      const row = document.querySelector("#many .sklo-pages__row").getBoundingClientRect();
      const mark = document.querySelector("#many .sklo-pages__mark").getBoundingClientRect();
      return { width: row.width, inside: mark.left >= row.left && mark.right <= row.right, dots: document.querySelectorAll("#many .sklo-pages__dot").length };
    });
    check(engine, `Pages: of thirty it shows eleven, with the current one among them (${dir})`, many.width === 176 && many.inside && many.dots === 30, JSON.stringify(many));

    const wrong = [];
    for (const [id, x, right] of [
      ["pages", dot(1), "field pages many"],
      ["pages", (dot(2) + dot(3)) / 2, "field pages many"],
      ["many", null, "pages many"],
    ]) {
      if (x === null) await page.locator("#many .sklo-pages__mark").click({ force: true });
      else await page.mouse.click(x, y);
      const way = [];
      for (const key of ["Shift+Tab", "Tab", "Tab"].slice(0, right.split(" ").length)) {
        await page.keyboard.press(key);
        way.push(await focused(page));
      }
      if (way.join(" ") !== right) wrong.push(`${id}: ${way.join(" ")}`);
    }
    check(engine, `Pages: after a click on a dot, Shift+Tab goes to what is before them, and Tab back and on (${dir})`, wrong.length === 0, wrong.join("; "));
    check(engine, `Pages: no errors, and nothing draws at rest (${dir})`, errors.length === 0 && (await idle(page)), errors.slice(0, 2).join("; "));
    await close();
  }

  const { page, close } = await open(browser);
  await page.evaluate(() => window.hold());
  const read = () => {
    const { left, right } = document.querySelector("#many .sklo-pages__mark").getBoundingClientRect();
    const row = document.querySelector("#many .sklo-pages__track").getBoundingClientRect();
    return { left, right, row: row.left };
  };
  await page.locator("#many").focus();
  const seen = [await page.evaluate(read)];
  for (const [key, frames] of [["End", 5], ["Home", 4], ["End", 9], ["ArrowLeft", 2], ["Home", 80]]) {
    await page.keyboard.press(key);
    seen.push(...(await film(page, frames, read)));
  }
  const jump = Math.max(leap(seen.map((s) => s.left)), leap(seen.map((s) => s.right)), leap(seen.map((s) => s.row)));
  // From the first to the last of thirty is 464 px, and one frame of that is never most of it. It gives a little as it turns.
  check(engine, "Pages: the mark and the dots glide, however often they are turned around", jump < 0.3 * 464 && seen.every((s) => s.right - s.left >= 6 && s.right - s.left < 14.5), JSON.stringify({ jump, widths: [Math.min(...seen.map((s) => s.right - s.left)), Math.max(...seen.map((s) => s.right - s.left))] }));
  await close();
}

/** The tab bar that folds, and what goes along with it. */
async function tabs(engine, browser) {
  for (const [dir, query] of [["ltr", "bar=1"], ["rtl", "bar=1&dir=rtl"], ["ltr", "bar=alone"]]) {
    const what = `${dir}${query.endsWith("alone") ? ", nothing above it" : ""}`;
    const { page, errors, close } = await open(browser, query, { viewport: { width: 390, height: 780 } });
    const read = () => {
      const box = (q) => document.querySelector(`.choices__bar ${q}`)?.getBoundingClientRect();
      const [group, bar, above, tab] = [box(".sklo-tabbar-group"), box(".sklo-tabbar"), box(".sklo-tabbar-group__accessory"), box("[aria-selected=true]")];
      return {
        folded: document.querySelector(".sklo-tabbar-group").hasAttribute("data-minimized"),
        group: group.width,
        left: bar.left,
        right: bar.right,
        width: bar.width,
        top: bar.top,
        tab: tab.left >= bar.left - 0.5 && tab.right <= bar.right + 0.5,
        above: above && { left: above.left, right: above.right, top: above.top, width: above.width, height: above.height },
      };
    };
    const first = await page.evaluate(read);
    await page.evaluate(() => window.hold());
    const seen = [first];
    for (const [to, frames] of [[200, 6], [150, 5], [260, 9], [180, 3], [400, 80]]) {
      await page.evaluate((to) => scrollTo(0, to), to);
      await page.waitForTimeout(60 * slow);
      seen.push(...(await film(page, frames, read)));
    }
    const last = seen.at(-1);
    const sides = ["left", "right"].map((side) => leap(seen.map((s) => s[side])));
    check(engine, `Tab bar: folds as the page goes down and unfolds as it goes up, without a jump (${what})`, last.folded && Math.max(...sides) < 0.3 * first.width && seen.every((s) => s.tab && s.group === first.group && Math.abs(s.top - first.top) < 0.1), JSON.stringify({ sides, last }));
    const edge = dir === "rtl" ? Math.abs(last.right - first.right) : Math.abs(last.left - first.left);
    const beside = !last.above || (dir === "rtl" ? last.left - last.above.right : last.above.left - last.right);
    check(engine, `Tab bar: what is left is the current tab, at its edge (${what})`, last.width < 0.4 * first.width && edge < 0.1 && (beside === true || (Math.abs(beside - 8) < 0.2 && Math.abs(last.above.top - last.top) < 0.6)), JSON.stringify({ edge, beside, last }));
    await page.evaluate(() => window.release());

    await rest(page, ".choices__bar .sklo-tabbar");
    const said = (await log(page)).length;
    await page.locator(".choices__bar [aria-selected=true]").click({ force: true });
    await page.waitForTimeout(900 * slow);
    const back = await page.evaluate(read);
    check(engine, `Tab bar: a tap unfolds it and goes nowhere, and it is as it was (${what})`, !back.folded && (await log(page)).length === said && Math.abs(back.width - first.width) < 0.1 && (!back.above || Math.abs(back.above.top - first.above.top) < 0.1) && (await page.evaluate(() => document.querySelector(".choices__bar .sklo-tabbar").getAttribute("style") ?? "")) === "", JSON.stringify(back));
    await page.locator(".choices__bar [role=tab]").first().click();
    check(engine, `Tab bar: its tabs work as ever (${what})`, (await log(page)).at(-1) === "tab home", (await log(page)).join());

    await page.evaluate(() => scrollTo(0, 700));
    await page.waitForFunction(() => document.querySelector(".sklo-tabbar-group").hasAttribute("data-minimized"));
    await rest(page, ".choices__bar .sklo-tabbar");
    if (last.above) {
      await page.locator(".choices__bar [aria-label=Play]").click();
      check(engine, `Tab bar: what is beside it can be used, and leaves it folded (${what})`, (await log(page)).at(-1) === "play" && (await page.evaluate(read)).folded);
    }
    // From what comes before it on the page, which is out of sight and must not scroll back.
    await page.locator("#field").evaluate((field) => field.focus({ preventScroll: true }));
    // What is beside it comes first.
    if (last.above) await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    const kept = await page.waitForFunction(() => !document.querySelector(".sklo-tabbar-group").hasAttribute("data-minimized"), undefined, { timeout: 3000 * slow }).then(() => true, () => false);
    check(engine, `Tab bar: whoever comes to it with the keyboard gets all of it (${what})`, kept);
    check(engine, `Tab bar: no errors, and nothing draws at rest (${what})`, errors.length === 0 && (await idle(page)), errors.slice(0, 2).join("; "));
    await close();
  }
}

/** Every label can be read, whatever lies under the glass. */
async function reads(engine, browser) {
  await sideBySide(browser, HARD_PAGES, async ([colorScheme, backdrop]) => {
    const { page, close } = await open(browser, `backdrop=${backdrop}`, { colorScheme });
    await page.waitForTimeout(500 * slow);
    const found = {};
    const look = async (name, selector) => {
      found[name] = Number((await contrastOf(page, page.locator(selector).first())).ratio.toFixed(2));
    };
    await look("select", "#order [data-current]");
    await look("placeholder", "#city .sklo-select__placeholder");
    await page.locator("#order").click();
    await settled(page, LIST);
    await look("option", `${LIST} [role=option]:nth-child(3) .sklo-menu__label, ${LIST} [role=option]:nth-of-type(2)`);
    await page.keyboard.press("Escape");
    await gone(page, LIST);
    // Behind a menu that opens a little further on, the ribbon has other colours.
    const card = await page.locator("#card").boundingBox();
    for (const share of backdrop === "ribbon" ? [0.26, 0.16, 0.2, 0.86] : [0.26]) {
      await page.mouse.click(card.x + card.width * share, card.y + card.height * 0.93, { button: "right" });
      await settled(page, MENU);
      await look(`item at ${share}`, `${MENU} [role=menuitem]`);
      await look(`destructive at ${share}`, `${MENU} [role=menuitem] >> nth=2`);
      await page.keyboard.press("Escape");
      await gone(page, MENU);
    }
    const weak = Object.entries(found).filter(([, ratio]) => ratio < 4.5);
    check(engine, `Every label reads over a ${backdrop} page in ${colorScheme} mode (contrast ≥ 4.5)`, weak.length === 0, JSON.stringify(weak.length ? Object.fromEntries(weak) : Math.min(...Object.values(found))));
    await close();
  });
}

async function narrow(engine, browser) {
  await sideBySide(browser, ["ltr", "rtl"], async (dir) => {
    const { page, errors, close } = await open(browser, `long=1&dir=${dir}`, { viewport: PHONE });
    const fits = async (what) => {
      const { out, sideways } = await page.evaluate(() => {
        const wide = document.documentElement.clientWidth;
        const seen = ".sklo-select, .sklo-menu__content, .sklo-stepper, .sklo-pages, .sklo-tabbar-group > *";
        const out = [...document.querySelectorAll(seen)].filter((el) => {
          const { left, right, top, bottom, width } = el.getBoundingClientRect();
          return width > 0 && (left < -0.5 || right > wide + 0.5 || (el.matches(".sklo-menu__content") && (top < 0 || bottom > innerHeight)));
        });
        return { out: out.map((el) => el.id || el.className), sideways: document.scrollingElement.scrollWidth - wide };
      });
      check(engine, `320 px, ${dir}, long texts: ${what} stays on the screen`, out.length === 0 && sideways <= 0, JSON.stringify({ out, sideways }));
    };
    await fits("every control");
    for (const id of ["#order", "#city"]) {
      await page.locator(id).evaluate((button) => button.click());
      await settled(page, LIST);
      await fits(`the list of ${id}`);
      await page.keyboard.press("Escape");
      await gone(page, LIST);
    }
    const { x, y, width, height } = await page.locator("#card").boundingBox();
    // Its corners are round.
    for (const at of [x + 16, x + width / 2, x + width - 16]) {
      await page.mouse.click(at, y + height - 4, { button: "right" });
      await settled(page, MENU);
      await fits(`the context menu opened at ${Math.round(at)}`);
      await page.keyboard.press("Escape");
      await gone(page, MENU);
    }
    check(engine, `320 px, ${dir}: no errors`, errors.length === 0, errors.slice(0, 2).join("; "));
    await close();

    const bar = await open(browser, `bar=1&long=1&dir=${dir}`, { viewport: PHONE });
    for (const to of [0, 300]) {
      await bar.page.evaluate((to) => scrollTo(0, to), to);
      await bar.page.waitForTimeout(700 * slow);
      const out = await bar.page.evaluate(() => [...document.querySelectorAll(".sklo-tabbar-group > *, .sklo-tabbar-group__accessory button")].filter((el) => el.getBoundingClientRect().left < 0 || el.getBoundingClientRect().right > innerWidth).length);
      check(engine, `320 px, ${dir}: the tab bar and what goes along stay on the screen (${to ? "folded" : "unfolded"})`, out === 0, `${out}`);
    }
    await bar.close();
  });
}

/** Every way to have no glass, or no motion: all of it still opens, closes, moves and can be read. */
async function settings(engine, browser) {
  await sideBySide(browser, settingCases(engine), async ([name, options, backdrop]) => {
    const { page, errors, close } = await open(browser, `backdrop=${backdrop}`, options);
    const done = {};
    const read = {};
    const ratio = async (selector) => Number((await contrastOf(page, page.locator(selector).first())).ratio.toFixed(2));
    read.select = await ratio("#order [data-current]");
    await page.locator("#order").click();
    await settled(page, LIST);
    done.list = await page.locator(LIST).evaluate((el) => getComputedStyle(el).opacity === "1");
    read.option = await ratio(`${LIST} [role=option] >> nth=1`);
    await page.locator(`${LIST} >> text=Name`).click();
    done.chosen = (await gone(page, LIST)) && (await page.locator("#order [data-current]").textContent()) === "Name";
    const { x, y, height } = await page.locator("#card").boundingBox();
    await page.mouse.click(x + 40, y + height - 6, { button: "right" });
    await settled(page, MENU);
    read.item = await ratio(`${MENU} [role=menuitem]`);
    read.destructive = await ratio(`${MENU} [role=menuitem] >> nth=2`);
    await page.keyboard.press("Escape");
    done.context = await gone(page, MENU);
    // Not with the mouse: a busy browser may hold it down for so long that the number goes on by itself.
    await page.locator("#amount button").nth(1).evaluate((button) => button.click());
    done.stepper = (await page.locator("#number").textContent()) === "4";
    await page.locator("#pages").focus();
    await page.keyboard.press("End");
    const row = await page.locator("#pages .sklo-pages__row").boundingBox();
    done.pages = await arrives(page, row.x + row.width - 8);
    // On a button there is only so much frost: enough for a page whose text has the ink of what is under it.
    // Safari has no forced colors: there it is frost like any other.
    const isBare = name.startsWith("no WebGL2") || (engine === "webkit" && name.startsWith("forced colors"));
    const weak = Object.entries(read).filter(([what, value]) => value < 4.5 && !(what === "select" && isBare));
    check(engine, `${name}: all of it works and can be read`, Object.values(done).every(Boolean) && weak.length === 0, JSON.stringify({ done, read }));
    check(engine, `${name}: no errors`, errors.length === 0, errors.slice(0, 2).join("; "));
    await close();
  });
}

async function leaks(engine, browser) {
  const { page, errors, close } = await open(browser);
  const counted = () => page.evaluate(() => ({ nodes: document.querySelectorAll("*").length, layers: window.__skloEngine.stats().layers }));
  await idle(page);
  const before = await counted();
  await page.evaluate(async () => {
    await window.hold();
    const escape = () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }));
    const later = () => new Promise((resolve) => setTimeout(resolve));
    const card = document.querySelector("#card");
    const { left, bottom } = card.getBoundingClientRect();
    for (let i = 0; i < 50; i++) {
      document.querySelector("#order").click();
      await later();
      await window.step(i % 7);
      escape();
      await later();
      await window.step(i % 5);
      card.dispatchEvent(new PointerEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: left + 20 + i, clientY: bottom - 6 }));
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

const parts = { select, turns, context, first, press, stepper, pages, tabs, reads, narrow, settings, leaks };
await runParts(parts, { engines, names, check, finish });
