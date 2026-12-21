// Serves /docs at http://localhost:8123/whale-watcher/, just like GitHub Pages.
import { createServer } from "node:http";
import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../docs");
const BASE = "/whale-watcher/";
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".json": "application/json",
  ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg",
  ".woff2": "font/woff2", ".txt": "text/plain" };

// Windows ignores upper and lower case in file names; GitHub Pages does not.
async function exactCase(full) {
  let dir = ROOT;
  for (const part of path.relative(ROOT, full).split(path.sep)) {
    if (!(await readdir(dir)).includes(part)) return false;
    dir = path.join(dir, part);
  }
  return true;
}

// change(name, body) and wait() let the tests imitate an update or a slow network.
export function serve(port = 8123, change = (_, body) => body, wait = () => null) {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    if (url.pathname === BASE.slice(0, -1)) { res.writeHead(301, { Location: BASE }).end(); return; }
    let rel = decodeURIComponent(url.pathname);
    if (!rel.startsWith(BASE)) { res.writeHead(404).end("Not found"); return; }
    rel = rel.slice(BASE.length) || "index.html";
    const full = path.join(ROOT, rel);
    try {
      if (!full.startsWith(ROOT) || !(await exactCase(full))) throw new Error("missing");
      await wait();
      const body = change(rel, await readFile(full));
      res.writeHead(200, { "Content-Type": TYPES[path.extname(full)] || "application/octet-stream", "Cache-Control": "max-age=600" });
      res.end(body);
    } catch { res.writeHead(404).end("Not found"); }
  });
  return new Promise((ok) => server.listen(port, () => ok(server)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await serve();
  console.log("http://localhost:8123/whale-watcher/");
}
