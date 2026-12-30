// Shared by the browser gates: how to start each engine, the pass/fail log and pixel comparison.

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium, firefox, webkit } from "playwright";

export const baseUrl = (process.env.BASE_URL ?? "http://127.0.0.1:3000").replace(/\/$/, "");

const CHROME_CHANNEL = process.env.CHANNEL || "chrome";
const GPU_ARGS = ["--use-gl=angle", "--enable-webgl", "--ignore-gpu-blocklist"];
export const FIREFOX_PREFS = {
  "webgl.force-enabled": true,
  "webgl.enable-webgl2": true,
  "layers.acceleration.disabled": false,
};

const FIREFOX_HEADED = process.env.FIREFOX_HEADED === "1";

export const launchFirefox = (channel = process.env.FIREFOX_CHANNEL || undefined) =>
  firefox.launch({
    channel: channel || undefined,
    headless: !FIREFOX_HEADED,
    firefoxUserPrefs: FIREFOX_PREFS,
    ...(FIREFOX_HEADED ? { env: { ...process.env, LIBGL_ALWAYS_SOFTWARE: "1" } } : {}),
  });

/**
 * How many pages of `browser` can be open side by side. Firefox with windows opens all of them at the same place, and on
 * X11 one that is covered by another gets no frames (`nsWindow::OnVisibilityNotifyEvent`).
 */
export const pagesAtOnce = (browser) => (FIREFOX_HEADED && browser.browserType().name() === "firefox" ? 1 : 3);

/** WebKit outside Playwright's own browser folder: `WEBKIT_PATH`, or this repo's Windows machine. */
export const webkitPath = [
  process.env.WEBKIT_PATH,
  "C:/Users/Asus/AppData/Local/Packages/Claude_pzs8sxrjxfjjc/LocalCache/Local/ms-playwright/webkit-2370/Playwright.exe",
].find((p) => p && existsSync(p));

export const launchChrome = (args = []) =>
  chromium.launch({
    channel: CHROME_CHANNEL,
    executablePath: process.env.CHROME_PATH || undefined,
    headless: true,
    args: [...GPU_ARGS, ...args],
  });

/** Every engine the gates cover, by name. */
export const engines = {
  "chrome-srgb": () => launchChrome(["--force-color-profile=srgb"]),
  "chrome-p3": () => launchChrome(["--force-color-profile=display-p3-d65"]),
  webkit: () => webkit.launch(webkitPath ? { executablePath: webkitPath } : {}),
  firefox: () => launchFirefox(),
};

/** Logs each check and, on `finish`, writes `results.json` and exits non-zero if any failed. */
export function createReport(name) {
  const out = path.resolve(process.env.VERIFY_OUTPUT ?? `dist/${name}`);
  mkdirSync(out, { recursive: true });
  const results = [];
  return {
    out,
    check(engine, check, ok, detail = "") {
      results.push({ engine, name: check, ok: Boolean(ok), detail });
      console.log(`${ok ? "PASS" : "FAIL"} [${engine}] ${check}${detail ? ` — ${detail}` : ""}`);
    },
    finish() {
      const failed = results.filter((r) => !r.ok).length;
      writeFileSync(path.join(out, "results.json"), JSON.stringify(results, null, 2));
      console.log(`\n${results.length - failed} passed, ${failed} failed. Output: ${out}`);
      process.exit(failed ? 1 : 0);
    },
  };
}

/** Collects page errors and console errors. */
export function collectErrors(page) {
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console.error: ${m.text()}`);
  });
  return errors;
}

/** Waits until the page's first control is WebGL glass with every shader compiled; until then it is CSS frost. */
export async function glassReady(page, timeout = 15_000) {
  try {
    await page.waitForFunction(() => document.querySelector(".sklo-tabbar, .sklo-button")?.dataset.glassMode === "gl", null, { timeout });
    await page.waitForFunction(() => window.__skloEngine?.stats().compiling === false, null, { timeout });
  } catch (error) {
    const diag = await page
      .evaluate(() => ({
        mode: document.querySelector(".sklo-tabbar, .sklo-button")?.dataset.glassMode ?? null,
        engine: window.__skloEngine?.stats() ?? null,
        webgl2: Boolean(document.createElement("canvas").getContext("webgl2")),
      }))
      .catch(() => null);
    throw new Error(`${error.message} (diag: ${JSON.stringify(diag)})`);
  }
}

/**
 * Largest and mean per-pixel channel difference between two PNG buffers, and the columns `from`..`to`
 * where it shows, compared inside `page`. Pass `raw` for two shots from one engine: converting Display-P3 shots to sRGB turns a difference of 1 into 5.
 */
export function diffPng(page, a, b, { raw = false } = {}) {
  return page.evaluate(
    async ({ sources, colorSpaceConversion }) => {
      const load = async (base64) => {
        const png = await (await fetch(`data:image/png;base64,${base64}`)).blob();
        const image = await createImageBitmap(png, { colorSpaceConversion });
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(image, 0, 0);
        return ctx.getImageData(0, 0, canvas.width, canvas.height);
      };
      const [ia, ib] = await Promise.all(sources.map(load));
      if (ia.width !== ib.width || ia.height !== ib.height) return { sizeMismatch: true };
      const da = ia.data;
      const db = ib.data;
      const n = da.length / 4;
      let max = 0;
      let sum = 0;
      let over = 0;
      let from = ia.width;
      let to = -1;
      for (let i = 0; i < da.length; i += 4) {
        const d = Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2]));
        max = Math.max(max, d);
        sum += d;
        if (d > 24) over++;
        if (d > 12) {
          const x = (i / 4) % ia.width;
          from = Math.min(from, x);
          to = Math.max(to, x);
        }
      }
      return { maxDelta: max, meanDelta: +(sum / n).toFixed(3), pctOver24: +((100 * over) / n).toFixed(2), from, to };
    },
    { sources: [a.toString("base64"), b.toString("base64")], colorSpaceConversion: raw ? "none" : "default" },
  );
}
