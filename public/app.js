// The Birdie Index: a leaderboard of golf courses by bird species, a map, and
// a scorecard per course. Data is built by scripts/build-data.mjs.

const PAGE = 50;
const $ = (id) => document.getElementById(id);

let data;
let rows = []; // [id, name, country, region, lat, lng, species, rank]
let view = [];
let shown = PAGE;
let origin = null; // {lat, lng} when sorted by distance
let map;
let markers;

const toPar = (n) => {
  const d = n - data.par;
  return d === 0 ? "E" : d < 0 ? `+${-d}` : `−${d}`;
};
const parClass = (n) => (n > data.par ? "under" : n < data.par ? "over" : "");
const regionLabel = (code) => data.regions[code] ?? "";
const place = (r) => [regionLabel(r[3]), data.countries[r[2]]].filter(Boolean).join(", ");

function km(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

// --- Filtering ---------------------------------------------------------------

function applyFilters() {
  const q = $("q").value.trim().toLowerCase();
  const country = $("country").value;
  const region = $("region").value;
  view = rows.filter(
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
  const regions = [...new Set(rows.filter((r) => r[2] === country).map((r) => r[3]))].sort();
  select.replaceChildren(new Option("All regions", ""), ...regions.map((code) => new Option(regionLabel(code), code)));
  select.hidden = !country || regions.length < 2;
}

// --- Leaderboard ---------------------------------------------------------------

function renderBoard() {
  const body = $("rows");
  body.replaceChildren(
    ...view.slice(0, shown).map((r) => {
      const tr = document.createElement("tr");
      tr.tabIndex = 0;
      tr.dataset.id = r[0];
      const pos = document.createElement("td");
      pos.className = "pos";
      pos.textContent = origin ? `${Math.round(r.km)} km` : r[7];
      const name = document.createElement("td");
      const slat = document.createElement("span");
      slat.className = "slat";
      slat.textContent = r[1];
      name.append(slat);
      const sub = document.createElement("span");
      sub.className = "where";
      sub.textContent = place(r);
      name.append(sub);
      const birds = document.createElement("td");
      birds.className = "num";
      birds.textContent = r[6];
      const par = document.createElement("td");
      par.className = `num ${parClass(r[6])}`;
      par.textContent = toPar(r[6]);
      tr.append(pos, name, birds, par);
      tr.addEventListener("click", () => openCard(r[0]));
      tr.addEventListener("keydown", (e) => e.key === "Enter" && openCard(r[0]));
      return tr;
    }),
  );
  $("empty").hidden = view.length > 0;
  $("more").hidden = view.length <= shown;
}

$("more").addEventListener("click", () => {
  shown += PAGE;
  renderBoard();
});

// --- Map -----------------------------------------------------------------------

function ensureMap() {
  if (map || !window.L) return;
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
  const max = rows[0]?.[6] ?? 1;
  for (const r of view) {
    L.circleMarker([r[4], r[5]], {
      radius: 3 + 9 * Math.sqrt(r[6] / max),
      color: "#0e2b19",
      weight: 1,
      fillColor: r[6] > data.par ? "#c8102e" : "#2f6b3f",
      fillOpacity: 0.75,
    })
      .bindTooltip(`${r[1]} · ${r[6]} birds`)
      .on("click", () => openCard(r[0]))
      .addTo(markers);
  }
  if (view.length && view.length < rows.length) {
    map.fitBounds(L.latLngBounds(view.map((r) => [r[4], r[5]])), { padding: [24, 24], maxZoom: 11 });
  }
}

function showTab(which) {
  const isMap = which === "map";
  $("tab-board").setAttribute("aria-selected", String(!isMap));
  $("tab-map").setAttribute("aria-selected", String(isMap));
  $("view-board").hidden = isMap;
  $("view-map").hidden = !isMap;
  if (isMap) {
    ensureMap();
    map?.invalidateSize();
    renderMap();
  }
}

$("tab-board").addEventListener("click", () => showTab("board"));
$("tab-map").addEventListener("click", () => showTab("map"));

// --- Scorecard -----------------------------------------------------------------

const card = $("card");

async function openCard(id) {
  const res = await fetch(`/data/c/${id}.json`);
  if (!res.ok) return;
  const c = await res.json();
  const byCode = new Map(c.birds.map((b) => [b.code, b]));
  const holes = c.holes.map((code) => byCode.get(code));
  $("card-rank").textContent = `No. ${c.rank} of ${rows.length.toLocaleString()} courses`;
  $("card-name").textContent = c.name;
  $("card-place").textContent = [regionLabel(c.region), c.country].filter(Boolean).join(", ");
  $("card-holes").replaceChildren(
    ...holes.map((h, i) => {
      const tr = document.createElement("tr");
      if (i === 9) tr.className = "turn";
      const hole = document.createElement("td");
      hole.className = "hole";
      hole.textContent = i + 1;
      const bird = document.createElement("td");
      const link = document.createElement("button");
      link.type = "button";
      link.className = "pencil bird-link";
      link.textContent = h.name;
      link.addEventListener("click", () => openBird(holes, i, `Hole ${i + 1}`));
      const sci = document.createElement("span");
      sci.className = "sci";
      sci.textContent = h.sci;
      bird.append(link, sci);
      const n = document.createElement("td");
      n.className = "num pencil";
      n.textContent = h.courses === 1 ? "only here" : h.courses;
      tr.append(hole, bird, n);
      return tr;
    }),
  );
  $("card-total").textContent = c.species;
  $("card-par").textContent = toPar(c.species);
  $("card-par").className = parClass(c.species);
  $("card-all").textContent = `See all ${c.birds.length} birds`;
  $("card-all").onclick = () => openBird(c.birds, 0, "All birds");
  $("card-mapslink").href = `https://www.google.com/maps/search/?api=1&query=${c.lat},${c.lng}`;
  history.replaceState(null, "", `#${c.id}`);
  if (!card.open) card.showModal();
}

card.addEventListener("click", (e) => e.target === card && card.close());
card.addEventListener("close", () => history.replaceState(null, "", location.pathname + location.search));
$("card-copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    $("card-copy").textContent = "Copied";
  } catch {
    $("card-copy").textContent = location.href;
  }
  setTimeout(() => ($("card-copy").textContent = "Copy link to this card"), 2000);
});

// --- Bird pop-up ------------------------------------------------------------------
// Steps through whichever list it was opened from: the 18 holes or the
// course's full list. Photo and blurb come from Wikipedia's page summary,
// looked up by scientific name.

const birdDialog = $("bird");
let birdList = [];
let birdIndex = 0;
let birdLabel = "";
const summaries = new Map();

function summary(sci) {
  if (!summaries.has(sci)) {
    summaries.set(
      sci,
      fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(sci)}`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    );
  }
  return summaries.get(sci);
}

// Wikimedia only renders standard thumbnail widths (330, 500, 960...).
const largerThumb = (url) => url.replace(/\/\d+px-/, "/500px-");

async function showBird() {
  const b = birdList[birdIndex];
  $("bird-pos").textContent = `${birdLabel} · ${birdIndex + 1} of ${birdList.length}`;
  $("bird-name").textContent = b.name;
  $("bird-sci").textContent = b.sci;
  $("bird-courses").textContent =
    b.courses === 1 ? "Seen on no other golf course in the world" : `Seen on ${b.courses.toLocaleString()} golf courses worldwide`;
  $("bird-ebird").href = `https://ebird.org/species/${b.code}`;
  const img = $("bird-img");
  const figure = $("bird-figure");
  figure.dataset.state = "loading";
  img.removeAttribute("src");
  img.alt = b.name;
  $("bird-blurb").textContent = "";
  $("bird-credit").textContent = "";
  const shown = b;
  const s = await summary(b.sci);
  if (birdList[birdIndex] !== shown) return;
  if (s?.thumbnail?.source) {
    // 500px fails for originals narrower than that; the API's own thumbnail
    // always exists, so retry with it before giving up.
    const sources = [largerThumb(s.thumbnail.source), s.thumbnail.source];
    img.onload = () => (figure.dataset.state = "ready");
    img.onerror = () => {
      sources.shift();
      if (sources.length && birdList[birdIndex] === shown) img.src = sources[0];
      else figure.dataset.state = "none";
    };
    img.src = sources[0];
  } else {
    figure.dataset.state = "none";
  }
  $("bird-blurb").textContent = s?.extract ?? "";
  if (s?.content_urls?.desktop?.page) {
    const a = document.createElement("a");
    a.href = s.content_urls.desktop.page;
    a.target = "_blank";
    a.rel = "noopener";
    a.textContent = "Wikipedia";
    $("bird-credit").append("Photo and text: ", a);
  }
  const next = birdList[(birdIndex + 1) % birdList.length];
  summary(next.sci).then((n) => n?.thumbnail?.source && (new Image().src = largerThumb(n.thumbnail.source)));
}

function openBird(list, index, label) {
  birdList = list;
  birdIndex = index;
  birdLabel = label;
  showBird();
  if (!birdDialog.open) birdDialog.showModal();
}

function stepBird(delta) {
  birdIndex = (birdIndex + delta + birdList.length) % birdList.length;
  showBird();
}

$("bird-prev").addEventListener("click", () => stepBird(-1));
$("bird-next").addEventListener("click", () => stepBird(1));
birdDialog.addEventListener("click", (e) => e.target === birdDialog && birdDialog.close());
document.addEventListener("keydown", (e) => {
  if (!birdDialog.open) return;
  if (e.key === "ArrowLeft") stepBird(-1);
  if (e.key === "ArrowRight") stepBird(1);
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

async function main() {
  data = await (await fetch("/data/courses.json")).json();
  rows = data.rows.map((r, i) => [...r, i + 1]);
  const select = $("country");
  const byCount = Object.entries(data.countries).sort((a, b) => a[1].localeCompare(b[1]));
  select.append(...byCount.map(([code, name]) => new Option(name, code)));
  $("stats").textContent = `${rows.length.toLocaleString()} courses in ${byCount.length} countries · updated ${data.built}`;

  $("q").addEventListener("input", applyFilters);
  select.addEventListener("change", () => {
    fillRegions();
    applyFilters();
  });
  $("region").addEventListener("change", applyFilters);
  applyFilters();

  const id = location.hash.slice(1);
  if (id) openCard(id);
}

main();
