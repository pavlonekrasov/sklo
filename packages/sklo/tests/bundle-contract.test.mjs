// What a page pays for: a control that it doesn't import must not be in its bundle.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

// The bundler that tsup comes with.
const { build } = createRequire(createRequire(import.meta.url).resolve("tsup"))("esbuild");
const dist = fileURLToPath(new URL("../dist/", import.meta.url));

/** What only one control has in it. */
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
