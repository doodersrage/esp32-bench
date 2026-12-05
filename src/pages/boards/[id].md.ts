// /boards/<id>.md: the board's pinout page as plain text (src/lib/plaintext.ts).
import type { APIRoute } from "astro";
import { BOARDS } from "../../data/boards";
import { MARKDOWN_HEADERS, boardMarkdown } from "../../lib/plaintext";

export const getStaticPaths = () => BOARDS.map((b) => ({ params: { id: b.id }, props: { b } }));

export const GET: APIRoute = ({ props, site }) => new Response(boardMarkdown(props.b, site), { headers: MARKDOWN_HEADERS });
