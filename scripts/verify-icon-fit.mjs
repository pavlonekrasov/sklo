// Browser checks for icon sizing across icon libraries in each slot.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium, firefox, webkit } from "playwright";
import { webkitPath } from "./lib/browsers.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkgDir = path.join(repo, "packages/sklo");
const require = createRequire(path.join(pkgDir, "package.json"));
const { createElement: h } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const sklo = require(path.join(pkgDir, "dist/index.cjs"));
const css = readFileSync(path.join(pkgDir, "dist/styles.css"), "utf8");

const phosphorDir = path.dirname(require.resolve("@phosphor-icons/react/package.json"));
const { HouseIcon } = await import(pathToFileURL(path.join(phosphorDir, "dist/index.es.js")).href);

const LIBRARIES = {
  lucide: () => h(require("lucide-react").House),
  tabler: () => h(require("@tabler/icons-react").IconHome),
  phosphor: () => h(HouseIcon),
  heroicons: () => h(require("@heroicons/react/24/outline").HomeIcon),
};
const OWN_SIZE = { lucide: 24, tabler: 24 };

const noop = () => {};
const SLOTS = [
  ["tab", 17, (icon, style) => h(sklo.GlassTabBar, { items: [{ id: "a", label: "A", icon }], value: "a", onChange: noop, style })],
  ["tab-icons", 20, (icon, style) => h(sklo.GlassTabBar, { items: [{ id: "a", label: "A", icon }], value: "a", onChange: noop, size: "icons", style })],
  ["round", 20, (icon, style) => h(sklo.GlassButton, { iconOnly: true, "aria-label": "A", leadingIcon: icon, style })],
  ["segment", 15, (icon, style) => h(sklo.GlassSegmentedControl, { items: [{ id: "a", label: "A", icon }], value: "a", onChange: noop, style })],
  ["button-sm", 15, (icon, style) => h(sklo.GlassButton, { size: "sm", leadingIcon: icon, style }, "A")],
  ["button-md", 17, (icon, style) => h(sklo.GlassButton, { leadingIcon: icon, style }, "A")],
  ["button-lg", 19, (icon, style) => h(sklo.GlassButton, { size: "lg", leadingIcon: icon, style }, "A")],
  ["slider", 17, (icon, style) => h(sklo.GlassSlider, { value: 0.5, onValueChange: noop, "aria-label": "A", minIcon: icon, style })],
  ["switch", 12, (icon, style) => h(sklo.GlassSwitch, { checked: true, onCheckedChange: noop, "aria-label": "A", onIcon: icon, style })],
];

const cases = [];
for (const [lib, make] of Object.entries(LIBRARIES)) {
  for (const [slot, size, render] of SLOTS) {
    cases.push([`fit/${lib}/${slot}`, size, render(make())]);
    cases.push([`resize/${lib}/${slot}`, 22, render(make(), { "--sklo-icon-size": "22px" })]);
    if (OWN_SIZE[lib]) cases.push([`auto/${lib}/${slot}`, OWN_SIZE[lib], render(make(), { "--sklo-icon-size": "auto" })]);
  }
}
const { House } = require("lucide-react");
for (const [slot, , render] of SLOTS) {
  cases.push([`class-wins/${slot}`, 30, render(h(House, { className: "user-icon-30" }))]);
  cases.push([`inline-wins/${slot}`, 26, render(h(House, { style: { width: 26, height: 26 } }))]);
}
const descriptor = { kind: "svg", svg: '<svg viewBox="0 0 24 24"><path d="M4 12l5 5L20 6"/></svg>' };
cases.push(["descriptor/tab", 17, SLOTS[0][2](descriptor)]);
cases.push(["descriptor/round", 20, SLOTS[2][2](descriptor)]);

const body = cases
  .map(([id, , el]) => `<div class="case" data-case="${id}">${renderToStaticMarkup(el)}</div>`)
  .join("\n");
const font = renderToStaticMarkup(
  SLOTS[0][2](h("span", { className: "font-icon", style: { fontSize: 23, lineHeight: 1 } }, "H")),
);
const html = `<!doctype html><html><head><meta charset="utf-8"><style>${css}
body { margin: 0; padding: 16px; display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-start; background: #888; }
.case { padding: 4px; }
.user-icon-30 { width: 30px; height: 30px; }
</style></head><body>${body}<div class="case" data-case="font">${font}</div></body></html>`;

const engines = { chromium, webkit, firefox };
const picked = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(engines);

let failures = 0;
for (const name of picked) {
  const browser = await engines[name].launch(name === "webkit" && webkitPath ? { executablePath: webkitPath } : {});
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.setContent(html);
  const boxes = await page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll(".case")].map((c) => {
        const slot = c.querySelector(
          ".sklo-tab__icon, .sklo-segment__icon, .sklo-button__icon, .sklo-slider__icon, .sklo-switch__glyph",
        );
        const el = slot?.querySelector(":scope svg, :scope .font-icon, :scope .sklo-icon");
        if (!el) return [c.dataset.case, null];
        const r = el.getBoundingClientRect();
        return [c.dataset.case, { w: r.width, h: r.height, fontSize: getComputedStyle(el).fontSize }];
      }),
    ),
  );
  let pass = 0;
  const bad = [];
  for (const [id, want] of cases) {
    const b = boxes[id];
    const ok = b && Math.abs(b.w - want) <= 0.5 && Math.abs(b.h - want) <= 0.5;
    if (ok) pass++;
    else bad.push(`${id}: want ${want}, got ${b ? `${b.w.toFixed(2)}x${b.h.toFixed(2)}` : "no icon"}`);
  }
  const f = boxes.font;
  if (f && f.fontSize === "23px") pass++;
  else bad.push(`font: want font-size 23px, got ${f?.fontSize}`);
  const total = cases.length + 1;
  failures += bad.length;
  console.log(`${name}: ${pass}/${total} icon boxes as expected`);
  for (const line of bad) console.log(`  FAIL ${line}`);
  await browser.close();
}
process.exit(failures ? 1 : 0);
