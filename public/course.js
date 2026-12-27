// Course pages: load the leaderboard so the interactive scorecard can open,
// then show that card. Hash links on the homepage still work in app.js.

import { board } from "./shared.js";
import { openCard } from "./card.js";

const id = location.pathname.split("/").filter(Boolean)[1];

async function loadBoard() {
  const res = await fetch("/data/courses.json", { cache: "no-cache" });
  const data = res.ok && (await res.json());
  if (!data?.build) throw new Error("leaderboard");
  return data;
}

try {
  board.data = await loadBoard();
  board.rows = board.data.rows.map((r, i) => [...r, i + 1]);
  const row = board.rows.find((r) => r[0] === id);
  if (row) {
    document.getElementById("open-card")?.addEventListener("click", () => openCard(row));
    await openCard(row);
  }
} catch {
  // The static scorecard is already on the page if the interactive card cannot load.
}
