import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import React from "react";
import { renderToString } from "react-dom/server";
import ts from "typescript";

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
