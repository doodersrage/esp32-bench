// /errors/<slug>.md: the error page as plain text (src/lib/plaintext.ts).
import type { APIRoute } from "astro";
import { ERRORS } from "../../data/errors";
import { MARKDOWN_HEADERS, errorMarkdown } from "../../lib/plaintext";

export const getStaticPaths = () => ERRORS.map((e) => ({ params: { slug: e.slug }, props: { e } }));

export const GET: APIRoute = ({ props, site }) => new Response(errorMarkdown(props.e, site), { headers: MARKDOWN_HEADERS });
