#!/usr/bin/env node
// Writes a crawlable HTML page for every course, plus the course index,
// sitemap and robots.txt. Reads the rendered files in public/data/, so it
// runs after scripts/render.mjs and needs no network.
//
//   node scripts/pages.mjs
//
// Course URLs are /course/<locId>, matching the eBird hotspot id already used
// in hash links (#<locId>). Each page has unique title, description, canonical
// and social tags, the scorecard as HTML, and the same interactive app.

import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { OUT, ROOT, readJson } from "./lib/util.mjs";

const SITE = "https://birdies.alexabushanab.com";
const PUBLIC = path.join(ROOT, "public");
const PAR = 72;

const board = await readJson(path.join(OUT, "courses.json"));
if (!board?.rows?.length) throw new Error("public/data/courses.json is missing; run scripts/render.mjs first");

const esc = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const toPar = (n) => {
  const d = n - (board.par ?? PAR);
  return d === 0 ? "E" : d < 0 ? `+${-d}` : `−${d}`;
};

const placeOf = (card) => [board.regions[card.region], card.country].filter(Boolean).join(", ");
const coursePath = (id) => `/course/${id}`;
const courseUrl = (id) => `${SITE}${coursePath(id)}`;

const NOTES = {
  unchecked: "Holes, par and yardage come from OpenStreetMap and are added a batch of courses at a time; this course hasn't been looked up yet.",
  "no-course": "OpenStreetMap has no golf course mapped at this spot, so there are no holes, par or yardage to show.",
  former: "This spot's name says its golf course has closed, so no course is shown for it, even where OpenStreetMap has another one nearby.",
  "no-holes": "OpenStreetMap has this course's shape but none of its holes, so there is no par or yardage to show.",
  unnumbered: "OpenStreetMap has this course's holes drawn but not numbered, so there is no par or yardage to show.",
};

function golfNote(golf, loop) {
  if (!golf?.loops) return NOTES[golf?.status] ?? "";
  const n = loop.holes.length;
  let note = "";
  if (loop.mixed) note = `OpenStreetMap has ${n} holes here from more than one course but doesn't say which course each hole belongs to, so they are listed together and the totals add up all ${n}. `;
  else if (loop.of) note = `OpenStreetMap has ${n} of this course's ${loop.of} holes mapped, so par and yards add up those ${n} only. `;
  note += loop.measured ? "Yards are measured along each hole as drawn on the map, so they are approximate." : `Yards are from the ${loop.tee ? `${loop.tee} tees` : "course's tees"}.`;
  return note;
}

function holeRows(card) {
  const byCode = new Map(card.birds.map((b) => [b.code, b]));
  const rare = card.holes.map((code) => byCode.get(code)).filter(Boolean);
  const loop = card.golf?.loops?.[0];
  if (loop) {
    return loop.holes
      .map((hole, i) => {
        const bird = rare[i];
        return `<tr>
          <td>${esc(hole.n)}</td>
          <td>${hole.par ?? "–"}</td>
          <td>${hole.yds ?? "–"}</td>
          <td>${hole.hcp ?? "–"}</td>
          <td>${bird ? `${esc(bird.name)} <span class="sci">${esc(bird.sci)}</span>` : ""}</td>
        </tr>`;
      })
      .join("");
  }
  return rare
    .map(
      (bird, i) => `<tr>
        <td>${i + 1}</td>
        <td>${esc(bird.name)} <span class="sci">${esc(bird.sci)}</span></td>
      </tr>`,
    )
    .join("");
}

function scorecardTable(card) {
  const loop = card.golf?.loops?.[0];
  if (loop) {
    return `<table class="course-holes">
      <thead><tr><th>Hole</th><th>Par</th><th>Yds</th><th>HCP</th><th>Bird</th></tr></thead>
      <tbody>${holeRows(card)}</tbody>
    </table>`;
  }
  return `<table class="course-holes">
    <thead><tr><th>Hole</th><th>Bird</th></tr></thead>
    <tbody>${holeRows(card)}</tbody>
  </table>`;
}

function golfFacts(card) {
  const golf = card.golf ?? {};
  const loop = golf.loops?.[0];
  if (!loop) return golfNote(golf) ? `<p>${esc(golfNote(golf))}</p>` : "";
  const par = loop.holes.every((h) => h.par != null) ? loop.holes.reduce((s, h) => s + h.par, 0) : null;
  const yards = loop.holes.reduce((s, h) => s + (h.yds ?? 0), 0);
  const hardest = loop.holes.filter((h) => h.hcp === 1);
  const bits = [
    `${loop.holes.length} holes`,
    par != null ? `par ${par}` : null,
    yards ? `${loop.measured ? "≈" : ""}${yards.toLocaleString("en")} yards` : null,
    hardest.length === 1 ? `hardest hole ${hardest[0].n}` : null,
  ].filter(Boolean);
  const extra = golf.loops.length > 1 ? ` ${golf.loops.length} courses are mapped here.` : "";
  return `<p>${esc(golf.name ? `${golf.name}: ` : "")}${esc(bits.join(" · "))}.${extra}</p>
    <p>${esc(golfNote(golf, loop))}</p>`;
}

function nearbyLinks(rows, index) {
  const links = [];
  for (const j of [index - 1, index + 1]) {
    const row = rows[j];
    if (!row) continue;
    links.push(`<a href="${coursePath(row[0])}">${esc(row[1])}</a>`);
  }
  return links.length ? `<p class="course-nav">Nearby ranks: ${links.join(" · ")}</p>` : "";
}

function analyticsTags() {
  return `    <script>
      window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };
    </script>
    <script defer src="/_vercel/insights/script.js"></script>`;
}

function pageShell({ title, description, canonical, body, extraHead = "", bodyAttrs = "" }) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(description)}" />
    <link rel="canonical" href="${esc(canonical)}" />
    <meta property="og:type" content="website" />
    <meta property="og:title" content="${esc(title)}" />
    <meta property="og:description" content="${esc(description)}" />
    <meta property="og:url" content="${esc(canonical)}" />
    <meta property="og:image" content="${SITE}/og.png" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${esc(title)}" />
    <meta name="twitter:description" content="${esc(description)}" />
    <meta name="twitter:image" content="${SITE}/og.png" />
    <meta name="theme-color" content="#173d26" />
    <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 100 100%22%3E%3Ctext y=%22.9em%22 font-size=%2290%22%3E%E2%9B%B3%3C/text%3E%3C/svg%3E" />
    <link rel="preload" href="/fonts/zilla-slab-700-latin.woff2" as="font" type="font/woff2" crossorigin />
    <link rel="preload" href="/fonts/ibm-plex-sans-condensed-400-latin.woff2" as="font" type="font/woff2" crossorigin />
    <style>
      @font-face{font-family:"IBM Plex Sans Condensed";font-weight:400;font-display:swap;src:url(/fonts/ibm-plex-sans-condensed-400-latin-ext.woff2) format("woff2");unicode-range:U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF}
      @font-face{font-family:"IBM Plex Sans Condensed";font-weight:400;font-display:swap;src:url(/fonts/ibm-plex-sans-condensed-400-latin.woff2) format("woff2");unicode-range:U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD}
      @font-face{font-family:"IBM Plex Sans Condensed";font-weight:600;font-display:swap;src:url(/fonts/ibm-plex-sans-condensed-600-latin-ext.woff2) format("woff2");unicode-range:U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF}
      @font-face{font-family:"IBM Plex Sans Condensed";font-weight:600;font-display:swap;src:url(/fonts/ibm-plex-sans-condensed-600-latin.woff2) format("woff2");unicode-range:U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD}
      @font-face{font-family:"Zilla Slab";font-weight:700;font-display:swap;src:url(/fonts/zilla-slab-700-latin-ext.woff2) format("woff2");unicode-range:U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF}
      @font-face{font-family:"Zilla Slab";font-weight:700;font-display:swap;src:url(/fonts/zilla-slab-700-latin.woff2) format("woff2");unicode-range:U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD}
    </style>
    <link rel="stylesheet" href="/app.css" />
    <link rel="stylesheet" href="/card.css" />
${extraHead}
${analyticsTags()}
  </head>
  <body${bodyAttrs ?? ""}>
${body}
  </body>
</html>
`;
}

function coursePage(card, rows, index, total) {
  const place = placeOf(card);
  const title = `${card.name} · ${card.species} birdies · The Birdie Index`;
  const description = `${card.name}${place ? ` in ${place}` : ""} has ${card.species} bird species logged on eBird. Ranked No. ${card.rank} of ${total} golf courses on The Birdie Index.`;
  const canonical = courseUrl(card.id);
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "GolfCourse",
    name: card.name,
    url: canonical,
    description,
    geo: { "@type": "GeoCoordinates", latitude: card.lat, longitude: card.lng },
    address: place || undefined,
  };

  const body = `    <article class="course-doc">
      <p class="course-back"><a href="/">The Birdie Index</a> · <a href="/courses">All courses</a></p>
      <p class="kicker">No. ${card.rank} of ${total.toLocaleString("en")} courses</p>
      <h1>${esc(card.name)}</h1>
      <p class="course-place">${esc(place)}</p>
      <p><button type="button" class="link-button" id="open-card">Open the interactive scorecard</button></p>
      <p>${card.species} bird species logged at this eBird hotspot · ${esc(toPar(card.species))} to par. Each hole below is one of this course's rarest birds among golf courses worldwide.</p>
      ${golfFacts(card)}
      ${scorecardTable(card)}
      <p><a href="https://ebird.org/hotspot/${esc(card.id)}">eBird hotspot</a> · <a href="https://www.google.com/maps/search/?api=1&amp;query=${card.lat},${card.lng}">Directions</a></p>
      ${nearbyLinks(rows, index)}
      <p><a href="/">Leaderboard</a> · <a href="/courses">All courses</a></p>
    </article>
    <div id="course-app">
      <dialog id="card" aria-labelledby="card-name">
        <form method="dialog" class="close-form"><button class="close" aria-label="Close">×</button></form>
        <div class="scorecard" id="card-body" aria-busy="true">
          <header>
            <p class="card-kicker" id="card-rank"></p>
            <h2 id="card-name"></h2>
            <p class="card-place" id="card-place"></p>
          </header>
          <section class="course" id="card-course" aria-label="The course" hidden>
            <p class="course-name" id="course-name"></p>
            <div class="course-loops" id="course-loops" role="group" aria-label="Courses here"></div>
            <dl class="course-facts" id="course-facts"></dl>
            <figure class="course-map">
              <svg id="course-svg" role="img" aria-label="Map of the course" viewBox="0 0 1000 1000"></svg>
              <figcaption id="course-pick" aria-live="polite"></figcaption>
            </figure>
          </section>
          <table class="holes">
            <thead id="card-head"></thead>
            <tbody id="card-holes"></tbody>
            <tfoot id="card-foot"></tfoot>
          </table>
          <p class="card-error" id="card-error" hidden>
            This scorecard didn't load. <button id="card-retry" type="button" class="link-button">Try again</button>
          </p>
          <div class="totals">
            <div><span>Total birds</span><strong id="card-total"></strong></div>
            <div><span>To par</span><strong id="card-par" class="under"></strong></div>
          </div>
          <p class="course-note" id="course-note"></p>
          <p class="card-links">
            <button id="card-all" type="button" class="link-button"></button>
            <a id="card-mapslink" target="_blank" rel="noopener">Directions</a>
          </p>
          <p class="card-share"><button id="card-copy" type="button">Copy link to this card</button></p>
        </div>
        <p class="bird-status" id="bird-status" role="status" hidden></p>
      </dialog>
    </div>
    <script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
    <script type="module" src="/course.js"></script>`;

  return pageShell({
    title,
    description,
    canonical,
    extraHead: `    <link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin />
    <link rel="modulepreload" href="/shared.js" />
    <link rel="modulepreload" href="/card.js" />
    <link rel="modulepreload" href="/bird.js" />`,
    bodyAttrs: ` data-course="${esc(card.id)}"`,
    body,
  });
}

function coursesIndex(cards) {
  const items = cards
    .map((card) => {
      const place = placeOf(card);
      return `<li><a href="${coursePath(card.id)}">${esc(card.name)}</a> <span>${esc(place)} · ${card.species} birdies · No. ${card.rank}</span></li>`;
    })
    .join("\n        ");
  const description = `Every golf course on The Birdie Index, ranked by bird species logged on eBird. ${cards.length} courses.`;
  return pageShell({
    title: "All courses · The Birdie Index",
    description,
    canonical: `${SITE}/courses`,
    body: `    <article class="course-doc courses-index">
      <p class="course-back"><a href="/">The Birdie Index</a></p>
      <h1>All courses</h1>
      <p>${cards.length.toLocaleString("en")} golf courses ranked by birdies.</p>
      <ol>
        ${items}
      </ol>
    </article>`,
  });
}

function sitemapXml(ids, built) {
  const lastmod = built ? `\n    <lastmod>${esc(built)}</lastmod>` : "";
  const urls = [`${SITE}/`, `${SITE}/courses`, `${SITE}/privacy`, ...ids.map(courseUrl)];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls
  .map(
    (loc) => `  <url>
    <loc>${esc(loc)}</loc>${lastmod}
  </url>`,
  )
  .join("\n")}
</urlset>
`;
}

const rows = board.rows;
const cards = [];
for (const row of rows) {
  const card = await readJson(path.join(OUT, "c", `${row[0]}.json`));
  if (!card) throw new Error(`public/data/c/${row[0]}.json is missing`);
  cards.push(card);
}

const courseRoot = path.join(PUBLIC, "course");
await rm(courseRoot, { recursive: true, force: true });
await mkdir(courseRoot, { recursive: true });

for (const [i, card] of cards.entries()) {
  const dir = path.join(courseRoot, card.id);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, "index.html"), coursePage(card, rows, i, cards.length));
}

await mkdir(path.join(PUBLIC, "courses"), { recursive: true });
await writeFile(path.join(PUBLIC, "courses", "index.html"), coursesIndex(cards));
await writeFile(path.join(PUBLIC, "sitemap.xml"), sitemapXml(cards.map((c) => c.id), board.built));
await writeFile(
  path.join(PUBLIC, "robots.txt"),
  `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`,
);

const leftover = (await readdir(courseRoot)).filter((name) => !cards.some((c) => c.id === name));
if (leftover.length) throw new Error(`stale course pages: ${leftover.join(", ")}`);

console.log(`pages: ${cards.length} course pages, courses index, sitemap, robots.txt`);
