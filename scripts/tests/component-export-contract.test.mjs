import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { register } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { allResolvedToDist, compileSnippetsAgainstDist, jsxParseErrors } from "../../packages/sklo/tests/helpers/compile-snippets.mjs";

// The docs workbench (DialKit panel on every component page) exports code people paste into their own
// projects. These checks fail when an exported snippet doesn't compile under strict TypeScript against the
// built package and the icon library it imports, references an icon it never imports, or drops icons the
// live preview shows. Icons come from the user's own library: exports use Phosphor, like the site.

register(pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), "../lib/web-src-loader.mjs")));

// The docs workbench (apps/web/src/components/docs/) is private and gitignored, so these checks skip in a
// public checkout.
const exportModule = new URL("../../apps/web/src/components/docs/componentExport.ts", import.meta.url);
const hasDocsUi = existsSync(exportModule);
const skipExport = hasDocsUi ? false : "private docs UI (apps/web/src/components/docs) not in this checkout";
const { DEFAULT_COMPONENT_STATE, generateComponentCode, generateComponentPrompt } = hasDocsUi ? await import(exportModule.href) : {};
const { COMPONENT_DOCS } = hasDocsUi ? await import(new URL("docsPages.ts", exportModule).href) : { COMPONENT_DOCS: [] };
const codeOf = (slug, state, language = "tsx") =>
  generateComponentCode(COMPONENT_DOCS.find((spec) => spec.slug === slug), state, language);

function variants() {
  const base = DEFAULT_COMPONENT_STATE;
  return [
    ["default", base],
    ["tuned", { ...base, variant: "tinted", tintColor: "#ff2d55", frost: 12, bezel: 20, motionPreset: "bouncy", activePill: "solid", parkedLoupe: true, sliderStep: 0.1, disabled: true }],
    ["text-tabs", { ...base, tabSize: "text" }],
    ["icon-tabs", { ...base, tabSize: "icons" }],
    ["small-button", { ...base, buttonSize: "sm" }],
    ["large-button", { ...base, buttonSize: "lg", prominent: true, alertKind: "three", searchSize: "lg", collapsible: true }],
    ["destructive", { ...base, alertKind: "destructive", sheetHeights: "content" }],
    ["choices", { ...base, ticks: true, minimizeOnScroll: true, accessory: true, stepBy: 0.1, copies: 2.5, pageCount: 24, dotsBackground: "prominent" }],
    ["coarse-ticks", { ...base, ticks: true, sliderStep: 0.25, accessory: true, tabSize: "text" }],
    ["small-segments", { ...base, segmentSize: "sm", edgePosition: "top", edgeHeight: 80, edgeAlwaysVisible: true }],
  ];
}

test("every snippet type-checks against the built dist/ and Phosphor, and its JSX parses (100%)", { skip: skipExport }, () => {
  const snippets = [];
  for (const [name, state] of variants()) {
    for (const { slug } of COMPONENT_DOCS) {
      snippets.push([`${name}-${slug}`, codeOf(slug, state)]);
      assert.deepEqual(jsxParseErrors(`${name}-${slug}`, codeOf(slug, state, "jsx")), [], `${name}-${slug}.jsx`);
    }
  }
  const { errors, resolved } = compileSnippetsAgainstDist(snippets);
  const failed = Object.entries(errors).filter(([, e]) => e.length);
  assert.deepEqual(failed, [], `${snippets.length - failed.length}/${snippets.length} snippets compile`);
  assert.ok(allResolvedToDist(resolved), JSON.stringify(resolved));
});

const ICON_IMPORT = /^import \{ ([\w, ]+) \} from "@phosphor-icons\/react";$/m;
const imported = (code) => (code.match(ICON_IMPORT)?.[1] ?? "").split(", ").filter(Boolean);

test("there is a page for every component the library has, and for nothing else", { skip: skipExport }, async () => {
  const { default: library } = await import("../../packages/sklo/dist/index.cjs");
  const components = Object.keys(library).filter((name) => /^Glass[A-Z]\w+$/.test(name));
  assert.deepEqual(COMPONENT_DOCS.map((spec) => spec.component).sort(), components.sort());
  for (const { slug, title } of COMPONENT_DOCS) assert.doesNotMatch(`${slug} ${title}`, /glass/i);
});

test("the material is in the code once it is not the usual one, and always in the prompt's code too", { skip: skipExport }, () => {
  const base = DEFAULT_COMPONENT_STATE;
  for (const spec of COMPONENT_DOCS) {
    const own = spec.inheritsMaterialProps;
    assert.doesNotMatch(codeOf(spec.slug, base), /glass\}|GlassMaterialProps/, `${spec.slug}: usual`);
    const tinted = { ...base, variant: "tinted", frost: 12 };
    assert.equal(codeOf(spec.slug, tinted).includes("{...glass}"), own, spec.slug);
    assert.ok(generateComponentPrompt(spec, tinted).includes(codeOf(spec.slug, tinted)), spec.slug);
  }
});

test("only bars have icons, those that the preview shows", { skip: skipExport }, () => {
  const state = DEFAULT_COMPONENT_STATE;
  const tabBar = codeOf("tab-bar", state);
  assert.deepEqual(imported(tabBar), ["HeartIcon", "HouseIcon", "MagnifyingGlassIcon", "StackIcon"]);
  // As in the preview, an icon fills when its tab is selected. The magnifying glass has nothing to fill.
  const fills = (icon) => `(active) => <${icon} weight={active ? "fill" : "bold"} />`;
  for (const [id, label, icon] of [["home", "Home", fills("HouseIcon")], ["search", "Search", `<MagnifyingGlassIcon weight="bold" />`], ["saved", "Saved", fills("HeartIcon")], ["library", "Library", fills("StackIcon")]]) {
    assert.ok(tabBar.includes(`{ id: "${id}", label: "${label}", icon: ${icon} },`), `${id} tab`);
  }
  assert.match(tabBar, /<GlassTabBar\s+size="icons"/, "without labels, as in the preview");
  assert.match(tabBar, /npm install @phosphor-icons\/react/, "the snippet says where its icons come from");
  for (const tabSize of ["compact", "icons"]) {
    assert.doesNotMatch(codeOf("tab-bar", { ...state, tabSize }), /--sklo-icon-size|<svg/, "they fit the bar's own slot");
  }
  const without = [codeOf("tab-bar", { ...state, tabSize: "text" })];
  const bars = ["sidebar", "tab-bar", "toolbar"];
  for (const { slug } of COMPONENT_DOCS) if (!bars.includes(slug)) without.push(codeOf(slug, state));
  for (const code of without) assert.doesNotMatch(code, /phosphor|Icon=\{|--sklo-icon-size/);
});

test("what a tab bar and a slider can do besides is in the code only once it is on", { skip: skipExport }, () => {
  const base = DEFAULT_COMPONENT_STATE;
  assert.doesNotMatch(codeOf("tab-bar", base), /minimizeOnScroll|accessory|GlassButton|PlayIcon/);
  const full = codeOf("tab-bar", { ...base, tabSize: "text", minimizeOnScroll: true, accessory: true });
  assert.match(full, /\n\s+minimizeOnScroll\n/);
  assert.match(full, /accessory=\{\n/);
  assert.deepEqual(imported(full), ["PlayIcon"]);
  assert.doesNotMatch(codeOf("slider", base), /ticks/);
  assert.match(codeOf("slider", { ...base, ticks: true }), /ticks=\{\[0, 0.25, 0.5, 0.75, 1\]\}/, "a hundred steps are too many to mark");
  assert.match(codeOf("slider", { ...base, ticks: true, sliderStep: 0.25 }), /ticks(?!=)/);
});

test("the tab bar page starts with the pill the library starts with, and copies any other one", { skip: skipExport }, async () => {
  const { GLASS_VARIANTS } = await import("../../packages/sklo/src/core/presets.ts");
  const usual = GLASS_VARIANTS.regular.activePill;
  const base = DEFAULT_COMPONENT_STATE;
  assert.equal(base.activePill, usual);
  for (const activePill of ["refracting-loupe", "tint", "solid"]) {
    const code = codeOf("tab-bar", { ...base, activePill });
    assert.equal(code.includes(`activePill="${activePill}"`), activePill !== usual, activePill);
  }
  const page = readFileSync(new URL("../../apps/web/src/lib/docsContent.ts", import.meta.url), "utf8");
  assert.match(page, new RegExp(`prop: "activePill",[^}]*defaultValue: '"${usual}"'`));
  const bench = readFileSync(new URL("ComponentWorkbench.tsx", exportModule), "utf8");
  assert.match(bench, new RegExp(`"active pill": pick\\(\\{ "${usual}"`));
});
