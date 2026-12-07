#!/usr/bin/env node
// Golf course details from OpenStreetMap, via the Overpass API.
//
//   [GOLF_MAX_MINUTES=30] node scripts/golf.mjs [locId ...]
//
// For each course on the leaderboard (public/data/courses.json, best first) it
// finds the OSM golf course at the eBird hotspot and keeps that course's holes
// (golf=hole with ref, par, handicap and distance tags) and the shapes a
// yardage book draws: greens, tees, fairways, bunkers, rough and water.
//
// Results go to data/golf/<locId>.json and are refetched after 30 days.
// Overpass is a shared, often overloaded service, so this asks one server at a
// time, backs off on errors, and stops after GOLF_MAX_MINUTES (default 30);
// the next run carries on where this one stopped. Naming locIds refetches
// just those courses.

import { mkdir } from "node:fs/promises";
import path from "node:path";
import { DATA, OUT, USER_AGENT, backoff, deadline, readJson, sleep, timeLeft, timeout, today, writeJson } from "./lib/util.mjs";
import { inOuters, isClosed, joinRings, metres, metresToRing, ringArea, simplify, toPoints } from "./lib/geo.mjs";

const GOLF = path.join(DATA, "golf");
const MAX_AGE_DAYS = 30;
const ENDPOINTS = ["https://maps.mail.ru/osm/tools/overpass/api/interpreter", "https://overpass-api.de/api/interpreter"];
const COURSE_RADIUS = 1500; // metres from the hotspot to look for course areas
const FEATURE_RADIUS = 2500; // metres from the hotspot to look for holes and shapes
const NEAR_ENOUGH = 150; // metres outside a course boundary a hotspot may sit
const DETAIL = 1; // metres; shapes are simplified to this before saving
const LAYERS = { green: "green", tee: "tee", fairway: "fairway", bunker: "bunker", rough: "rough", water_hazard: "water", lateral_water_hazard: "water" };
const HOLE_TAGS = /^(ref|par|handicap|name|golf:course|dist(:.+)?)$/;
// A hotspot named for a course that is gone ("formerly Palo Duro Creek Golf
// Course") is only matched to a course by name. Not bare "old": live courses
// are called Old Mill, Old Greenwood and so on.
const FORMER = /\b(former(ly)?|closed|abandoned|defunct|disused|reclaimed)\b/i;
const outOfTime = deadline("GOLF_MAX_MINUTES", 30);

// --- Overpass -------------------------------------------------------------------

const GOLF_FILTER = `["golf"~"^(hole|${Object.keys(LAYERS).join("|")})$"]`;
const featureQuery = (area) => `(way${GOLF_FILTER}${area};relation${GOLF_FILTER}${area};way["natural"="water"]${area};);out geom;`;

let endpoint = 0;

// One server at a time. Overloaded servers answer 429/502/504, or 200 with an
// HTML error page, or JSON with a "remark" saying the query timed out; all of
// those are retried with exponential backoff, moving to the next server.
async function overpass(body) {
  const query = `[out:json][timeout:180];${body}`;
  for (let attempt = 1; ; attempt++) {
    let problem;
    try {
      const res = await fetch(ENDPOINTS[endpoint], {
        method: "POST",
        headers: { "User-Agent": USER_AGENT, "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ data: query }),
        signal: timeout(240_000),
      });
      const text = await res.text();
      if (!res.ok) problem = `HTTP ${res.status}`;
      else if (!text.startsWith("{")) problem = text.match(/Error<\/strong>: ([^<]*)/)?.[1]?.trim() ?? "response was not JSON";
      else {
        const json = JSON.parse(text);
        if (!json.remark) return json.elements;
        problem = json.remark;
      }
    } catch (e) {
      problem = e.message;
    }
    if (attempt >= 6) throw new Error(`Overpass gave up after ${attempt} tries: ${problem}`);
    const wait = Math.min(120, 5 * 2 ** (attempt - 1));
    endpoint = (endpoint + 1) % ENDPOINTS.length;
    console.log(`    ${problem}; retrying in ${wait}s on ${new URL(ENDPOINTS[endpoint]).host}`);
    await backoff(wait * 1000);
  }
}

// --- Shapes ---------------------------------------------------------------------

// [outer, ...inners] polygons for a closed way or a multipolygon relation.
function polygons(el) {
  if (el.type === "way") {
    const ring = toPoints(el.geometry);
    return isClosed(ring) ? [[ring]] : [];
  }
  const lines = (role) => el.members.filter((m) => m.type === "way" && m.geometry && (m.role || "outer") === role).map((m) => toPoints(m.geometry));
  const outers = joinRings(lines("outer")).map((ring) => [ring]);
  for (const inner of joinRings(lines("inner"))) outers.find((p) => inOuters(inner[0], [p]))?.push(inner);
  return outers;
}

// "Austin--Roy Kizer Golf Course" and "Roy Kizer Golf Course" share "roy" and
// "kizer". eBird names lead with the locality, which is dropped, and words
// lose a plural "s" so "Eastlakes" matches "Eastlake".
const STOP = new Set("golf course club country links resort park the and des del los las municipal".split(" "));
const words = (name) =>
  new Set(
    name
      .split("--")
      .at(-1)
      .replace(/\(.*?\)/g, "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 2 && !STOP.has(w))
      .map((w) => w.replace(/s$/, "")),
  );

// The course a hotspot is on: a course whose name matches the hotspot's,
// else the smallest course containing the point, else one whose edge is
// within NEAR_ENOUGH. Anything further away is a different course, and a
// hotspot for a former course takes no course by position.
function chooseCourse(courses, pt, hotspotName) {
  const want = words(hotspotName);
  const scored = courses.map((c) => ({
    c,
    shared: [...words(c.name ?? "")].filter((w) => want.has(w)).length,
    inside: inOuters(pt, c.polygons),
    dist: Math.min(...c.polygons.map((p) => metresToRing(pt, p[0]))),
  }));
  const named = scored.filter((s) => s.shared > 0).sort((a, b) => b.shared - a.shared || b.inside - a.inside || a.dist - b.dist);
  if (named.length) return named[0].c;
  if (FORMER.test(hotspotName.split("--").at(-1))) return "former";
  const inside = scored.filter((s) => s.inside).sort((a, b) => a.c.area - b.c.area);
  if (inside.length) return inside[0].c;
  const near = scored.filter((s) => s.dist <= NEAR_ENOUGH).sort((a, b) => a.dist - b.dist);
  return near[0]?.c ?? null;
}

async function fetchCourse([locId, hotspotName, , , lat, lng]) {
  const pt = [lng, lat];
  const around = (r) => `(around:${r},${lat},${lng})`;
  const elements = await overpass(
    `(way["leisure"="golf_course"]${around(COURSE_RADIUS)};relation["leisure"="golf_course"]${around(COURSE_RADIUS)};);out geom;` +
      featureQuery(around(FEATURE_RADIUS)),
  );
  const courses = elements
    .filter((el) => el.tags?.leisure === "golf_course")
    .map((el) => ({ osm: `${el.type}/${el.id}`, name: el.tags.name ?? null, polygons: polygons(el) }))
    .filter((c) => c.polygons.length)
    .map((c) => ({ ...c, area: Math.max(...c.polygons.map((p) => ringArea(p[0]))) }))
    .sort((a, b) => a.area - b.area);
  const course = chooseCourse(courses, pt, hotspotName);
  if (course === "former") return { fetched: today(), status: "former" };
  if (!course) return { fetched: today(), status: "no-course" };

  // A course reaching past the feature radius gets its shapes again by bbox.
  let features = elements.filter((el) => el.tags?.leisure !== "golf_course");
  const outline = course.polygons.flatMap((p) => p[0]);
  if (outline.some((v) => metres(pt, v) > FEATURE_RADIUS - 100)) {
    const lngs = outline.map((v) => v[0]);
    const lats = outline.map((v) => v[1]);
    features = await overpass(featureQuery(`(${Math.min(...lats)},${Math.min(...lngs)},${Math.max(...lats)},${Math.max(...lngs)})`));
  }

  // Neighbouring courses share fences, so a feature belongs to the smallest
  // course containing most of its points.
  const owner = (p) => courses.find((c) => inOuters(p, c.polygons));
  const onCourse = (points) => points.filter((p) => owner(p) === course).length * 2 >= points.length;

  const holes = [];
  const shapes = {};
  for (const el of features) {
    if (el.tags.golf === "hole") {
      if (el.type !== "way") continue;
      const line = toPoints(el.geometry);
      if (!onCourse(line)) continue;
      holes.push({ tags: Object.fromEntries(Object.entries(el.tags).filter(([k]) => HOLE_TAGS.test(k))), line });
    } else {
      const layer = el.tags.natural === "water" ? "water" : LAYERS[el.tags.golf];
      const polys = polygons(el).filter((p) => onCourse(p[0]));
      if (polys.length) (shapes[layer] ??= []).push(...polys);
    }
  }
  const lighter = (polys) => polys.map((p) => p.map((ring) => simplify(ring, DETAIL)));
  return {
    fetched: today(),
    status: holes.length ? "mapped" : "no-holes",
    course: { osm: course.osm, name: course.name },
    outline: lighter(course.polygons),
    holes,
    shapes: Object.fromEntries(Object.entries(shapes).map(([layer, polys]) => [layer, lighter(polys)])),
  };
}

// --- Run --------------------------------------------------------------------------

await mkdir(GOLF, { recursive: true });
const { rows } = await readJson(path.join(OUT, "courses.json"));
const fileFor = (locId) => path.join(GOLF, `${locId}.json`);
const ageDays = (date) => (Date.now() - Date.parse(date)) / 86_400_000;

// Never-checked courses first, best first; then the oldest checks.
const missing = [];
const stale = [];
for (const row of rows) {
  const saved = await readJson(fileFor(row[0]));
  if (!saved) missing.push(row);
  else if (ageDays(saved.fetched) > MAX_AGE_DAYS) stale.push([row, saved.fetched]);
}
const asked = process.argv.slice(2).map((id) => {
  const row = rows.find((r) => r[0] === id);
  if (!row) throw new Error(`${id} is not on the leaderboard`);
  return row;
});
const queue = asked.length
  ? asked
  : [...missing, ...stale.sort((a, b) => a[1].localeCompare(b[1])).map(([row]) => row)];
console.log(`golf: ${missing.length} courses never checked, ${stale.length} older than ${MAX_AGE_DAYS} days`);

let done = 0;
let failuresInARow = 0;
for (const row of queue) {
  if (outOfTime()) break;
  try {
    const result = await fetchCourse(row);
    await writeJson(fileFor(row[0]), result);
    done++;
    failuresInARow = 0;
    console.log(`  ${done}. ${row[0]} ${row[1]}: ${result.status === "mapped" ? `${result.holes.length} holes` : result.status}`);
  } catch (e) {
    console.log(`  ${row[0]} ${row[1]}: ${e.message}`);
    if (++failuresInARow >= 3) {
      console.log("golf: Overpass keeps failing; stopping until the next run");
      break;
    }
  }
  if (timeLeft() <= 1000) break;
  await sleep(1000);
}
console.log(`golf: checked ${done}, ${queue.length - done} left for the next run`);
