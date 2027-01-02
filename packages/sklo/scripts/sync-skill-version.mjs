// Syncs packages/sklo version into SKILL.md and apps/web/src/lib/github.ts.
import { readFileSync, writeFileSync } from "node:fs";

const at = (path) => new URL(`../../../${path}`, import.meta.url);
const { version } = JSON.parse(readFileSync(at("packages/sklo/package.json"), "utf8"));

for (const [path, line, now] of [
  ["skills/sklo/SKILL.md", /^version:\s*\S+/m, `version: ${version}`],
  ["apps/web/src/lib/github.ts", /^export const PACKAGE_VERSION = "[^"]*"/m, `export const PACKAGE_VERSION = "${version}"`],
]) {
  const text = readFileSync(at(path), "utf8");
  if (!line.test(text)) throw new Error(`${path} has no line with the version`);
  const next = text.replace(line, now);
  if (next !== text) writeFileSync(at(path), next);
  console.log(`${path} ${next === text ? "is already at" : "set to"} ${version}`);
}
