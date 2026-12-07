#!/usr/bin/env node
// Builds the Birdie Index data from the eBird API.
//
//   EBIRD_API_KEY=... [MAX_MINUTES=300] node scripts/build-data.mjs
//
// 1. Every eBird hotspot in every country whose name says it is a golf course.
// 2. The all-time species list for each of those hotspots.
// 3. The eBird taxonomy, for common and scientific names.
//
// Writes public/data/courses.json (the leaderboard) and public/data/c/<locId>.json
// (one scorecard per course).
//
// Species lists are kept in data/lists/<locId>.json with the hotspot's species
// count at fetch time, and refetched only when that count changes. eBird allows
// roughly one species-list request every few seconds, so a first run takes
// hours; it stops fetching after MAX_MINUTES (default 300) and builds with the
// lists it has, and the next run carries on.

import { mkdir, readFile, writeFile, rm } from "node:fs/promises";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const LISTS = path.join(ROOT, "data", "lists");
const OUT = path.join(ROOT, "public", "data");
const KEY = process.env.EBIRD_API_KEY;
const API = "https://api.ebird.org/v2";
const HOLES = 18;
const PAR = 72;
const DEADLINE = Date.now() + Number(process.env.MAX_MINUTES ?? 300) * 60_000;

if (!KEY) throw new Error("EBIRD_API_KEY is not set");

// "Golf" as a word or the head of a compound (golf course, Golfplatz, golfbaan,
// golfbana, campo de golf), so Golfito, Costa Rica and the gulfs (golfo, golfe)
// stay out, as do the not-really-golf variants.
const GOLF = /\bgolf(?:\b|platz|anlage|baan|bana|bane|banen|klubb|klubben|club|klub|course|links|park|plads|range|teich|owy|ov[eé])|campo de golfe/i;
const NOT_GOLF = /disc\s*golf|frisbee\s*golf|frolf|mini(ature)?[\s-]*golf|foot\s*golf|putt[\s-]*putt/i;
const isCourse = (h) => GOLF.test(h.locName) && !NOT_GOLF.test(h.locName) && !h.locName.startsWith("*") && h.numSpeciesAllTime > 0;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// One request at a time. On 429 back off and retry: eBird refills its allowance
// slowly, so waiting is the only way through.
async function api(urlPath) {
  for (let attempt = 0; ; attempt++) {
    await sleep(500);
    const res = await fetch(`${API}${urlPath}`, { headers: { "X-eBirdApiToken": KEY } });
    if (res.ok) return res.json();
    const retryable = res.status === 429 || res.status >= 500;
    if (!retryable || attempt >= 30) throw new Error(`${res.status} ${urlPath}`);
    await sleep(res.status === 429 ? 15_000 : 5_000 * (attempt + 1));
  }
}

async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    return null;
  }
}

const countries = await api("/ref/region/list/country/world");
const countryName = Object.fromEntries(countries.map((c) => [c.code, c.name]));

const courses = [];
for (const { code } of countries) courses.push(...(await api(`/ref/hotspot/${code}?fmt=json`)).filter(isCourse));
console.log(`${courses.length} golf course hotspots`);

const taxonomy = await api("/ref/taxonomy/ebird?fmt=json&locale=en");
const species = new Map(
  taxonomy.filter((t) => t.category === "species").map((t) => [t.speciesCode, { name: t.comName, sci: t.sciName, order: t.taxonOrder }]),
);

await mkdir(LISTS, { recursive: true });
const lists = new Map();
let fetched = 0;
let stale = 0;
for (const course of courses) {
  const file = path.join(LISTS, `${course.locId}.json`);
  let saved = await readJson(file);
  if (saved?.count !== course.numSpeciesAllTime && Date.now() < DEADLINE) {
    const codes = await api(`/product/spplist/${course.locId}`);
    saved = { count: course.numSpeciesAllTime, codes };
    await writeFile(file, JSON.stringify(saved));
    if (++fetched % 50 === 0) console.log(`  fetched ${fetched} species lists`);
  } else if (saved?.count !== course.numSpeciesAllTime) {
    stale++;
  }
  if (saved) lists.set(course.locId, saved.codes.filter((c) => species.has(c)));
}
console.log(`fetched ${fetched}, ${stale} left for the next run`);
const withList = courses.filter((h) => lists.has(h.locId));

// How many golf courses each species has been seen on: the rarer on golf
// courses, the better the "hole".
const coursesWith = new Map();
for (const codes of lists.values()) for (const c of codes) coursesWith.set(c, (coursesWith.get(c) ?? 0) + 1);

await rm(path.join(OUT, "c"), { recursive: true, force: true });
await mkdir(path.join(OUT, "c"), { recursive: true });

const ranked = withList
  .map((h) => ({ h, count: lists.get(h.locId).length }))
  .filter((x) => x.count > 0)
  .sort((a, b) => b.count - a.count || a.h.locName.localeCompare(b.h.locName));

for (const [i, { h, count }] of ranked.entries()) {
  const codes = lists.get(h.locId);
  // Every bird on the course in field-guide (taxonomic) order, for browsing.
  const birds = [...codes]
    .sort((a, b) => species.get(a).order - species.get(b).order)
    .map((c) => ({ code: c, name: species.get(c).name, sci: species.get(c).sci, courses: coursesWith.get(c) }));
  // The 18 holes: the course's rarest birds among golf courses worldwide.
  const holes = [...codes]
    .sort((a, b) => coursesWith.get(a) - coursesWith.get(b) || species.get(a).order - species.get(b).order)
    .slice(0, HOLES);
  await writeFile(
    path.join(OUT, "c", `${h.locId}.json`),
    JSON.stringify({
      id: h.locId,
      name: h.locName,
      country: countryName[h.countryCode] ?? h.countryCode,
      region: h.subnational1Code,
      lat: h.lat,
      lng: h.lng,
      species: count,
      checklists: h.numChecklistsAllTime ?? null,
      latest: h.latestObsDt ?? null,
      rank: i + 1,
      holes,
      birds,
    }),
  );
}

// Region names (Texas, not US-TX) for the countries that have a course.
const regions = {};
for (const country of new Set(ranked.map(({ h }) => h.countryCode))) {
  for (const r of await api(`/ref/region/list/subnational1/${country}`)) regions[r.code] = r.name;
}

// Leaderboard rows are arrays to keep the file small:
// [locId, name, countryCode, subnational1Code, lat, lng, species]
const rows = ranked.map(({ h, count }) => [h.locId, h.locName, h.countryCode, h.subnational1Code, +h.lat.toFixed(4), +h.lng.toFixed(4), count]);
await writeFile(
  path.join(OUT, "courses.json"),
  JSON.stringify({
    built: new Date().toISOString().slice(0, 10),
    par: PAR,
    regions,
    countries: Object.fromEntries([...new Set(rows.map((r) => r[2]))].map((c) => [c, countryName[c] ?? c])),
    rows,
  }),
);
console.log(`wrote ${rows.length} courses`);
