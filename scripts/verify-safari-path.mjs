// verify-safari-path.mjs: verify deterministic WebGL2 + old-WebKit mask-mode invariance.
//
// Runs the v3.0.0 single-context WebGL2 path at 3x mobile DPR and, with --old-webkit, forces
// every CSS mask to read as alpha (iOS 16-17 Safari behaviour) to prove maxDelta === 0.
//
//   node scripts/verify-safari-path.mjs --base http://127.0.0.1:3011 --out dist/a.png
//   node scripts/verify-safari-path.mjs --base http://127.0.0.1:3011 --out dist/b.png --old-webkit
//   node scripts/verify-safari-path.mjs --diff dist/a.png dist/b.png   # maxDelta must be 0

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { diffPng, glassReady, launchChrome } from "./lib/browsers.mjs";

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};

const DPR = 3;
const VIEWPORT = { width: 414, height: 736 };
const launch = () =>
  launchChrome([`--force-device-scale-factor=${DPR}`, `--window-size=${VIEWPORT.width},${VIEWPORT.height}`]);
const newPage = async (b) => (await b.newContext({ viewport: VIEWPORT, deviceScaleFactor: DPR })).newPage();

const browser = await launch();

if (flag("--diff")) {
  const page = await newPage(browser);
  const [a, b] = args.slice(args.indexOf("--diff") + 1);
  const result = await diffPng(page, readFileSync(a), readFileSync(b));
  console.log(JSON.stringify(result));
  await browser.close();
  process.exit(result.maxDelta === 0 ? 0 : 1);
}

const base = opt("--base", "http://127.0.0.1:3000");
const out = opt("--out", "dist/safari-path.png");
const repeat = Math.max(1, Number(opt("--repeat", 1)) || 1);
const loads = Math.max(1, Number(opt("--loads", 1)) || 1);

async function shootLoad(b) {
  const page = await newPage(b);
  await page.goto(`${base}/lab?engine=auto&backdrop=grid&paused=1&parked=1`, {
    waitUntil: "load",
  });
  await glassReady(page);
  if (flag("--old-webkit")) {
    await page.addStyleTag({ content: "*, *::before, *::after { mask-mode: alpha !important; }" });
  }
  await page.waitForTimeout(1600);
  const dom = await page.evaluate(() => ({
    tabBarMode: document.querySelector(".sklo-tabbar")?.getAttribute("data-glass-mode") ?? null,
    engine: window.__skloEngine?.stats() ?? null,
  }));
  const box = await page.locator(".lab-dock__row--bar").boundingBox();
  const dpr = await page.evaluate(() => window.devicePixelRatio);
  const cropRect = {
    x: Math.round(box.x * dpr),
    y: Math.round(box.y * dpr),
    width: Math.round(box.width * dpr),
    height: Math.round(box.height * dpr),
  };
  const crop = async (png) => {
    const b64 = await page.evaluate(
      async ([src, r]) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const c = new OffscreenCanvas(r.width, r.height);
        c.getContext("2d").drawImage(img, r.x, r.y, r.width, r.height, 0, 0, r.width, r.height);
        const bytes = new Uint8Array(await (await c.convertToBlob({ type: "image/png" })).arrayBuffer());
        let s = "";
        for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        return btoa(s);
      },
      [`data:image/png;base64,${png.toString("base64")}`, cropRect],
    );
    return Buffer.from(b64, "base64");
  };
  const frames = [];
  for (let i = 0; i < repeat; i++) frames.push(await page.screenshot());
  const shots = [];
  for (const frame of frames) shots.push(await crop(frame));
  await page.context().close();
  return { dom, shots };
}

const runs = [];
for (let i = 0; i < loads; i++) {
  const b = i === 0 ? browser : await launch();
  runs.push(await shootLoad(b));
  if (b !== browser) await b.close();
}
const { dom, shots } = runs[0];
mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
writeFileSync(out, shots[0]);
dom.identicalShots = `${runs.reduce((n, r) => n + r.shots.filter((s) => s.equals(r.shots[0])).length, 0)}/${repeat * loads}`;
if (loads > 1) {
  dom.identicalLoads = `${runs.filter((r) => r.shots[0].equals(shots[0])).length}/${loads}`;
  dom.loadHashes = runs.map((r) => createHash("sha256").update(r.shots[0]).digest("hex").slice(0, 8));
}
writeFileSync(out.replace(/\.png$/, ".json"), JSON.stringify(dom, null, 2));
console.log(JSON.stringify(dom));
if (runs.some((r) => r.dom.tabBarMode !== "gl" || r.dom.engine?.contexts !== 1)) {
  console.error("Expected glass from one WebGL2 context.");
  process.exitCode = 2;
} else if (runs.some((r) => r.shots.some((s) => !s.equals(r.shots[0])))) {
  console.error(`The still scene gave ${dom.identicalShots} identical shots.`);
  process.exitCode = 3;
} else if (runs.some((r) => !r.shots[0].equals(shots[0]))) {
  console.error(`Fresh loads gave ${dom.identicalLoads} identical shots.`);
  process.exitCode = 4;
}
await browser.close();
