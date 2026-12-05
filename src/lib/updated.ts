// When each project, board and error page last changed, for dateModified in
// the structured data, the "Updated" line on the page, <lastmod> in the
// sitemap and the plain-text versions. Search engines and AI answer engines
// both weigh how fresh a page is.
//
// The dates live in src/data/updated.json next to a hash of each page's data,
// so a date moves only when the data behind the page does. After changing a
// project, board or error, run `npm run stamp-updated`; CI fails while the
// ledger is out of date. Buy links are left out of the hash: a new shop link
// is not a new version of the page.
import { createHash } from "node:crypto";
import LEDGER from "../data/updated.json" with { type: "json" };

export type UpdatedKey = `projects/${string}` | `boards/${string}` | `errors/${string}`;

type Ledger = Record<string, { hash: string; date: string }>;

/**
 * The part of a project, board or error that its page shows, without buy
 * links. Pass a board as boardPage(board, chip), since its page also shows the
 * chip's pin data.
 */
export function pageData(key: UpdatedKey, entity: object): unknown {
  if (key.startsWith("projects/")) {
    const p = entity as { parts?: [number, string, string?][] };
    return { ...p, parts: p.parts?.map(([qty, text]) => [qty, text]) };
  }
  if (key.startsWith("boards/")) {
    const { buy: _buy, ...rest } = entity as { buy?: unknown };
    return rest;
  }
  return entity;
}

/** A board and its chip's pin data: what a board page shows. */
export const boardPage = (board: object, chip: unknown) => ({ ...board, chipData: chip });

/** A short hash of a page's data. */
export function contentHash(key: UpdatedKey, entity: object): string {
  return createHash("sha256").update(JSON.stringify(pageData(key, entity))).digest("hex").slice(0, 16);
}

/** Today, as YYYY-MM-DD: the date a change gets until the ledger is stamped. */
const today = () => new Date().toISOString().slice(0, 10);

/**
 * The date a page's data last changed (YYYY-MM-DD). Data the ledger does not
 * know yet is new as of this build.
 */
export function updatedOn(key: UpdatedKey, entity: object): string {
  const entry = (LEDGER as Ledger)[key];
  return entry && entry.hash === contentHash(key, entity) ? entry.date : today();
}
