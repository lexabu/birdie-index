// Bird pop-up: the shared full-screen site-viewer, stepping through whichever
// list it was opened from (a card's holes or the course's full list). Photo
// and text come from /data/s/<code>.json, built from Wikipedia ahead of time,
// so a tap never waits on a third party.

import { dataUrl, el, getJson, prefetch } from "./shared.js";

// Loaded alongside the leaderboard, never in its way: nothing at boot waits
// on it. A pinned version; bump it to take a viewer fix.
const VIEWER = "https://cdn.jsdelivr.net/gh/lexabu/site-viewer@v1.0.0/viewer.js";

const speciesUrl = (code) => dataUrl(`s/${code}`);
export const prefetchSpecies = (birds) => birds.forEach((b) => prefetch(speciesUrl(b.code)));

// Starts the photo download for a bird about to be shown.
export function warmBird(bird) {
  getJson(speciesUrl(bird.code))
    .then((s) => s.img && (new Image().src = s.img))
    .catch(() => {}); // a warm-up only; the pop-up reports failures
}

let titleOf = () => "";

async function render(b, view) {
  view.kicker.textContent = titleOf(view.index);
  view.title.textContent = b.name;
  const courses = b.courses === 1 ? "Seen on no other golf course in the world" : `Seen on ${b.courses.toLocaleString()} golf courses worldwide`;
  const blurb = el("p", "bird-blurb");
  const credit = el("p", "bird-credit");
  const ebird = el("a", "", "eBird species page");
  ebird.href = `https://ebird.org/species/${b.code}`;
  ebird.target = "_blank";
  ebird.rel = "noopener";
  credit.append(ebird);
  view.body.append(el("p", "sci", b.sci), el("p", "bird-courses", courses), blurb, credit);

  let s;
  try {
    s = await getJson(speciesUrl(b.code));
  } catch {
    return view.error();
  }
  view.image(s.img, b.name);
  blurb.textContent = s.text ?? "";
  if (s.page) {
    const wiki = el("a", "", "Wikipedia");
    wiki.href = s.page;
    wiki.target = "_blank";
    wiki.rel = "noopener";
    credit.prepend("Photo and text: ", wiki, " · ");
  }
}

const viewer = import(VIEWER).then(({ createViewer }) => createViewer({ name: "bird", render, warm: warmBird }));

// `title(i)` names the i-th bird's place in the list, like "Hole 7".
export async function openBird(birds, at, title) {
  titleOf = title;
  (await viewer).open(birds, at);
}
