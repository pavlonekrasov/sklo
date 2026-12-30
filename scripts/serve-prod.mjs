// serve-prod.mjs: serve the production build of apps/web the way Vercel serves it to browsers.
//
// Run the verify scripts against this, not bare `next start`. `next start` hands the browser
// Next.js's CDN cache header (`s-maxage=600, stale-while-revalidate=…` on pages that revalidate,
// like every page that shows the GitHub star count). Vercel's edge never does. Chrome honours
// that header: after an in-tab navigation it answers a <Link> prefetch from its disk cache and
// holds a background revalidation open for ~27 s, so `networkidle` waits run past 30 s. This
// server runs the same Next.js request handler as `next start` and rewrites only that header,
// the way the edge does (scripts/lib/edge-cache-control.mjs).
//
// A running Next.js server keeps the file list of the build it started with, so after the next
// `pnpm build:web` it answers 500 for every script and stylesheet. This one starts over when a
// build finishes.
//
//   pnpm build:web && node scripts/serve-prod.mjs              # http://127.0.0.1:3000
//   node scripts/serve-prod.mjs --port 3010
//   node scripts/serve-prod.mjs --hostname 0.0.0.0 --port 3011 # phones on the LAN
//   node scripts/serve-prod.mjs --dir path/to/apps/web         # another checkout's build

import cluster from "node:cluster";
import { unwatchFile, watchFile } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { withEdgeCacheControl } from "./lib/edge-cache-control.mjs";

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
const dir = path.resolve(opt("--dir", fileURLToPath(new URL("../apps/web", import.meta.url))));
const hostname = opt("--hostname", "127.0.0.1");
const port = Number(opt("--port", "3000"));

/** Serves the build that is on disk now. */
async function serve() {
  process.env.NODE_ENV = "production";
  // Next.js is a dependency of the app, not of the repo root.
  const next = createRequire(path.join(dir, "package.json"))("next");
  const app = next({ dev: false, dir, hostname, port });
  const handle = app.getRequestHandler();
  await app.prepare();
  createServer((req, res) => handle(req, withEdgeCacheControl(res))).listen(port, hostname);
}

/** Keeps one process serving, and replaces it once a newer build is complete. */
function keepServing() {
  /** The last file that `next build` writes. */
  const marker = path.join(dir, ".next", "export-marker.json");
  let serving = null;
  const start = () => {
    const worker = cluster.fork();
    worker.once("listening", () => {
      const where = `http://${hostname}:${port} (${path.relative(process.cwd(), dir) || "."}, Vercel edge Cache-Control)`;
      console.log(serving ? `> Now serving the new build` : `> Ready on ${where}`);
      const old = serving;
      serving = worker;
      if (old) {
        old.disconnect();
        setTimeout(() => old.isDead() || old.kill(), 1000).unref();
      }
    });
    worker.once("exit", (code) => {
      if (worker !== serving && serving) return;
      unwatchFile(marker);
      process.exitCode = code || 1;
    });
  };
  start();
  watchFile(marker, { interval: 500 }, ({ mtimeMs }) => {
    if (mtimeMs > 0) start();
  });
}

if (cluster.isPrimary) keepServing();
else await serve();
