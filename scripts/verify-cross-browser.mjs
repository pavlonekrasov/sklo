// The browser gate for sklo, in Chrome (sRGB and Display-P3), WebKit and Firefox.
//
//  Engine:    one shared WebGL2 context, every glass surface drawn by it, 0 fps once settled.
//  Redraw:    coming back to the tab and losing the WebGL context both bring back the same pixels.
//  Controls:  switch, segmented control, menu and export drawer work; the keyboard focus ring shows and
//             keeps the control's corners; dragging selects no page text; nothing overflows a phone.
//  Blur:      no CSS blur stands in for the glass, and every component is the same glass.
//  Contrast:  separate buttons each read the backdrop behind them, not their neighbour's.
//  Options:   every optics key, bezel curve and spring option changes the glass, and undoing it restores it;
//             the first one never freezes the page; menu text stays readable; the switch track is 28 px.
//  Page:      a picture put behind the glass shows through it, and one with `data-sklo-ignore` doesn't.
//  Pages:     every component page, opened directly, is styled and runs on real glass; old URLs redirect;
//             the scroll edge clears at the end of what scrolls under it.
//  Settings:  with Increase Contrast and Reduce Transparency every label and icon of every component can be read,
//             in light and dark, after a theme switch and on what opens.
//  One glass: a menu's panel and its button, over the same thing, have the same colour, and the panel's
//             rim shows as much of what is behind it.
//  Feed:      scrolling reads the page 0 times and keeps the atlas within 32 MiB.
//  Colour:    Display-P3 draws what sRGB draws (needs chrome-srgb and chrome-p3 in one run).
//
// Usage:
//   BASE_URL=http://127.0.0.1:3010 pnpm verify:cross-browser            # all four
//   BASE_URL=http://127.0.0.1:3010 pnpm verify:cross-browser webkit     # or name the ones to run
//   pnpm verify:visuals = chrome-srgb chrome-p3, pnpm verify:firefox = firefox

import path from "node:path";
import { baseUrl, collectErrors, createReport, diffPng, engines, glassReady } from "./lib/browsers.mjs";
import { checkPlainPanes } from "./lib/plainPanes.mjs";

const VIEWPORT = { width: 1280, height: 820 };
const ATLAS_CAP_BYTES = 32 * 1024 * 1024;
const DOCK = ".lab-dock";

/** One value off its default for every option; `foreground` needs the automatic one out of the way. */
const OPTIONS = {
  ...Object.fromEntries(
    Object.entries({
      bezel: 26,
      thickness: 38,
      ior: 1.8,
      minJacobian: 0.55,
      barDispersion: 1,
      loupeBezel: 28,
      loupeThickness: 38,
      loupeStrength: 0.3,
      saturate: 2,
      brightness: 1.35,
      contrast: 1.4,
      bodyOpacity: 0.5,
      rimAlphaMin: 0.5,
      lightAngle: -35,
      lightLift: 1.5,
      lightExponent: 6,
      specular: 0,
      backBounce: 0,
      shadeAlpha: 0.5,
      edgeRingAlpha: 0.4,
      edgeRingLight: true,
      shadowStrength: 0.25,
      activePill: "solid",
    }).map(([key, value]) => [key, { optics: { [key]: value } }]),
  ),
  tintColor: { optics: { tintColor: "#ff2d55", bodyOpacity: 0.5 } },
  foreground: { adaptiveContrast: false, optics: { foreground: "dark" } },
  c2squircle: { shapeProfile: "c2squircle" },
  squircle: { shapeProfile: "squircle" },
};

const picked = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(engines);
const unknown = picked.filter((name) => !(name in engines));
if (unknown.length) {
  console.error(`Unknown engine: ${unknown.join(", ")}. Pick from ${Object.keys(engines).join(", ")}.`);
  process.exit(2);
}

const { out, check, finish } = createReport("verify-cross-browser");
let srgbDock = null;

const stats = (page) => page.evaluate(() => window.__skloEngine?.stats() ?? null);

async function open(page, url, settleMs = 900) {
  await page.goto(`${baseUrl}${url}`, { waitUntil: "load" });
  await glassReady(page);
  await page.waitForTimeout(settleMs);
}

/** Waits until the shaders are ready, the page is read and the engine stopped drawing; returns its last stats. */
async function waitIdle(page, timeoutMs = 8000) {
  const end = Date.now() + timeoutMs;
  const settled = (s) => s?.fps === 0 && !s.compiling && !s.page?.reading;
  let last = await stats(page);
  while (!settled(last) && Date.now() < end) {
    await page.waitForTimeout(150);
    last = await stats(page);
  }
  return last;
}

/** Controls in sight that are still on the CSS fallback. A search field's Cancel is out of sight until it is used. */
const surfacesOnFrost = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll(".sklo-glass-surface, .sklo-switch, .sklo-slider")]
      .filter((el) => el.offsetWidth > 0 && getComputedStyle(el).visibility !== "hidden" && !el.dataset.glassMode?.startsWith("gl"))
      .map((el) => el.className),
  );

async function checkEngine(name, page) {
  await open(page, "/lab?backdrop=plasma&paused=1");
  const drawn = await page.evaluate(
    () =>
      [...document.querySelectorAll("canvas.sklo-gl-canvas")].filter((c) => {
        const g = c.width > 0 && c.height > 0 ? c.getContext("2d") : null;
        return g?.getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v > 5);
      }).length,
  );
  const engine = await stats(page);
  const turned = await page.evaluate(() => window.__glassAt);
  const spread = Math.round(Math.max(...turned) - Math.min(...turned));
  check(
    name,
    "Controls turn from frost to glass together (within 250 ms)",
    turned.length >= 5 && spread <= 250,
    JSON.stringify({ controls: turned.length, spread }),
  );
  check(name, "One WebGL2 context draws the lab's controls", engine?.contexts === 1 && drawn >= 4, JSON.stringify({ drawn, ...engine }));
  const frost = await surfacesOnFrost(page);
  check(name, "Every control on /lab is real glass", frost.length === 0, frost.join(" | "));
}

/** Clicks the theme toggle. The frames painted with the new page behind text still in the old colour, and the ms it took on this machine. */
const themeSwitch = (page) =>
  page.evaluate(async () => {
    const glass = document.querySelector(".sklo-button[data-fg]");
    const before = glass.dataset.fg;
    const start = performance.now();
    let ms = 2000;
    new MutationObserver(() => (ms = Math.min(ms, Math.round(performance.now() - start)))).observe(glass, { attributeFilter: ["data-fg"] });
    document.querySelector('button[aria-label^="Switch to"]').click();
    await null; // the engine hears of the new theme in a microtask, so this loop's callbacks run after its own
    let late = -1;
    do {
      late++;
      await new Promise(requestAnimationFrame);
    } while (glass.dataset.fg === before && performance.now() - start < 2000);
    return { late, ms };
  });

/** How much the free right ends of a hovered menu row and of another row change (mean Δ). */
async function menuHover(page) {
  const [other, , hovered] = await page.locator("[role=menuitem]").all();
  const end = async (row) => {
    const box = await row.boundingBox();
    return { x: box.x + box.width * 0.68, y: box.y + 8, width: box.width * 0.2, height: box.height - 16 };
  };
  const clips = [await end(hovered), await end(other)];
  const shoot = () => Promise.all(clips.map((clip) => page.screenshot({ clip })));
  const before = await shoot();
  await hovered.hover();
  await page.waitForTimeout(500);
  await waitIdle(page);
  const after = await shoot();
  const change = async (i) => (await diffPng(page, before[i], after[i])).meanDelta;
  const { ratio } = await menuContrast(page, hovered.locator(".sklo-menu__item-label"));
  return { hovered: await change(0), other: await change(1), ratio };
}

/** The open menu's text color against the middle color of its panel, or of one part of it. */
async function menuContrast(page, part = page.locator("[role=menu]")) {
  const panel = await part.screenshot();
  return page.evaluate(async (png) => {
    const image = new Image();
    image.src = `data:image/png;base64,${png}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(image, 0, 0);
    const { data } = ctx.getImageData(0, 0, image.width, image.height);
    const median = [0, 1, 2].map((c) => data.filter((_, i) => i % 4 === c).sort()[data.length >> 3]);
    ctx.globalCompositeOperation = "copy";
    ctx.fillStyle = getComputedStyle(document.querySelector("[role=menuitem]")).color;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    const text = [r, g, b].map((v, c) => (v * a + median[c] * (255 - a)) / 255);
    const luminance = (rgb) => {
      const [lr, lg, lb] = rgb.map((v) => (v <= 10 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
    };
    const [hi, lo] = [luminance(text), luminance(median)].sort((x, y) => y - x);
    return { ratio: +((hi + 0.05) / (lo + 0.05)).toFixed(1), text: text.map(Math.round), glass: median };
  }, panel.toString("base64"));
}

async function checkControls(name, page) {
  const toggle = page.locator(".sklo-switch").first();
  const before = await toggle.getAttribute("aria-checked");
  await toggle.click();
  const segment = page.getByRole("radio", { name: "Optics" });
  await segment.click();
  await page.waitForTimeout(200);
  check(
    name,
    "Switch toggles and the segmented control selects",
    (await toggle.getAttribute("aria-checked")) !== before && (await segment.getAttribute("aria-checked")) === "true",
  );
  await toggle.evaluate((el) => el.click());
  await page.waitForTimeout(100);
  check(name, "Switch answers a click with no pointer (a label, a screen reader)", (await toggle.getAttribute("aria-checked")) === before);

  await page.getByRole("button", { name: "Menu" }).click();
  // The morph is over: software WebKit takes over a second for it.
  await page.waitForSelector('[role=menu][data-glass-mode="gl"]');
  await waitIdle(page);
  const menu = await page.locator("[role=menu]").boundingBox();
  await page.screenshot({ path: path.join(out, `${name}-lab-menu.png`) });
  check(
    name,
    "Menu opens inside the viewport",
    menu && menu.x >= 0 && menu.y >= 0 && menu.width > 0 && menu.y + menu.height <= VIEWPORT.height,
    JSON.stringify(menu),
  );
  const contrast = await menuContrast(page);
  check(name, "Menu text reads on the glass (contrast ≥ 4.5)", contrast.ratio >= 4.5, JSON.stringify(contrast));
  const lift = await menuHover(page);
  check(name, "Hovering a menu row marks that row, not only the panel", lift.hovered > lift.other + 6, JSON.stringify(lift));
  check(name, "The hovered row's text still reads (contrast ≥ 4.5)", lift.ratio >= 4.5, `${lift.ratio}`);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(800);
  const idle = await waitIdle(page);
  check(name, "0 fps once the menu has closed", idle?.fps === 0, JSON.stringify(idle));

  await page.locator(".dialkit-panel button", { hasText: "Export code" }).click();
  await page.waitForTimeout(200);
  const lab = await page.evaluate(() => ({
    exports: (document.querySelector('[role="dialog"]')?.textContent ?? "").includes("GlassMaterialProps"),
    credits: ["DialKit", "Josh Puckett"].every((text) => document.body.innerText.includes(text)),
  }));
  await page.getByRole("button", { name: "Close" }).click();
  check(name, "Export drawer shows the code and the lab credits DialKit", lab.exports && lab.credits, JSON.stringify(lab));

  const rings = {};
  await page.keyboard.press("Tab"); // focus moved from here on counts as keyboard focus
  for (const selector of [".sklo-tab.is-active", ".sklo-segment.is-active", ".sklo-button--icon-only"]) {
    const control = page.locator(selector).first();
    await control.focus();
    rings[selector] = await control.evaluate((el) => {
      const style = getComputedStyle(el);
      const ctx = document.createElement("canvas").getContext("2d");
      ctx.fillStyle = style.outlineColor;
      ctx.fillRect(0, 0, 1, 1);
      return {
        alpha: ctx.getImageData(0, 0, 1, 1).data[3],
        width: style.outlineStyle === "none" ? 0 : parseFloat(style.outlineWidth),
        radius: parseFloat(style.borderTopLeftRadius),
      };
    });
  }
  check(
    name,
    "Keyboard focus ring shows and keeps the control's corners",
    Object.values(rings).every((r) => r.alpha > 128 && r.width >= 1 && r.radius > 8),
    JSON.stringify(rings),
  );
  await page.evaluate(() => document.activeElement?.blur());
}

async function checkRedraw(name, page) {
  await open(page, "/lab?backdrop=grid&paused=1&parked=1");
  await page.keyboard.press("h");
  await waitIdle(page);
  const shot = (tag) => page.locator(DOCK).screenshot({ path: path.join(out, `${name}-grid${tag}.png`) });
  const first = await shot("");

  if (name === "chrome-srgb") srgbDock = first;
  if (name === "chrome-p3" && srgbDock) {
    const delta = await diffPng(page, srgbDock, first);
    check(name, "Display-P3 matches sRGB (mean Δ < 1.5)", delta.meanDelta < 1.5, JSON.stringify(delta));
  }

  // Some browsers bring a tab back with its canvases empty.
  await page.evaluate(() => {
    const { prototype } = WebGL2RenderingContext;
    const { linkProgram } = prototype;
    window.linked = 0;
    prototype.linkProgram = function (program) {
      window.linked += 1;
      return linkProgram.call(this, program);
    };
    for (const canvas of document.querySelectorAll(".sklo-gl-canvas")) {
      canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
    }
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForTimeout(500);
  await waitIdle(page);
  const tab = await diffPng(page, first, await shot("-tab-return"), { raw: true });
  check(name, "Coming back to the tab redraws the same pixels (max Δ ≤ 2)", tab.maxDelta <= 2, JSON.stringify(tab));
  const linked = await page.evaluate(() => window.linked);
  check(name, "Coming back to the tab builds no shader again", linked === 0, `${linked} built again`);

  await page.evaluate(async () => {
    const lost = window.__webgl2
      .filter((gl) => !gl.isContextLost())
      .map((gl) => gl.getExtension("WEBGL_lose_context"));
    for (const ext of lost) ext.loseContext();
    await new Promise((resolve) => setTimeout(resolve, 300));
    for (const ext of lost) ext.restoreContext();
  });
  await page.waitForTimeout(1200);
  await waitIdle(page);
  const restored = await diffPng(page, first, await shot("-context-restored"), { raw: true });
  check(name, "A lost and restored WebGL context redraws the same pixels (max Δ ≤ 2)", restored.maxDelta <= 2, JSON.stringify(restored));
  await page.getByRole("button", { name: "Menu" }).click();
  await page.waitForSelector('[role=menu][data-glass-mode="gl"]', { timeout: 15000 }).catch(() => {});
  const mode = await page.locator("[role=menu]").getAttribute("data-glass-mode");
  check(name, "A menu first opened after that is real glass", mode === "gl", String(mode));
  await page.keyboard.press("Escape");
}

async function checkOptions(name, page) {
  await open(page, "/lab?backdrop=grid&paused=1&parked=1");
  await page.keyboard.press("h");
  await waitIdle(page);
  const set = async (props) => {
    await page.evaluate((detail) => window.dispatchEvent(new CustomEvent("lab:props", { detail })), props);
    await page.waitForTimeout(250);
    await waitIdle(page, 15000);
  };
  const shot = () => page.locator(DOCK).screenshot();
  const base = await shot();

  // The first option needs shaders of its own.
  await page.evaluate(() => {
    let last = performance.now();
    window.__longestBlock = 0;
    window.__blockTimer = setInterval(() => {
      window.__longestBlock = Math.max(window.__longestBlock, performance.now() - last);
      last = performance.now();
    }, 10);
  });
  await set(OPTIONS.bezel);
  const block = await page.evaluate(() => (clearInterval(window.__blockTimer), Math.round(window.__longestBlock)));
  check(name, "Setting the first option blocks the page for less than 1 s", block < 1000, `${block} ms`);

  const deltas = {};
  for (const [option, props] of Object.entries(OPTIONS)) {
    await set(props);
    deltas[option] = (await diffPng(page, base, await shot())).maxDelta;
  }
  const dead = Object.keys(deltas).filter((option) => !(deltas[option] >= 4));
  check(name, `All ${Object.keys(OPTIONS).length} material options change the glass`, dead.length === 0, JSON.stringify(dead.length ? dead : deltas));
  await set({});
  const back = await diffPng(page, base, await shot(), { raw: true });
  check(name, "Undoing every option restores the same pixels (max Δ ≤ 2)", back.maxDelta <= 2, JSON.stringify(back));

  const track = await page.evaluate(() => {
    const el = document.querySelector(".sklo-switch");
    const canvas = el.querySelector("canvas");
    const box = canvas.getBoundingClientRect();
    const scale = canvas.width / box.width;
    // A column on the side of the track that the thumb leaves free, inside the round end.
    const x = Math.round((el.getBoundingClientRect().left - box.left + 15) * scale);
    const column = canvas.getContext("2d").getImageData(x, 0, 1, canvas.height).data;
    return column.filter((v, i) => i % 4 === 3 && v > 200).length / scale;
  });
  check(name, "The switch draws its track 28 px high", Math.abs(track - 28) <= 1, `${track} px`);

  const settle = {};
  for (const response of [0.2, 0.7]) {
    await set({ motion: { response } });
    settle[response] = await page.evaluate(async () => {
      const el = document.querySelector(".sklo-switch");
      const canvas = el.querySelector("canvas");
      const probe = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
      const start = performance.now();
      let changed = start;
      let last = "";
      el.click();
      while (performance.now() - changed < 500 && performance.now() - start < 4000) {
        await new Promise(requestAnimationFrame);
        probe.clearRect(0, 0, 96, 48);
        probe.drawImage(canvas, 0, 0, 96, 48);
        const now = String(probe.getImageData(0, 0, 96, 48).data);
        if (now !== last) changed = performance.now();
        last = now;
      }
      return Math.round(changed - start);
    });
  }
  check(name, "motion.response sets how long the switch takes", settle[0.7] > settle[0.2] * 1.8, `${settle[0.2]} ms at 0.2, ${settle[0.7]} ms at 0.7`);
}

/** The middle of the round button's glass, over a red picture, over nothing, and under one it is told to ignore. */
async function checkPage(name, page) {
  await open(page, "/lab?backdrop=grid&paused=1");
  await waitIdle(page);
  const redness = async (cover) => {
    await page.evaluate((how) => {
      document.querySelector("#cover")?.remove();
      if (!how) return;
      const picture = Object.assign(document.createElement("canvas"), { width: 8, height: 8 });
      const ctx = picture.getContext("2d");
      ctx.fillStyle = "#f00";
      ctx.fillRect(0, 0, 8, 8);
      const image = Object.assign(new Image(), { id: "cover", src: picture.toDataURL() });
      const over = how === "ignored" ? 90 : 10;
      image.style.cssText = `position:fixed;inset:0;width:100vw;height:100vh;z-index:${over}`;
      image.toggleAttribute("data-sklo-ignore", how === "ignored");
      document.body.append(image);
    }, cover);
    await page.waitForTimeout(500);
    await waitIdle(page);
    return page.evaluate(() => {
      const canvas = document.querySelector(".sklo-button--icon-only canvas");
      const { width, height } = canvas;
      const [r, g] = canvas.getContext("2d").getImageData(width / 2, height / 2 - height / 6, 1, 1).data;
      return r - g;
    });
  };
  const over = { nothing: await redness(null), picture: await redness("behind"), ignored: await redness("ignored") };
  await page.evaluate(() => document.querySelector("#cover")?.remove());
  check(
    name,
    "A picture behind the glass shows through it, one it is told to ignore doesn't",
    over.picture > 60 && Math.abs(over.nothing) < 12 && Math.abs(over.ignored) < 12,
    JSON.stringify(over),
  );
}

async function checkFeed(name, page) {
  await open(page, "/lab?backdrop=feed&bench=feed", 1400);
  const inks = await page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll(".lab-dock__row--bench .sklo-button")].map((el) => [el.textContent.trim(), el.dataset.fg]),
    ),
  );
  check(name, "Buttons over the white card read dark text on their own", inks.Eight === "dark" && inks.Ten === "dark", JSON.stringify(inks));

  const slider = await page.locator(".sklo-slider").first().boundingBox();
  const y = slider.y + slider.height / 2;
  await page.mouse.move(slider.x + slider.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(slider.x + slider.width + 80, y - 60, { steps: 4 });
  await page.mouse.move(slider.x - 80, y - 200, { steps: 4 });
  const selected = await page.evaluate(() => getSelection().toString().length);
  await page.mouse.up();
  check(name, "Dragging the slider selects no page text", selected === 0, `${selected} characters`);
  await waitIdle(page);

  const before = (await stats(page))?.page;
  await page.evaluate(() => {
    for (let i = 0; i < 6; i++) window.scrollBy(0, 48);
  });
  await page.waitForTimeout(80);
  const during = (await stats(page))?.page;
  check(
    name,
    "Scrolling the feed reads the page 0 times, atlas ≤ 32 MiB",
    before && during?.readings === before.readings && during.atlasBytes <= ATLAS_CAP_BYTES,
    JSON.stringify({ before: before?.readings, during: during?.readings, atlasBytes: during?.atlasBytes }),
  );
}

async function checkHomeAndPhone(name, page) {
  await open(page, "/");
  const missing = await page.evaluate(() =>
    [".sklo-tabbar", ".sklo-button", ".sklo-switch", ".sklo-slider"].filter((sel) => !document.querySelector(sel)),
  );
  const frost = await surfacesOnFrost(page);
  const idle = await waitIdle(page);
  await page.screenshot({ path: path.join(out, `${name}-home.png`) });
  check(
    name,
    "Homepage shows every control as real glass and settles to 0 fps",
    missing.length === 0 && frost.length === 0 && idle?.contexts === 1 && idle.fps === 0,
    JSON.stringify({ missing, frost, fps: idle?.fps, contexts: idle?.contexts }),
  );

  const switched = [await themeSwitch(page)];
  await waitIdle(page);
  switched.push(await themeSwitch(page));
  check(
    name,
    "Glass and its text follow a theme switch in the same frame",
    switched.every(({ late }) => late === 0),
    JSON.stringify(switched),
  );

  // Its own switch pinned, transitions off: only CSS hears of the system's theme.
  await page.evaluate(() => localStorage.setItem("sklo-theme", document.documentElement.dataset.theme));
  await page.addStyleTag({
    content: `* { transition: none !important }
      body :not([class*="sklo-"]) { background: none !important }
      html, body { background: #fff !important }
      @media (prefers-color-scheme: dark) { html, body { background: #000 !important } }`,
  });
  const ink = () => page.evaluate(() => document.querySelector(".sklo-button[data-fg]").dataset.fg);
  const inks = [];
  for (const colorScheme of ["light", "dark", "light"]) {
    await page.emulateMedia({ colorScheme });
    await page.waitForTimeout(600);
    inks.push(await ink());
  }
  await page.evaluate(() => localStorage.removeItem("sklo-theme"));
  check(name, "Glass follows a system theme that only CSS hears of", inks.join() === "dark,light,dark", inks.join());

  const overflow = {};
  const cut = [];
  await page.setViewportSize({ width: 390, height: 760 });
  // The tab bar has labels only with the icons of the tests.
  for (const url of ["/", "/lab?backdrop=grid&paused=1", "/lab?backdrop=grid&paused=1&icons=gradient"]) {
    await open(page, url, 400);
    overflow[url] = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    cut.push(...(await page.evaluate(() =>
      [...document.querySelectorAll(".sklo-tab__label, .sklo-segment__label")].flatMap((label) => {
        const text = document.createRange();
        text.selectNodeContents(label);
        const [room, needs] = [label.clientWidth, text.getBoundingClientRect().width];
        return needs > room + 1 ? [`${label.dataset.label}: ${room} of ${needs.toFixed(0)} px`] : [];
      }),
    )));
  }
  check(name, "Nothing is wider than a 390 px phone", Object.values(overflow).every((px) => px <= 0), JSON.stringify(overflow));
  check(name, "Tabs and segments show their whole labels on a phone", cut.length === 0, cut.join(", "));
}

/** Every page has one row in the list left of a wide page and one in the phone's sidebar, with the same icon. */
async function checkSidebars(name, page) {
  /** What the rows say, with each icon as its paths, and what is wrong with how they look. */
  const read = (selector) =>
    page.locator(selector).evaluateAll((rows) => ({
      rows: rows.map((row) => ({
        label: row.textContent.trim(),
        icon: [...row.querySelectorAll("svg path")].map((path) => path.getAttribute("d")).join(" "),
        current: row.getAttribute("aria-current") ?? "",
      })),
      cut: rows
        .filter((row) => {
          const text = document.createRange();
          text.selectNodeContents(row);
          const box = row.getBoundingClientRect();
          return text.getBoundingClientRect().right > box.right - 8 || row.scrollWidth > row.clientWidth;
        })
        .map((row) => row.textContent.trim()),
    }));
  const wrong = [];
  for (const url of ["/", "/components", "/components/segmented-control"]) {
    await page.setViewportSize({ width: 390, height: 760 });
    await open(page, url, 200);
    await page.locator(".docs-glass-nav__toggle").click();
    await page.locator(".sklo-sidebar__item").first().waitFor();
    const phone = await read(".sklo-sidebar__item");
    // Closing it goes one step back in the history, which would stop the next page from loading.
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !history.state?.skloPanel);
    await page.setViewportSize({ width: 1280, height: 760 });
    await open(page, url, 200);
    const wide = await read(".docs-sidebar a");
    const currents = wide.rows.filter(({ current }) => current === "page").length;
    if (phone.rows.length === 0 || phone.rows.some(({ icon }) => !icon)) wrong.push(`${url}: the phone's rows have no icons`);
    if (JSON.stringify(phone.rows) !== JSON.stringify(wide.rows)) {
      const labels = wide.rows.map(({ label, icon }) => `${label}${icon ? "" : " (no icon)"}`);
      wrong.push(`${url}: ${phone.rows.length} rows on a phone, ${wide.rows.length} on a wide page: ${labels.join(", ")}`);
    }
    if (currents !== 1) wrong.push(`${url}: ${currents} rows are the current page`);
    const headings = await page.locator(".docs-sidebar h2").allInnerTexts();
    if (headings.join() !== "Engine,Components") wrong.push(`${url}: the headings are "${headings.join()}"`);
    if (wide.cut.length) wrong.push(`${url}: no room for ${wide.cut.join(", ")}`);
  }
  check(name, "The wide page's sidebar has the phone's rows, icons and current page, under its two headings", wrong.length === 0, wrong.join(" | "));
}

/** Puts one thing behind a whole menu, and compares a line of pixels 6 px into its button and its panel. */
async function checkOneGlass(name, page) {
  await open(page, "/components/menu", 300);
  await page.addStyleTag({
    content: `.component-workbench__frame { position: fixed !important; inset: 0 !important; height: auto !important; z-index: 60 !important; background: #000 !important }
      .material-bench__grid { background: var(--behind) !important }`,
  });
  const trigger = page.locator(".component-workbench__frame .sklo-menu__trigger");
  const isRead = (more) => page.waitForFunction((n) => {
    const { readings, reading } = window.__skloEngine.stats().page;
    return readings >= n && !reading;
  }, more);
  const compare = async (behind) => {
    await isRead(0);
    const before = await page.evaluate((value) => {
      document.documentElement.style.setProperty("--behind", value);
      return window.__skloEngine.stats().page.readings;
    }, behind);
    // A busy browser takes over a second for it.
    await isRead(before + 1);
    await trigger.click();
    await page.waitForTimeout(1200);
    await page.mouse.move(2, 2);
    await page.waitForTimeout(300);
    const lines = [];
    for (const [part, inset] of [[trigger, 22], [page.locator("[role=menu]"), 40]]) {
      const box = await part.boundingBox();
      const clip = { x: Math.round(box.x + inset), y: Math.round(box.y + 6), width: Math.round(box.width - 2 * inset), height: 1 };
      lines.push(await lineOf(page, (await page.screenshot({ clip })).toString("base64")));
    }
    await page.keyboard.press("Escape");
    await page.waitForTimeout(600);
    return lines;
  };
  const off = {};
  for (const flat of ["#0d1117", "#5a6350", "#f1ede4"]) {
    const [button, panel] = await compare(flat);
    off[flat] = +Math.max(...button.color.map((v, c) => Math.abs(v - panel.color[c]))).toFixed(1);
  }
  check(name, "One glass: a menu has the colour of its button", Object.values(off).every((d) => d <= 3), JSON.stringify(off));
  const [button, panel] = await compare("repeating-linear-gradient(90deg, #0d1117 0 9px, #8fb7e8 9px 12px)");
  check(
    name,
    "One glass: a menu's rim shows as much as its button's",
    button.detail > 20 && Math.abs(panel.detail / button.detail - 1) < 0.25,
    `${panel.detail} and ${button.detail} levels`,
  );
}

/** Every component over the same page: the middle of each has the same colour and shows as much. */
async function checkSameGlass(name, page) {
  await open(page, "/lab?backdrop=grid&paused=1", 300);
  await page.evaluate(() => {
    const behind = document.createElement("div");
    behind.id = "behind";
    behind.style.cssText = "position: fixed; inset: 0; z-index: 1; background: #0d1117";
    document.querySelector(".lab-dock").before(behind);
    for (const part of document.querySelectorAll(".lab-dock .sklo-tab > *, .lab-dock .sklo-segment > *")) part.style.opacity = "0";
  });
  await page.addStyleTag({
    content: ".lab-dock .sklo-button > :not(canvas), [role=menu] > * { opacity: 0 !important } .lab-dock .sklo-button { color: transparent !important; text-shadow: none !important }",
  });
  const dock = page.locator(".lab-dock");
  // Clear of the lens at both ends, and of the pill on the first tab.
  const parts = {
    button: [dock.locator(".sklo-menu__trigger"), 18, 18],
    tabs: [dock.locator(".sklo-tabbar"), 180, 26],
    segments: [dock.locator(".sklo-segmented"), 110, 20],
    menu: [page.locator("[role=menu]"), 40, 40],
  };
  const compare = async (behind) => {
    await page.evaluate((value) => (document.querySelector("#behind").style.background = value), behind);
    await page.waitForTimeout(500);
    await parts.button[0].click();
    await page.waitForSelector('[role=menu][data-glass-mode="gl"]');
    await page.mouse.move(2, 2);
    await page.waitForTimeout(1500); // the light of the click has gone out
    const seen = {};
    for (const [part, [element, left, right]] of Object.entries(parts)) {
      const box = await element.boundingBox();
      const clip = { x: Math.round(box.x + left), y: Math.round(box.y + box.height / 2), width: Math.round(box.width - left - right), height: 1 };
      seen[part] = await lineOf(page, (await page.screenshot({ clip })).toString("base64"));
    }
    await page.keyboard.press("Escape");
    await page.waitForTimeout(600);
    return seen;
  };
  const off = {};
  for (const flat of ["#0d1117", "#f1ede4"]) {
    const { button, ...others } = await compare(flat);
    for (const [part, { color }] of Object.entries(others)) {
      off[`${part} ${flat}`] = +Math.max(...button.color.map((v, c) => Math.abs(v - color[c]))).toFixed(1);
    }
  }
  check(name, "Same glass: every component has the colour of a button", Object.values(off).every((d) => d <= 3), JSON.stringify(off));
  const lines = await compare("repeating-linear-gradient(90deg, #0d1117 0 9px, #8fb7e8 9px 12px)");
  const detail = Object.fromEntries(Object.entries(lines).map(([part, line]) => [part, line.detail]));
  // The stripes are 170 levels apart. A blur wider than they are leaves less than 10 of that.
  check(
    name,
    "Same glass: the page shows through the middle of every component, not a blur of it",
    Object.values(detail).every((levels) => levels > 40 && Math.abs(levels / detail.button - 1) < 0.25),
    JSON.stringify(detail),
  );
}

/** The mean colour of a row of pixels, and how many levels of green lie between its darker and lighter ones. */
const lineOf = (page, png) =>
  page.evaluate(async (data64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data64}`;
    await image.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height });
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0);
    const { data } = ctx.getImageData(0, 0, image.width, 1);
    const color = [0, 1, 2].map((c) => data.filter((_, i) => i % 4 === c).reduce((sum, v) => sum + v, 0) / image.width);
    const greens = [...data.filter((_, i) => i % 4 === 1)].sort((a, b) => a - b);
    return { color, detail: greens[Math.floor(greens.length * 0.95)] - greens[Math.floor(greens.length * 0.05)] };
  }, png);

/** From the first frame of a page until its glass is up, and while a menu opens, nothing shows a CSS blur. */
async function checkNoBlur(name, context) {
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.__blurred = {};
    const { port1, port2 } = new MessageChannel();
    // After every callback of the frame, so this is what gets painted.
    port1.onmessage = () => {
      for (const element of document.querySelectorAll("body *")) {
        // An edge is a blur by design, and DialKit isn't ours.
        if (element.closest(".sklo-scroll-edge, [class*=dialkit]")) continue;
        const style = getComputedStyle(element);
        const filter = style.backdropFilter ?? style.webkitBackdropFilter ?? "none";
        if (!filter.includes("blur") || style.visibility === "hidden" || !element.getClientRects().length) continue;
        const what = element.className.split(" ").slice(0, 2).join(".");
        window.__blurred[what] = (window.__blurred[what] ?? 0) + 1;
      }
      requestAnimationFrame(() => port2.postMessage(0));
    };
    requestAnimationFrame(() => port2.postMessage(0));
  });
  const seen = {};
  for (const path of ["/", "/lab?backdrop=ribbon&paused=1"]) {
    await open(page, path, 200);
    const trigger = page.locator(".lab-dock .sklo-menu__trigger");
    if (await trigger.count()) {
      await trigger.click();
      await page.waitForSelector('[role=menu][data-glass-mode="gl"]');
      await page.getByRole("menuitem", { name: "Export Code" }).click();
      await page.waitForTimeout(500);
    }
    Object.assign(seen, await page.evaluate(() => window.__blurred));
  }
  check(name, "No CSS blur is ever painted in place of the glass", Object.keys(seen).length === 0, `frames: ${JSON.stringify(seen)}`);
  await page.close();
}

/** The docs pages are not in the public repo, so a checkout without them has nothing to check here. */
async function checkComponentPages(name, page) {
  // Fetched by the page: Playwright's own client trips over connections the server closed for being idle.
  const get = (url) => page.evaluate(async (u) => fetch(u).then(async (r) => ({ status: r.status, html: await r.text() })), url);
  const index = await get("/components");
  if (index.status !== 200) return console.log(`  ${name}: no component pages in this checkout`);
  const slugs = [...new Set([...index.html.matchAll(/href="\/components\/([\w-]+)"/g)].map((m) => m[1]))];
  const broken = {};
  for (const slug of slugs) {
    await open(page, `/components/${slug}`, 100);
    const clip = await page.locator(".component-workbench__frame").evaluate((el) => getComputedStyle(el).overflow).catch(() => "no bench");
    const frost = await surfacesOnFrost(page);
    const code = await page.locator("pre").first().innerText().catch(() => "");
    if (clip !== "hidden" || frost.length || !code.includes("<Glass")) broken[slug] = { clip, frost, code: code.length };
  }
  check(name, `All ${slugs.length} component pages open styled, on real glass`, slugs.length === 18 && !Object.keys(broken).length, JSON.stringify(broken));
  await checkPlainPanes(name, page.context().browser(), slugs, check);

  if (slugs.includes("menu")) await checkOneGlass(name, page);
  if (slugs.includes("scroll-edge")) {
    await open(page, "/components/scroll-edge", 300);
    const edge = await page.locator(".component-workbench__frame").evaluate(async (frame) => {
      const scroller = [...frame.querySelectorAll("*")].find((el) => /auto|scroll/.test(getComputedStyle(el).overflowY));
      const shown = async (top) => {
        scroller.scrollTop = top;
        await new Promise((resolve) => setTimeout(resolve, 300));
        return Number(frame.querySelector(".sklo-scroll-edge").style.getPropertyValue("--sklo-edge-opacity"));
      };
      return { start: await shown(0), end: await shown(scroller.scrollHeight) };
    });
    check(name, "The scroll edge clears at the end of what scrolls under it", edge.start === 1 && edge.end === 0, JSON.stringify(edge));
  }

  const moved = {};
  for (const url of ["/toolkit", "/toolkit/fusion", "/reference/props", "/reference/engines", "/components/glass-stage", "/components/glass-button"]) {
    moved[url] = (await get(url)).status;
  }
  check(name, "Links to pages that moved still land somewhere", Object.values(moved).every((s) => s === 200), JSON.stringify(moved));
}

for (const name of Object.keys(engines).filter((engine) => picked.includes(engine))) {
  const browser = await engines[name]();
  try {
    const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 2 });
    // Keeps every WebGL2 context the page makes, so checkRedraw can lose the engine's, and notes when
    // each control became glass.
    await context.addInitScript(() => {
      const at = new Map();
      new MutationObserver((records) => {
        for (const { target } of records) {
          if (target.dataset.glassMode === "gl" && !at.has(target)) at.set(target, performance.now());
        }
        window.__glassAt = [...at.values()];
      }).observe(document, { subtree: true, attributes: true, attributeFilter: ["data-glass-mode"] });
      const getContext = HTMLCanvasElement.prototype.getContext;
      window.__webgl2 = [];
      HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
        const ctx = getContext.call(this, type, ...rest);
        if (type === "webgl2" && ctx && !window.__webgl2.includes(ctx)) window.__webgl2.push(ctx);
        return ctx;
      };
    });
    const page = await context.newPage();
    const errors = collectErrors(page);
    await checkEngine(name, page);
    await checkNoBlur(name, context);
    await checkControls(name, page);
    await checkSameGlass(name, page);
    await checkRedraw(name, page);
    await checkOptions(name, page);
    await checkPage(name, page);
    await checkFeed(name, page);
    await checkHomeAndPhone(name, page);
    await checkSidebars(name, page);
    await page.setViewportSize(VIEWPORT);
    await checkComponentPages(name, page);
    check(name, "Zero console or page errors", errors.length === 0, errors.join(" | "));
  } finally {
    await browser.close();
  }
}
finish();
