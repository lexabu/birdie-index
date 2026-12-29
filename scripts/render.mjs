#!/usr/bin/env node
// Render pass: turns the committed data in data/ into the site's data in
// public/data/. No network, so the site can be rebuilt any time.
//
//   node scripts/render.mjs
//
// Reads data/ebird.json and data/lists/ (scripts/ebird.mjs),
// data/species-wiki.json (scripts/wiki.mjs) and data/golf/ (scripts/golf.mjs).
// Writes:
//   courses.json    the leaderboard, and the build id of the files below
//   c/<locId>.json  one scorecard per course: birds, and holes where mapped
//   g/<locId>.json  one course map per course with mapped shapes
//   s/<code>.json   Wikipedia photo and summary per species
//
// The site asks for c/, g/ and s/ files with ?v=<build id>, a hash of their
// contents, so a browser never pairs this week's code or leaderboard with
// last week's cached files, and an unchanged rebuild keeps the same id.

import { createHash } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { DATA, OUT, readJson, writeJson } from "./lib/util.mjs";
import { course } from "./lib/course-map.mjs";

const HOLES = 18;
const PAR = 72;

const ebird = await readJson(path.join(DATA, "ebird.json"));
if (!ebird) throw new Error("data/ebird.json is missing; run scripts/ebird.mjs first");
const wiki = (await readJson(path.join(DATA, "species-wiki.json"))) ?? {};
const species = new Map(Object.entries(ebird.species).map(([code, [name, sci, order]]) => [code, { name, sci, order }]));

const lists = new Map();
for (const h of ebird.hotspots) {
  const saved = await readJson(path.join(DATA, "lists", `${h[0]}.json`));
  if (!saved) throw new Error(`data/lists/${h[0]}.json is missing`);
  lists.set(h[0], saved.codes.filter((c) => species.has(c)));
}

// How many golf courses each species has been seen on: the rarer on golf
// courses, the better the "hole".
const coursesWith = new Map();
for (const codes of lists.values()) for (const c of codes) coursesWith.set(c, (coursesWith.get(c) ?? 0) + 1);

const ranked = ebird.hotspots
  .map((h) => ({ h, count: lists.get(h[0]).length }))
  .filter((x) => x.count > 0)
  .sort((a, b) => b.count - a.count || a.h[1].localeCompare(b.h[1]));

for (const dir of ["c", "g", "s"]) {
  await rm(path.join(OUT, dir), { recursive: true, force: true });
  await mkdir(path.join(OUT, dir), { recursive: true });
}

const build = createHash("sha256");
async function emit(file, value) {
  const text = JSON.stringify(value);
  build.update(`${file}\n${text}\n`);
  await writeFile(path.join(OUT, file), text);
}

const rows = [];
const golfCounts = {};
for (const [i, { h, count }] of ranked.entries()) {
  const [locId, name, countryCode, region, lat, lng, checklists, latest] = h;
  const codes = lists.get(locId);
  // Every bird on the course in field-guide (taxonomic) order, for browsing.
  const birds = [...codes]
    .sort((a, b) => species.get(a).order - species.get(b).order)
    .map((c) => ({ code: c, name: species.get(c).name, sci: species.get(c).sci, courses: coursesWith.get(c) }));
  // The 18 holes: the course's rarest birds among golf courses worldwide.
  const holes = [...codes]
    .sort((a, b) => coursesWith.get(a) - coursesWith.get(b) || species.get(a).order - species.get(b).order)
    .slice(0, HOLES);

  // Golf details: "unchecked" until scripts/golf.mjs has looked the course up.
  const osm = await readJson(path.join(DATA, "golf", `${locId}.json`));
  const { card: golf, map } = osm ? course(osm) : { card: { status: "unchecked" }, map: null };
  if (map) await emit(`g/${locId}.json`, map);
  golfCounts[golf.status] = (golfCounts[golf.status] ?? 0) + 1;

  await emit(`c/${locId}.json`, {
    id: locId,
    name,
    country: ebird.countries[countryCode] ?? countryCode,
    region,
    lat,
    lng,
    species: count,
    checklists,
    latest,
    rank: i + 1,
    holes,
    birds,
    golf,
  });

  // Leaderboard rows are arrays to keep the file small:
  // [locId, name, countryCode, subnational1Code, lat, lng, species, golf]
  // where golf is 0, or [first loop's holes, its total par or 0, map
  // height / width or 0, number of loops], so the scorecard can lay itself
  // out before its file arrives. Par is 0 unless the loop is a whole course.
  const loop = golf.loops?.[0];
  const first = loop?.holes ?? [];
  const whole = loop && !loop.of && !loop.mixed && first.every((x) => x.par !== null);
  const par = whole ? first.reduce((s, x) => s + x.par, 0) : 0;
  const shape = golf.map ? +(golf.map[1] / golf.map[0]).toFixed(3) : 0;
  const golfRow = golf.map ? [first.length, par, shape, golf.loops?.length ?? 0] : 0;
  rows.push([locId, name, countryCode, region, +lat.toFixed(4), +lng.toFixed(4), count, golfRow]);
}

// One small file per species, so the bird pop-up loads only what it shows.
let noLookup = 0;
for (const code of coursesWith.keys()) {
  if (!(code in wiki)) noLookup++;
  await emit(`s/${code}.json`, wiki[code] ?? {});
}

// Region names for the countries that have a course on the board.
const boardCountries = new Set(rows.map((r) => r[2]));
await writeJson(path.join(OUT, "courses.json"), {
  built: ebird.fetched,
  build: build.digest("hex").slice(0, 12),
  par: PAR,
  regions: Object.fromEntries(Object.entries(ebird.regions).filter(([code]) => boardCountries.has(code.split("-")[0]))),
  countries: Object.fromEntries([...boardCountries].map((c) => [c, ebird.countries[c] ?? c])),
  rows,
});

console.log(`render: ${rows.length} courses; golf ${JSON.stringify(golfCounts)}; ${coursesWith.size} species, ${noLookup} not yet looked up on Wikipedia`);
await import("./pages.mjs");
