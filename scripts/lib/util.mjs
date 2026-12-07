// Shared helpers for the data passes.

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export const ROOT = path.resolve(import.meta.dirname, "..", "..");
export const DATA = path.join(ROOT, "data");
export const OUT = path.join(ROOT, "public", "data");
export const USER_AGENT = "birdie-index/1.0 (+https://birdies.alexabushanab.com)";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Missing file is null; a file that exists but does not parse is an error.
export async function readJson(file) {
  let text;
  try {
    text = await readFile(file, "utf8");
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
  return JSON.parse(text);
}

export const writeJson = (file, value) => writeFile(file, JSON.stringify(value));

function minutes(envName, defaultMinutes) {
  const value = Number(process.env[envName] ?? defaultMinutes);
  if (!Number.isFinite(value) || value < 0) throw new Error(`${envName} must be a number of minutes`);
  return value * 60_000;
}

// The whole data job's wall clock, from when the passes start: JOB_MAX_MINUTES
// (default 330) leaves the weekly Action's 355-minute timeout room to render
// and commit. No pass starts work, waits to retry or waits on a request past
// it, so a slow week ends early with its progress saved instead of being
// killed with nothing committed.
const JOB_END = Date.now() + minutes("JOB_MAX_MINUTES", 330);
export const timeLeft = () => JOB_END - Date.now();

// A pass's budget from an env var in minutes, ending at the latest
// `reserveMinutes` before the job's end, so later steps still get to run.
export function deadline(envName, defaultMinutes, reserveMinutes = 0) {
  const end = Math.min(Date.now() + minutes(envName, defaultMinutes), JOB_END - reserveMinutes * 60_000);
  return () => Date.now() >= end;
}

// A request timeout that never runs past the job's end.
export const timeout = (ms) => AbortSignal.timeout(Math.max(1, Math.min(ms, timeLeft())));

// Waits before a retry, or gives up when the wait would run past the job's end.
export async function backoff(ms) {
  if (ms >= timeLeft()) throw new Error("out of time to retry");
  await sleep(ms);
}

export const today = () => new Date().toISOString().slice(0, 10);
