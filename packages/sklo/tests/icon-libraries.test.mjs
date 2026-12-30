import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { allResolvedToDist, compileSnippetsAgainstDist } from "./helpers/compile-snippets.mjs";

// Icons come from the user's own library (plan § 2.4, revised 2026-12-09). The package ships no icon set and
// the site offers no icon pickers; instead every icon slot sizes any <svg> it holds to --sklo-icon-size, so
// <House /> from Lucide, a Heroicon with no size at all or a Phosphor icon sized in em all fit with no props.
// The README recipes for each library must compile against the built dist/ and the library's own typings.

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
  // Each slot has a size of its own, and the larger and smaller controls come after it.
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

/** The README's icon recipes table: [library, import line or "", icon expression]. */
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
  // The block above the table is the one people copy first.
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
