import { copyFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { defineConfig } from "tsup";

// No config sets `clean`: the entries build at once into the same `dist`, and a cleaning config's
// dts worker deletes every `**/*.d.{ts,cts}` at rollup buildStart. The `build` script empties
// `dist` before tsup instead. Guarded by tests/build-clean-contract.test.mjs.
export default defineConfig([
  {
    entry: {
      index: "src/index.ts",
    },
    format: ["esm"],
    splitting: true,
    dts: true,
    sourcemap: true,
    clean: false,
    external: ["react", "react-dom"],
    banner: {
      js: '"use client";',
    },
    esbuildOptions(options) {
      options.jsx = "automatic";
    },
  },
  {
    entry: {
      index: "src/index.ts",
    },
    format: ["cjs"],
    splitting: false,
    dts: true,
    sourcemap: true,
    clean: false,
    external: ["react", "react-dom"],
    banner: {
      js: '"use client";',
    },
    esbuildOptions(options) {
      options.jsx = "automatic";
    },
  },
  {
    entry: {
      "engine/index": "src/engine/index.ts",
    },
    format: ["esm", "cjs"],
    dts: true,
    sourcemap: true,
    clean: false,
  },
  {
    entry: {
      "core/index": "src/core/index.ts",
    },
    format: ["esm", "cjs"],
    dts: true,
    sourcemap: true,
    clean: false,
    onSuccess: async () => {
      mkdirSync(path.resolve("dist"), { recursive: true });
      copyFileSync(
        path.resolve("src/styles/styles.css"),
        path.resolve("dist/styles.css"),
      );
    },
  },
]);
