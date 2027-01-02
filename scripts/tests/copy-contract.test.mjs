import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("../../", import.meta.url);
const read = (rel) => readFileSync(new URL(rel, root), "utf8");

function sourceFiles(rel) {
  return readdirSync(new URL(rel, root), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? sourceFiles(`${rel}${entry.name}/`)
      : /\.tsx?$/.test(entry.name)
        ? [`${rel}${entry.name}`]
        : [],
  );
}

const ALLOWED = [
  /^\s*(\*|\/\/|\/\*)/,
  /^\s*(title|default|template|alt)\s*[:=]/,
  /^\s*(export const alt =|title: `)/,
  /defaultValue: "—"/,
  /^#\s/,
];

const stripBlockComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));

function emDashLines(rel) {
  const text = rel.endsWith(".md") ? read(rel) : stripBlockComments(read(rel));
  return text
    .split("\n")
    .map((line, i) => ({ line, at: `${rel}:${i + 1}` }))
    .filter(({ line }) => line.includes("—") && !ALLOWED.some((re) => re.test(line)))
    .map(({ at, line }) => `${at}  ${line.trim().slice(0, 100)}`);
}

test("site, README, docs and skill copy has no em dashes in prose", () => {
  const files = [
    ...sourceFiles("apps/web/src/"),
    "README.md",
    "docs/architecture.md",
    "skills/sklo/SKILL.md",
  ];
  const hits = files.flatMap(emDashLines);
  assert.deepEqual(hits, [], `em dashes in copy:\n${hits.join("\n")}`);
});
