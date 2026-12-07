// Small planar geometry for golf-course-sized areas. Points are [lng, lat].

const RAD = Math.PI / 180;
const EARTH = 6371008.8; // metres
const METRES_TO_YARDS = 1 / 0.9144;

const round5 = (n) => Math.round(n * 1e5) / 1e5; // about a metre

// Overpass `out geom` points to [lng, lat].
export const toPoints = (geometry) => geometry.map((p) => [round5(p.lon), round5(p.lat)]);

const same = (a, b) => a[0] === b[0] && a[1] === b[1];
export const isClosed = (line) => line.length >= 4 && same(line[0], line.at(-1));

// Joins way segments end to end into closed rings; leftovers that never close
// are dropped (a broken multipolygon draws nothing rather than a wrong shape).
export function joinRings(lines) {
  const pool = lines.map((l) => [...l]);
  const rings = [];
  while (pool.length) {
    let ring = pool.shift();
    let grew = true;
    while (!isClosed(ring) && grew) {
      grew = false;
      for (let i = 0; i < pool.length; i++) {
        const l = pool[i];
        if (same(ring.at(-1), l[0])) ring = ring.concat(l.slice(1));
        else if (same(ring.at(-1), l.at(-1))) ring = ring.concat(l.slice(0, -1).reverse());
        else continue;
        pool.splice(i, 1);
        grew = true;
        break;
      }
    }
    if (isClosed(ring)) rings.push(ring);
  }
  return rings;
}

export function inRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Polygons are [outer, ...inners]. Membership uses outer rings only: a pond
// cut out of a course polygon is still on the course.
export const inOuters = (pt, polygons) => polygons.some((p) => inRing(pt, p[0]));

// Relative area in square degrees scaled for latitude; good for comparing.
export function ringArea(ring) {
  const k = Math.cos(ring[0][1] * RAD);
  let s = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) s += (ring[j][0] - ring[i][0]) * k * (ring[j][1] + ring[i][1]);
  return Math.abs(s / 2);
}

export function metres(a, b) {
  const x = (b[0] - a[0]) * RAD * Math.cos(((a[1] + b[1]) / 2) * RAD);
  const y = (b[1] - a[1]) * RAD;
  return Math.hypot(x, y) * EARTH;
}

export function lineYards(line) {
  let m = 0;
  for (let i = 1; i < line.length; i++) m += metres(line[i - 1], line[i]);
  return m * METRES_TO_YARDS;
}

// Douglas-Peucker on planar points: drops points closer than `tolerance` to
// the line through their neighbours. Rings keep their closing point.
export function simplifyXY(xy, tolerance) {
  if (xy.length < 3) return xy;
  const keep = new Uint8Array(xy.length);
  keep[0] = keep[xy.length - 1] = 1;
  const stack = [[0, xy.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = xy[a];
    const dx = xy[b][0] - ax;
    const dy = xy[b][1] - ay;
    const len = Math.hypot(dx, dy);
    let far = -1;
    let farthest = tolerance;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = xy[i];
      const d = len ? Math.abs(dy * (px - ax) - dx * (py - ay)) / len : Math.hypot(px - ax, py - ay);
      if (d > farthest) [far, farthest] = [i, d];
    }
    if (far >= 0) {
      keep[far] = 1;
      stack.push([a, far], [far, b]);
    }
  }
  return xy.filter((_, i) => keep[i]);
}

// The same on [lng, lat] points, with the tolerance in metres.
export function simplify(points, tolerance) {
  const k = Math.cos(points[0][1] * RAD) * RAD * EARTH;
  const xy = points.map(([x, y], i) => [x * k, y * RAD * EARTH, i]);
  return simplifyXY(xy, tolerance).map(([, , i]) => points[i]);
}

// Shortest distance in metres from a point to a ring's edge.
export function metresToRing(pt, ring) {
  const k = Math.cos(pt[1] * RAD) * RAD * EARTH;
  const ky = RAD * EARTH;
  const local = ([x, y]) => [(x - pt[0]) * k, (y - pt[1]) * ky];
  let best = Infinity;
  for (let i = 1; i < ring.length; i++) {
    const [ax, ay] = local(ring[i - 1]);
    const [bx, by] = local(ring[i]);
    const dx = bx - ax;
    const dy = by - ay;
    const t = dx || dy ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy))) : 0;
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}
