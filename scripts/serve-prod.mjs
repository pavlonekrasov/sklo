// Serves apps/web production build with Vercel-matching Cache-Control headers.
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

async function serve() {
  process.env.NODE_ENV = "production";
  const next = createRequire(path.join(dir, "package.json"))("next");
  const app = next({ dev: false, dir, hostname, port });
  const handle = app.getRequestHandler();
  await app.prepare();
  createServer((req, res) => handle(req, withEdgeCacheControl(res))).listen(port, hostname);
}

function keepServing() {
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
