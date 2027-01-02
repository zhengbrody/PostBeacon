#!/usr/bin/env node
// M30.4: prints a browser-console snippet that loads the FICTIONAL MindMarket
// acceptance fixture as the local draft of a signed-out LOCAL dev server.
//
// It reads the stage files that tests/mindmarketAcceptance.test.ts writes and
// checks (tests/fixtures/mindmarket-<stage>.json), moves their times so the
// stage reads as "now", and prints JavaScript. It starts nothing, requests
// nothing and writes no file. The app has no route and no flag that loads this
// fixture: the only way in is to paste the snippet yourself, and the snippet
// refuses to run on any host but localhost.
//
//   node scripts/mindmarket-fixture.mjs                 # the plan, nothing posted
//   node scripts/mindmarket-fixture.mjs posted --hours 25
//   node scripts/mindmarket-fixture.mjs after-72h | pbcopy
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** Each stage and the hour of the fixture's clock at which it was written. */
const STAGES = {
  start: { hour: 0, what: "the plan and the thread draft; nothing posted or sent" },
  posted: { hour: 0, what: "thread recorded as posted, message as sent; no result yet" },
  "after-72h": { hour: 73, what: "24h and 72h entered; one follow-up to choose" },
  "second-loop": {
    hour: 160,
    what: "task verified and announced; second update is a draft",
  },
  silence: { hour: 73, what: "the failure path: zero replies recorded, reach unknown" },
};
const T0 = Date.parse("2027-01-04T09:00:00.000Z");
const HOUR = 3_600_000;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

const args = process.argv.slice(2);
const name = args.find((arg) => !arg.startsWith("--")) ?? "start";
const hoursAt = args.indexOf("--hours");
const later = hoursAt >= 0 ? Number(args[hoursAt + 1]) : 0;
const stage = STAGES[name];
if (!stage || !Number.isFinite(later) || later < 0) {
  console.error(
    `Usage: node scripts/mindmarket-fixture.mjs [${Object.keys(STAGES).join("|")}] [--hours N]\n` +
      Object.entries(STAGES)
        .map(([key, value]) => `  ${key.padEnd(12)} ${value.what}`)
        .join("\n") +
      "\n  --hours N    pretend N hours have passed since that stage (e.g. posted --hours 25)"
  );
  process.exit(1);
}

const file = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "tests",
  "fixtures",
  `mindmarket-${name}.json`
);
const draft = JSON.parse(readFileSync(file, "utf8"));

// The stage's own moment becomes "now minus --hours", so due checks, the week
// and countdowns read as they would for a founder at that point.
const shift = Date.now() - later * HOUR - (T0 + stage.hour * HOUR);
const moved = (value) =>
  typeof value === "string" && ISO.test(value)
    ? new Date(Date.parse(value) + shift).toISOString()
    : Array.isArray(value)
      ? value.map(moved)
      : value && typeof value === "object"
        ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, moved(item)]))
        : value;

const KEY = "postbeacon:draft";
const BACKUP = "postbeacon:draft:before-mindmarket";
console.log(`// FICTIONAL TEST DATA: MindMarket acceptance fixture, stage "${name}"
// (${stage.what}${later ? `, ${later}h later` : ""}).
// Paste into the browser console on http://localhost:3000/app, signed out.
(() => {
  if (!/^(localhost|127\\.0\\.0\\.1|\\[::1\\])$/.test(location.hostname))
    throw new Error("The MindMarket fixture is for a local dev server only.");
  const current = localStorage.getItem(${JSON.stringify(KEY)});
  if (current && !localStorage.getItem(${JSON.stringify(BACKUP)}))
    localStorage.setItem(${JSON.stringify(BACKUP)}, current);
  localStorage.setItem(${JSON.stringify(KEY)}, ${JSON.stringify(JSON.stringify(moved(draft)))});
  console.log("MindMarket fixture loaded (fictional). Your earlier local draft, if any, is kept under ${BACKUP}.");
  location.reload();
})();`);
