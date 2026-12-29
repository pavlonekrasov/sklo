import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import React from "react";
import { renderToString } from "react-dom/server";

const pkgRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (absPath) => readFileSync(absPath, "utf8");

test("scroll edge uses the page background and accepts a local tint override", async () => {
  const { GlassScrollEdge } = await import("../dist/index.js");
  const defaults = renderToString(React.createElement(GlassScrollEdge));
  assert.match(defaults, /--sklo-edge-tint:var\(--bg, #faf8f4\)/);
  const custom = renderToString(
    React.createElement(GlassScrollEdge, {
      tintColor: "red",
      style: { "--sklo-edge-tint": "blue" },
    }),
  );
  assert.match(custom, /--sklo-edge-tint:blue/);
  assert.doesNotMatch(custom, /--sklo-edge-tint:red/);
});

test("solid tab indicators use the same appearance through props and material optics", async () => {
  const { GlassTabBar } = await import("../dist/index.js");
  const props = {
    items: [{ id: "one", label: "One" }],
    value: "one",
    onChange: () => {},
  };
  const render = (options) => renderToString(React.createElement(GlassTabBar, { ...props, ...options }));
  const solid = render({ activePill: "solid" });
  assert.match(solid, /sklo-tabbar--solid/);
  assert.equal(render({ optics: { activePill: "solid" } }), solid);
  assert.equal(render({ activePill: "obsolete" }), render({}));
});

test("built dist ESM/CJS exports, banners, CSS parity, and pure-Node React SSR hold cleanly", async (t) => {
  const distIndexEsm = path.join(pkgRoot, "dist/index.js");
  const distIndexCjs = path.join(pkgRoot, "dist/index.cjs");
  const distCoreEsm = path.join(pkgRoot, "dist/core/index.js");
  const distCoreCjs = path.join(pkgRoot, "dist/core/index.cjs");
  const distEngineEsm = path.join(pkgRoot, "dist/engine/index.js");
  const distEngineCjs = path.join(pkgRoot, "dist/engine/index.cjs");
  const distCss = path.join(pkgRoot, "dist/styles.css");
  const srcCss = path.join(pkgRoot, "src/styles/styles.css");

  if (!existsSync(distIndexEsm)) {
    t.skip("dist/ not built yet; run pnpm build:pkg first");
    return;
  }

  assert.equal(read(distIndexEsm).startsWith('"use client";'), true, "dist/index.js must start with \"use client\";");
  assert.equal(read(distIndexCjs).startsWith('"use client";'), true, "dist/index.cjs must start with \"use client\";");
  assert.equal(read(distCoreEsm).includes('"use client"'), false, "dist/core/index.js must not include \"use client\"");
  assert.equal(read(distCoreCjs).includes('"use client"'), false, "dist/core/index.cjs must not include \"use client\"");
  assert.equal(read(distCss), read(srcCss), "dist/styles.css must match src/styles/styles.css byte-for-byte");

  const require = createRequire(import.meta.url);
  const esm = await import(pathToFileURL(distIndexEsm).href);
  const cjs = require(distIndexCjs);
  const coreEsm = await import(pathToFileURL(distCoreEsm).href);
  const coreCjs = require(distCoreCjs);
  const engineEsm = await import(pathToFileURL(distEngineEsm).href);
  const engineCjs = require(distEngineCjs);

  assert.deepEqual(Object.keys(esm).sort(), Object.keys(cjs).sort(), "root ESM and CJS exports must match");
  assert.deepEqual(Object.keys(coreEsm).sort(), Object.keys(coreCjs).sort(), "/core ESM and CJS exports must match");
  assert.deepEqual(Object.keys(engineEsm).sort(), Object.keys(engineCjs).sort(), "/engine ESM and CJS exports must match");

  // What an app imports. The engine's own parts are on /engine, for people who build a layer without React.
  for (const name of ["GlassEngine", "ButtonLayer", "compileVertexShader", "hasIcon", "assignOrders", "resolveLook"]) {
    assert.equal(name in esm, false, `${name} is internal: not a root export`);
  }
  for (const name of ["assignOrders", "SceneLedger", "resolveSurfaceOptics", "resolveLook"]) {
    assert.equal(name in coreEsm, false, `${name} is internal: not a /core export`);
  }
  for (const name of ["GlassEngine", "ButtonLayer", "TabBarLayer", "MenuLayer"]) assert.ok(name in engineEsm, `/engine exports ${name}`);
  for (const name of ["resolveGlassConfig", "resolveGlassMotion", "parseCssColor", "readGlassCapabilities", "getProMotionStatus"]) {
    assert.ok(name in esm, `the root still exports ${name}, as 2.2 did`);
  }

  const components = ["ActionSheet", "Alert", "Button", "ContextMenu", "Menu", "PageControl", "Popover", "ScrollEdge", "SearchField", "SegmentedControl", "Select", "Sheet", "Sidebar", "Slider", "Stepper", "Switch", "TabBar", "Toolbar"];
  assert.deepEqual(Object.keys(esm).filter((name) => /^Glass[A-Z]\w+$/.test(name)).sort(), components.map((name) => `Glass${name}`));

  // Every one of them on the server, on its own: there is nothing to wrap them in.
  const {
    GlassTabBar,
    GlassSegmentedControl,
    GlassMenu,
    GlassButton,
    GlassSwitch,
    GlassSlider,
    GlassScrollEdge,
  } = cjs;

  const h = React.createElement;
  const [items, onChange] = [[{ id: "one", label: "One" }, { id: "two", label: "Two" }], () => {}];
  const normalHtml = renderToString(
    h(
      "main",
      null,
      h(GlassTabBar, { items, value: "one", onChange, variant: "clear", motion: { preset: "bouncy" } }),
      h(GlassSegmentedControl, { items, value: "one", onChange }),
      h(GlassButton, { size: "md" }, "Action"),
      h(GlassButton, { href: "/docs" }, "Docs"),
      h(
        GlassMenu,
        { defaultOpen: true },
        h(GlassMenu.Trigger, null, "Actions"),
        h(
          GlassMenu.Content,
          null,
          h(GlassMenu.Item, null, "New File"),
          h(GlassMenu.Separator, null),
          h(GlassMenu.Item, { destructive: true }, "Delete"),
        ),
      ),
      h(GlassSwitch, { checked: true, onCheckedChange: onChange }),
      h(GlassSlider, { value: 0.62, onValueChange: onChange }),
      h(GlassScrollEdge, { position: "bottom" }),
    ),
  );
  assert.match(normalHtml, /<a [^>]*href="\/docs"[^>]*class="[^"]*sklo-button/, "a button with an href is a link");
  assert.ok(normalHtml.includes('role="tablist"'));
  assert.ok(normalHtml.includes('role="radiogroup"'));
  assert.ok(normalHtml.includes('role="menu"'));
  assert.ok(normalHtml.includes('role="menuitem"'));
  assert.ok(normalHtml.includes('role="switch"'));
  assert.ok(normalHtml.includes('role="slider"'));
  assert.equal(normalHtml.includes("NaN"), false, "normal SSR HTML must contain zero NaN");

  const broken = { refraction: NaN, frost: NaN, motion: { response: NaN, bounce: NaN, elasticity: NaN } };
  const edgeHtml = renderToString(
    h(
      "main",
      null,
      h(GlassTabBar, { ...broken, items: [], value: "missing", onChange }),
      h(GlassSegmentedControl, { ...broken, items: [], value: "missing", onChange }),
      h(GlassSlider, { ...broken, value: 50, min: 10, max: 10, onValueChange: onChange }),
      h(GlassSlider, { value: NaN, min: 0, max: 1, onValueChange: onChange }),
      h(GlassScrollEdge, { height: NaN, fadeDistance: NaN }),
    ),
  );
  assert.equal(edgeHtml.includes("NaN"), false, `pathological SSR HTML leaked NaN: ${edgeHtml}`);
});
