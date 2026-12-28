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
  GlassActionSheet: "lgw-action-sheet",
  GlassAlert: "alertdialog",
  GlassContextMenu: "lgw-context-menu__at",
  GlassMenu: "menuitem",
  GlassPageControl: "lgw-pages__mark",
  GlassPopover: "GlassPopover",
  GlassSearchField: "lgw-search__field",
  GlassSelect: "listbox",
  GlassSheet: "lgw-sheet__handle",
  GlassSidebar: "lgw-sidebar__nav",
  GlassSlider: "lgw-slider__thumb",
  GlassStepper: "spinbutton",
  GlassTabBar: "tablist",
  GlassToolbar: "lgw-toolbar__group",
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
