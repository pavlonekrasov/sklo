import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import React, { createElement as h } from "react";
import { renderToString } from "react-dom/server";
import tsupConfig from "../tsup.config.ts";

{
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

    for (const name of ["GlassEngine", "ButtonLayer", "glass", "compileVertexShader", "hasIcon", "assignOrders", "resolveLook"]) {
      assert.equal(name in esm, false, `${name} is internal: not a root export`);
    }
    for (const name of ["assignOrders", "SceneLedger", "resolveSurfaceOptics", "resolveLook", "glass"]) {
      assert.equal(name in coreEsm, false, `${name} is internal: not a /core export`);
    }
    for (const name of ["glass", "GlassEngine", "ButtonLayer", "TabBarLayer", "MenuLayer"]) assert.ok(name in engineEsm, `/engine exports ${name}`);
    assert.equal(/(?:from\s+|require\()["']react/.test(read(distEngineEsm)), false, "dist/engine/index.js must not import React");
    assert.equal(/(?:from\s+|require\()["']react/.test(read(distEngineCjs)), false, "dist/engine/index.cjs must not import React");
    for (const name of ["resolveGlassConfig", "resolveGlassMotion", "parseCssColor", "readGlassCapabilities", "getProMotionStatus"]) {
      assert.ok(name in esm, `the root still exports ${name}, as 2.2 did`);
    }

    const components = ["ActionSheet", "Alert", "Button", "ContextMenu", "Menu", "PageControl", "Popover", "ScrollEdge", "SearchField", "SegmentedControl", "Select", "Sheet", "Sidebar", "Slider", "Stepper", "Switch", "TabBar", "Toolbar"];
    assert.deepEqual(Object.keys(esm).filter((name) => /^Glass[A-Z]\w+$/.test(name)).sort(), components.map((name) => `Glass${name}`));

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
}

{
  const {
    GlassActionSheet,
    GlassAlert,
    GlassButton,
    GlassContextMenu,
    GlassMenu,
    GlassPageControl,
    GlassPopover,
    GlassSearchField,
    GlassSelect,
    GlassSheet,
    GlassSidebar,
    GlassSlider,
    GlassStepper,
    GlassTabBar,
    GlassToolbar,
  } = await import(new URL("../dist/index.js", import.meta.url));

  const labels = (html) => [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map(([, inside]) => inside.replace(/<[^>]*>/g, ""));
  const orders = [{ id: "new", label: "Newest first" }, { id: "old", label: "Oldest first" }];
  const tabs = [{ id: "home", label: "Home" }, { id: "you", label: "You" }];

  test("the server renders a toolbar whose buttons can be used, with one piece of glass for each group", () => {
    const html = renderToString(
      h(GlassToolbar, { "aria-label": "Tools" },
        h(GlassToolbar.Group, { "aria-label": "Style" },
          h(GlassButton, { iconOnly: true, "aria-label": "Bold", "aria-pressed": true }),
          h(GlassMenu, null, h(GlassMenu.Trigger, null, "More"), h(GlassMenu.Content, null, h(GlassMenu.Item, null, "One")))),
        h(GlassToolbar.Spacer),
        h(GlassButton, { prominent: true }, "Done")),
    );
    assert.match(html, /role="toolbar" aria-label="Tools"/);
    assert.equal(html.match(/sklo-gl-canvas/g).length, 2, "the group and the button beside it, not the ones in the group");
    assert.doesNotMatch(html, /tabindex="-1"/i, "every button can be reached until the page is there");
    assert.doesNotMatch(html, /role="menu"/);
  });

  test("a search field is a form with a name, and its cancel button is there but out of sight", () => {
    const html = renderToString(h(GlassSearchField, { placeholder: "Find a page", defaultValue: "glass" }));
    assert.match(html, /<form role="search"/);
    assert.match(html, /<input[^>]*aria-label="Find a page"[^>]*value="glass"/);
    assert.match(html, /aria-label="Cancel"/);
    assert.match(html, /aria-label="Clear"/);
  });

  test("closed popovers, alerts, action sheets, sidebars and sheets leave nothing in the page but their buttons", () => {
    const popover = renderToString(h(GlassPopover, null, h(GlassPopover.Trigger, null, "Options"), h(GlassPopover.Content, null, "Text")));
    const ask = renderToString(h(GlassActionSheet, null, h(GlassActionSheet.Trigger, null, "Close"), h(GlassActionSheet.Content, { title: "Keep it?" })));
    const bar = renderToString(h(GlassSidebar, null, h(GlassSidebar.Trigger, null, "Pages"), h(GlassSidebar.Content, null, "Text")));
    for (const html of [popover, ask, bar]) {
      assert.match(html, /aria-haspopup="dialog" aria-expanded="false"/);
      assert.doesNotMatch(html, /role="dialog"/);
    }
    for (const open of [false, true]) {
      const alert = h(GlassAlert, { open, onOpenChange() {}, title: "Delete?" }, h(GlassAlert.Cancel, null, "Cancel"));
      assert.equal(renderToString(alert), "", "an alert needs a page to stand on");
      assert.equal(renderToString(h(GlassSheet, { open, onOpenChange() {}, title: "Notes" }, "Text")), "", "a sheet needs a page to stand on");
    }
  });

  test("a part without its whole says what is missing", () => {
    assert.throws(() => renderToString(h(GlassPopover.Content, null, "Text")), /GlassPopover subcomponents must be rendered inside <GlassPopover>/);
    assert.throws(() => renderToString(h(GlassMenu.Item, null, "Text")), /GlassMenu subcomponents must be rendered inside <GlassMenu>/);
    assert.throws(() => renderToString(h(GlassSidebar.Item, { href: "/" }, "Home")), /GlassSidebar subcomponents must be rendered inside <GlassSidebar>/);
    assert.throws(() => renderToString(h(GlassActionSheet.Content, null, "Text")), /GlassActionSheet subcomponents must be rendered inside <GlassActionSheet>/);
  });

  test("a prominent button has its white label and its colour, whatever the glass around it is", () => {
    const optics = { tintColor: "#404040", bodyOpacity: 0.2, foreground: "dark" };
    const html = renderToString(h(GlassToolbar, { "aria-label": "Note", adaptiveContrast: false, optics }, h(GlassButton, { prominent: true }, "Done"), h(GlassButton, null, "View")));
    const [done, view] = html.split("<button").slice(1);
    assert.match(done, /data-fg="light"/);
    assert.match(view, /data-fg="dark"/);
  });

  test("on an action sheet what destroys comes first and Cancel last, however they are written", () => {
    const { Action, Cancel, Content, Trigger } = GlassActionSheet;
    const html = renderToString(
      h(GlassActionSheet, { defaultOpen: true },
        h(Trigger, null, "Close"),
        h(Content, { title: "Keep it?", message: "Nobody has it yet." },
          h(Cancel, null, "Cancel"), h(Action, null, "Save"), h(Action, { destructive: true }, "Delete"))),
    );
    assert.deepEqual(labels(html), ["Close", "Delete", "Save", "Cancel"]);
    assert.match(html, /<h2[^>]*>Keep it\?<\/h2>/);
    assert.match(html, /aria-describedby=/);
  });

  test("a sidebar is a dialog with a navigation, its sections have names, and what has an address is a link", () => {
    const { Content, Item, Section, Trigger } = GlassSidebar;
    const html = renderToString(
      h(GlassSidebar, { defaultOpen: true, onNavigate() {} },
        h(Trigger, { iconOnly: true, "aria-label": "Pages" }),
        h(Content, null,
          h(Section, { title: "Library" }, h(Item, { href: "/notes", current: true }, "Notes"), h(Item, { href: "/old", disabled: true }, "Old")),
          h(Section, { "aria-label": "More" }, h(Item, null, "Empty bin")))),
    );
    assert.match(html, /role="dialog" aria-modal="true"/);
    assert.match(html, /<nav class="sklo-sidebar__nav" aria-labelledby="([^"]+)"/);
    const [, title] = html.match(/<section aria-labelledby="([^"]+)"/);
    assert.ok(html.includes(`<h2 id="${title}"`), "a section is named by its title");
    assert.match(html, /<section aria-label="More"/);
    assert.match(html, /<li><a href="\/notes"[^>]*aria-current="page"/);
    assert.equal(html.match(/<a /g).length, 1, "one that can't be used is no link");
    assert.deepEqual(labels(html).slice(1), ["Old", "Empty bin"]);
  });

  test("a button in a sheet's title line is one of the library's own", () => {
    assert.doesNotThrow(() => renderToString(h(GlassSheet, { open: true, onOpenChange() {}, title: "Notes", action: h(GlassButton, { prominent: true }, "Done") })));
  });

  test("a select says what is chosen, is as wide as any option, and goes with a form", () => {
    const html = renderToString(h(GlassSelect, { items: orders, defaultValue: "old", name: "order", "aria-label": "Sort by" }));
    assert.match(html, /<button[^>]*role="combobox"[^>]*>/);
    for (const has of [/aria-haspopup="listbox"/, /aria-expanded="false"/]) assert.match(html, has);
    assert.match(html, /<span>Newest first<\/span><span data-current="true">Oldest first<\/span>/, "both options hold its width open");
    assert.match(html, /<input type="hidden" name="order" value="old"\/>/);
    assert.doesNotMatch(html, /role="listbox"/, "the list comes when it is opened");
    assert.doesNotMatch(renderToString(h(GlassSelect, { items: orders, name: "order", disabled: true })), /type="hidden"/);
    const empty = renderToString(h(GlassSelect, { items: orders, placeholder: "Choose" }));
    assert.match(empty, /<span class="sklo-select__placeholder" data-current="true">Choose<\/span>/);
  });

  test("a context menu leaves nothing in the page but what it is about", () => {
    const html = renderToString(
      h(GlassContextMenu, null, h(GlassContextMenu.Trigger, { className: "photo" }, "A lake"), h(GlassContextMenu.Content, null, h(GlassContextMenu.Item, null, "Copy"))),
    );
    assert.equal(html, '<div class="sklo-context-menu__area photo">A lake</div>');
    assert.throws(() => renderToString(h(GlassContextMenu.Trigger)), /GlassContextMenu subcomponents must be rendered inside <GlassContextMenu>/);
  });

  test("a stepper is one spin button, and the button that would go past an end is off", () => {
    const html = renderToString(h(GlassStepper, { value: 1, min: 1, max: 9, name: "copies", "aria-label": "Copies" }));
    assert.match(html, /role="spinbutton" tabindex="0" aria-valuenow="1" aria-valuemin="1" aria-valuemax="9"/i);
    const [less, more] = html.match(/<button[^>]*>/g);
    assert.match(less, /disabled=""[^>]*aria-label="Decrease"|aria-label="Decrease"[^>]*disabled=""/);
    assert.doesNotMatch(more, /disabled/);
    assert.match(html, /<input type="hidden" name="copies" value="1"\/>/);
    assert.doesNotMatch(renderToString(h(GlassStepper)), /aria-value(min|max)/, "no ends, none said");
  });

  test("a page control counts from one, shows eleven dots at most, and nothing for one page", () => {
    const html = renderToString(h(GlassPageControl, { count: 5, page: 1, "aria-label": "Photos" }));
    assert.match(html, /role="slider"/);
    assert.match(html, /aria-valuemin="1" aria-valuemax="5" aria-valuenow="2" aria-valuetext="2 of 5"/);
    assert.equal(html.match(/sklo-pages__dot/g).length, 5);
    const width = (count) => Number(renderToString(h(GlassPageControl, { count })).match(/sklo-pages__row" style="width:(\d+)px/)[1]);
    assert.equal(width(40), width(11));
    assert.ok(width(5) < width(11));
    for (const count of [0, 1, NaN, -3]) assert.equal(renderToString(h(GlassPageControl, { count })), "", String(count));
  });

  test("a tab bar is what it was until it folds or has an accessory", () => {
    const bar = (more) => renderToString(h(GlassTabBar, { items: tabs, value: "home", onChange() {}, className: "dock", ...more }));
    const plain = bar();
    assert.equal(bar({ minimizeOnScroll: false, accessory: undefined }), plain);
    assert.equal(plain.match(/<div [^>]*role="tablist"[^>]*>/)[0].includes("dock"), true, "the class is on the bar itself");
    const folding = bar({ minimizeOnScroll: true, accessory: "Clair de lune" });
    assert.equal(folding.match(/role="tablist"/g).length, 1);
    assert.equal(folding.match(/dock/g).length, 1, "the class is on the element around both");
    assert.match(folding, /Clair de lune/);
  });

  test("a slider has marks only where they were asked for", () => {
    const slider = (more) => renderToString(h(GlassSlider, { value: 0.5, onValueChange() {}, "aria-label": "Level", ...more }));
    assert.equal(slider({ ticks: false }), slider());
    assert.doesNotMatch(slider(), /sklo-slider__ticks/);
    assert.match(slider({ step: 0.25, ticks: true }), /sklo-slider__ticks" aria-hidden="true"/);
    assert.doesNotMatch(slider({ step: 0.001, ticks: true }), /sklo-slider__ticks/, "too many to tell apart");
  });
}

{
  const { build } = createRequire(createRequire(import.meta.url).resolve("tsup"))("esbuild");
  const dist = fileURLToPath(new URL("../dist/", import.meta.url));

  const MARKS = {
    GlassActionSheet: "sklo-action-sheet",
    GlassAlert: "alertdialog",
    GlassContextMenu: "sklo-context-menu__at",
    GlassMenu: "menuitem",
    GlassPageControl: "sklo-pages__mark",
    GlassPopover: "GlassPopover",
    GlassSearchField: "sklo-search__field",
    GlassSelect: "listbox",
    GlassSheet: "sklo-sheet__handle",
    GlassSidebar: "sklo-sidebar__nav",
    GlassSlider: "sklo-slider__thumb",
    GlassStepper: "spinbutton",
    GlassTabBar: "tablist",
    GlassToolbar: "sklo-toolbar__group",
  };

  async function bundle(name) {
    const { outputFiles } = await build({
      stdin: { contents: `export { ${name} } from "./index.js";`, resolveDir: dist },
      bundle: true,
      minify: true,
      format: "esm",
      write: false,
      external: ["react", "react-dom", "react/jsx-runtime"],
      logLevel: "silent",
    });
    return outputFiles[0].text;
  }

  test("a page that only has a button gets none of the other controls", async () => {
    const code = await bundle("GlassButton");
    assert.deepEqual(Object.keys(MARKS).filter((name) => code.includes(MARKS[name])), []);
  });

  test("every control is in the bundle of a page that has it", async () => {
    for (const [name, mark] of Object.entries(MARKS)) assert.ok((await bundle(name)).includes(mark), name);
  });

  const importsOf = (file) =>
    [...readFileSync(file, "utf8").matchAll(/^(?:"use client"; )?(?:import|export)\s*(?:\{([^}]*)\}\s*from\s*)?"(\.[^"]+)";/gm)].map(
      ([, names = "", from]) => ({ names: names.split(",").map((name) => name.trim()), file: path.resolve(path.dirname(file), from) }),
    );

  function filesFrom(file, seen = new Set()) {
    if (seen.has(file)) return seen;
    seen.add(file);
    for (const next of importsOf(file)) filesFrom(next.file, seen);
    return seen;
  }

  const draws = (file) => readFileSync(file, "utf8").includes("#version 300 es");

  test("no file the scroll edge needs has the engine in it, for bundlers that only leave out whole files", () => {
    const home = (name) => importsOf(path.join(dist, "index.js")).find(({ names }) => names.includes(name))?.file;
    assert.ok(home("GlassScrollEdge"), "index.js takes GlassScrollEdge from a file of its own");
    assert.deepEqual([...filesFrom(home("GlassScrollEdge"))].filter(draws), []);
    assert.notDeepEqual([...filesFrom(home("GlassButton"))].filter(draws), []);
  });

  test("sklo, sklo/core and sklo/engine share their code, so a page with all three has one engine", () => {
    const files = new Set(
      ["index.js", "core/index.js", "engine/index.js"].flatMap((entry) => [...filesFrom(path.join(dist, entry))]),
    );
    const sources = [...files].flatMap((file) => [
      ...new Set([...readFileSync(file, "utf8").matchAll(/^\/\/ (src\/\S+)$/gm)].map(([, source]) => source)),
    ]);
    assert.ok(sources.includes("src/engine/glassEngine.ts"));
    assert.deepEqual(sources.filter((source, at) => sources.indexOf(source) !== at), []);
  });
}

{
  test("library CSS enforces -webkit-backdrop-filter order, no mask-mode: luminance, and all 4 a11y media queries", () => {
    const css = readFileSync(new URL("../src/styles/styles.css", import.meta.url), "utf8").replace(
      /\/\*[\s\S]*?\*\//g,
      "",
    );

    const rules = css.split("}");
    for (const rule of rules) {
      if (!/(?<!-webkit-)backdrop-filter/.test(rule)) continue;
      const wk = rule.indexOf("-webkit-backdrop-filter");
      const std = rule.search(/(?<!-webkit-)backdrop-filter/);
      assert.ok(
        wk >= 0 && std > wk,
        `Every rule using backdrop-filter must put -webkit-backdrop-filter before backdrop-filter:\n${rule.trim()}`,
      );
    }

    assert.equal(/mask-mode\s*:\s*luminance/.test(css), false, "mask-mode: luminance is forbidden (Rule W1)");

    assert.match(css, /prefers-reduced-motion:\s*reduce/);
    assert.match(css, /prefers-reduced-transparency:\s*reduce/);
    assert.match(css, /prefers-contrast:\s*more/);
    assert.match(css, /forced-colors:\s*active/);

    for (const setting of ["prefers-reduced-transparency: reduce", "prefers-contrast: more"]) {
      const block = css.slice(css.indexOf("{", css.lastIndexOf(`(${setting})`)));
      assert.match(block.slice(0, block.search(/\n}/)), /\.sklo-glass-surface:not\(\[data-fg\]\) \{ color: rgb\(10 12 18/, setting);
    }

    assert.match(
      css,
      /\.sklo-gl-canvas\s*\{[^}]*pointer-events:\s*none/s,
      ".sklo-gl-canvas must set pointer-events: none",
    );

    assert.equal(
      /color-mix\(in oklch/.test(css),
      false,
      "styles.css must not use color-mix(in oklch, ...) on scroll edge tint",
    );
  });

  test("controls blur what is behind them only as a fallback, never while they wait for the engine", () => {
    const css = readFileSync(new URL("../src/styles/styles.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const blurred = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, , body]) => /backdrop-filter:[^;]*blur\(/.test(body))
      .flatMap(([, selectors]) => selectors.split(",").map((selector) => selector.trim()))
      .filter((selector) => !selector.startsWith(".sklo-scroll-edge"));
    assert.deepEqual(blurred, ['.sklo-glass-surface:where([data-glass-mode="frost"])']);
  });
}

{
  const pkgRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const pkg = JSON.parse(readFileSync(path.join(pkgRoot, "package.json"), "utf8"));

  test("no tsup config cleans the shared dist (its dts worker would delete sibling configs' .d.ts)", () => {
    const configs = Array.isArray(tsupConfig) ? tsupConfig : [tsupConfig];
    assert.ok(configs.length > 1, "the package builds several entries as separate tsup configs");
    const cleaning = configs.filter((c) => c.clean).map((c) => Object.keys(c.entry ?? {}).join(","));
    assert.deepEqual(cleaning, [], `configs with clean set: ${cleaning.join(" | ")}`);
  });

  test("the build script empties dist once, before tsup starts", () => {
    const build = pkg.scripts.build;
    const rm = build.search(/rmSync\(\s*['"]dist['"]\s*,\s*\{\s*recursive:\s*true,\s*force:\s*true\s*\}\s*\)/);
    const tsup = build.search(/(^|&&\s*)tsup(\s|$)/);
    assert.ok(rm >= 0, `build script removes dist: ${build}`);
    assert.ok(tsup > rm, `tsup runs after dist is removed: ${build}`);
  });

  test("every types path in the exports map is under dist (so the build above produces it)", () => {
    const typesPaths = [];
    const walk = (node) => {
      if (node && typeof node === "object") {
        for (const [k, v] of Object.entries(node)) {
          if (k === "types" && typeof v === "string") typesPaths.push(v);
          else walk(v);
        }
      }
    };
    walk(pkg.exports);
    assert.ok(typesPaths.length >= 6, `types paths: ${typesPaths.join(", ")}`);
    for (const p of typesPaths) assert.match(p, /^\.\/dist\/.+\.d\.c?ts$/);
  });
}
