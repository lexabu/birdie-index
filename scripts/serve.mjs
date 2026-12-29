#!/usr/bin/env node
// Local static server for public/, with clean URLs so /course/<id> and
// /courses match Vercel.

import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { ROOT } from "./lib/util.mjs";
import { writeAnalyticsConfig } from "./write-analytics-config.mjs";

await writeAnalyticsConfig();

const PUBLIC = path.join(ROOT, "public");
const PORT = Number(process.env.PORT ?? 8766);
const TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".woff2": "font/woff2",
};

function resolveUrl(urlPath) {
  const decoded = decodeURIComponent(urlPath.split("?")[0]);
  const safe = path.normalize(decoded).replace(/^(\.\.[/\\])+/, "");
  let file = path.join(PUBLIC, safe);
  if (!file.startsWith(PUBLIC)) return null;
  if (existsSync(file) && statSync(file).isDirectory()) file = path.join(file, "index.html");
  else if (!existsSync(file) && existsSync(`${file}.html`)) file = `${file}.html`;
  else if (!existsSync(file) && existsSync(path.join(file, "index.html"))) file = path.join(file, "index.html");
  return existsSync(file) && statSync(file).isFile() ? file : null;
}

createServer((req, res) => {
  const file = resolveUrl(req.url ?? "/");
  if (!file) {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }
  res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" });
  createReadStream(file).pipe(res);
}).listen(PORT, () => {
  console.log(`Birdie Index at http://127.0.0.1:${PORT}`);
});
