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

// A wall-clock budget for a pass, from an env var in minutes.
export function deadline(envName, defaultMinutes) {
  const minutes = Number(process.env[envName] ?? defaultMinutes);
  if (!Number.isFinite(minutes) || minutes < 0) throw new Error(`${envName} must be a number of minutes`);
  const end = Date.now() + minutes * 60_000;
  return () => Date.now() >= end;
}

export const today = () => new Date().toISOString().slice(0, 10);
