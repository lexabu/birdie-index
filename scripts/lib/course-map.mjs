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
const LAYERS = ["outline", "rough", "fairway", "water", "bunker", "tee", "green"];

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

const number = (h) => whole(h.tags.ref);
const unique = (holes) => new Set(holes.map(number)).size === holes.length;
const STRAYS = 3; // fewer extra copies of hole numbers than this are mapping slips
const CLEAR = 300; // metres a walk must beat every other pairing by to be trusted

// Holes split into loops: separate courses sharing one course area, like two
// 18s or an 18 and a par-3 nine. Nothing is guessed: holes go to a course by
// their golf:course tag or a name like "Lakes 7"; failing that, each hole
// joins the loop whose last green is nearest its tee, the walk a golfer makes,
// but only when every other pairing is a clearly longer walk. An 18 and a
// nine can still split when that walk is shorter than the usual bar, but only
// when the two loops sit farther apart than any walk on either loop.
// Otherwise the holes stay together on one card, marked `mixed`.
// Returns [{ name, holes, mixed? }].
function split(numbered) {
  const sorted = [...numbered].sort((a, b) => number(a) - number(b));
  if (unique(sorted)) return [{ name: null, holes: sorted }];
  // Course tags before stray cleanup, which would otherwise drop a second
  // course's tagged holes as extra copies.
  const tagged = byCourseTag(sorted);
  if (tagged) return tagged;
  // A hole or two mapped twice (Cornell has two 17ths) is a slip, not a
  // course: the extra copies stay on the map and off the card.
  const copies = new Map();
  for (const h of sorted) copies.set(number(h), (copies.get(number(h)) ?? 0) + 1);
  const fewest = Math.min(...copies.values());
  const seen = new Map();
  const extra = sorted.filter((h) => seen.set(number(h), (seen.get(number(h)) ?? 0) + 1).get(number(h)) > fewest);
  const holes = extra.length < STRAYS ? sorted.filter((h) => !extra.includes(h)) : sorted;
  if (unique(holes)) return [{ name: null, holes }];
  const { chains, margin } = walk(holes);
  if (margin >= CLEAR) return chains.map((c) => ({ name: null, holes: c }));
  return eighteenAndNine(holes, chains) ?? [{ name: null, holes, mixed: true }];
}

const complete = (holes, n) => holes.length === n && holes.every((h, i) => number(h) === i + 1);

// An 18 plus a nine: numbers 1–9 twice and 10–18 once. The walk already
// assigns each copy of 1–9; this accepts that split below the 300 m bar only
// when both loops are complete and they lie farther apart than any
// green-to-tee walk on either loop. Closer layouts may share routing, so
// they stay mixed.
function eighteenAndNine(holes, chains) {
  const copies = new Map();
  for (const h of holes) copies.set(number(h), (copies.get(number(h)) ?? 0) + 1);
  if (holes.length !== 27 || copies.size !== 18) return null;
  for (let n = 1; n <= 9; n++) if (copies.get(n) !== 2) return null;
  for (let n = 10; n <= 18; n++) if (copies.get(n) !== 1) return null;
  if (chains.length !== 2 || !complete(chains[0], 18) || !complete(chains[1], 9)) return null;
  const [eighteen, nine] = chains;
  return loopGap(eighteen, nine) > Math.max(longestWalk(eighteen), longestWalk(nine))
    ? [
        { name: null, holes: eighteen },
        { name: null, holes: nine },
      ]
    : null;
}

function loopGap(a, b) {
  let gap = Infinity;
  for (const ha of a) for (const pa of ha.line) for (const hb of b) for (const pb of hb.line) gap = Math.min(gap, metres(pa, pb));
  return gap;
}

function longestWalk(holes) {
  let walk = 0;
  for (let i = 1; i < holes.length; i++) walk = Math.max(walk, metres(holes[i - 1].line.at(-1), holes[i].line[0]));
  return walk;
}

// Loops from golf:course tags or names like "Lakes 7". A hole with neither
// joins the one course missing its number; any other doubt gives null.
function byCourseTag(holes) {
  const key = (h) => h.tags["golf:course"]?.trim() || /^(.*\S)\s+\d+$/.exec(h.tags.name ?? "")?.[1];
  const groups = new Map();
  for (const h of holes.filter(key)) groups.set(key(h), [...(groups.get(key(h)) ?? []), h]);
  if (groups.size < 2) return null;
  for (const h of holes.filter((x) => !key(x))) {
    const lacking = [...groups.values()].filter((g) => !g.some((x) => number(x) === number(h)));
    if (lacking.length !== 1) return null;
    lacking[0].push(h);
  }
  const loops = [...groups].map(([name, g]) => ({ name, holes: g.sort((a, b) => number(a) - number(b)) }));
  return loops.every((l) => unique(l.holes)) ? loops.sort((a, b) => b.holes.length - a.holes.length) : null;
}

// Chains holes green to tee, nearest first, and reports the margin: how much
// further the shortest other pairing at any step would have walked.
function walk(holes) {
  const chains = [];
  let margin = Infinity;
  for (const n of new Set(holes.map(number))) {
    const these = holes.filter((h) => number(h) === n);
    const open = chains.filter((c) => number(c.at(-1)) < n);
    const d = (c, h) => metres(c.at(-1).line.at(-1), h.line[0]);
    const pairs = these.flatMap((h) => open.map((c) => ({ c, h, d: d(c, h) }))).sort((a, b) => a.d - b.d);
    const chosen = [];
    const used = new Set();
    for (const p of pairs) {
      if (used.has(p.c) || used.has(p.h)) continue;
      chosen.push(p);
      used.add(p.c).add(p.h);
    }
    for (const a of chosen) {
      for (const c of open.filter((o) => o !== a.c)) {
        const b = chosen.find((x) => x.c === c);
        margin = Math.min(margin, b ? d(c, a.h) + d(a.c, b.h) - a.d - b.d : d(c, a.h) - a.d);
      }
    }
    for (const { c, h } of chosen) c.push(h);
    for (const h of these) if (!used.has(h)) chains.push([h]);
  }
  return { chains: chains.sort((a, b) => b.length - a.length), margin };
}

// How many holes the course has when a loop is missing some (9 or 18, by its
// highest number), else null.
function missing(holes) {
  const ns = holes.map(number);
  const top = Math.max(...ns);
  const of = top <= 9 ? 9 : top <= 18 ? 18 : top;
  return ns.length === of && ns.every((n, i) => n === i + 1) ? null : of;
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
// card's holes loop by loop, then the holes that are drawn only (unnumbered
// ones and stray copies).
export function course(golf) {
  if (!golf.holes) return { card: { status: golf.status }, map: null }; // no-course or former
  const numbered = golf.holes.filter((h) => number(h) !== null);
  const grouped = numbered.length ? split(numbered) : [];
  const onCard = grouped.flatMap((l) => l.holes);
  const drawn = [...onCard, ...golf.holes.filter((h) => !onCard.includes(h))];
  const map = drawn.length || Object.keys(golf.shapes).length ? draw(golf, drawn) : null;
  const status = numbered.length ? "mapped" : golf.holes.length ? "unnumbered" : "no-holes";
  const card = { status, name: golf.course.name, map: map && [map.w, map.h] };
  if (grouped.length) {
    // `of`: the course's hole count when some are missing, so the card can say
    // its totals are for the mapped holes only; `mixed`: holes of more than
    // one course that couldn't be told apart.
    card.loops = grouped.map(({ name, holes, mixed }) => {
      const { tee, measured, yds } = yardage(holes);
      const of = mixed ? null : missing(holes);
      return {
        name,
        tee,
        measured,
        ...(of && { of }),
        ...(mixed && { mixed }),
        holes: holes.map((h, i) => ({ n: h.tags.ref.trim(), par: whole(h.tags.par), yds: yds[i], hcp: whole(h.tags.handicap) })),
      };
    });
  }
  return { card, map };
}
