// Scorecard: a course's rarest birds and, where OpenStreetMap has the course
// mapped, its real holes (par, yards, stroke index) beside a drawn
// yardage-book map. It opens at once, laid out from the leaderboard row, and
// fills in from the course's c/ and g/ data files.

import { $, board, coursePath, courseUrl, dataUrl, el, getJson, parClass, place, prefetch, toPar } from "./shared.js";
import { cancelBird, openBird, prefetchSpecies, warmBird } from "./bird.js";
import { track } from "./analytics.js";

const SVG = "http://www.w3.org/2000/svg";
const LAYERS = ["outline", "rough", "fairway", "water", "bunker", "tee", "green"];
const dialog = $("card");
const svg = $("course-svg");
let current = null; // { row, card, rare, loop, selected } for the card on screen

const cardUrl = (id) => dataUrl(`c/${id}`);
const mapUrl = (id) => dataUrl(`g/${id}`);
const golfOf = (row) => row[7] || [0, 0, 0, 0]; // [first loop's holes, its par, map height / width, loops]

export function prefetchCard(row) {
  prefetch(cardUrl(row[0]));
  if (golfOf(row)[2]) prefetch(mapUrl(row[0]));
}

// --- Pieces -----------------------------------------------------------------------

function svgEl(tag, attrs) {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

function headRow(...labels) {
  const tr = el("tr");
  for (const [text, cls] of labels) tr.append(el("th", cls, text));
  return tr;
}

// Grey bars where the rows will be, the same height as the real ones.
function placeholderRows(count, cells) {
  return Array.from({ length: count }, (_, i) => {
    const tr = el("tr", i === 9 ? "turn placeholder" : "placeholder");
    for (let c = 0; c < cells; c++) tr.append(el("td", c === cells - 1 ? "" : "num"));
    tr.lastChild.append(el("span", "bar"));
    return tr;
  });
}

// The bird's name is a button (for keyboards and screen readers), but a tap
// anywhere on its row opens the bird; on the golf card the hole number keeps
// its own job of showing the hole on the map.
function birdCell(tr, bird, onOpen) {
  const td = el("td", "bird");
  tr.append(td);
  if (!bird) return;
  const link = el("button", "bird-link");
  link.type = "button";
  const courses = bird.courses === 1 ? "only here" : `${bird.courses} courses`;
  link.append(el("span", "pencil", bird.name), el("span", "sci", `${bird.sci} · ${courses}`));
  td.append(link);
  tr.classList.add("has-bird");
  tr.addEventListener("pointerdown", (e) => !e.target.closest(".hole-pick") && warmBird(bird));
  tr.addEventListener("click", (e) => !e.target.closest(".hole-pick") && onOpen());
}

const fact = (label, value) => {
  const div = el("div");
  div.append(el("dt", "", label), el("dd", "", value));
  return div;
};

// --- Skeleton ------------------------------------------------------------------------

function skeleton(row) {
  const [holes, par, shape, loops] = golfOf(row);
  $("card-body").setAttribute("aria-busy", "true");
  $("card-rank").textContent = `No. ${row[8]} of ${board.rows.length.toLocaleString()} courses`;
  $("card-name").textContent = row[1];
  $("card-place").textContent = place(row);
  $("card-total").textContent = row[6];
  $("card-par").textContent = toPar(row[6]);
  $("card-par").className = parClass(row[6]);
  $("card-all").textContent = `See all ${row[6]} birds`;
  $("card-all").disabled = true;
  $("card-mapslink").href = `https://www.google.com/maps/search/?api=1&query=${row[4]},${row[5]}`;
  $("card-error").hidden = true;
  $("course-note").replaceChildren();

  $("card-course").hidden = !shape;
  $("course-name").textContent = "";
  $("course-loops").replaceChildren(...Array.from({ length: loops > 1 ? loops : 0 }, () => Object.assign(el("button", "loop", "…"), { disabled: true })));
  $("course-facts").replaceChildren(
    ...(holes ? [fact("Holes", holes), fact("Par", par || "–"), fact("Yards", "…"), fact("Hardest", "…")] : []),
  );
  $("course-pick").textContent = "";
  $("course-pick").hidden = !holes; // only numbered holes can be picked
  svg.setAttribute("viewBox", `0 0 1000 ${Math.round(shape * 1000)}`);
  svg.classList.remove("picking");
  svg.replaceChildren();

  $("card-head").replaceChildren(holes ? headRow(["Hole", "hole"], ["Par", "num"], ["Yds", "num"], ["HCP", "num"], ["Bird", ""]) : headRow(["Hole", "hole"], ["Bird", ""]));
  $("card-holes").replaceChildren(...placeholderRows(holes || Math.min(18, row[6]), holes ? 5 : 2));
  $("card-foot").replaceChildren();
}

// --- Filled card -----------------------------------------------------------------------

function birdsTable(rare) {
  const title = (i) => `Hole ${i + 1}`;
  $("card-holes").replaceChildren(
    ...rare.map((bird, i) => {
      const tr = el("tr", i === 9 ? "turn" : "");
      tr.append(el("td", "hole", i + 1));
      birdCell(tr, bird, () => openBird(rare, i, title));
      return tr;
    }),
  );
}

// A course area can hold more than one course ("loops": two 18s, or an 18
// and a nine). The map's holes are every loop's holes in order, so hole i on
// the map is flat(golf)[i].
const flat = (golf) => golf.loops.flatMap((l) => l.holes);
const loopStart = (golf, k) => golf.loops.slice(0, k).reduce((n, l) => n + l.holes.length, 0);
const loopOf = (golf, i) => golf.loops.findIndex((_, k) => i < loopStart(golf, k + 1));
const loopLabel = (loop, k) => `${loop.name ?? `Course ${String.fromCharCode(65 + k)}`} · ${loop.holes.length} holes`;
const total = (xs) => (xs.includes(null) ? "–" : xs.reduce((a, b) => a + b, 0));
const yardsText = (loop, yds) => `${loop.measured ? "≈" : ""}${yds.toLocaleString()}`;
// A loop missing holes (`of`) or mixing courses has subtotals, not a course's totals.
const partial = (loop) => Boolean(loop.of || loop.mixed);
// The stroke-index 1 hole, when exactly one hole has it.
const hardestOf = (loop) => {
  const ones = loop.holes.filter((h) => h.hcp === 1);
  return ones.length === 1 ? ones[0] : null;
};

function golfTable(loop, offset, rare) {
  const paired = rare.slice(0, loop.holes.length);
  const title = (j) => `Hole ${loop.holes[j].n}`;
  const hardest = hardestOf(loop);
  $("card-holes").replaceChildren(
    ...loop.holes.map((hole, j) => {
      const tr = el("tr", j === 9 ? "turn" : "");
      if (hole === hardest) tr.classList.add("hardest");
      const number = el("td", "hole");
      const pick = el("button", "hole-pick", hole.n);
      pick.type = "button";
      pick.setAttribute("aria-label", `Show hole ${hole.n} on the map`);
      pick.addEventListener("click", () => select(offset + j, true));
      number.append(pick);
      const hcp = el("td", "num pencil");
      hcp.append(el("span", hole === hardest ? "circled" : "", hole.hcp ?? "–"));
      tr.append(number, el("td", "num pencil", hole.par ?? "–"), el("td", "num pencil", hole.yds), hcp);
      birdCell(tr, paired[j], () => openBird(paired, j, title));
      return tr;
    }),
  );
  const sum = el("tr");
  const yards = loop.holes.reduce((a, h) => a + h.yds, 0);
  sum.append(el("th", "hole", partial(loop) ? "Mapped" : "Total"), el("td", "num pencil", total(loop.holes.map((h) => h.par))), el("td", "num pencil", yardsText(loop, yards)), el("td"), el("td"));
  $("card-foot").replaceChildren(sum);
}

function courseFacts(loop) {
  const hardest = hardestOf(loop);
  $("course-facts").replaceChildren(
    fact(partial(loop) ? "Mapped" : "Holes", loop.holes.length),
    fact("Par", total(loop.holes.map((h) => h.par))),
    fact("Yards", yardsText(loop, loop.holes.reduce((a, h) => a + h.yds, 0))),
    fact("Hardest", hardest ? `No. ${hardest.n}` : loop.mixed ? "–" : "Not mapped"),
  );
}

const NOTES = {
  unchecked: "Holes, par and yardage come from OpenStreetMap and are added a batch of courses at a time; this course hasn't been looked up yet.",
  "no-course": "OpenStreetMap has no golf course mapped at this spot, so there are no holes, par or yardage to show.",
  former: "This spot's name says its golf course has closed, so no course is shown for it, even where OpenStreetMap has another one nearby.",
  "no-holes": "OpenStreetMap has this course's shape but none of its holes, so there is no par or yardage to show.",
  unnumbered: "OpenStreetMap has this course's holes drawn but not numbered, so there is no par or yardage to show.",
};

// Why the totals cover only some holes, when they do.
function subtotalNote(loop) {
  const n = loop.holes.length;
  if (loop.mixed) return `OpenStreetMap has ${n} holes here from more than one course but doesn't say which course each hole belongs to, so they are listed together and the totals add up all ${n}. `;
  if (loop.of) return `OpenStreetMap has ${n} of this course's ${loop.of} holes mapped, so par and yards add up those ${n} only. `;
  return "";
}

function courseNote(golf, loop) {
  const note = $("course-note");
  const yards = loop && (loop.measured ? "Yards are measured along each hole as drawn on the map, so they are approximate." : `Yards are from the ${loop.tee ? `${loop.tee} tees` : "course's tees"}.`);
  note.replaceChildren(NOTES[golf.status] ?? subtotalNote(loop) + yards);
  if (golf.map) {
    const a = el("a", "", "OpenStreetMap");
    a.href = "https://www.openstreetmap.org/copyright";
    a.target = "_blank";
    a.rel = "noopener";
    note.append(" Course data © ", a, " contributors.");
  }
}

function showLoop(k) {
  const { golf } = current.card;
  const loop = golf.loops[k];
  current.loop = k;
  current.selected = null;
  for (const [j, b] of [...$("course-loops").children].entries()) b.setAttribute("aria-pressed", String(j === k));
  golfTable(loop, loopStart(golf, k), current.rare);
  courseFacts(loop);
  courseNote(golf, loop);
  $("course-pick").textContent = "Tap a hole on the map or its number on the card.";
  markMap();
}

function fill(card) {
  const byCode = new Map(card.birds.map((b) => [b.code, b]));
  const rare = card.holes.map((code) => byCode.get(code));
  const { golf } = card;
  current.rare = rare;
  $("course-name").textContent = golf.name ?? "";
  if (golf.loops) {
    $("course-loops").replaceChildren(
      ...(golf.loops.length > 1
        ? golf.loops.map((loop, k) => {
            const b = el("button", "loop", loopLabel(loop, k));
            b.type = "button";
            b.addEventListener("click", () => showLoop(k));
            return b;
          })
        : []),
    );
    showLoop(0);
  } else {
    birdsTable(rare);
    courseNote(golf, null);
  }
  $("card-all").disabled = false;
  $("card-all").onclick = () => openBird(card.birds, 0, (i) => `All birds · ${i + 1} of ${card.birds.length}`);
  $("card-mapslink").href = `https://www.google.com/maps/search/?api=1&query=${card.lat},${card.lng}`;
  $("card-body").setAttribute("aria-busy", "false");
  (window.requestIdleCallback ?? setTimeout)(() => prefetchSpecies(rare));
}

// --- Course map ------------------------------------------------------------------------

function drawMap(map, golf) {
  svg.setAttribute("viewBox", `0 0 ${map.w} ${map.h}`);
  svg.setAttribute("aria-label", `Map of ${golf.name ?? "the course"}`);
  const shapes = LAYERS.filter((l) => map.layers[l]).map((l) => svgEl("path", { class: `m-${l}`, d: map.layers[l] }));
  const numbered = golf.loops ? flat(golf) : [];
  // Lines and their wide invisible tap areas first, then every number on top,
  // so no hole's tap area covers another hole's number. Unnumbered holes are
  // drawn but can't be picked.
  const lines = svgEl("g", {});
  const labels = svgEl("g", {});
  map.holes.forEach((h, i) => {
    const hole = numbered[i];
    const line = svgEl("g", hole ? { class: "m-hole", "data-i": i } : { class: "m-plain" });
    line.append(svgEl("path", { class: "m-line", d: h.d }));
    lines.append(line);
    if (!hole) return;
    line.append(svgEl("path", { class: "m-hit", d: h.d }));
    const [x, y] = h.at;
    const label = svgEl("g", { class: hole === hardestOf(golf.loops[loopOf(golf, i)]) ? "m-hole m-label hardest" : "m-hole m-label", "data-i": i });
    label.append(svgEl("circle", { cx: x, cy: y, r: 22 }), Object.assign(svgEl("text", { x, y }), { textContent: hole.n }));
    labels.append(label);
  });
  const north = svgEl("g", { class: "m-north", transform: `translate(${map.w - 34} 40) rotate(${map.north})` });
  north.append(svgEl("path", { d: "M0-20l9 22h-18z" }), Object.assign(svgEl("text", { y: 28 }), { textContent: "N" }));
  if (map.north) north.lastChild.setAttribute("transform", `rotate(${-map.north} 0 28)`);
  svg.replaceChildren(...shapes, lines, labels, north);
  markMap();
}

// Dims other loops' holes and highlights the picked one, on the map and card.
function markMap() {
  const { golf } = current.card;
  if (!golf.loops) return;
  const start = loopStart(golf, current.loop);
  const end = loopStart(golf, current.loop + 1);
  for (const g of svg.querySelectorAll(".m-hole")) {
    const i = Number(g.dataset.i);
    g.classList.toggle("other", i < start || i >= end);
    g.classList.toggle("on", i === current.selected);
    if (i === current.selected) g.parentNode.append(g); // on top
  }
  svg.classList.toggle("picking", current.selected !== null);
  [...$("card-holes").rows].forEach((tr, j) => tr.classList.toggle("on", start + j === current.selected));
}

function select(i, fromCard) {
  const { golf } = current.card;
  const k = loopOf(golf, i);
  if (k !== current.loop) showLoop(k);
  current.selected = i;
  markMap();
  const hole = flat(golf)[i];
  const parts = [`Hole ${hole.n}`, `Par ${hole.par ?? "–"}`, `${yardsText(golf.loops[k], hole.yds)} yds`, `HCP ${hole.hcp ?? "–"}`];
  $("course-pick").textContent = parts.join(" · ") + (hole === hardestOf(golf.loops[k]) ? ", the hardest hole" : "");
  if (fromCard) $("card-course").scrollIntoView({ block: "nearest", behavior: "smooth" });
}

svg.addEventListener("click", (e) => {
  const g = e.target.closest(".m-hole");
  if (g && current?.card?.golf.loops) select(Number(g.dataset.i), false);
});

// --- Open and close ---------------------------------------------------------------------

export async function openCard(row) {
  const id = row[0];
  const mine = { row, card: null, rare: [], loop: 0, selected: null };
  current = mine;
  cancelBird(); // a bird still loading for the last card stays shut
  skeleton(row);
  const path = coursePath(id);
  const here = location.pathname.replace(/\/+$/, "") || "/";
  if (here === path && !location.hash) history.replaceState({ birdieCard: id }, "", path);
  else if (here === path || location.hash || document.body.dataset.course) history.replaceState({ birdieCard: id }, "", path);
  else history.pushState({ birdieCard: id }, "", path);
  track("open_course", { id });
  if (!dialog.open) dialog.showModal();

  // A file this code can't read (one from another build) is fixed by
  // reloading, which fetches the newest leaderboard and its build's files; a
  // failed request just asks again.
  const mapRequest = golfOf(row)[2] ? getJson(mapUrl(id)) : null;
  let card;
  try {
    card = await getJson(cardUrl(id));
  } catch {
    if (current === mine) showError(() => openCard(row));
    return;
  }
  if (current !== mine) return;
  if (!card.golf) return showError(() => location.reload());
  mine.card = card;
  fill(card);
  if (!mapRequest) return;
  let map;
  try {
    map = await mapRequest;
  } catch {
    if (current === mine) mapError("The course map didn't load.", () => openCard(row));
    return;
  }
  if (current !== mine) return;
  // The map's holes pair with the card's by position, so they must be one build's.
  if (map.w !== card.golf.map?.[0] || map.h !== card.golf.map?.[1]) return mapError("The course map is out of date.", () => location.reload());
  drawMap(map, card.golf);
}

function showError(retry) {
  $("card-holes").replaceChildren();
  $("card-error").hidden = false;
  $("card-retry").onclick = retry;
  $("card-body").setAttribute("aria-busy", "false");
}

function mapError(text, retry) {
  const button = el("button", "link-button", "Try again");
  button.type = "button";
  button.onclick = retry;
  $("course-pick").replaceChildren(`${text} `, button);
  $("course-pick").hidden = false; // shown even on maps without numbered holes
}

dialog.addEventListener("click", (e) => e.target === dialog && dialog.close());
dialog.addEventListener("close", () => {
  current = null;
  cancelBird();
  if (document.body.dataset.course) history.replaceState(null, "", coursePath(document.body.dataset.course));
  else history.replaceState(null, "", "/");
});
$("card-copy").addEventListener("click", async () => {
  const id = current?.row?.[0];
  const href = id ? courseUrl(id) : location.href;
  if (id) track("share_course", { id });
  try {
    await navigator.clipboard.writeText(href);
    $("card-copy").textContent = "Copied";
  } catch {
    $("card-copy").textContent = href;
  }
  setTimeout(() => ($("card-copy").textContent = "Copy link to this card"), 2000);
});
