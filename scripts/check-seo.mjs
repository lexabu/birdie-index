#!/usr/bin/env node
// Checks that every course has a crawlable page and a sitemap entry, and that
// hash-link handling is still in the homepage app.

import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { OUT, ROOT, readJson } from "./lib/util.mjs";

const PUBLIC = path.join(ROOT, "public");
const SITE = "https://birdies.alexabushanab.com";
const board = await readJson(path.join(OUT, "courses.json"));
if (!board?.rows?.length) throw new Error("courses.json missing");

const sitemap = await readFile(path.join(PUBLIC, "sitemap.xml"), "utf8");
const robots = await readFile(path.join(PUBLIC, "robots.txt"), "utf8");
const app = await readFile(path.join(PUBLIC, "app.js"), "utf8");
const card = await readFile(path.join(PUBLIC, "card.js"), "utf8");
const shared = await readFile(path.join(PUBLIC, "shared.js"), "utf8");

if (!robots.includes(`Sitemap: ${SITE}/sitemap.xml`)) throw new Error("robots.txt does not point at the sitemap");
if (!sitemap.includes(`<loc>${SITE}/</loc>`)) throw new Error("sitemap missing homepage");
if (!sitemap.includes(`<loc>${SITE}/courses</loc>`)) throw new Error("sitemap missing courses index");

let missing = 0;
for (const row of board.rows) {
  const id = row[0];
  const file = path.join(PUBLIC, "course", id, "index.html");
  let html;
  try {
    html = await readFile(file, "utf8");
  } catch {
    missing++;
    console.error(`missing page for ${id}`);
    continue;
  }
  const canonical = `${SITE}/course/${id}`;
  if (!html.includes(`<link rel="canonical" href="${canonical}"`)) throw new Error(`${id} missing canonical`);
  if (!html.includes("<title>") || html.includes("<title>The Birdie Index</title>")) throw new Error(`${id} missing unique title`);
  if (!html.includes('name="description"')) throw new Error(`${id} missing description`);
  if (!html.includes('property="og:title"')) throw new Error(`${id} missing og:title`);
  if (html.includes("/_vercel/insights/") || html.includes("window.va")) throw new Error(`${id} still loads Vercel analytics`);
  if (!html.includes("/analytics.js") || !html.includes("/analytics-config.js")) throw new Error(`${id} missing PostHog analytics tags`);
  const escapedName = row[1].replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  if (!html.includes(escapedName)) throw new Error(`${id} missing course name`);
  if (!sitemap.includes(`<loc>${canonical}</loc>`)) throw new Error(`sitemap missing ${id}`);
}

if (missing) throw new Error(`${missing} courses have no page`);
if (!shared.includes("location.hash") || !app.includes("courseIdFromLocation")) {
  throw new Error("homepage no longer reads hash links");
}
if (!card.includes("coursePath") || !card.includes("courseUrl")) throw new Error("scorecard links are not course URLs");

const sitemapCourses = [...sitemap.matchAll(/<loc>https:\/\/birdies\.alexabushanab\.com\/course\/([^<]+)<\/loc>/g)];
if (sitemapCourses.length !== board.rows.length) {
  throw new Error(`sitemap has ${sitemapCourses.length} course URLs, expected ${board.rows.length}`);
}

for (const file of ["index.html", "privacy/index.html", "courses/index.html", "analytics.js"]) {
  const text = await readFile(path.join(PUBLIC, file), "utf8");
  if (text.includes("/_vercel/insights/") || text.includes("window.va")) throw new Error(`${file} still loads Vercel analytics`);
}
const analytics = await readFile(path.join(PUBLIC, "analytics.js"), "utf8");
if (!analytics.includes('app: APP') && !analytics.includes('"birdie-index"')) throw new Error("analytics.js missing app tag");
if (analytics.includes("identify(")) throw new Error("analytics.js must not identify visitors");

const leftover = [];
async function walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await walk(full);
    else if (entry.name.endsWith(".html")) {
      const text = await readFile(full, "utf8");
      if (text.includes("/_vercel/insights/")) leftover.push(path.relative(PUBLIC, full));
    }
  }
}
await walk(PUBLIC);
if (leftover.length) throw new Error(`Vercel insights script still in ${leftover.slice(0, 5).join(", ")}`);

console.log(`ok: ${board.rows.length} course pages and sitemap entries`);
