// Icon slot checks in real browsers: Chrome (sRGB), WebKit and Firefox.
//
//  G-I1 Sanitizer: 32 known SVG XSS and fetch payloads, sanitised with sanitizeSvgMarkup and put in
//       the page with innerHTML (what React's dangerouslySetInnerHTML does), run no script and make
//       0 network requests in each engine's own parser. Raw payloads in the same page do trigger
//       both detectors, so the check can fail.
//  G-I2 Gradients: /lab?icons=gradient gives every tab the same gradient + clip-path icon (same
//       ids). Ids are unique in the document, every url(#…) resolves inside its own icon, and the
//       gradient paints in the bar and in the lifted droplet.
//  Swap: tapping a tab swaps icon / activeIcon,
//       then the engine is idle (0 redraws over 450 ms).
//  W12: a 20 px kind: "mask" icon at 3x is as sharp as the same glyph drawn inline (WebKit rasterises
//       an SVG <mask> inside CSS mask-image at 1x; a mask image must not go the same way).
//  Switch icons: an icon passed to the switch shows on the glass.
//  Slider icons: a clickable max icon is a named 44 px button that sets the slider to its max.
//
// Usage:
//   BASE_URL=http://127.0.0.1:3010 pnpm verify:icons
//   BASE_URL=http://127.0.0.1:3010 node scripts/verify-icon-slots.mjs

import { chromium, firefox, webkit } from "playwright";
import { baseUrl, collectErrors, createReport, diffPng, glassReady, webkitPath } from "./lib/browsers.mjs";
import { renderGlassIconToString, sanitizeSvgMarkup } from "../packages/sklo/src/core/icon.ts";
import { svgXssPayloads } from "../packages/sklo/tests/fixtures/svg-xss.mjs";

const { check, finish } = createReport("verify-icon-slots");
// Playwright's 30 s default fits a desktop GPU. A CI runner has none, so Chrome draws WebGL in
// software: its first /lab load took 45 to 49 s there and timed out in 3 of 6 runs. CI sets this.
const timeout = Number(process.env.VERIFY_TIMEOUT_MS ?? 30_000);

/**
 * Open the lab and wait for its own readiness signals, not "networkidle": the lab keeps a blob
 * script and a Google Fonts file in flight for ~10 s locally and never went idle within 30 s on CI.
 *
 * Waits use the context's default timeout (VERIFY_TIMEOUT_MS, 120 s on CI, where a lab load took
 * 30 to 49 s against ~3 s locally). Each load's time is logged so a real slowdown still shows up.
 */
async function openLab(page, query) {
  const t0 = Date.now();
  await page.goto(`${baseUrl}/lab?${query}`, { waitUntil: "load" });
  await page.waitForSelector(".sklo-tabbar .sklo-tab__icon svg.sklo-icon:visible");
  await glassReady(page, timeout);
  await page.evaluate(() => Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 5000))]));
  console.log(`  lab ready in ${Date.now() - t0} ms (${query})`);
}

/** Pixels whose channels spread by more than 120: the fixture's gradients, never the grey glass. */
const saturatedPixels = (page, png) =>
  page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0);
    const px = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let n = 0;
    for (let i = 0; i < px.length; i += 4) {
      if (Math.max(px[i], px[i + 1], px[i + 2]) - Math.min(px[i], px[i + 1], px[i + 2]) > 120) n++;
    }
    return n;
  }, png.toString("base64"));

const waitFrames = (page, n) =>
  page.evaluate(
    (count) =>
      new Promise((resolve) => {
        let left = count;
        const f = () => (--left <= 0 ? resolve() : requestAnimationFrame(f));
        requestAnimationFrame(f);
      }),
    n,
  );

// ---- G-I1 ------------------------------------------------------------------------------------------
async function verifySanitizer(engine, browser) {
  const page = await browser.newPage();
  page.setDefaultTimeout(timeout);
  const requests = [];
  let dialogs = 0;
  page.on("dialog", (d) => {
    dialogs++;
    d.dismiss().catch(() => {});
  });
  await page.route("**/*", (route) => {
    requests.push(route.request().url());
    route.abort().catch(() => {});
  });
  await page.setContent("<!doctype html><html><body><div id=root></div><div id=raw></div></body></html>");
  await page.evaluate(() => {
    window.__pwned = 0;
  });

  const js = "window.__pwned++";
  const sanitized = svgXssPayloads(js).map((p) => sanitizeSvgMarkup(p));
  await page.evaluate((list) => {
    const root = document.getElementById("root");
    for (const html of list) {
      const holder = document.createElement("span");
      holder.innerHTML = html;
      root.appendChild(holder);
    }
  }, sanitized);
  await page.waitForTimeout(400);
  await waitFrames(page, 4);
  const clean = { pwned: await page.evaluate(() => window.__pwned), requests: requests.length, dialogs };
  check(
    engine,
    "G-I1: 32 sanitised XSS payloads run no script and fetch nothing",
    clean.pwned === 0 && clean.requests === 0 && clean.dialogs === 0,
    JSON.stringify(clean),
  );

  // Positive control: the raw payloads in the same page trip both detectors.
  await page.evaluate((html) => {
    document.getElementById("raw").innerHTML = html;
  }, `<img src="https://evil.example/x.png" onerror="${js}">${svgXssPayloads(js)[7]}`);
  await page.waitForTimeout(400);
  const raw = { pwned: await page.evaluate(() => window.__pwned), requests: requests.length };
  check(engine, "G-I1 control: raw payloads trip the detectors", raw.pwned > 0 && raw.requests > 0, JSON.stringify(raw));
  await page.close();
}

// ---- W12 -------------------------------------------------------------------------------------------
async function maskSharpness(browser) {
  const ctx = await browser.newContext({ viewport: { width: 200, height: 120 }, deviceScaleFactor: 3 });
  ctx.setDefaultTimeout(timeout);
  const page = await ctx.newPage();
  const d = ["M4 20 20 4", "M4 4h16v16H4z", "M12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12z"];
  const inline = renderGlassIconToString({ kind: "path", d, strokeWidth: 1.5 }, { size: 20 });
  const standalone = inline.replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" ').replace(/stroke="currentColor"/, 'stroke="#000"');
  const src = `data:image/svg+xml;base64,${Buffer.from(standalone).toString("base64")}`;
  const mask = renderGlassIconToString({ kind: "mask", src }, { size: 20 });
  await page.setContent(
    `<!doctype html><body style="margin:0;background:#fff;color:#000"><div style="display:flex;gap:20px;padding:20px">` +
      `<span id=a style="display:inline-flex">${inline}</span><span id=b style="display:inline-flex">${mask}</span></div></body>`,
  );
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode?.())).then(() => new Promise((r) => setTimeout(r, 300))));
  const a = await page.locator("#a").screenshot();
  const b = await page.locator("#b").screenshot();
  const delta = await diffPng(page, a, b);
  await ctx.close();
  return delta;
}

// ---- G-I2, swap, slider icons ------------------------------------------------------------------------
async function verifyLab(engine, browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 }, deviceScaleFactor: 2 });
  ctx.setDefaultTimeout(timeout);
  const page = await ctx.newPage();
  const errors = collectErrors(page);

  await openLab(page, "backdrop=grid&paused=1&parked=1&icons=gradient");
  await page.keyboard.press("h"); // hides the panels
  await page.waitForTimeout(700);
  await waitFrames(page, 6);

  const refs = await page.evaluate(() => {
    const icons = [...document.querySelectorAll("svg.sklo-icon")];
    const ids = icons.flatMap((svg) => [...svg.querySelectorAll("[id]")].map((el) => el.id));
    const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
    const broken = [];
    for (const svg of icons) {
      for (const el of [svg, ...svg.querySelectorAll("*")]) {
        for (const attr of el.attributes) {
          const refs = /href$/.test(attr.name)
            ? [...attr.value.matchAll(/^#(.+)$/g)]
            : [...attr.value.matchAll(/url\(\s*['"]?#([^'")\s]+)/g)];
          for (const m of refs) {
            const id = m[1];
            const target = document.getElementById(id);
            if (!target || target.closest("svg.sklo-icon") !== svg) broken.push(`${attr.name}=${attr.value}`);
          }
        }
      }
    }
    return {
      // A tab has both of its icons, and shows one.
      bar: [...document.querySelectorAll(".sklo-tabbar .sklo-tab__icon svg.sklo-icon")].filter((svg) => svg.clientWidth > 0).length,
      ids: ids.length,
      dupes,
      broken,
    };
  });
  check(engine, `G-I2: ${refs.ids} icon ids unique, every url(#…) resolves inside its own icon`, refs.dupes.length === 0 && refs.broken.length === 0 && refs.bar === 4, JSON.stringify(refs));

  // Pixels: the gradient paints in the last tab of the bar, and in the droplet that is parked over the
  // first two, each compared against hidden icons.
  const lastTab = page.locator(".sklo-tabbar .sklo-tab").last();
  const barBox = await page.locator(".sklo-tabbar").first().boundingBox();
  const setHidden = (sel, hidden) =>
    page.evaluate(
      ([s, h]) => document.querySelectorAll(s).forEach((el) => (el.style.visibility = h ? "hidden" : "")),
      [sel, hidden],
    );
  const barSat = await saturatedPixels(page, await lastTab.screenshot());
  const dropletClip = barBox
    ? {
        x: Math.round(barBox.x + barBox.width * 0.14),
        y: Math.round(barBox.y),
        width: Math.round(barBox.width * 0.24),
        height: Math.round(barBox.height),
      }
    : null;
  const dropletSat = dropletClip ? await saturatedPixels(page, await page.screenshot({ clip: dropletClip })) : 0;
  await setHidden(".sklo-tabbar .sklo-tab__icon", true);
  await page.waitForTimeout(200);
  await waitFrames(page, 6);
  const barHiddenSat = await saturatedPixels(page, await lastTab.screenshot());
  const dropletHiddenSat = dropletClip ? await saturatedPixels(page, await page.screenshot({ clip: dropletClip })) : 0;
  check(engine, "G-I2: gradient paints in the bar", barSat - barHiddenSat > 120, `saturated px ${barSat} vs ${barHiddenSat} hidden`);
  check(
    engine,
    "G-I2: gradient paints in the lifted droplet",
    dropletSat - dropletHiddenSat > 60,
    `saturated px ${dropletSat} vs ${dropletHiddenSat} hidden`,
  );
  await setHidden(".sklo-tabbar .sklo-tab__icon", false);

  // Slider max icon: a named 44 px button that sets the slider to its max.
  const sliderIcon = await page.evaluate(() => {
    const btn = document.querySelector("button.sklo-slider__icon--max");
    const slider = document.querySelector(".sklo-slider-control [role=slider]");
    if (!btn || !slider) return null;
    const r = btn.getBoundingClientRect();
    btn.click();
    return { w: r.width, h: r.height, label: btn.getAttribute("aria-label") };
  });
  await waitFrames(page, 3);
  const valueNow = await page.evaluate(() => document.querySelector(".sklo-slider-control [role=slider]")?.getAttribute("aria-valuenow"));
  check(
    engine,
    "Slider max icon is a named 44 px button that sets the max",
    sliderIcon && sliderIcon.w >= 44 && sliderIcon.h >= 44 && sliderIcon.label && valueNow === "1",
    JSON.stringify({ ...sliderIcon, valueNow }),
  );

  // The engine hides the control's own CSS drawing; an icon passed to the switch lies on top and must stay.
  const glyph = await page.evaluate(() => {
    const el = document.querySelector('.sklo-switch[data-glass-mode="gl"][aria-checked="true"] .sklo-switch__glyph--on');
    const style = el && getComputedStyle(el);
    return style && { visibility: style.visibility, opacity: style.opacity };
  });
  check(engine, "A switch's own icon shows on the glass", glyph?.visibility === "visible" && glyph.opacity === "1", JSON.stringify(glyph));

  // Swap: unparked, tap "Saved". Active glyph swaps on the next frame, then single-context WebGL2 settles to 0 redraws.
  await openLab(page, "backdrop=grid&paused=1&icons=gradient");
  await page.waitForTimeout(700);
  const swap = await page.evaluate(async () => {
    const colours = (root) =>
      [...document.querySelectorAll(`${root} .sklo-tab__icon svg.sklo-icon`)].filter((svg) => svg.clientWidth > 0).map((svg) => svg.querySelector("stop")?.getAttribute("stop-color"));
    const tabs = document.querySelectorAll(".sklo-tabbar .sklo-tab");
    const before = colours(".sklo-tabbar");
    tabs[2].click();
    await new Promise((r) => requestAnimationFrame(() => r()));
    return { before, bar: colours(".sklo-tabbar") };
  });
  const expected = ["#ff0000", "#ff0000", "#00ff00", "#ff0000"];
  check(engine, "Swap: active glyph moves to the tapped tab on the next frame", JSON.stringify(swap.bar) === JSON.stringify(expected), JSON.stringify(swap));

  // Settle, then stay idle: count redraws in 450 ms windows from 1.2 s after the tap, and pass once
  // two windows in a row are empty (900 ms with 0 draws).
  await page.waitForTimeout(1200);
  const idle = await page.evaluate(async () => {
    const canvas = document.querySelector(".sklo-tabbar .sklo-gl-canvas");
    const orig = CanvasRenderingContext2D.prototype.drawImage;
    let calls = 0;
    CanvasRenderingContext2D.prototype.drawImage = function (...args) {
      if (this.canvas === canvas) calls++;
      return orig.apply(this, args);
    };
    const windowRedraws = () =>
      new Promise((resolve) => {
        calls = 0;
        setTimeout(() => resolve(calls), 450);
      });
    const windows = [];
    let quiet = 0;
    while (quiet < 2 && windows.length < 12) {
      const n = await windowRedraws();
      windows.push(n);
      quiet = n === 0 ? quiet + 1 : 0;
    }
    CanvasRenderingContext2D.prototype.drawImage = orig;
    const settleMs = Math.round(1200 + (windows.length - 2) * 450);
    return {
      settled: quiet >= 2,
      settleMs,
      windows,
      hasCanvas: Boolean(canvas),
      engine: window.__skloEngine?.stats() ?? null,
    };
  });
  check(engine, "Swap: engine settles and stays idle (2 × 450 ms with 0 redraws, within 12 windows)", idle.settled, JSON.stringify(idle));

  check(engine, "Zero console or page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
  await ctx.close();
}

async function run(engine, launch) {
  const browser = await launch();
  try {
    await verifySanitizer(engine, browser);
    await verifyLab(engine, browser);
  } finally {
    await browser.close();
  }
}

await run("chrome", () => chromium.launch({ channel: process.env.CHANNEL || "chrome", headless: true }));
if (webkitPath) await run("webkit", () => webkit.launch({ executablePath: webkitPath }));
else console.log("Skipping WebKit (set WEBKIT_PATH to run).");
await run("firefox", () => firefox.launch({ channel: process.env.FIREFOX_CHANNEL ?? "moz-firefox" }));

// W12: WebKit's mask icon against inline, with Chrome's as the noise floor.
const chromeBrowser = await chromium.launch({ channel: process.env.CHANNEL || "chrome", headless: true });
const chromeMask = await maskSharpness(chromeBrowser);
await chromeBrowser.close();
check("chrome", "W12 reference: 20 px mask icon vs inline at 3x", chromeMask.maxDelta < 255, JSON.stringify(chromeMask));
if (webkitPath) {
  const wk = await webkit.launch({ executablePath: webkitPath });
  const wkMask = await maskSharpness(wk);
  await wk.close();
  check(
    "webkit",
    "W12: 20 px mask icon at 3x is as sharp as inline (within Chrome's noise floor + 2)",
    wkMask.meanDelta <= chromeMask.meanDelta + 2,
    `webkit ${JSON.stringify(wkMask)}, chrome ${JSON.stringify(chromeMask)}`,
  );
}

finish();
