// Keep src/data/updated.json, the date each project, board and error page last
// changed, in step with the data (see src/lib/updated.ts).
//
//   npm run stamp-updated          dates every changed or new page today
//   npm run stamp-updated -- --check   fails if any page is not stamped (CI)
import { readFileSync, writeFileSync } from "node:fs";
import { PROJECTS } from "../src/data/projects.ts";
import { BOARDS } from "../src/data/boards.ts";
import { ERRORS } from "../src/data/errors.ts";
import { CHIPS } from "../src/data/chips.ts";
import { boardPage, contentHash } from "../src/lib/updated.ts";

const file = new URL("../src/data/updated.json", import.meta.url);
const ledger = JSON.parse(readFileSync(file, "utf8"));
const pages = [
  ...PROJECTS.map((x) => [`projects/${x.id}`, x]),
  ...BOARDS.map((x) => [`boards/${x.id}`, boardPage(x, CHIPS[x.chip])]),
  ...ERRORS.map((x) => [`errors/${x.slug}`, x]),
];
const today = new Date().toISOString().slice(0, 10);
const next = {};
const changed = [];
for (const [key, entity] of pages.sort(([a], [b]) => a.localeCompare(b))) {
  const hash = contentHash(key, entity);
  const old = ledger[key];
  next[key] = old?.hash === hash ? old : { hash, date: today };
  if (old?.hash !== hash) changed.push(`${key}${old ? "" : " (new)"}`);
}
const removed = Object.keys(ledger).filter((key) => !(key in next));

if (process.argv.includes("--check")) {
  if (changed.length || removed.length) {
    console.error(`src/data/updated.json is out of date: ${[...changed, ...removed.map((k) => `${k} (removed)`)].join(", ")}`);
    console.error("Run `npm run stamp-updated` and commit src/data/updated.json.");
    process.exit(1);
  }
  console.log(`updated.json: all ${pages.length} pages stamped`);
} else {
  writeFileSync(file, `${JSON.stringify(next, null, 1)}\n`);
  console.log(changed.length || removed.length ? `Stamped ${today}: ${changed.join(", ") || "none"}${removed.length ? `; removed ${removed.join(", ")}` : ""}` : "Nothing changed");
}
