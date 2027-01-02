import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import React from "react";
import { renderToString } from "react-dom/server";
import ts from "typescript";
import * as icon from "../src/core/icon.ts";
import * as core from "../src/core/index.ts";
import { svgXssPayloads } from "./fixtures/svg-xss.mjs";
import { allResolvedToDist, compileSnippetsAgainstDist } from "./helpers/compile-snippets.mjs";

{
  const {
    GLASS_ICON_MAX_SVG_BYTES,
    isGlassIconDescriptor,
    isSafeGlassIconMaskSrc,
    renderGlassIconToString,
    sanitizeSvgMarkup,
  } = icon;

  const GRADIENT_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f00"/><stop offset="1" stop-color="#00f"/></linearGradient>
      <clipPath id="c"><circle cx="12" cy="12" r="10"/></clipPath>
    </defs>
    <rect width="24" height="24" fill="url(#g)" clip-path="url(#c)"/>
    <path d="M4 4h16" stroke="url('#g')" mask="url(#outside)"/>
  </svg>`;

  const XSS_FIXTURES = svgXssPayloads();

  const FORBIDDEN = [
    /<script/i,
    /<style/i,
    /<foreignObject/i,
    /<image/i,
    /<use/i,
    /<iframe/i,
    /<img/i,
    /<a[\s>]/i,
    /<animate/i,
    /<set/i,
    /<discard/i,
    /<handler/i,
    /<!/,
    /<\?/,
    /\son\w+\s*=/i,
    /javascript:/i,
    /https?:/i,
    /data:/i,
    /\sstyle=/i,
    /file:/i,
  ];

  test("path descriptors render as currentColor SVG with the site's stroke defaults", () => {
    const out = renderGlassIconToString({ kind: "path", d: "M3 12h18" });
    assert.equal(
      out,
      '<svg class="sklo-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" data-sklo-icon-stroke="" aria-hidden="true" focusable="false"><path d="M3 12h18"></path></svg>',
    );
    const filled = renderGlassIconToString(
      { kind: "path", d: ["M2 2h4v4z", "M10 10h4v4z"], mode: "fill", viewBox: "0 0 16 16" },
      { size: 17 },
    );
    assert.equal(
      filled,
      '<svg class="sklo-icon" viewBox="0 0 16 16" fill="currentColor" width="17" height="17" aria-hidden="true" focusable="false"><path d="M2 2h4v4z"></path><path d="M10 10h4v4z"></path></svg>',
    );
    assert.match(renderGlassIconToString({ kind: "path", d: "M0 0", strokeWidth: 1.5 }), /stroke-width="1.5"/);
    assert.doesNotMatch(renderGlassIconToString({ kind: "path", d: "M0 0", strokeWidth: 1.5 }), /data-sklo-icon-stroke/);
  });

  test("path data and viewBox that aren't numbers and commands never reach the markup", () => {
    const out = renderGlassIconToString({ kind: "path", d: ['M0 0"/><script>alert(1)</script>', "M1 1h2"], viewBox: '0 0 24 24" onload="x' });
    assert.doesNotMatch(out, /script|onload/);
    assert.match(out, /viewBox="0 0 24 24"/);
    assert.match(out, /<path d="M1 1h2"><\/path>/);
    assert.equal((out.match(/<path/g) ?? []).length, 1);
  });

  test("sanitizeSvgMarkup removes every known SVG XSS and fetch payload", () => {
    for (const payload of XSS_FIXTURES) {
      const out = sanitizeSvgMarkup(payload);
      for (const bad of FORBIDDEN) assert.doesNotMatch(out, bad, `${payload}\n  → ${out}`);
      assert.equal(sanitizeSvgMarkup(out), out, `sanitising is idempotent for ${payload}`);
    }
  });

  test("sanitizeSvgMarkup keeps real icon structure: gradients, clip paths, masks, local refs", () => {
    const out = sanitizeSvgMarkup(GRADIENT_ICON);
    for (const keep of [
      'xmlns="http://www.w3.org/2000/svg"',
      'viewBox="0 0 24 24"',
      "<linearGradient",
      '<stop offset="0" stop-color="#f00"></stop>',
      '<clipPath id="c">',
      'fill="url(#g)"',
      'clip-path="url(#c)"',
      'stroke="url(\'#g\')"',
    ]) {
      assert.ok(out.includes(keep), `keeps ${keep}\n  → ${out}`);
    }
    assert.equal(
      sanitizeSvgMarkup("<svg><title>a &lt;b&gt; &amp; c</title>stray<path d='M0 0'/></svg>"),
      '<svg><title>a &lt;b&gt; &amp; c</title><path d="M0 0"></path></svg>',
    );
    assert.equal(sanitizeSvgMarkup('<SVG VIEWBOX="0 0 2 2"><LINEARGRADIENT ID="x"/></SVG>'), '<svg viewBox="0 0 2 2"><linearGradient id="x"></linearGradient></svg>');
    assert.match(sanitizeSvgMarkup('<svg data-sklo-icon-tone="preserve" data-x="1"/>'), /^<svg data-sklo-icon-tone="preserve"><\/svg>$/);
  });

  test("markup that isn't an SVG, or is over 64 KB, sanitises to nothing", () => {
    assert.equal(GLASS_ICON_MAX_SVG_BYTES, 64 * 1024);
    assert.equal(sanitizeSvgMarkup(""), "");
    assert.equal(sanitizeSvgMarkup("<div><path d='M0 0'/></div>"), "");
    assert.equal(sanitizeSvgMarkup("just text"), "");
    const big = `<svg><path d="${"M0 0 ".repeat(14000)}"/></svg>`;
    assert.ok(new TextEncoder().encode(big).length > GLASS_ICON_MAX_SVG_BYTES);
    assert.equal(sanitizeSvgMarkup(big), "");
    assert.equal(renderGlassIconToString({ kind: "svg", svg: big }), "");
  });

  test("ids are scoped per render, with every local reference rewritten and outside refs left alone", () => {
    const base = renderGlassIconToString({ kind: "svg", svg: GRADIENT_ICON }, { idScope: "sklo-t0" });
    const ghost = renderGlassIconToString({ kind: "svg", svg: GRADIENT_ICON }, { idScope: "sklo-t0-ghost" });
    const ids = (s) => [...s.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(ids(base), ["sklo-t0-g", "sklo-t0-c"]);
    assert.deepEqual(ids(ghost), ["sklo-t0-ghost-g", "sklo-t0-ghost-c"]);
    assert.match(base, /fill="url\(#sklo-t0-g\)"/);
    assert.match(base, /clip-path="url\(#sklo-t0-c\)"/);
    assert.match(base, /stroke="url\('#sklo-t0-g'\)"/);
    assert.match(base, /mask="url\(#outside\)"/, "a reference to an id this icon doesn't define is left alone");
    const odd = renderGlassIconToString({ kind: "svg", svg: GRADIENT_ICON }, { idScope: "«r1»:x" });
    assert.match(odd, /id="_r1__x-g"/);
    assert.match(odd, /url\(#_r1__x-g\)/);
    assert.match(renderGlassIconToString({ kind: "svg", svg: GRADIENT_ICON }), /id="g"/);
  });

  test("svg descriptors get the icon root attributes, and a viewBox from width/height when they lack one", () => {
    const out = renderGlassIconToString({ kind: "svg", svg: '<svg width="16" height="16" onload="x"><path d="M0 0h16"/></svg>' }, { size: 20 });
    assert.equal(
      out,
      '<svg viewBox="0 0 16 16" fill="currentColor" class="sklo-icon" width="20" height="20" aria-hidden="true" focusable="false"><path d="M0 0h16"></path></svg>',
    );
    assert.match(renderGlassIconToString({ kind: "svg", svg: '<svg fill="none" stroke="currentColor"/>' }), /^<svg fill="none" stroke="currentColor" class="sklo-icon"/);
    assert.match(renderGlassIconToString({ kind: "svg", svg: '<svg data-sklo-icon-tone="preserve"/>' }), /^<svg data-sklo-icon-tone="preserve" class="sklo-icon"/);
  });

  test("mask descriptors paint an alpha mask (W1) with both prefixed and standard properties (W2)", () => {
    const out = renderGlassIconToString({ kind: "mask", src: "data:image/png;base64,AAAA" }, { size: 20 });
    assert.match(out, /^<span class="sklo-icon sklo-icon--mask" aria-hidden="true" style="[^"]+"><\/span>$/);
    for (const part of [
      "-webkit-mask:url(&quot;data:image/png;base64,AAAA&quot;) center / contain no-repeat",
      "mask:url(&quot;data:image/png;base64,AAAA&quot;) center / contain no-repeat",
      "-webkit-mask-source-type:alpha",
      "mask-mode:alpha",
      "background-color:currentColor",
      "width:20px",
      "height:20px",
    ]) {
      assert.ok(out.includes(part), `has ${part}\n  → ${out}`);
    }
    assert.doesNotMatch(out, /luminance/);
    for (const src of ["javascript:alert(1)", "http://x/y.png", 'data:image/png;base64,A")', "data:text/html,<script>", "https://x/y z.png"]) {
      assert.equal(isSafeGlassIconMaskSrc(src), false, src);
      assert.equal(renderGlassIconToString({ kind: "mask", src }), "", src);
    }
    assert.equal(isSafeGlassIconMaskSrc("https://cdn.example/icon.svg"), true);
  });

  test("isGlassIconDescriptor tells descriptors from React nodes", () => {
    assert.equal(isGlassIconDescriptor({ kind: "path", d: "M0 0" }), true);
    assert.equal(isGlassIconDescriptor({ kind: "svg", svg: "<svg/>" }), true);
    assert.equal(isGlassIconDescriptor({ kind: "mask", src: "https://x/y.png" }), true);
    for (const notOne of [null, undefined, "M0 0", 3, [], [{ kind: "path", d: "M0 0" }], { kind: "path" }, { kind: "emoji" }, { $$typeof: Symbol.for("react.element"), kind: "path", d: "M0 0", props: {} }]) {
      assert.equal(isGlassIconDescriptor(notOne), false, String(notOne));
    }
  });

  test("the icon API ships from ./core with no DOM touched at import", () => {
    for (const name of ["renderGlassIconToString", "sanitizeSvgMarkup", "isGlassIconDescriptor", "isSafeGlassIconMaskSrc", "GLASS_ICON_MAX_SVG_BYTES"]) {
      assert.ok(name in core, `./core exports ${name}`);
    }
    assert.equal(typeof globalThis.document, "undefined", "this test runs without a DOM, so import didn't need one");
  });
}

{
  const pkgRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const distCjs = path.join(pkgRoot, "dist/index.cjs");
  const built = existsSync(distCjs);
  const skip = built ? false : "dist/ not built yet; run pnpm build:pkg first";
  const lib = built ? createRequire(import.meta.url)(distCjs) : {};
  const h = React.createElement;

  const GRADIENT = `<svg viewBox="0 0 24 24"><defs><linearGradient id="g"><stop offset="0" stop-color="#f00"/><stop offset="1" stop-color="#00f"/></linearGradient></defs><rect width="24" height="24" fill="url(#g)"/><script>alert(1)</script></svg>`;
  const HOME = { kind: "path", d: "M3 11 12 3l9 8v10H3z" };
  const HOME_FILLED = { kind: "path", d: "M3 11 12 3l9 8v10H3z", mode: "fill" };

  const render = (element) => renderToString(element);

  test("tab icons take descriptors, with sanitised markup and scoped ids", { skip }, () => {
    const html = render(
      h(lib.GlassTabBar, {
        items: [
          { id: "a", label: "A", icon: { kind: "svg", svg: GRADIENT } },
          { id: "b", label: "B", icon: HOME },
        ],
        value: "a",
        onChange: () => {},
      }),
    );
    assert.doesNotMatch(html, /<script|alert/);
    const ids = [...html.matchAll(/\sid="([^"]+-g)"/g)].map((m) => m[1]);
    assert.equal(ids.length, 1, html);
    for (const id of ids) {
      assert.equal(html.split(`fill="url(#${id})"`).length - 1, 1, `exactly one reference to ${id}`);
      assert.doesNotMatch(id, /[«»:]/, "useId() punctuation is folded out of the id");
    }
    assert.match(html, /<span class="sklo-tab__icon" aria-hidden="true"><svg [^>]*class="sklo-icon"/);
    assert.match(html, /fill="none" stroke="currentColor"[^>]*data-sklo-icon-stroke/);
  });

  test("a tab with two looks carries both, so that the engine can paint either at any time", { skip }, () => {
    const items = [
      { id: "a", label: "A", icon: HOME, activeIcon: HOME_FILLED },
      { id: "b", label: "B", icon: (active) => (active ? HOME_FILLED : HOME) },
      { id: "c", label: "C", activeIcon: HOME_FILLED },
      { id: "d", label: "D", icon: HOME },
    ];
    const tabs = (value) => render(h(lib.GlassTabBar, { items, value, onChange: () => {} })).split('role="tab"').slice(1);
    const looks = (tab) => [...tab.matchAll(/sklo-tab__icon(?:--(idle|active))?" aria-hidden="true"><svg [^>]*fill="(\w+)"/g)].map((m) => [m[1], m[2]]);
    const [a, b, c, d] = tabs("b").map(looks);
    assert.deepEqual(a, [["idle", "none"], ["active", "currentColor"]]);
    assert.deepEqual(b, a, "a function of the state is asked for both");
    assert.deepEqual(c, [["active", "currentColor"]]);
    assert.deepEqual(d, [[undefined, "none"]], "one look, one icon");
    assert.match(tabs("b")[1], /^[^>]*class="sklo-tab is-active"/);
  });

  test("button leading and trailing icons, and the square icon-only button", { skip }, () => {
    const both = render(h(lib.GlassButton, { leadingIcon: HOME, trailingIcon: { kind: "svg", svg: GRADIENT } }, "Go"));
    assert.match(both, /class="sklo-glass-surface sklo-button sklo-button--md sklo-button--has-icon"/);
    const order = [...both.matchAll(/sklo-button__icon--(leading|trailing)|>Go</g)].map((m) => m[1] ?? "label");
    assert.deepEqual(order, ["leading", "label", "trailing"]);
    assert.doesNotMatch(both, /<script/);

    const iconOnly = render(
      h(lib.GlassButton, {
        iconOnly: true,
        leadingIcon: HOME,
        trailingIcon: HOME,
        "aria-label": "Home",
        size: "lg",
      }),
    );
    assert.match(iconOnly, /sklo-button--lg sklo-button--has-icon sklo-button--icon-only/);
    assert.equal((iconOnly.match(/sklo-button__icon--/g) ?? []).length, 1, "icon-only shows one icon");
    assert.doesNotMatch(iconOnly, /icononly=/i, "iconOnly never reaches the DOM");
  });

  test("switch glyphs replace the built-in markers only when given", { skip }, () => {
    const plain = render(h(lib.GlassSwitch, { checked: true, onCheckedChange: () => {} }));
    assert.equal((plain.match(/sklo-switch__marker-on/g) ?? []).length, 1);
    assert.match(plain, /sklo-switch__marker-off/);
    assert.doesNotMatch(plain, /sklo-switch__glyph/);

    const glyphs = render(
      h(lib.GlassSwitch, { checked: false, onCheckedChange: () => {}, onIcon: HOME, offIcon: HOME_FILLED }),
    );
    assert.doesNotMatch(glyphs, /sklo-switch__marker-(on|off)/);
    assert.equal((glyphs.match(/<span class="sklo-switch__glyph sklo-switch__glyph--on"><svg /g) ?? []).length, 1);
    assert.match(glyphs, /<span class="sklo-switch__glyph sklo-switch__glyph--off"><svg /);

    const onlyOn = render(h(lib.GlassSwitch, { checked: false, onCheckedChange: () => {}, onIcon: HOME }));
    assert.match(onlyOn, /sklo-switch__glyph--on/);
    assert.match(onlyOn, /sklo-switch__marker-off/);
  });

  test("slider icons sit outside the slider, decorative or as named buttons", { skip }, () => {
    const deco = render(
      h(lib.GlassSlider, {
        value: 0.5,
        onValueChange: () => {},
        minIcon: HOME,
        maxIcon: HOME_FILLED,
        className: "x",
        style: { margin: 3 },
      }),
    );
    assert.match(deco, /<div class="sklo-slider-control x" style="margin:3px"><span class="sklo-slider__icon sklo-slider__icon--min" aria-hidden="true"><svg /);
    assert.match(deco, /aria-valuetext="50%" class="sklo-slider">/, "the slider itself keeps a bare class and no style");
    assert.match(deco, /<\/div><span class="sklo-slider__icon sklo-slider__icon--max" aria-hidden="true"><svg /);
    assert.doesNotMatch(deco, /<button/);

    const buttons = render(
      h(lib.GlassSlider, {
        value: 0.5,
        onValueChange: () => {},
        "aria-label": "Volume",
        minIcon: HOME,
        maxIcon: HOME,
        onMinIconClick: () => {},
        onMaxIconClick: () => {},
        maxIconLabel: "Loudest",
      }),
    );
    assert.match(buttons, /<button type="button" class="sklo-slider__icon sklo-slider__icon--min" aria-label="Minimum Volume">/);
    assert.match(buttons, /<button type="button" class="sklo-slider__icon sklo-slider__icon--max" aria-label="Loudest">/);
    assert.match(buttons, /<span class="sklo-slider__icon-glyph" aria-hidden="true"><svg /);
  });

  function typeErrors(code) {
    const file = path.join(pkgRoot, "__virtual_icon_slot_types__", "check.tsx");
    const options = {
      target: ts.ScriptTarget.ES2022,
      lib: ["lib.es2022.d.ts", "lib.dom.d.ts"],
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      jsx: ts.JsxEmit.ReactJSX,
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      baseUrl: pkgRoot,
      paths: { "@pavlonekrasov/sklo": ["./dist/index.d.ts"] },
    };
    const base = ts.createCompilerHost(options);
    const host = {
      ...base,
      fileExists: (f) => path.resolve(f) === file || base.fileExists(f),
      readFile: (f) => (path.resolve(f) === file ? code : base.readFile(f)),
      getSourceFile: (f, v, onError, create) =>
        path.resolve(f) === file ? ts.createSourceFile(f, code, v) : base.getSourceFile(f, v, onError, create),
    };
    const program = ts.createProgram([file], options, host);
    return ts
      .getPreEmitDiagnostics(program)
      .filter((d) => d.file && path.resolve(d.file.fileName) === file)
      .map((d) => `${d.file.getLineAndCharacterOfPosition(d.start).line + 1}: ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`);
  }

  test("all icon slot forms type-check, and unnamed icon-only controls do not", { skip }, () => {
    const errors = typeErrors(`
  import type { ComponentProps } from "react";
  import {
    GlassButton, GlassSlider, GlassSwitch, GlassTabBar, GlassSegmentedControl, GlassMenu,
    type GlassButtonProps, type GlassIconDescriptor, type GlassTabItem,
  } from "@pavlonekrasov/sklo";

  const home: GlassIconDescriptor = { kind: "path", d: "M0 0h24" };
  const items: GlassTabItem[] = [
    { id: "a", label: "A", icon: <svg /> },
    { id: "b", label: "B", icon: (active: boolean) => (active ? home : <i />) },
    { id: "c", label: "C", activeIcon: { kind: "path", d: "M0 0h24", mode: "fill" } },
  ];
  export const tabs = <GlassTabBar items={items} value="a" onChange={() => {}} />;
  export const seg = <GlassSegmentedControl items={[{ id: "g", label: "Grid", icon: home }]} value="g" onChange={() => {}} />;
  export const menu = (
    <GlassMenu>
      <GlassMenu.Trigger icon={home}>More</GlassMenu.Trigger>
      <GlassMenu.Content>
        <GlassMenu.Item icon={home}>Open</GlassMenu.Item>
      </GlassMenu.Content>
    </GlassMenu>
  );
  export const link = <GlassButton href="/docs" target="_blank" rel="noreferrer">Docs</GlassButton>;
  export const leading = <GlassButton leadingIcon={home} trailingIcon={<svg />}>Go</GlassButton>;
  export const iconOnly = <GlassButton iconOnly leadingIcon={home} aria-label="Home" />;
  export const slider = <GlassSlider value={0.5} onValueChange={() => {}} minIcon={home} maxIcon={<svg />} onMaxIconClick={() => {}} />;
  export const sw = <GlassSwitch checked onCheckedChange={() => {}} onIcon={home} offIcon={<svg />} />;
  export function ButtonWrapper(props: GlassButtonProps) { return <GlassButton {...props} />; }
  export const buttonProps: ComponentProps<typeof GlassButton> = { children: "Go", size: "lg" };

  // @ts-expect-error an icon-only button needs an accessible name
  export const iconOnlyNoName = <GlassButton iconOnly leadingIcon={home} />;
  // @ts-expect-error descriptors need their fields
  export const badItem: GlassTabItem = { id: "x", label: "X", icon: { kind: "path" } };
  `);
    assert.deepEqual(errors, []);
  });
}

{
  const here = path.dirname(fileURLToPath(import.meta.url));
  const pkgRoot = path.resolve(here, "..");
  const webSrc = path.resolve(here, "../../../apps/web/src");
  const read = (p) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
  const css = read(path.join(pkgRoot, "src/styles/styles.css")).replace(/\/\*[\s\S]*?\*\//g, "");

  test("the package ships no icon pack: no ./icons entry, no src/icons, no icons build entry", () => {
    const pkg = JSON.parse(read(path.join(pkgRoot, "package.json")));
    assert.equal(pkg.exports["./icons"], undefined);
    assert.equal(existsSync(path.join(pkgRoot, "src/icons")), false);
    assert.doesNotMatch(read(path.join(pkgRoot, "tsup.config.ts")), /icons\/index/);
    for (const dep of Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies })) {
      assert.doesNotMatch(dep, /icon|lucide|phosphor/i, `${dep}: icon libraries are the user's choice, never a dependency`);
    }
  });

  test("every icon slot sizes any <svg> in it to --sklo-icon-size, and lets a class on that svg win", () => {
    const sizes = "width: var(--sklo-icon-size, var(--sklo-slot)); height: var(--sklo-icon-size, var(--sklo-slot));";
    const [, selectors] = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find(([, , body]) => body.trim().replace(/\s+/g, " ") === sizes);
    const slots = [".sklo-tab__icon", ".sklo-segment__icon", ".sklo-button__icon", ".sklo-menu__item-icon", ".sklo-slider__icon", ".sklo-slider__icon-glyph", ".sklo-switch__glyph"];
    const [strong, weak] = [selectors.replace(/:where\([^)]*\) > :where\(svg\)/g, ""), [...selectors.matchAll(/:where\(([^)]*)\) > :where\(svg\)/g)]];
    const anySvg = weak.flatMap(([, list]) => list.split(", "));
    for (const slot of slots) {
      assert.ok(anySvg.includes(slot), `${slot} sizes any svg, at zero specificity`);
      assert.ok(strong.includes(`${slot} > .sklo-icon`), `${slot} sizes an icon of the library`);
    }
    const given = [...css.matchAll(/([^{}]+)\{ --sklo-slot: (\d+)px; \}/g)].map(([, list, px]) => [list.trim(), Number(px)]);
    const size = (selector) => given.findLast(([list]) => list.split(/,\s*/).includes(selector))?.[1];
    assert.deepEqual(
      [".sklo-tab__icon", ".sklo-tabbar--icons .sklo-tab__icon", ".sklo-segment__icon", ".sklo-button--sm .sklo-button__icon", ".sklo-button--lg .sklo-button__icon", ".sklo-button--icon-only .sklo-button__icon", ".sklo-switch__glyph"].map(size),
      [17, 20, 15, 15, 19, 20, 12],
    );
    assert.doesNotMatch(css, /\[stroke-width="1\.9"\]/, "stroke belongs to the icon library");
  });

  test("the site has no DialKit icon controls and no icon pack modules", () => {
    for (const gone of ["lib/iconCatalog.ts", "components/iconDials.tsx", "components/IconChoiceView.tsx"]) {
      assert.equal(existsSync(path.join(webSrc, gone)), false, gone);
    }
    const lab = read(path.join(webSrc, "components/MaterialLab.tsx"));
    assert.doesNotMatch(lab, /\bIcons: \{|iconsFolder|type: "image"/, "the lab's DialKit panel has no Icons folder");
    const workbench = path.join(webSrc, "components/docs/ComponentWorkbench.tsx");
    if (existsSync(workbench)) {
      assert.doesNotMatch(read(workbench), /\bIcons: \{|iconsFolder|type: "image"/, "the docs workbench has no Icons folder");
    }
  });

  function recipes() {
    const readme = read(path.join(pkgRoot, "README.md"));
    const section = readme.slice(readme.indexOf("## Icons"));
    const rows = [...section.matchAll(/^\| ([^|]+?) \|\s*([^|]*?)\s*\| `([^`]+)` \|$/gm)];
    return rows.map((m) => [m[1].trim(), (m[2].match(/^`(import .+)`$/) ?? [])[1] ?? "", m[3]]);
  }

  test("README icon recipes for every library compile in each slot against dist/ and the library's typings", () => {
    const rows = recipes();
    assert.deepEqual(
      rows.map((r) => r[0]),
      ["Lucide", "Phosphor", "Heroicons", "Tabler", "Material Symbols (font)", "Your own SVG", "Markup, any framework"],
    );
    const snippets = rows.map(([library, imp, icon], i) => [
      `readme-recipe-${i}`,
      `import { useState } from "react";
  import { GlassButton, GlassSlider, GlassSwitch, GlassTabBar } from "@pavlonekrasov/sklo";
  ${imp}

  // ${library}
  export function Recipe() {
    const [tab, setTab] = useState("home");
    const [on, setOn] = useState(false);
    const [level, setLevel] = useState(0.5);
    return (
      <>
        <GlassTabBar value={tab} onChange={setTab} items={[{ id: "home", label: "Home", icon: ${icon} }]} />
        <GlassButton iconOnly aria-label="Home" leadingIcon={${icon}} />
        <GlassButton leadingIcon={${icon}}>Home</GlassButton>
        <GlassSwitch checked={on} onCheckedChange={setOn} aria-label="Home" onIcon={${icon}} />
        <GlassSlider value={level} onValueChange={setLevel} aria-label="Level" minIcon={${icon}} />
      </>
    );
  }
  `,
    ]);
    const readme = read(path.join(pkgRoot, "README.md"));
    const block = readme.slice(readme.indexOf("## Icons")).match(/```tsx\n([\s\S]*?)```/)?.[1] ?? "";
    const imports = block.split("\n").filter((l) => l.startsWith("import")).join("\n");
    const jsx = block.split("\n").filter((l) => l && !l.startsWith("import")).join("\n");
    snippets.push([
      "readme-icons-block",
      `import { useState } from "react";
  import { GlassButton, GlassTabBar } from "@pavlonekrasov/sklo";
  ${imports}

  export function Demo() {
    const [tab, setTab] = useState("home");
    return (
      <>
  ${jsx}
      </>
    );
  }
  `,
    ]);
    const { errors, resolved } = compileSnippetsAgainstDist(snippets);
    const failed = Object.entries(errors).filter(([, e]) => e.length);
    assert.deepEqual(failed, [], `${snippets.length - failed.length}/${snippets.length} recipes compile`);
    assert.ok(allResolvedToDist(resolved), JSON.stringify(resolved));
  });
}
