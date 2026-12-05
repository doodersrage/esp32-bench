// Plain-text (Markdown) versions of the project, board and error pages, for AI
// assistants and answer engines: /projects/<id>.md, /boards/<id>.md,
// /errors/<slug>.md and all of them together in /llms-full.txt. They carry the
// same facts as the HTML pages (parts, wiring per board, the sketch, the
// serial output, fixes) without the page around them, so a tool reading them
// quotes the right pin numbers. English only, like llms.txt.
import { PROJECTS, boardsOf, forBoard, type Project } from "../data/projects";
import { BOARDS, boardById, type Board } from "../data/boards";
import { CHIPS } from "../data/chips";
import { ERRORS, GROUPS, errorBySlug, type ErrorEntry } from "../data/errors";
import { looseRows, padRows, wiredRows } from "./pins";
import { SITE, absolute } from "./site";
import { boardPage, updatedOn } from "./updated";

/** A Markdown table cell: no pipes or line breaks. */
const cell = (text: string | number | null | undefined) => String(text ?? "").replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ");
const table = (head: string[], rows: (string | number | null | undefined)[][]) =>
  [`| ${head.join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`, ...rows.map((r) => `| ${r.map(cell).join(" | ")} |`)].join("\n");
const fence = (lang: string, text: string) => {
  const ticks = text.includes("```") ? "````" : "```";
  return `${ticks}${lang}\n${text.replace(/\n+$/, "")}\n${ticks}`;
};
const list = (items: string[]) => items.map((x) => `- ${x}`).join("\n");

/** The lines under the title: where the page is, who wrote it and when it last changed. */
function header(title: string, summary: string, path: string, site: URL | undefined, facts: [string, string][]) {
  return [
    `# ${title}`,
    "",
    `> ${summary}`,
    "",
    list([...facts.map(([k, v]) => `${k}: ${v}`), `Web page: ${absolute(path, site)}`, `By ${SITE.author.name} for ${SITE.name}. Text CC BY 4.0, code MIT.`]),
  ];
}

/** A project's boards, without variants (they share their parent's pin numbers). */
const mainBoards = (p: Project) => boardsOf(p).map(boardById).filter((b) => !b.variantOf || !boardsOf(p).includes(b.variantOf));

export function projectMarkdown(p: Project, site: URL | undefined): string {
  const boards = mainBoards(p);
  const all = boardsOf(p).map(boardById);
  const first = forBoard(p, boards[0].id);
  const out = header(p.name, p.sum, `/projects/${p.id}/`, site, [
    ["Level", p.level],
    ["Build time", `about ${p.mins} minutes`],
    ["Serial monitor", `${p.baud} baud`],
    ["Boards", all.map((b) => b.name).join("; ")],
    ...(p.added ? ([["Published", p.added]] as [string, string][]) : []),
    ["Updated", updatedOn(`projects/${p.id}`, p)],
  ]);

  out.push("", "## Parts", "", list(p.parts.map(([qty, text]) => (/^or /.test(text) ? text : `${qty} x ${text}`))));
  if (p.libs.length) out.push("", "## Libraries", "", list(p.libs));

  // Wiring differs between boards only in pin numbers: one table per board.
  out.push("", "## Wiring", "", "Pin numbers are GPIO numbers.");
  for (const b of boards) {
    const { wiring } = forBoard(p, b.id);
    const variants = all.filter((v) => v.variantOf === b.id).map((v) => v.name);
    out.push("", `### ${b.name}${variants.length ? ` (also ${variants.join(", ")})` : ""}`, "", table(["From", "To", "Note"], wiring.map(([from, to, note]) => [from, to, note])));
  }

  if (first.code !== undefined) {
    out.push("", "## Arduino sketch", "", `For the ${boards[0].name}. In the Arduino IDE, pick ${boards[0].arduinoBoard}.`);
    out.push("", fence("cpp", first.code));
    // The other boards' sketches differ only in pin numbers: the lines that
    // change, or the whole sketch if more than a few do.
    const base = first.code.split("\n");
    for (const b of boards.slice(1)) {
      const code = forBoard(p, b.id).code ?? "";
      const lines = code.split("\n");
      const changed = lines.length === base.length ? lines.filter((line, i) => line !== base[i]) : undefined;
      if (changed && !changed.length) continue;
      out.push("", `### Changes for the ${b.name}`, "");
      out.push(changed && changed.length <= 12 ? `The same sketch with these lines changed:\n\n${fence("cpp", changed.join("\n"))}` : fence("cpp", code));
    }
  } else if (p.sourceUrl) {
    out.push("", "## Firmware", "", `Prebuilt firmware, flashed from the web page in the browser. Source: ${p.sourceUrl}`);
  }
  if (p.extraCode) out.push("", `## ${p.extraCode.title}`, "", `For the ${p.extraCode.board}.`, "", fence("cpp", p.extraCode.code));

  out.push("", "## What the serial monitor prints when it works", "", fence("text", first.sample.join("\n")));
  if (p.notes?.length) out.push("", "## Field notes", "", list(p.notes));
  if (p.verified?.length) out.push("", "## Tested on hardware", "", list(p.verified.map((v) => `${boardById(v.board).name}: ${v.what}${v.when ? ` (${v.when})` : ""}`)));
  if (p.open?.length) out.push("", "## Not yet tested", "", list(p.open));
  if (p.phGuides?.length) out.push("", "## Guides", "", list(p.phGuides.map((g) => `[${g.label}](${g.href})`)));
  out.push("", "## Flash it", "", `Prebuilt firmware for every board above flashes from the web page over Web Serial, in Chrome or Edge: ${absolute(`/projects/${p.id}/`, site)}`);
  return `${out.join("\n")}\n`;
}

export function boardMarkdown(b: Board, site: URL | undefined): string {
  const chip = CHIPS[b.chip];
  const rows = padRows(b);
  const loose = rows.length ? [] : looseRows(b);
  const wired = wiredRows(b);
  const out = header(`${b.name} pinout`, `${chip.name} board. Pick ${b.arduinoBoard} in the Arduino IDE.`, `/boards/${b.id}/`, site, [
    ["Chip", chip.name],
    ["Pin data", b.tested ? "pins tested on hardware" : "from vendor documentation, not hardware tested"],
    ["Safe GPIOs, in the order to use them", b.safe.join(", ")],
    ["I2C", `SDA ${b.i2cPins[0]}, SCL ${b.i2cPins[1]}`],
    ["Updated", updatedOn(`boards/${b.id}`, boardPage(b, chip))],
  ]);
  if (rows.length) {
    out.push("", "## Header pins", "", "Top to bottom, with the USB connector at the bottom.", "", table(["Side", "Position", "Label", "GPIO", "Functions", "Use", "Why"], rows.map((r) => [r.side, r.position, r.silk ? `${r.label} (${r.silk})` : r.label, r.gpio, r.functions.join(", "), r.verdict.label, r.verdict.why])));
  } else if (loose.length) {
    out.push("", "## Pads", "", table(["Label", "GPIO", "Functions", "Use", "Why"], loose.map((r) => [r.silk ? `${r.label} (${r.silk})` : r.label, r.gpio, r.functions.join(", "), r.verdict.label, r.verdict.why])));
  }
  if (wired.length) out.push("", "## GPIOs wired to parts on the board", "", table(["GPIO", "Job", "Functions"], wired.map((w) => [w.gpio, w.job, w.functions.join(", ")])));
  const special = Object.entries(b.special);
  if (special.length) out.push("", "## Pins that need care", "", list(special.map(([pad, rule]) => `${pad} (${rule.kind}): ${rule.why}`)));
  if (b.notes.length) out.push("", "## Notes", "", list(b.notes));
  const projects = PROJECTS.filter((p) => boardsOf(p).includes(b.id));
  if (projects.length) out.push("", "## Projects for this board", "", list(projects.map((p) => `[${p.name}](${absolute(`/projects/${p.id}/`, site)})`)));
  out.push("", "## Sources", "", list([b.source, ...(b.sources ?? []).map((s) => `${s.label}: ${s.href}`)]));
  return `${out.join("\n")}\n`;
}

export function errorMarkdown(e: ErrorEntry, site: URL | undefined): string {
  const group = GROUPS.find(([id]) => id === e.group)!;
  const out = header(e.title, e.search, `/errors/${e.slug}/`, site, [
    ["Kind", group[1]],
    ["Updated", updatedOn(`errors/${e.slug}`, e)],
  ]);
  out.push("", "## What it looks like", "", fence("text", e.example.join("\n")));
  out.push("", "## What it means", "", e.means);
  out.push("", "## Causes", "", list(e.causes));
  out.push("", "## Fixes", "", e.fixes.map((x, i) => `${i + 1}. ${x}`).join("\n"));
  for (const m of e.more ?? []) out.push("", `## ${m.title}`, "", m.steps.map((x, i) => `${i + 1}. ${x}`).join("\n"));
  const related = e.related.map((slug) => errorBySlug(slug)).filter((x): x is ErrorEntry => Boolean(x));
  if (related.length) out.push("", "## Related errors", "", list(related.map((r) => `[${r.title}](${absolute(`/errors/${r.slug}/`, site)})`)));
  return `${out.join("\n")}\n`;
}

/** Every page's plain-text version, for /llms-full.txt. */
export function allMarkdown(site: URL | undefined): string[] {
  return [...PROJECTS.map((p) => projectMarkdown(p, site)), ...BOARDS.map((b) => boardMarkdown(b, site)), ...ERRORS.map((e) => errorMarkdown(e, site))];
}

export const MARKDOWN_HEADERS = { "Content-Type": "text/markdown; charset=utf-8" };
