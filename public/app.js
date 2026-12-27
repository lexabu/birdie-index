// The Birdie Index: a leaderboard of golf courses by bird species, a map, and
// a scorecard per course (card.js) with a bird pop-up (bird.js). Data is built
// by scripts/build-data.mjs.

import { $, board, courseIdFromLocation, coursePath, el, parClass, place, toPar } from "./shared.js";
import { openCard, prefetchCard } from "./card.js";
import { track } from "./analytics.js";

const PAGE = 50;

let view = [];
let shown = PAGE;
let origin = null; // {lat, lng} when sorted by distance
let map;
let markers;
const byId = new Map();

function km(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

// "18 holes · par 71" for courses with holes mapped on OpenStreetMap.
function golfLine(r) {
  const [holes, par, , loops] = r[7] || [0, 0, 0, 0];
  if (loops > 1) return `${loops} courses mapped`;
  if (!holes) return "";
  return par ? `${holes} holes · par ${par}` : `${holes} holes mapped`;
}

// --- Filtering ---------------------------------------------------------------

function applyFilters() {
  const q = $("q").value.trim().toLowerCase();
  const country = $("country").value;
  const region = $("region").value;
  view = board.rows.filter(
    (r) =>
      (!country || r[2] === country) &&
      (!region || r[3] === region) &&
      (!q || r[1].toLowerCase().includes(q) || place(r).toLowerCase().includes(q)),
  );
  if (origin) view = view.map((r) => [r, km(origin, { lat: r[4], lng: r[5] })]).sort((a, b) => a[1] - b[1]).map(([r, d]) => Object.assign([...r], { km: d }));
  shown = PAGE;
  renderBoard();
  renderMap();
}

function fillRegions() {
  const country = $("country").value;
  const select = $("region");
  const regions = [...new Set(board.rows.filter((r) => r[2] === country).map((r) => r[3]))].sort();
  select.replaceChildren(new Option("All regions", ""), ...regions.map((code) => new Option(board.data.regions[code] ?? "", code)));
  select.hidden = !country || regions.length < 2;
}

// --- Leaderboard ---------------------------------------------------------------

function renderBoard() {
  $("rows").replaceChildren(
    ...view.slice(0, shown).map((r) => {
      const tr = el("tr");
      tr.tabIndex = 0;
      tr.dataset.id = r[0];
      const name = el("td");
      const link = el("a", "course-link");
      link.href = coursePath(r[0]);
      link.append(el("span", "slat", r[1]), el("span", "where", place(r)));
      const golf = golfLine(r);
      if (golf) link.append(el("span", "golf-line", golf));
      name.append(link);
      tr.append(el("td", "pos", origin ? `${Math.round(r.km)} km` : r[8]), name, el("td", "num", r[6]), el("td", `num ${parClass(r[6])}`, toPar(r[6])));
      return tr;
    }),
  );
  $("empty").hidden = view.length > 0;
  $("more").hidden = view.length <= shown;
}

// One set of listeners for all rows. The card's data starts loading as soon
// as a finger or pointer lands on a row, before the click.
const rowOf = (e) => byId.get(e.target.closest("tr[data-id]")?.dataset.id);
const rowsBody = $("rows");
rowsBody.addEventListener("click", (e) => {
  const row = rowOf(e);
  if (!row) return;
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
  e.preventDefault();
  openCard(row);
});
// Enter opens a row's card when the key comes back up, so neither that press
// nor a held key's repeats go on to click the card's Close button, which has
// the focus once the card opens. The key must have gone down on the same row.
let entered = null;
rowsBody.addEventListener("keydown", (e) => e.key === "Enter" && !e.repeat && (entered = rowOf(e)));
rowsBody.addEventListener("keyup", (e) => {
  if (e.key === "Enter" && entered && entered === rowOf(e)) openCard(entered);
  entered = null;
});
for (const type of ["pointerdown", "mouseover", "focusin"]) rowsBody.addEventListener(type, (e) => rowOf(e) && prefetchCard(rowOf(e)), { passive: true });

$("more").addEventListener("click", () => {
  shown += PAGE;
  renderBoard();
});

// --- Map -----------------------------------------------------------------------

// Leaflet is only needed on the Map tab, so it loads the first time the tab
// opens instead of holding up the leaderboard.
const LEAFLET = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min";
let leaflet;
function loadLeaflet() {
  leaflet ??= new Promise((resolve, reject) => {
    const css = Object.assign(document.createElement("link"), { rel: "stylesheet", href: `${LEAFLET}.css`, crossOrigin: "anonymous" });
    css.integrity = "sha384-c6Rcwz4e4CITMbu/NBmnNS8yN2sC3cUElMEMfP3vqqKFp7GOYaaBBCqmaWBjmkjb";
    const js = Object.assign(document.createElement("script"), { src: `${LEAFLET}.js`, crossOrigin: "anonymous", onload: resolve });
    js.integrity = "sha384-NElt3Op+9NBMCYaef5HxeJmU4Xeard/Lku8ek6hoPTvYkQPh3zLIrJP7KiRocsxO";
    js.onerror = () => {
      leaflet = null;
      reject(new Error("Leaflet didn't load"));
    };
    document.head.append(css, js);
  });
  return leaflet;
}

async function ensureMap() {
  if (map) return;
  try {
    await loadLeaflet();
  } catch {
    $("map").textContent = "The map didn't load. Switch tabs to try again.";
    return;
  }
  if (map) return;
  $("map").replaceChildren();
  map = L.map("map", { worldCopyJump: true }).setView([30, -40], 2);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxZoom: 18,
  }).addTo(map);
  markers = L.layerGroup().addTo(map);
}

function renderMap() {
  if (!map) return;
  markers.clearLayers();
  const max = board.rows[0]?.[6] ?? 1;
  for (const r of view) {
    L.circleMarker([r[4], r[5]], {
      radius: 3 + 9 * Math.sqrt(r[6] / max),
      color: "#0e2b19",
      weight: 1,
      fillColor: r[6] > board.data.par ? "#c8102e" : "#2f6b3f",
      fillOpacity: 0.75,
    })
      .bindTooltip(`${r[1]} · ${r[6]} birds`)
      .on("mouseover", () => prefetchCard(r))
      .on("click", () => openCard(r))
      .addTo(markers);
  }
  if (view.length && view.length < board.rows.length) {
    map.fitBounds(L.latLngBounds(view.map((r) => [r[4], r[5]])), { padding: [24, 24], maxZoom: 11 });
  }
}

async function showTab(which) {
  const isMap = which === "map";
  $("tab-board").setAttribute("aria-selected", String(!isMap));
  $("tab-map").setAttribute("aria-selected", String(isMap));
  $("view-board").hidden = isMap;
  $("view-map").hidden = !isMap;
  if (isMap) {
    await ensureMap();
    map?.invalidateSize();
    renderMap();
  }
}

$("tab-board").addEventListener("click", () => showTab("board"));
$("tab-map").addEventListener("click", () => {
  track("view_map");
  showTab("map");
});

// --- Near me -------------------------------------------------------------------

$("near").addEventListener("click", () => {
  if (origin) {
    origin = null;
    $("near").textContent = "Near me";
    $("near").setAttribute("aria-pressed", "false");
    return applyFilters();
  }
  $("near").textContent = "Locating…";
  track("near_me");
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      origin = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      $("near").textContent = "Nearest first ×";
      $("near").setAttribute("aria-pressed", "true");
      $("country").value = "";
      $("region").value = "";
      $("region").hidden = true;
      applyFilters();
    },
    () => ($("near").textContent = "Location unavailable"),
    { timeout: 10000 },
  );
});

// --- Boot ----------------------------------------------------------------------

// The leaderboard is always checked with the server (it is small and names
// the build every other data file is fetched from); a file this code can't
// read says so instead of showing an empty board.
async function loadBoard() {
  try {
    const res = await fetch("/data/courses.json", { cache: "no-cache" });
    const data = res.ok && (await res.json());
    if (data?.build) return data;
  } catch {}
  document.querySelector(".board").setAttribute("aria-busy", "false");
  $("empty").textContent = "The leaderboard didn't load. Refresh the page to try again.";
  $("empty").hidden = false;
  return null;
}

async function main() {
  board.data = await loadBoard();
  if (!board.data) return;
  board.rows = board.data.rows.map((r, i) => [...r, i + 1]);
  for (const r of board.rows) byId.set(r[0], r);
  const select = $("country");
  const byName = Object.entries(board.data.countries).sort((a, b) => a[1].localeCompare(b[1]));
  select.append(...byName.map(([code, name]) => new Option(name, code)));
  $("stats").textContent = `${board.rows.length.toLocaleString()} courses in ${byName.length} countries · updated ${board.data.built}`;

  $("q").addEventListener("input", applyFilters);
  select.addEventListener("change", () => {
    fillRegions();
    applyFilters();
  });
  $("region").addEventListener("change", applyFilters);
  applyFilters();
  document.querySelector(".board").setAttribute("aria-busy", "false");

  const linked = byId.get(courseIdFromLocation());
  if (linked) openCard(linked);

  window.addEventListener("popstate", () => {
    const id = courseIdFromLocation();
    const row = id && byId.get(id);
    const dialog = $("card");
    if (row) openCard(row);
    else if (dialog.open) dialog.close();
  });
}

main();
