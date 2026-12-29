#!/usr/bin/env node
// Builds all of the Birdie Index data, one pass after another:
//
//   ebird.mjs   golf course hotspots and species lists  → data/ebird.json, data/lists/
//   wiki.mjs    a photo and summary per species         → data/species-wiki.json
//   golf.mjs    holes and course shapes (OpenStreetMap) → data/golf/
//   render.mjs  all of the above                        → public/data/
//               then scripts/pages.mjs                  → course pages, sitemap
//
//   EBIRD_API_KEY=... [JOB_MAX_MINUTES=330] [MAX_MINUTES=300] [WIKI_MAX_MINUTES=20] [GOLF_MAX_MINUTES=30] node scripts/build-data.mjs
//
// Each pass also runs on its own; render.mjs needs no network.

for (const pass of ["ebird", "wiki", "golf", "render"]) await import(`./${pass}.mjs`);
