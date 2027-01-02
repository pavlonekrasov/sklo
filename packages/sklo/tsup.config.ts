import { copyFileSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { defineConfig, type Options } from "tsup";

const ENTRIES = {
  index: "src/index.ts",
  "engine/index": "src/engine/index.ts",
  "core/index": "src/core/index.ts",
};

// An entry for each control puts it in a file of its own, which any bundler leaves out with all that it
// alone imports. Inside one big file, only some bundlers can.
const CONTROLS = Object.fromEntries(
  readdirSync(path.resolve("src/components"))
    .filter((file) => /^Glass\w+\.tsx$/.test(file))
    .map((file) => [`controls/${path.basename(file, ".tsx")}`, `src/components/${file}`]),
);

// No config sets `clean`: the entries build at once into the same `dist`, and a cleaning config's
// dts worker deletes every `**/*.d.{ts,cts}` at rollup buildStart. The `build` script empties
// `dist` before tsup instead. Guarded by tests/package.test.mjs.
const common: Options = {
  sourcemap: true,
  clean: false,
  external: ["react", "react-dom"],
  esbuildOptions(options) {
    options.jsx = "automatic";
    options.chunkNames = "shared/[hash]";
  },
};

export default defineConfig([
  // One build for every entry, so `sklo` and `sklo/engine` share one engine.
  {
    ...common,
    entry: { ...ENTRIES, ...CONTROLS },
    format: ["esm"],
    splitting: true,
    plugins: [
      {
        name: "use-client",
        // On the first line, where the imports are, so that no line in the source map moves.
        renderChunk(code, { path: file }) {
          return path.resolve(file) === path.resolve("dist/index.js") ? { code: `"use client"; ${code}` } : undefined;
        },
      },
    ],
    onSuccess: async () => {
      // All they hold is a way into `shared`, which `index.js` has too.
      rmSync(path.resolve("dist/controls"), { recursive: true, force: true });
      mkdirSync(path.resolve("dist"), { recursive: true });
      copyFileSync(path.resolve("src/styles/styles.css"), path.resolve("dist/styles.css"));
    },
  },
  ...Object.entries(ENTRIES).flatMap(([name, file]): Options[] => [
    { ...common, entry: { [name]: file }, format: ["esm"], dts: { only: true } },
    {
      ...common,
      entry: { [name]: file },
      format: ["cjs"],
      splitting: false,
      dts: true,
      ...(name === "index" && { banner: { js: '"use client";' } }),
    },
  ]),
]);
