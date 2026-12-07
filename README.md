# The Birdie Index

Every golf course on eBird, ranked by birdies: the number of bird species birders have logged at the course's eBird hotspot. Par is 72.

Live at https://birdies.alexabushanab.com

- **Leaderboard and map** of every eBird hotspot whose name says it is a golf course (any language that spells it "golf"; disc, foot and mini golf excluded).
- **Scorecards**: each course's 18 holes are its 18 rarest birds among golf courses worldwide, with how many courses each has been seen on.
- **Bird pop-up**: tap a bird for its photo and a short description (from Wikipedia), then step left and right through the 18 holes or the course's full list.
- **Near me** sorts courses by distance from you.

## Data

`node scripts/build-data.mjs` (needs `EBIRD_API_KEY`) pulls every country's hotspots, keeps the golf courses, fetches each one's all-time species list and the eBird taxonomy, and writes `public/data/`. Raw responses are cached in `.cache/`; `--fresh` ignores the cache. A GitHub Action reruns it every Monday and commits any change, which redeploys the site.

Data: [eBird](https://ebird.org), Cornell Lab of Ornithology. Map tiles: OpenStreetMap and CARTO.

No build step: Vercel serves `public/`.
