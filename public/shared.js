// What the leaderboard, scorecard and bird pop-up share: the loaded board and
// a few formatters. Set up once by app.js at boot.

export const $ = (id) => document.getElementById(id);

// board.rows: [id, name, country, region, lat, lng, species, golf, rank]
// where golf is 0 or [mapped holes, par or 0, map height / width or 0].
export const board = { data: null, rows: [] };

export const toPar = (n) => {
  const d = n - board.data.par;
  return d === 0 ? "E" : d < 0 ? `+${-d}` : `−${d}`;
};
export const parClass = (n) => (n > board.data.par ? "under" : n < board.data.par ? "over" : "");
export const regionLabel = (code) => board.data.regions[code] ?? "";
export const place = (r) => [regionLabel(r[3]), board.data.countries[r[2]]].filter(Boolean).join(", ");

// document.createElement with a class and text in one go.
export function el(tag, className = "", text = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== "") node.textContent = text;
  return node;
}

// Fetches JSON once per URL. A failed request is forgotten so the next try
// asks again, and the error reaches whoever is waiting on it.
const cache = new Map();
export function getJson(url) {
  if (!cache.has(url)) {
    const request = fetch(url).then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return res.json();
    });
    request.catch(() => cache.delete(url));
    cache.set(url, request);
  }
  return cache.get(url);
}

// Warms the cache ahead of a tap. Nobody waits on a prefetch, so its failure
// is dropped here; the real request that follows retries and reports it.
export const prefetch = (url) => void getJson(url).catch(() => {});
