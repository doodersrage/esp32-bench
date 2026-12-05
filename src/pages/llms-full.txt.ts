// llms-full.txt: every project, board and error page as plain text in one file,
// for AI assistants that read a whole site at once. llms.txt is the map.
import type { APIRoute } from "astro";
import { SITE } from "../lib/site";
import { allMarkdown } from "../lib/plaintext";

export const GET: APIRoute = ({ site }) =>
  new Response([`# ${SITE.name}\n\n> ${SITE.description}\n`, ...allMarkdown(site)].join("\n---\n\n"), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
