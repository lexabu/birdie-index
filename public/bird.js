// Bird pop-up: the shared full-screen site-viewer, stepping through whichever
// list it was opened from (a card's holes or the course's full list). Photo
// and text come from /data/s/<code>.json, built from Wikipedia ahead of time,
// so a tap never waits on a third party.

import { $, dataUrl, el, getJson, prefetch } from "./shared.js";

// Loaded alongside the leaderboard, never in its way: nothing at boot waits
// on it. A pinned version; bump it to take a viewer fix.
const VIEWER = "https://cdn.jsdelivr.net/gh/lexabu/site-viewer@v1.0.2/viewer.js";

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

// A failed load is forgotten, so the next tap tries again.
let viewerLoad = null;
function loadViewer() {
  viewerLoad ??= import(VIEWER)
    .then(async ({ createViewer, ready }) => {
      await ready();
      return createViewer({ name: "bird", render, warm: warmBird });
    })
    .catch((err) => {
      viewerLoad = null;
      throw err;
    });
  return viewerLoad;
}
loadViewer().catch(() => {}); // a head start; a tap reports failures

// Every tap and every scorecard change bumps this, so a viewer that loads
// late opens only for the latest tap on the scorecard that is still showing.
let latest = 0;
export const cancelBird = () => {
  latest++;
  showStatus(null);
};

// `title(i)` names the i-th bird's place in the list, like "Hole 7".
export async function openBird(birds, at, title) {
  const mine = ++latest;
  // Only the latest tap may show it: a cancelled tap's timer must not write
  // into the status line of the scorecard opened after it.
  const timer = setTimeout(() => mine === latest && showStatus("Loading the bird…"), 150);
  try {
    const viewer = await loadViewer();
    if (mine !== latest) return;
    showStatus(null);
    titleOf = title;
    viewer.open(birds, at);
  } catch {
    if (mine === latest) showStatus("The bird didn't load.", () => openBird(birds, at, title));
  } finally {
    clearTimeout(timer);
  }
}

function showStatus(text, retry) {
  const status = $("bird-status");
  status.hidden = !text;
  status.textContent = text ?? "";
  if (!retry) return;
  const again = el("button", "link-button", "Tap to try again");
  again.type = "button";
  again.addEventListener("click", retry);
  status.append(" ", again);
}
