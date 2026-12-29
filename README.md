# The Birdie Index

Every golf course on eBird, ranked by birdies: the number of bird species birders have logged at the course's eBird hotspot. Par is 72.

Live at https://birdies.alexabushanab.com

- **Leaderboard and map** of every eBird hotspot whose name says it is a golf course (any language that spells it "golf"; disc, foot and mini golf excluded).
- **Scorecards**: each course's 18 holes are its 18 rarest birds among golf courses worldwide, with how many courses each has been seen on.
- **Golf details** where the course is mapped on OpenStreetMap: a yardage-book map drawn from the course's fairways, greens, tees, bunkers and water; each hole's par, yards and stroke index (tap a hole to highlight it); the hardest hole; and course totals. The scorecard becomes a real one (Hole, Par, Yds, HCP) with a rare bird on each hole. Courses without mapped holes say so; nothing is guessed.
- **Bird pop-up**: tap a bird for its photo and a short description (from Wikipedia), full screen, then step left and right (buttons or arrow keys) through the holes or the course's full list; Esc, the X or the back gesture return to the scorecard. It is the shared [site-viewer](https://github.com/lexabu/site-viewer), loaded from jsDelivr at a pinned tag alongside the leaderboard, which never waits for it; if it doesn't load, tapping a bird says so and offers a retry. To take a viewer fix, bump `VIEWER` in `public/bird.js`.
- **Near me** sorts courses by distance from you.
- **Course pages**: every course has a crawlable page at `/course/<locId>` with its own title, description and scorecard. Old `/#<locId>` hash links still open the same card. `/courses` lists every course; `/sitemap.xml` and `/robots.txt` are generated with the data.

The scorecard opens the moment you tap, laid out from the leaderboard row, and fills in from small per-course files; the data starts loading when a finger or pointer lands on a row.

## Data

`node scripts/build-data.mjs` runs four passes in order. Each also runs on its own.

| Pass | Source | Writes | Refresh |
| --- | --- | --- | --- |
| `scripts/ebird.mjs` | eBird API (needs `EBIRD_API_KEY`) | `data/ebird.json` (hotspots, species names, regions), `data/lists/<locId>.json` | weekly; a list is refetched only when its species count changes; stops after `MAX_MINUTES` (default 300) |
| `scripts/wiki.mjs` | Wikipedia page summaries, by scientific name | `data/species-wiki.json` (photo URL, text, page per species, or `null` for no article) | only species not in the file; stops after `WIKI_MAX_MINUTES` (default 20) |
| `scripts/golf.mjs` | OpenStreetMap via the Overpass API | `data/golf/<locId>.json` | each course every 30 days, best courses first; stops after `GOLF_MAX_MINUTES` (default 30). `node scripts/golf.mjs <locId>` refetches one course |
| `scripts/render.mjs` | everything in `data/` (no network) | `public/data/`, then `scripts/pages.mjs` writes `public/course/`, `public/courses/`, `public/sitemap.xml` and `public/robots.txt` | every build |

`public/data/` holds `courses.json` (the leaderboard), `c/<locId>.json` (one scorecard per course), `g/<locId>.json` (one course map, as SVG paths, per course with mapped shapes) and `s/<code>.json` (one photo and summary per species). The site never calls a third-party API when you tap. `courses.json` carries a build id (a hash of the other files), is always revalidated, and the site asks for every other file with `?v=<build id>`, so a browser never mixes a new build with cached files from an old one; an unchanged rebuild keeps the same id.

Every pass, request and retry wait also stops at `JOB_MAX_MINUTES` (default 330) from the start, so the weekly Action (355-minute timeout) always has time to render and commit what it fetched.

**Golf data.** For each hotspot the golf pass asks Overpass for the `leisure=golf_course` areas within 1.5 km and the golf features within 2.5 km, in one query. The course is the one whose name matches the hotspot's, else the smallest course containing the hotspot, else one whose edge is within 150 m; otherwise the course is recorded as not mapped. A hotspot whose name says its course is gone (former, old, closed and the like) is matched by name only, so a neighbouring course is never shown as it. Neighbouring courses share fences, so each hole (`golf=hole`) and shape belongs to the smallest course containing most of its points. Shapes are simplified to 1 m. Yards come from a hole's `dist` or `dist:<tee>` tags when every hole has one with a unit (the longest set of tees wins); otherwise each hole line is measured on the map and the card says so. When one course area holds several courses (repeated hole numbers), holes are split by their `golf:course` tag or names like "Lakes 7"; failing that, by the walk from each green to the nearest next tee, but only when every other pairing is at least 300 m longer. Otherwise the holes stay on one card, with a note that OpenStreetMap doesn't say which course each hole is on. A hole or two mapped twice is left off the card. Cards whose holes are incomplete label their totals as mapped-hole subtotals. Overpass servers are often overloaded, so the pass uses one server at a time with exponential backoff and a `birdie-index/1.0` User-Agent, and the next run picks up where a stopped one left off.

A GitHub Action runs the whole build every Monday and commits any change, which redeploys the site.

Data: [eBird](https://ebird.org), Cornell Lab of Ornithology. Course maps and holes: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors. Bird photos and text: Wikipedia. Map tiles: OpenStreetMap.

Visitor counts use PostHog. The public project key and host come from `POSTHOG_KEY` and `POSTHOG_HOST`; `npm run build` writes them to git-ignored `public/analytics-config.js`. If either variable is unset, analytics stays off and the site still works. Events carry `app: "birdie-index"`. Autocapture, session recording, surveys, and heatmaps are off. Near me stays in the browser. See `/privacy`. Adding those variables in Vercel is a separate hosting step.

Vercel runs `npm run build`, then serves `public/`. After changing course data, run `node scripts/render.mjs` so the HTML pages and sitemap stay in sync. `npm test` checks that every course has a page and a sitemap entry. `npm run dev` writes the analytics config and serves the site locally, including clean course URLs.
