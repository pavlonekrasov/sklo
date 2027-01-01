import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { allResolvedToDist, compileSnippetsAgainstDist } from "../../packages/sklo/tests/helpers/compile-snippets.mjs";

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const skill = read("../../skills/sklo/SKILL.md");
const reference = read("../../skills/sklo/references/optical-reference.md");
const pkg = JSON.parse(read("../../packages/sklo/package.json"));
const presets = read("../../packages/sklo/src/core/presets.ts");

function sourceFiles(dir) {
  return readdirSync(new URL(dir, import.meta.url), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? sourceFiles(`${dir}${entry.name}/`)
      : /\.tsx?$/.test(entry.name)
        ? [read(`${dir}${entry.name}`)]
        : [],
  );
}
const source = sourceFiles("../../packages/sklo/src/").join("\n");
const exported = new Set(
  [...source.matchAll(/^export (?:function|const|class|interface|type) (\w+)/gm)].map((m) => m[1]),
);

function unionMembers(name) {
  const m = presets.match(new RegExp(`export type ${name} =([^;]+);`));
  assert.ok(m, `${name} not found in presets.ts`);
  return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
}

function interfaceKeys(name) {
  const m = presets.match(new RegExp(`export interface ${name} \\{([\\s\\S]*?)\\n\\}`));
  assert.ok(m, `${name} not found in presets.ts`);
  return [...m[1].matchAll(/^\s+readonly (\w+)\??:/gm)].map((x) => x[1]);
}

test("the skill's version matches the package version", () => {
  const version = skill.match(/^version:\s*(\S+)/m)?.[1];
  assert.equal(version, pkg.version, "set version: in SKILL.md to match package.json");
});

test("the site names the package's version", () => {
  const site = read("../../apps/web/src/lib/github.ts");
  const version = site.match(/^export const PACKAGE_VERSION = "([^"]+)";$/m)?.[1];
  assert.equal(version, pkg.version, "run `pnpm skill:version`");
});

test("every Glass* name the skill uses is exported by the library", () => {
  const docs = `${skill}\n${reference}`;
  const named = new Set([...docs.matchAll(/\b(Glass[A-Z]\w*|GLASS_[A-Z_]+)\b/g)].map((m) => m[1]));
  const missing = [...named].filter((name) => !exported.has(name));
  assert.deepEqual(missing, [], `the skill names things the library does not export: ${missing.join(", ")}`);
});

test("variant and engine values in the skill are the library's", () => {
  for (const value of unionMembers("GlassVariant")) {
    assert.ok(skill.includes(`"${value}"`), `variant "${value}" is not documented`);
  }
  for (const value of unionMembers("GlassEnginePreference")) {
    assert.ok(skill.includes(`"${value}"`), `engine "${value}" is not documented`);
  }
  const documentedVariants = skill.match(/\| `variant` \| ([^|]+)\|/)?.[1] ?? "";
  for (const value of documentedVariants.matchAll(/"([^"]+)"/g)) {
    assert.ok(
      unionMembers("GlassVariant").includes(value[1]),
      `the skill documents a variant the library lacks: "${value[1]}"`,
    );
  }
});

test("the optics table lists exactly the library's GlassOpticsOverride keys", () => {
  const code = interfaceKeys("GlassOpticsOverride").sort();
  const section = reference.slice(reference.indexOf("GlassOpticsOverride"));
  const documented = [...section.matchAll(/^\| `(\w+)` \|/gm)].map((m) => m[1]).sort();
  assert.deepEqual(
    documented.filter((key) => !code.includes(key)),
    [],
    "the optics table documents keys the library no longer has",
  );
  assert.deepEqual(
    code.filter((key) => !documented.includes(key)),
    [],
    "GlassOpticsOverride has keys the optics table does not document",
  );
});

test("the examples in the skill and the README compile against dist/", () => {
  const examples = [["skill", skill], ["readme", read("../../README.md")]].map(([name, text]) => [
    name,
    text.match(/```tsx\n("use client";[\s\S]*?)```/)?.[1],
  ]);
  for (const [name, code] of examples) assert.ok(code, `${name} has no whole example`);
  const { errors, resolved } = compileSnippetsAgainstDist(examples);
  assert.deepEqual(errors, { skill: [], readme: [] });
  assert.ok(allResolvedToDist(resolved), JSON.stringify(resolved));
});

test("the examples pin their controls above GlassScrollEdge", () => {
  const css = read("../../packages/sklo/src/styles/styles.css");
  const rule = css.slice(css.indexOf(".sklo-scroll-edge {")).split("}")[0];
  const edge = Number(rule.match(/z-index:\s*(\d+)/)?.[1]);
  assert.ok(skill.includes(`\`z-index: ${edge}\``), "the skill says how high the edge is");
  for (const text of [skill, read("../../README.md")]) {
    assert.ok(Number(text.match(/position:\s*"fixed"[\s\S]{0,80}zIndex:\s*(\d+)/)?.[1]) > edge);
  }
});

test("what the examples center gets the width it needs", () => {
  // From the middle on there is only half a window, which cuts off the labels of a bar on a phone.
  for (const text of [skill, read("../../README.md")]) {
    for (const [style] of text.matchAll(/\{[^{}]*left: "50%"[^{}]*\}/g)) assert.match(style, /width: "max-content"/);
  }
});

test("SKILL.md /core import example only names real exports of src/core", () => {
  const coreSource = sourceFiles("../../packages/sklo/src/core/").join("\n");
  const coreExported = new Set(
    [...coreSource.matchAll(/^export (?:function|const|class|interface|type) (\w+)/gm)].map((m) => m[1]),
  );
  const block = skill.match(/import \{([^}]*)\} from "@pavlonekrasov\/sklo\/core";/)?.[1];
  assert.ok(block, "SKILL.md /core import block not found");
  const imported = [...block.matchAll(/\b(\w+)\b/g)].map((m) => m[1]);
  const missing = imported.filter((name) => !coreExported.has(name));
  assert.deepEqual(missing, [], `SKILL.md imports symbols missing from /core: ${missing.join(", ")}`);
});

test("the skill has every motion preset and every component", async () => {
  assert.match(skill, /\| `motion` \|/);
  for (const preset of ["snappy", "smooth", "bouncy"]) {
    assert.ok(skill.includes(`"${preset}"`), `SKILL.md should document motion preset "${preset}"`);
  }
  const { default: library } = await import("../../packages/sklo/dist/index.cjs");
  const components = Object.keys(library).filter((name) => /^Glass[A-Z]\w+$/.test(name));
  assert.equal(components.length, 18);
  for (const name of components) assert.ok(skill.includes(`| \`${name}\` |`), `${name} is not in the skill`);
});
