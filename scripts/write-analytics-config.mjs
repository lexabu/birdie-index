#!/usr/bin/env node
// Writes public/analytics-config.js from POSTHOG_KEY and POSTHOG_HOST.
// The file is git-ignored so the project key never lands in the repo.
// Missing values write an empty config; the site still runs with analytics off.

import { writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT } from "./lib/util.mjs";

export async function writeAnalyticsConfig() {
  const key = (process.env.POSTHOG_KEY ?? "").trim();
  const host = (process.env.POSTHOG_HOST ?? "").trim();
  const file = path.join(ROOT, "public", "analytics-config.js");
  await writeFile(file, `window.BIRDIE_ANALYTICS = ${JSON.stringify({ key, host })};\n`);
  if (!key || !host) console.log("analytics: POSTHOG_KEY or POSTHOG_HOST is unset; analytics stays off");
  else console.log("analytics: wrote public/analytics-config.js");
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await writeAnalyticsConfig();
}
