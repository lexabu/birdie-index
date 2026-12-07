#!/usr/bin/env node
// Wikipedia pass: a photo and a short description for every species.
//
//   [WIKI_MAX_MINUTES=20] node scripts/wiki.mjs
//
// Looks each species in data/ebird.json up by scientific name with
// Wikipedia's page summary API, once, and keeps the result in
// data/species-wiki.json: { code: { img, text, page } }, or null when
// Wikipedia has no article. Only species not in that file are fetched, so the
// site never calls Wikipedia from the visitor's browser.

import { writeFile } from "node:fs/promises";
import path from "node:path";
import { DATA, USER_AGENT, backoff, deadline, readJson, timeout } from "./lib/util.mjs";

const FILE = path.join(DATA, "species-wiki.json");
const WORKERS = 4;
const outOfTime = deadline("WIKI_MAX_MINUTES", 20);

// Wikimedia renders only standard thumbnail widths (330, 500, 960...); others
// answer 400. 500 fills the pop-up; smaller originals keep the API's own size.
function photo(s) {
  if (!s.thumbnail) return null;
  const url = s.thumbnail.source.split("?")[0];
  return s.originalimage?.width >= 500 ? url.replace(/\/\d+px-/, "/500px-") : url;
}

async function summary(sci) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(sci)}`, {
      headers: { "User-Agent": USER_AGENT },
      signal: timeout(30_000),
    });
    if (res.status === 404) return null;
    if (res.ok) {
      const s = await res.json();
      if (s.type !== "standard") return null; // disambiguation pages are not the bird
      return { img: photo(s), text: s.extract, page: s.content_urls.desktop.page };
    }
    if ((res.status !== 429 && res.status < 500) || attempt >= 5) throw new Error(`${res.status} for ${sci}`);
    await backoff(2000 * 2 ** attempt);
  }
}

const ebird = await readJson(path.join(DATA, "ebird.json"));
const saved = (await readJson(FILE)) ?? {};
const todo = Object.entries(ebird.species).filter(([code]) => !(code in saved));
console.log(`wiki: ${todo.length} species to look up`);

let failed = 0;
async function worker() {
  while (todo.length && !outOfTime()) {
    const [code, [, sci]] = todo.shift();
    try {
      saved[code] = await summary(sci);
    } catch (e) {
      failed++;
      console.log(`  ${code}: ${e.message}`);
    }
  }
}
await Promise.all(Array.from({ length: WORKERS }, worker));

// One species per line, sorted, so weekly diffs stay readable.
const lines = Object.keys(saved)
  .sort()
  .map((code) => `${JSON.stringify(code)}:${JSON.stringify(saved[code])}`);
await writeFile(FILE, `{\n${lines.join(",\n")}\n}\n`);
console.log(`wiki: ${Object.keys(saved).length} species saved, ${failed} failed, ${todo.length} left for the next run`);
