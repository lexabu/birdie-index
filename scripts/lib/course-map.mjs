// Turns one course's OpenStreetMap data (data/golf/<locId>.json, written by
// scripts/golf.mjs) into what the site shows: the scorecard's holes and a
// yardage-book map drawn as SVG paths. Nothing here is guessed: a hole without
// a number is drawn but left off the scorecard, a hole without a par tag has
// no par, and yardage comes from distance tags with a unit or, failing that,
// from the length of the mapped hole line.

import { lineYards, metres, simplifyXY } from "./geo.mjs";

const RAD = Math.PI / 180;
const EARTH = 6371008.8;
const MAP_SIZE = 1000; // the map's longer side, in SVG units
const MARGIN = 30; // room around the course for hole numbers
export const LAYERS = ["outline", "rough", "fairway", "water", "bunker", "tee", "green"];

const whole = (v) => (/^\d+$/.test(v?.trim() ?? "") ? Number(v) : null);
const sum = (xs) => xs.reduce((a, b) => a + b, 0);

// "408 yd" or "375 m". A bare number is skipped: mappers use both units and
// the tag has no documented default, so it cannot be read safely.
function yards(value) {
  const m = /^(\d+(?:\.\d+)?)\s*(yd|yds|yards?|m|metres?|meters?)$/i.exec(value?.trim() ?? "");
  if (!m) return null;
  return Math.round(/^y/i.test(m[2]) ? Number(m[1]) : Number(m[1]) / 0.9144);
}

// The longest set of tees tagged on every hole (dist, or dist:<tee>), else
// each hole line measured on the map.
function yardage(holes) {
  const keys = new Set(holes.flatMap((h) => Object.keys(h.tags).filter((k) => /^dist(:|$)/.test(k))));
  const complete = [...keys]
    .map((key) => ({ key, yds: holes.map((h) => yards(h.tags[key])) }))
    .filter((t) => t.yds.every((y) => y !== null))
    .sort((a, b) => sum(b.yds) - sum(a.yds));
  if (complete.length) return { tee: complete[0].key.slice(5) || null, measured: false, yds: complete[0].yds };
  return { tee: null, measured: true, yds: holes.map((h) => Math.round(lineYards(h.line))) };
}

// Holes split into loops: separate courses sharing one course area, like two
// 18s or an 18 and a par-3 nine. Without repeated hole numbers there is one
// loop. Otherwise each hole joins the loop whose last hole's green is nearest
// its tee, the walk a golfer makes.
function loops(numbered) {
  const number = (h) => whole(h.tags.ref);
  const sorted = [...numbered].sort((a, b) => number(a) - number(b));
  if (new Set(sorted.map(number)).size === sorted.length) return [sorted];
  const chains = [];
  for (const n of [...new Set(sorted.map(number))]) {
    const holes = sorted.filter((h) => number(h) === n);
    const open = chains.filter((c) => number(c.at(-1)) < n);
    const pairs = holes.flatMap((h) => open.map((c) => ({ c, h, d: metres(c.at(-1).line.at(-1), h.line[0]) }))).sort((a, b) => a.d - b.d);
    const used = new Set();
    for (const { c, h } of pairs) {
      if (used.has(c) || used.has(h)) continue;
      c.push(h);
      used.add(c).add(h);
    }
    for (const h of holes) if (!used.has(h)) chains.push([h]);
  }
  return chains.sort((a, b) => b.length - a.length);
}

// A loop's name, when most of its holes are named like "Lakes 7".
function loopName(holes) {
  const prefixes = holes.map((h) => /^(.*\S)\s+\d+$/.exec(h.tags.name ?? "")?.[1]).filter(Boolean);
  const top = [...new Set(prefixes)].map((p) => [p, prefixes.filter((x) => x === p).length]).sort((a, b) => b[1] - a[1])[0];
  return top && top[1] * 2 >= holes.length ? top[0] : null;
}

// --- Map ------------------------------------------------------------------------

// Signed area in screen space, to wind outer rings one way and inner rings the
// other so overlapping shapes merge and inner rings cut holes (fill-rule nonzero).
function signedArea(ring) {
  let s = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) s += (ring[j][0] - ring[i][0]) * (ring[j][1] + ring[i][1]);
  return s;
}

// Relative SVG path commands on whole units: "M12 40l3-5 0 7z".
function path(points, closed) {
  let d = "";
  let prev;
  for (const p of points) {
    const [x, y] = p.map(Math.round);
    if (!prev) d += `M${x} ${y}l`;
    else if (x !== prev[0] || y !== prev[1]) d += `${d.endsWith("l") ? "" : " "}${x - prev[0]}${y - prev[1] < 0 ? "" : " "}${y - prev[1]}`;
    prev = [x, y];
  }
  d = d.endsWith("l") ? d.slice(0, -1) : d;
  return closed ? `${d}z` : d;
}

function draw(golf, holes) {
  const outline = golf.outline.flatMap((p) => p[0]);
  const all = [...outline, ...holes.flatMap((h) => h.line)];
  const lngs = all.map((p) => p[0]);
  const lats = all.map((p) => p[1]);
  const lng0 = (Math.min(...lngs) + Math.max(...lngs)) / 2;
  const lat0 = (Math.min(...lats) + Math.max(...lats)) / 2;
  const kx = Math.cos(lat0 * RAD) * RAD * EARTH;
  const ky = RAD * EARTH;
  const metres = ([lng, lat]) => [(lng - lng0) * kx, (lat0 - lat) * ky]; // y grows southwards

  const xy = all.map(metres);
  const minX = Math.min(...xy.map((p) => p[0]));
  const maxX = Math.max(...xy.map((p) => p[0]));
  const minY = Math.min(...xy.map((p) => p[1]));
  const maxY = Math.max(...xy.map((p) => p[1]));
  // Phones are tall, so a wide course is turned a quarter clockwise and the
  // map's north arrow points right.
  const turned = maxX - minX > maxY - minY;
  const [w, h] = turned ? [maxY - minY, maxX - minX] : [maxX - minX, maxY - minY];
  const scale = (MAP_SIZE - 2 * MARGIN) / Math.max(w, h);
  const place = (p) => {
    const [x, y] = metres(p);
    const [u, v] = turned ? [maxY - y, x - minX] : [x - minX, y - minY];
    return [MARGIN + u * scale, MARGIN + v * scale];
  };
  const ring = (points, outer) => {
    const placed = simplifyXY(points.map(place), 1);
    return outer === (signedArea(placed) > 0) ? placed : placed.reverse();
  };
  const area = (polygons) =>
    polygons
      .flatMap((p) => p.map((r, i) => ring(r, i === 0)))
      .filter((r) => r.length >= 4)
      .map((r) => path(r.slice(0, -1), true))
      .filter((d) => d.includes("l")) // shapes too small to show at this scale
      .join("");

  const layers = {};
  for (const layer of LAYERS) {
    const d = area(layer === "outline" ? golf.outline : (golf.shapes[layer] ?? []));
    if (d) layers[layer] = d;
  }
  return {
    w: Math.round(w * scale + 2 * MARGIN),
    h: Math.round(h * scale + 2 * MARGIN),
    north: turned ? 90 : 0,
    layers,
    holes: holes.map((hole) => {
      const line = hole.line.map(place);
      return { d: path(line, false), at: line[0].map(Math.round) };
    }),
  };
}

// --- Course -----------------------------------------------------------------------

// { card, map }: `card` goes into the course's scorecard file, `map` (or null)
// into its own file, loaded when the scorecard opens. The map's holes are the
// card's holes loop by loop, then any unnumbered holes, which are drawn only.
export function course(golf) {
  if (golf.status === "no-course") return { card: { status: "no-course" }, map: null };
  const numbered = golf.holes.filter((h) => whole(h.tags.ref) !== null);
  const grouped = numbered.length ? loops(numbered) : [];
  const unnumbered = golf.holes.filter((h) => whole(h.tags.ref) === null);
  const drawn = [...grouped.flat(), ...unnumbered];
  const map = drawn.length || Object.keys(golf.shapes).length ? draw(golf, drawn) : null;
  const status = numbered.length ? "mapped" : golf.holes.length ? "unnumbered" : "no-holes";
  const card = { status, name: golf.course.name, map: map && [map.w, map.h] };
  if (grouped.length) {
    card.loops = grouped.map((holes) => {
      const { tee, measured, yds } = yardage(holes);
      return {
        name: loopName(holes),
        tee,
        measured,
        holes: holes.map((h, i) => ({ n: h.tags.ref.trim(), par: whole(h.tags.par), yds: yds[i], hcp: whole(h.tags.handicap) })),
      };
    });
  }
  return { card, map };
}
