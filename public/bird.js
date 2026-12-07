// Bird pop-up: steps through whichever list it was opened from (a card's holes
// or the course's full list). Photo and text come from /data/s/<code>.json,
// built from Wikipedia ahead of time, so a tap never waits on a third party.

import { $, dataUrl, getJson, prefetch } from "./shared.js";

const dialog = $("bird");
const figure = $("bird-figure");
const img = $("bird-img");
let list = [];
let index = 0;
let title = () => "";

const speciesUrl = (code) => dataUrl(`s/${code}`);
export const prefetchSpecies = (birds) => birds.forEach((b) => prefetch(speciesUrl(b.code)));

// Starts the photo download for a bird about to be shown.
export function warmBird(bird) {
  getJson(speciesUrl(bird.code))
    .then((s) => s.img && (new Image().src = s.img))
    .catch(() => {}); // a warm-up only; showBird reports failures
}

async function showBird() {
  const b = list[index];
  $("bird-pos").textContent = title(index);
  $("bird-name").textContent = b.name;
  $("bird-sci").textContent = b.sci;
  $("bird-courses").textContent =
    b.courses === 1 ? "Seen on no other golf course in the world" : `Seen on ${b.courses.toLocaleString()} golf courses worldwide`;
  $("bird-ebird").href = `https://ebird.org/species/${b.code}`;
  figure.dataset.state = "loading";
  img.onload = img.onerror = null;
  img.removeAttribute("src");
  img.alt = b.name;
  $("bird-blurb").textContent = "";
  $("bird-credit").replaceChildren();

  let s;
  try {
    s = await getJson(speciesUrl(b.code));
  } catch {
    if (list[index] === b) figure.dataset.state = "error";
    return;
  }
  if (list[index] !== b) return;
  // The neighbours' photos start downloading only once this one is in, so on
  // a slow connection they never compete with the photo being looked at.
  const warmNeighbours = () => {
    warmBird(list[(index + 1) % list.length]);
    warmBird(list[(index - 1 + list.length) % list.length]);
  };
  if (s.img) {
    img.onload = () => {
      figure.dataset.state = "ready";
      warmNeighbours();
    };
    img.onerror = () => (figure.dataset.state = "error");
    img.src = s.img;
  } else {
    figure.dataset.state = "none";
    warmNeighbours();
  }
  $("bird-blurb").textContent = s.text ?? "";
  if (s.page) {
    const a = document.createElement("a");
    a.href = s.page;
    a.target = "_blank";
    a.rel = "noopener";
    a.textContent = "Wikipedia";
    $("bird-credit").append("Photo and text: ", a, " · ");
  }
}

// `titleOf(i)` names the i-th bird's place in the list, like "Hole 7".
export function openBird(birds, at, titleOf) {
  list = birds;
  index = at;
  title = titleOf;
  showBird();
  if (!dialog.open) dialog.showModal();
}

function step(delta) {
  index = (index + delta + list.length) % list.length;
  showBird();
}

$("bird-prev").addEventListener("click", () => step(-1));
$("bird-next").addEventListener("click", () => step(1));
dialog.addEventListener("click", (e) => e.target === dialog && dialog.close());
document.addEventListener("keydown", (e) => {
  if (!dialog.open) return;
  if (e.key === "ArrowLeft") step(-1);
  if (e.key === "ArrowRight") step(1);
});
