// /projects/<id>.md: the project page as plain text (src/lib/plaintext.ts).
import type { APIRoute } from "astro";
import { PROJECTS } from "../../data/projects";
import { MARKDOWN_HEADERS, projectMarkdown } from "../../lib/plaintext";

export const getStaticPaths = () => PROJECTS.map((p) => ({ params: { id: p.id }, props: { p } }));

export const GET: APIRoute = ({ props, site }) => new Response(projectMarkdown(props.p, site), { headers: MARKDOWN_HEADERS });
