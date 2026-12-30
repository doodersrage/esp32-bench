// Extra openings anyone can add to a case in the part maker: a round or
// rectangular hole in a wall, the lid or the floor. They travel as one text value
// (in the form and in the address), for example "left_o_30_12_8_8*lid_r_20_15_10_6":
// side, shape (o round, r rectangle), position across and up, width, height.
//
// Left and right are as seen from above with the USB end toward you. On a wall,
// "across" runs from its left edge as you face it from outside, and "up" from the
// bottom. On the lid and the floor they run from the USB end and from the right side.
import type { Kernel, Manifold } from "./kernel";

export const SIDES = ["usb", "end", "left", "right", "lid", "floor"] as const;
export type Side = (typeof SIDES)[number];
export interface Opening {
  side: Side;
  round: boolean;
  /** centre, in mm */
  across: number;
  up: number;
  w: number;
  h: number;
}
/** What a case has to tell about itself. The USB end is at x = 0, the right side at y = 0. */
export interface CaseShell {
  outerL: number;
  outerW: number;
  height: number;
  wall: number;
  floor: number;
  /** thickness of the lid */
  lidT: number;
  /** how far the lid's rim reaches in from the inside of the wall; 0 without one */
  rim: number;
  /** wall to leave above an opening, for the lid or its gasket */
  top: number;
  /** underside of the board */
  boardZ: number;
  /** the board's outline seen from above: from x and y, its length and width */
  boardX: number;
  boardY: number;
  length: number;
  width: number;
}

const BOARD_T = 1.6;
/** Something pushed in through a wall reaches about this far before it is clear of what is behind it. */
const REACH = 10;

export const MAX_OPENINGS = 12;
const MIN = 1;

export function parseOpenings(text: string): Opening[] {
  const out: Opening[] = [];
  for (const item of text.split("*").slice(0, MAX_OPENINGS)) {
    const [side, shape, ...rest] = item.split("_");
    const n = rest.map(Number);
    if (!SIDES.includes(side as Side) || (shape !== "o" && shape !== "r") || n.length !== 4 || rest.some((s) => s === "") || !n.every(Number.isFinite)) continue;
    const size = (x: number) => Math.min(200, Math.max(MIN, x));
    const at = (x: number) => Math.min(300, Math.max(0, x));
    out.push({ side: side as Side, round: shape === "o", across: at(n[0]), up: at(n[1]), w: size(n[2]), h: size(shape === "o" ? n[2] : n[3]) });
  }
  return out;
}

const short = (n: number) => String(Math.round(n * 100) / 100);
export const formatOpenings = (list: Opening[]): string =>
  list.map((o) => [o.side, o.round ? "o" : "r", ...[o.across, o.up, o.w, o.round ? o.w : o.h].map(short)].join("_")).join("*");

/** Where an opening may be on a side: from and to, across and up. Its edge keeps clear of the corners, the floor and the lid's seat. */
export function openingRange(c: CaseShell, side: Side): { across: [number, number]; up: [number, number] } {
  if (side === "lid" || side === "floor") {
    const m = c.wall + (side === "lid" ? c.rim : 0) + 0.5;
    return { across: [m, c.outerL - m], up: [m, c.outerW - m] };
  }
  const len = side === "usb" || side === "end" ? c.outerW : c.outerL;
  return { across: [c.wall, len - c.wall], up: [c.floor, c.height - c.top] };
}

/** The opening as it will be cut: moved or made smaller if it does not fit on its side. */
export function fitOpening(c: CaseShell, o: Opening): Opening & { moved: boolean } {
  const r = openingRange(c, o.side);
  const room = [r.across[1] - r.across[0], r.up[1] - r.up[0]];
  const w = Math.max(0.1, o.round ? Math.min(o.w, room[0], room[1]) : Math.min(o.w, room[0]));
  const h = Math.max(0.1, o.round ? w : Math.min(o.h, room[1]));
  const across = Math.min(r.across[1] - w / 2, Math.max(r.across[0] + w / 2, o.across));
  const up = Math.min(r.up[1] - h / 2, Math.max(r.up[0] + h / 2, o.up));
  const off = (a: number, b: number) => Math.abs(a - b) > 0.005;
  return { ...o, across, up, w, h, moved: off(w, o.w) || off(h, o.round ? o.w : o.h) || off(across, o.across) || off(up, o.up) };
}

/**
 * What of the board an opening meets: its edge, close behind a wall ("board"), or
 * the rest under it, which a floor opening cuts through ("rest").
 */
export function meetsBoard(c: CaseShell, raw: Opening): "board" | "rest" | undefined {
  const o = fitOpening(c, raw);
  const over = (at: number, size: number, from: number, len: number) => at + size / 2 > from && at - size / 2 < from + len;
  if (o.side === "lid") return undefined;
  if (o.side === "floor") return over(o.across, o.w, c.boardX, c.length) && over(o.up, o.h, c.boardY, c.width) ? "rest" : undefined;
  if (!over(o.up, o.h, c.boardZ, BOARD_T)) return undefined;
  const ends = o.side === "usb" || o.side === "end";
  const gap = { usb: c.boardX - c.wall, end: c.outerL - c.wall - c.boardX - c.length, right: c.boardY - c.wall, left: c.outerW - c.wall - c.boardY - c.width }[o.side];
  if (gap > REACH) return undefined;
  // From the wall's left edge to the case's own x or y.
  const at = o.side === "usb" ? c.outerW - o.across : o.side === "left" ? c.outerL - o.across : o.across;
  return (ends ? over(at, o.w, c.boardY, c.width) : over(at, o.w, c.boardX, c.length)) ? "board" : undefined;
}

/** Where a new opening of this size starts: the middle of its side, or above the board if that is where the board is. */
export function startAt(c: CaseShell, o: Pick<Opening, "side" | "round" | "w" | "h">): { across: number; up: number } {
  const r = openingRange(c, o.side);
  const mid = (a: number, b: number) => Math.round(a + b) / 2;
  const at = { across: mid(...r.across), up: mid(...r.up) };
  if (meetsBoard(c, { ...o, ...at }) !== "board") return at;
  const above = { ...at, up: mid(c.boardZ + BOARD_T, r.up[1]) };
  const full = { ...o, ...above };
  return !fitOpening(c, full).moved && !meetsBoard(c, full) ? above : at;
}

/** Cut the openings into a case laid out for printing: base at the origin, lid face down beside it. */
export function cutOpenings(k: Kernel, solid: Manifold, c: CaseShell, list: Opening[]): Manifold {
  if (!list.length) return solid;
  const pieces = solid.decompose();
  const lids = pieces.filter((p) => p.boundingBox().min[1] > c.outerW);
  let base = k.Manifold.union(pieces.filter((p) => p.boundingBox().min[1] <= c.outerW));
  let lid = k.Manifold.union(lids);
  const lb = lid.boundingBox();
  const lidY = (lb.min[1] + lb.max[1]) / 2 - c.outerW / 2; // the lid is the same on both sides of its middle
  /** From where the lid sits on the closed case to where it lies on the bed. */
  const toBed = (m: Manifold) => m.rotate([180, 0, 0]).translate([0, c.outerW + lidY, c.height + c.lidT]);

  for (const raw of list) {
    const o = fitOpening(c, raw);
    // The opening's outline, drawn flat and pushed out to `len`, centred on the origin.
    const r = Math.min(1, o.w / 2 - 0.01, o.h / 2 - 0.01);
    const outline = o.round || r < 0.05 ? undefined : k.CrossSection.square([o.w - 2 * r, o.h - 2 * r], true).offset(r, "Round", 2, 24);
    const tool = (len: number) => (o.round ? k.Manifold.cylinder(len, o.w / 2, o.w / 2, 40) : outline ? outline.extrude(len) : k.Manifold.cube([o.w, o.h, len], true).translate([0, 0, len / 2]));
    if (o.side === "lid") {
      lid = lid.subtract(toBed(tool(200).translate([o.across, o.up, c.height - 150])));
      continue;
    }
    if (o.side === "floor") {
      // Take the board's rest with it, so nothing is left standing on air.
      base = base.subtract(tool(c.boardZ + 1).translate([o.across, o.up, -1]));
      continue;
    }
    // Stand the outline up: its width runs along the wall, its extrusion goes out through it.
    const wallTool = (len: number) => {
      const up = tool(len + 0.3).rotate([90, 0, 0]); // width along x, height along z, from y = 0 to -len
      if (o.side === "right") return up.translate([o.across, len, o.up]);
      if (o.side === "left") return up.translate([c.outerL - o.across, c.outerW + 0.3, o.up]);
      const turned = up.rotate([0, 0, 90]); // now along y, from x = 0 to len
      if (o.side === "usb") return turned.translate([-0.3, c.outerW - o.across, o.up]);
      return turned.translate([c.outerL - len, o.across, o.up]);
    };
    base = base.subtract(wallTool(c.wall + 0.3));
    // The lid's rim hangs inside the top of the wall: open it too.
    if (c.rim > 0) lid = lid.subtract(toBed(wallTool(c.wall + c.rim + 0.3)));
  }
  // Openings that meet can cut a scrap loose; it would only fall out.
  const largest = (m: Manifold) => m.decompose().sort((a, b) => b.volume() - a.volume())[0] ?? m;
  return k.Manifold.union([largest(base), largest(lid)]);
}
