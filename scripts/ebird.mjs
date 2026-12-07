#!/usr/bin/env node
// eBird pass: golf course hotspots, their species lists, and the taxonomy.
//
//   EBIRD_API_KEY=... [MAX_MINUTES=300] node scripts/ebird.mjs
//
// 1. Every eBird hotspot in every country whose name says it is a golf course.
// 2. The all-time species list for each of those hotspots.
// 3. The eBird taxonomy, for common and scientific names.
//
// Writes data/ebird.json (hotspots, species names, countries and regions) and
// data/lists/<locId>.json. scripts/render.mjs turns those into the site data.
//
// Species lists are kept with the hotspot's species count at fetch time and
// refetched only when that count changes. eBird allows roughly one
// species-list request every few seconds, so a first run takes hours; it stops
// fetching after MAX_MINUTES (default 300) and keeps the lists it has, and the
// next run carries on.

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { DATA, backoff, deadline, readJson, sleep, timeout, today } from "./lib/util.mjs";

const LISTS = path.join(DATA, "lists");
const KEY = process.env.EBIRD_API_KEY;
const API = "https://api.ebird.org/v2";
// Lists stop 15 minutes before the job's end, leaving time for region names
// and the passes after this one.
const outOfTime = deadline("MAX_MINUTES", 300, 15);

if (!KEY) throw new Error("EBIRD_API_KEY is not set");

// "Golf" as a word or the head of a compound (golf course, Golfplatz, golfbaan,
// golfbana, campo de golf), so Golfito, Costa Rica and the gulfs (golfo, golfe)
// stay out, as do the not-really-golf variants.
const GOLF = /\bgolf(?:\b|platz|anlage|baan|bana|bane|banen|klubb|klubben|club|klub|course|links|park|plads|range|teich|owy|ov[eé])|campo de golfe/i;
const NOT_GOLF = /disc\s*golf|frisbee\s*golf|frolf|mini(ature)?[\s-]*golf|foot\s*golf|putt[\s-]*putt/i;
const isCourse = (h) => GOLF.test(h.locName) && !NOT_GOLF.test(h.locName) && !h.locName.startsWith("*") && h.numSpeciesAllTime > 0;

// One request at a time. On 429 back off and retry: eBird refills its allowance
// slowly, so waiting is the only way through, until the job runs out of time.
async function api(urlPath) {
  for (let attempt = 0; ; attempt++) {
    await sleep(500);
    let status;
    try {
      const res = await fetch(`${API}${urlPath}`, { headers: { "X-eBirdApiToken": KEY }, signal: timeout(120_000) });
      if (res.ok) return await res.json();
      status = res.status;
    } catch (e) {
      status = e.name; // a timeout or dropped connection
    }
    const retryable = typeof status !== "number" || status === 429 || status >= 500;
    if (!retryable || attempt >= 30) throw new Error(`${status} ${urlPath}`);
    await backoff(status === 429 ? 15_000 : 5_000 * (attempt + 1));
  }
}

const countries = await api("/ref/region/list/country/world");
const countryName = Object.fromEntries(countries.map((c) => [c.code, c.name]));

const courses = [];
for (const { code } of countries) courses.push(...(await api(`/ref/hotspot/${code}?fmt=json`)).filter(isCourse));
console.log(`${courses.length} golf course hotspots`);

const taxonomy = await api("/ref/taxonomy/ebird?fmt=json&locale=en");
const taxa = new Map(taxonomy.filter((t) => t.category === "species").map((t) => [t.speciesCode, [t.comName, t.sciName, t.taxonOrder]]));

await mkdir(LISTS, { recursive: true });
const withList = [];
const species = {};
let fetched = 0;
let stale = 0;
let stopped = false; // after a list fails, the rest wait for the next run
for (const course of courses) {
  const file = path.join(LISTS, `${course.locId}.json`);
  let saved = await readJson(file);
  if (saved?.count !== course.numSpeciesAllTime && !stopped && !outOfTime()) {
    try {
      const codes = await api(`/product/spplist/${course.locId}`);
      saved = { count: course.numSpeciesAllTime, codes };
      await writeFile(file, JSON.stringify(saved));
      if (++fetched % 50 === 0) console.log(`  fetched ${fetched} species lists`);
    } catch (e) {
      console.log(`  species lists stopped: ${e.message}`);
      stopped = true;
      stale++;
    }
  } else if (saved?.count !== course.numSpeciesAllTime) {
    stale++;
  }
  if (!saved) continue;
  withList.push(course);
  for (const code of saved.codes) if (taxa.has(code)) species[code] = taxa.get(code);
}
console.log(`fetched ${fetched}, ${stale} left for the next run`);

// Region names (Texas, not US-TX) for the countries that have a course.
// A country whose names don't load keeps last run's, rather than losing the
// lists this run fetched.
const courseCountries = [...new Set(withList.map((h) => h.countryCode))].sort();
const savedRegions = (await readJson(path.join(DATA, "ebird.json")))?.regions ?? {};
const regions = {};
for (const country of courseCountries) {
  try {
    for (const r of await api(`/ref/region/list/subnational1/${country}`)) regions[r.code] = r.name;
  } catch (e) {
    console.log(`  regions of ${country}: ${e.message}; keeping the saved names`);
    for (const [code, name] of Object.entries(savedRegions)) if (code.startsWith(`${country}-`)) regions[code] = name;
  }
}

// Hotspots are arrays to keep the file small:
// [locId, name, countryCode, subnational1Code, lat, lng, checklists, latestObsDt]
await writeFile(
  path.join(DATA, "ebird.json"),
  JSON.stringify({
    fetched: today(),
    countries: Object.fromEntries(courseCountries.map((c) => [c, countryName[c] ?? c])),
    regions,
    species,
    hotspots: withList.map((h) => [h.locId, h.locName, h.countryCode, h.subnational1Code, h.lat, h.lng, h.numChecklistsAllTime ?? null, h.latestObsDt ?? null]),
  }),
);
console.log(`ebird: ${withList.length} courses with species lists`);
