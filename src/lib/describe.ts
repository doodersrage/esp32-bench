// Meta descriptions: search results show about 155 characters, and site
// audits flag anything over 160. Base.astro refuses longer ones at build time.
export const MAX_DESCRIPTION = 155;
/** Site audits flag descriptions shorter than this. */
export const MIN_DESCRIPTION = 100;
/** Search results show about 60 characters of a title. */
export const MAX_TITLE = 60;

/**
 * Shorten text to at most `max` characters: as many whole sentences as fit,
 * or, when even the first sentence is too long, cut at a word with an ellipsis.
 */
export function clipText(text: string, max: number): string {
  if (text.length <= max) return text;
  let kept = "";
  for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    const next = kept ? `${kept} ${sentence}` : sentence;
    if (next.length > max) break;
    kept = next;
  }
  if (kept) return kept;
  return clipWords(text, max);
}

/** Shorten text to at most `max` characters, cut at a word with an ellipsis. */
export function clipWords(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.lastIndexOf(" ", max - 1);
  return `${text.slice(0, cut > 0 ? cut : max - 1).replace(/[\s,;:]+$/, "")}…`;
}
