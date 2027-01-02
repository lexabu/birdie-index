// Regression checks for scorecard loop splitting.
//
//   node --test scripts/course-map.test.mjs

import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { course } from "./lib/course-map.mjs";
import { DATA } from "./lib/util.mjs";

const golf = async (locId) => JSON.parse(await readFile(path.join(DATA, "golf", `${locId}.json`), "utf8"));
const loopsOf = async (locId) => course(await golf(locId)).card.loops;

const summary = (loops) =>
  loops.map((loop) => ({
    holes: loop.holes.length,
    mixed: Boolean(loop.mixed),
    ns: loop.holes.map((h) => h.n),
    pars: loop.holes.map((h) => h.par),
  }));

describe("loop splitting", () => {
  it("splits Marty Sanchez into an 18-hole card and a 9-hole card", async () => {
    const loops = await loopsOf("L7158180");
    assert.equal(loops.length, 2);
    assert.deepEqual(
      loops.map((l) => l.holes.map((h) => h.n)),
      [
        ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15", "16", "17", "18"],
        ["1", "2", "3", "4", "5", "6", "7", "8", "9"],
      ],
    );
    assert.deepEqual(
      loops.map((l) => l.holes.map((h) => h.par)),
      [
        [5, 4, 5, 3, 4, 4, 3, 4, 4, 4, 3, 4, 5, 3, 4, 4, 5, 4],
        [3, 3, 3, 3, 3, 3, 3, 3, 4],
      ],
    );
    assert.ok(loops.every((l) => !l.mixed));
  });

  it("leaves Harborside, Tucson National and Cornell unchanged", async () => {
    assert.deepEqual(summary(await loopsOf("L342159")), [
      {
        holes: 36,
        mixed: true,
        ns: ["1", "1", "2", "2", "3", "3", "4", "4", "5", "5", "6", "6", "7", "7", "8", "8", "9", "9", "10", "10", "11", "11", "12", "12", "13", "13", "14", "14", "15", "15", "16", "16", "17", "17", "18", "18"],
        pars: [4, 5, 5, 4, 4, 4, 3, 3, 4, 5, 3, 4, 4, 4, 4, 3, 5, 4, 4, 4, 5, 4, 4, 5, 3, 3, 4, 4, 3, 4, 4, 4, 4, 3, 5, 5],
      },
    ]);
    assert.deepEqual(summary(await loopsOf("L6803404")), [
      {
        holes: 28,
        mixed: true,
        ns: ["1", "2", "3", "4", "5", "5", "6", "6", "7", "7", "8", "8", "9", "9", "10", "10", "11", "11", "12", "12", "13", "13", "14", "14", "15", "16", "17", "18"],
        pars: [4, 5, 4, 3, 4, 4, 4, 3, 3, 5, 5, 4, 4, 4, 5, 3, 5, 5, 3, 4, 4, 3, 4, 4, 5, 4, 3, 4],
      },
    ]);
    const cornell = await loopsOf("L1831748");
    assert.equal(cornell.length, 1);
    assert.equal(cornell[0].holes.length, 18);
    assert.equal(cornell[0].mixed, undefined);
    assert.deepEqual(
      cornell[0].holes.map((h) => h.n),
      ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15", "16", "17", "18"],
    );
  });

  it("keeps other 18-plus-nine layouts mixed when the loops sit close together", async () => {
    for (const locId of ["L6269631", "L9617705", "L18961006"]) {
      const loops = await loopsOf(locId);
      assert.equal(loops.length, 1, locId);
      assert.equal(loops[0].holes.length, 27, locId);
      assert.equal(loops[0].mixed, true, locId);
    }
  });
});
