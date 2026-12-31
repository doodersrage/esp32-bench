// The printable parts, as code. Each part has a list of parameters (with the
// defaults the catalog downloads are built from) and a `make` function that
// turns parameter values into a solid. Everything is in millimetres.
//
// Every part is laid out the way it prints: flat face on the bed, nothing that
// needs support material. Where a part is used upside down (the chassis plate,
// the case lid), the comments say so.
//
// The dimensions of boards, motors and modules are nominal: clones differ by a
// millimetre or two. The parameters exist so a printer can measure their own
// parts and adjust; tests/prints.test.ts checks that the nominal parts fit.
import type { CrossSection, Kernel, Manifold } from "./kernel";
import { cutOpenings, formatOpenings, parseOpenings, type CaseShell } from "./openings.ts";

export type ParamValue = number | boolean | string;
export type Values = Record<string, ParamValue>;

export type Param =
  | { key: string; kind: "number"; value: number; min: number; max: number; step: number }
  | { key: string; kind: "bool"; value: boolean }
  | { key: string; kind: "openings"; value: string }
  | { key: string; kind: "choice"; value: string; options: string[]; presets?: Record<string, Values> };

export interface PartDef {
  id: string;
  params: Param[];
  make: (k: Kernel, v: Values) => Manifold;
}

export const defaults = (def: PartDef): Values => Object.fromEntries(def.params.map((p) => [p.key, p.value]));

/** Clamp and fill values from a URL or a form, so a part never builds from nonsense. */
export function cleanValues(def: PartDef, input: Record<string, unknown>): Values {
  const out = defaults(def);
  for (const p of def.params) {
    const raw = input[p.key];
    if (raw === undefined || raw === null || raw === "") continue;
    if (p.kind === "number") {
      const n = Number(raw);
      if (Number.isFinite(n)) out[p.key] = Math.min(p.max, Math.max(p.min, n));
    } else if (p.kind === "bool") out[p.key] = raw === true || raw === "1" || raw === "true" || raw === "on";
    else if (p.kind === "openings") out[p.key] = formatOpenings(parseOpenings(String(raw)));
    else if (p.options.includes(String(raw))) out[p.key] = String(raw);
  }
  return out;
}

const num = (v: Values, k: string) => Number(v[k]);
const on = (v: Values, k: string) => v[k] === true;

// --- Shape helpers -----------------------------------------------------------

const SEG = 40; // segments on a full circle for large round features
const HOLE_SEG = 20; // for screw holes

function roundedRect(k: Kernel, x: number, y: number, w: number, h: number, r: number): CrossSection {
  const rr = Math.max(0.01, Math.min(r, w / 2 - 0.01, h / 2 - 0.01));
  return k.CrossSection.square([w - 2 * rr, h - 2 * rr]).translate([x + rr, y + rr]).offset(rr, "Round", 2, SEG);
}

const box = (k: Kernel, x: number, y: number, z: number, w: number, d: number, h: number) => k.Manifold.cube([w, d, h]).translate([x, y, z]);

/** A vertical hole (along Z) through everything between z0 and z1. */
const zHole = (k: Kernel, x: number, y: number, d: number, z0 = -1, z1 = 100) =>
  k.Manifold.cylinder(z1 - z0, d / 2, d / 2, HOLE_SEG).translate([x, y, z0]);

/** A rounded slot along Z: a stadium of length `len` along the given axis in the XY plane. */
function zSlot(k: Kernel, x: number, y: number, w: number, len: number, along: "x" | "y", z0 = -1, z1 = 100): Manifold {
  const sx = along === "x" ? len : w;
  const sy = along === "x" ? w : len;
  return roundedRect(k, x - sx / 2, y - sy / 2, sx, sy, w / 2).extrude(z1 - z0).translate([0, 0, z0]);
}

/**
 * Turn a 2D shape drawn as (Y, Z) into a solid running along X from x0 to x1.
 * Rotating 90 degrees about X then 90 about Z maps the section's (u, v) and the
 * extrusion w to (x, y, z) = (w, u, v).
 */
const alongX = (s: CrossSection, x0: number, x1: number) => s.extrude(x1 - x0).rotate([90, 0, 0]).rotate([0, 0, 90]).translate([x0, 0, 0]);

/**
 * Turn a 2D shape drawn as (X, Z) into a solid running along Y from y0 to y1.
 * Rotating 90 degrees about X maps (u, v, w) to (u, -w, v).
 */
const alongY = (s: CrossSection, y0: number, y1: number) => s.extrude(y1 - y0).rotate([90, 0, 0]).translate([0, y1, 0]);

/** Rounded rectangle opening through a wall that faces X. */
const xOpening = (k: Kernel, x0: number, x1: number, yc: number, zc: number, w: number, h: number, r: number) =>
  alongX(roundedRect(k, yc - w / 2, zc - h / 2, w, h, r), x0, x1);

/** Rounded slot through a wall that faces Y, `h` tall. */
const yOpening = (k: Kernel, y0: number, y1: number, xc: number, zc: number, w: number, h: number, r: number) =>
  alongY(roundedRect(k, xc - w / 2, zc - h / 2, w, h, r), y0, y1);

// --- Board cases ---------------------------------------------------------------

/** Plug opening height: a USB-C or micro-USB plug's overmould. */
const USB_H = 7.5;
/** The same for boards with two sockets side by side, with room for thicker plugs. */
const USB_H_TWO = 8.5;

/**
 * Board shapes for the case. Length runs from the USB end. `usb` lists the
 * plug openings across the USB end: centre (from the board's middle), width, and
 * height when it is not USB_H.
 */
/** `pins`: where the header rows start and end from the USB end, wide enough for each board the case takes. */
export const CASE_BOARDS: Record<string, { length: number; width: number; rows: number; usb: { y: number; w: number; h?: number }[]; pins?: [number, number] }> = {
  // ESP32-DevKitC V4 and its 38-pin clones: rows a full inch apart.
  esp32: { length: 55, width: 28, rows: 25.4, usb: [{ y: 0, w: 13 }], pins: [0.7, 50] },
  // ESP32 DevKit V1 (DOIT), 30 pin: rows 0.9 inch apart.
  "esp32-doit": { length: 51.5, width: 28.5, rows: 22.86, usb: [{ y: 0, w: 13 }], pins: [5, 47] },
  // ESP32-S3-DevKitC-1: 62.74 x 25.4 mm plus 6.3 mm of antenna, rows 0.9 inch apart
  // (Espressif's drawing), two USB sockets at one end. Wide enough for the 28 mm
  // clones and the ESP32-S3-CAM too. The S2-DevKitC-1 has the same outline.
  esp32s3: { length: 69.2, width: 28.1, rows: 22.86, usb: [{ y: 0, w: 28, h: USB_H_TWO }], pins: [6.4, 63] },
  // ESP32-C6-DevKitC-1: 51.8 x 25.4 mm plus 6.35 mm of antenna. Its two USB-C sockets sit
  // 7.2 mm off the middle, so the case is wider than the board to let the plugs in,
  // also when the board sits a millimetre to one side.
  esp32c6: { length: 58.2, width: 29.2, rows: 22.86, usb: [{ y: 0, w: 29.2, h: USB_H_TWO }], pins: [10.5, 51.8] },
  // ESP32-C3-DevKitM-1: 38.91 x 25.4 mm plus 5.4 mm of antenna.
  esp32c3: { length: 44.4, width: 25.4, rows: 22.86, usb: [{ y: 0, w: 14 }], pins: [0.4, 38.8] },
  // Seeed Studio XIAO: 21 x 17.8 mm.
  xiao: { length: 21, width: 17.8, rows: 15.24, usb: [{ y: 0, w: 14 }] },
  // ESP32-C3 SuperMini: 22.5 x 18 mm, rows 0.6 inch apart.
  "esp32c3-supermini": { length: 22.5, width: 18, rows: 15.24, usb: [{ y: 0, w: 14 }] },
  custom: { length: 55, width: 28, rows: 25.4, usb: [{ y: 0, w: 13 }] },
};

const PCB = 1.6;
/** 0.96 inch SSD1306 module: board size, window over the glass, screw hole spacing. */
const OLED = { board: 28, window: [25, 14] as [number, number], windowOffset: 2.5, holes: [23.4, 23.8] as [number, number], hole: 2.3 };
/**
 * KY-023 style thumb joystick: its board (with the header) and the M3 holes,
 * which sellers give as about 27 x 20 mm apart. It hangs under the lid on four
 * posts, with the stick up through a round hole.
 */
const STICK = { board: [40, 27] as [number, number], holes: [27, 20] as [number, number] };
const LIP = 1.6;
const LIP_H = 4;

/**
 * What a board rests on. Most boards are bare underneath and sit on a hollow
 * frame between their pin rows. S3 boards get bars instead, placed where both the
 * DevKitC-1 and the ESP32-S3-CAM (with its microSD socket, regulator and USB legs
 * underneath) are free; the low pad catches the socket if the board tips.
 */
function addBoardRest(k: Kernel, base: Manifold, board: string, L: { boardX: number; boardZ: number; length: number; rows: number; railW: number; under: number; floor: number; outerW: number }): Manifold {
  const z = L.floor - 0.01;
  if (board === "esp32s3") {
    const half = Math.max(2, Math.min(9.5, L.rows / 2 - 1.93));
    const mid = L.outerW / 2;
    const bars: Manifold[] = [];
    for (const [a, b] of [[7.8, 9.1], [27, 31.5], [36, 40]]) {
      if (b < L.length - 2) bars.push(box(k, L.boardX + a, mid - half, z, b - a, 2 * half, L.under + 0.01));
    }
    const low = Math.max(1, L.under - 4);
    const end = Math.min(58, L.length - 3);
    for (const y of [mid - half, mid + half - 1.6]) bars.push(box(k, L.boardX + 7.8, y, z, end - 7.8, 1.6, low));
    if (L.length > 60) bars.push(box(k, L.boardX + 48, mid - Math.min(8, half), z, 4, 2 * Math.min(8, half), L.under - 2.15));
    return base.add(k.Manifold.union(bars));
  }
  const railLen = Math.max(4, L.length - 6);
  const rail = roundedRect(k, L.boardX + 3, L.outerW / 2 - L.railW / 2, railLen, L.railW, 0.5);
  const railHole = roundedRect(k, L.boardX + 4.6, L.outerW / 2 - L.railW / 2 + 1.6, railLen - 3.2, L.railW - 3.2, 0.5);
  return base.add((L.railW > 6 ? rail.subtract(railHole) : rail).extrude(L.under + 0.01).translate([0, 0, z]));
}

/** Every measurement of a board case, worked out once and shared with the tests. */
export function caseLayout(v: Values) {
  const length = num(v, "length");
  const width = num(v, "width");
  const rows = num(v, "rows");
  const c = num(v, "clearance");
  const wall = num(v, "wall");
  const floor = 2;
  const fit = num(v, "fit");
  const oled = on(v, "oled");
  const button = num(v, "button");
  const stick = on(v, "joystick");
  const stickDrop = num(v, "stickDrop");
  const under = num(v, "under");
  // Room above the board: at least 10 mm so the lid's lip clears the header pins,
  // 24 with a display (its pins and plugs hang under the lid), 20 with a panel
  // button, and with a joystick its posts and board plus 5 mm over the ESP32's parts.
  const above = Math.max(num(v, "above"), 10, oled ? 24 : 0, button > 0 ? 20 : 0, stick ? stickDrop + PCB + 5 : 0);
  // Lid features in a row from the USB end, each with the length and width it needs.
  const slots: { kind: "oled" | "stick" | "button"; len: number; wid: number }[] = [];
  if (oled) slots.push({ kind: "oled", len: OLED.board + 2, wid: OLED.board + 2 });
  if (stick) slots.push({ kind: "stick", len: STICK.board[0] + 2, wid: STICK.board[1] + 2 });
  if (button > 0) slots.push({ kind: "button", len: button + 8, wid: button + 6 });
  const lidNeed = slots.reduce((sum, x) => sum + x.len, 0);
  const innerL = Math.max(length + 2 * c, lidNeed + 2 * (LIP + fit) + 2);
  const innerW = Math.max(width + 2 * c, Math.max(0, ...slots.map((x) => x.wid)) + 2 * (LIP + fit) + 1);
  const outerL = innerL + 2 * wall;
  const outerW = innerW + 2 * wall;
  const height = floor + under + PCB + above;
  const boardX = wall + c; // USB end of the board, against the clearance
  const boardY = (outerW - width) / 2;
  const boardZ = floor + under; // underside of the board
  // The rail the board rests on: between the header rows, clear of the plastic under each row.
  const railW = Math.max(4, rows - 2 * (1.27 + 1.0));
  const lidZ = height; // the lid's inner face sits here
  // Lid features along the length: spread the slots evenly inside the lip.
  const free = innerL - 2 * (LIP + fit) - lidNeed;
  const gap = free / (slots.length + 1);
  const centres: Record<string, number> = {};
  let x = wall + LIP + fit + gap;
  for (const sl of slots) {
    centres[sl.kind] = x + sl.len / 2;
    x += sl.len + gap;
  }
  const oledX = centres.oled ?? 0;
  const stickX = centres.stick ?? 0;
  const buttonX = centres.button ?? 0;
  return { length, width, rows, c, wall, floor, fit, oled, button, stick, stickDrop, under, above, innerL, innerW, outerL, outerW, height, boardX, boardY, boardZ, railW, lidZ, oledX, stickX, buttonX };
}

/**
 * Slots in the floor under both pin rows, so jumper wires plug in from below:
 * from y0 to y1 off the middle, x0 to x1 along the case. A dimple marks the row
 * with the 5V pin, because left and right are swapped seen from below.
 */
function cutPinSlots(k: Kernel, base: Manifold, L: { outerW: number; floor: number }, x0: number, x1: number, y0: number, y1: number, dimpleX: number): Manifold {
  const len = x1 - x0;
  for (const s of [-1, 1]) {
    const y = s > 0 ? L.outerW / 2 + y0 : L.outerW / 2 - y1;
    base = base.subtract(box(k, x0, y, -1, len, y1 - y0, L.floor + 1));
    // A wider mouth outside guides the plugs in.
    base = base.subtract(k.Manifold.hull([box(k, x0 - 0.6, y - 0.6, -0.01, len + 1.2, y1 - y0 + 1.2, 0.01), box(k, x0, y, 0.6, len, y1 - y0, 0.01)]));
  }
  // Smaller and closer to its row on a narrow board, where it would sit in the middle.
  const [r, off] = y0 < 7 ? [1.4, 2.7] : [1.8, 4];
  return base.subtract(k.Manifold.cylinder(1.8, r, r, SEG).translate([dimpleX, L.outerW / 2 + y0 - off, -1]));
}

/** Posts under the lid that keep the board down while plugs are pushed in from below: [x, gap above the board]. */
function addHoldDowns(k: Kernel, lid: Manifold, L: { outerW: number; innerW: number; fit: number; above: number }, y0: number, posts: [number, number][]): Manifold {
  const w = L.innerW / 2 - L.fit - y0;
  for (const [x, gap] of posts) {
    for (const y of [L.outerW / 2 + y0, L.outerW / 2 - y0 - w]) lid = lid.add(box(k, x, y, 2 - 0.01, 5, w, L.above - gap + 0.01));
  }
  return lid;
}

function boardCase(k: Kernel, v: Values): Manifold {
  const L = caseLayout(v);
  const board = CASE_BOARDS[String(v.board)] ?? CASE_BOARDS.custom;
  const r = L.wall + 1.5;
  const parts: Manifold[] = [];

  // Base: a rounded box with the cavity cut out.
  let base = roundedRect(k, 0, 0, L.outerL, L.outerW, r).extrude(L.height);
  base = base.subtract(roundedRect(k, L.wall, L.wall, L.innerL, L.innerW, 1).extrude(L.height).translate([0, 0, L.floor]));
  // The rail under the board.
  base = addBoardRest(k, base, String(v.board), L);
  // USB plug openings in the end wall, centred on the sockets on top of the board.
  const usbZ = L.boardZ + PCB + 1.6;
  for (const u of board.usb) {
    const w = Math.min(u.w, L.innerW - 1);
    base = base.subtract(xOpening(k, -1, L.wall + 1, L.outerW / 2 + u.y, usbZ, w, u.h ?? USB_H, 2));
  }
  // Slots under the pins: from beside the rest out to the wall, so rows 0.9 and 1 inch apart both fit.
  const [pin0, pinEnd] = board.pins ?? [1, L.length - 1];
  const pin1 = Math.max(pin0 + 5, Math.min(pinEnd, L.length - 1));
  const pinY = Math.min(L.railW / 2 + 0.4, L.innerW / 2 - 3);
  if (on(v, "pinSlots")) base = cutPinSlots(k, base, L, L.boardX + pin0, L.boardX + pin1, pinY, L.innerW / 2, L.boardX + pin0 + 4);
  // Slot in the far end wall for the jumper wires.
  if (on(v, "wireSlot")) {
    const h = Math.max(3, L.under - 3);
    const w = Math.min(L.innerW - 4, L.rows + 4);
    base = base.subtract(xOpening(k, L.outerL - L.wall - 1, L.outerL + 1, L.outerW / 2, L.floor + 1.5 + h / 2, w, h, 1.5));
  }
  // Vents: slots in both long walls, above the board.
  if (on(v, "vents")) {
    const z = L.boardZ + PCB + Math.min(L.above, 12) / 2 + 0.5;
    const h = Math.max(1.5, Math.min(2, L.above - 4));
    for (let x = L.wall + 8; x + 6 < L.outerL - L.wall - 6; x += 5) {
      for (const [y0, y1] of [[-1, L.wall + 1], [L.outerW - L.wall - 1, L.outerW + 1]]) {
        base = base.subtract(box(k, x, y0, z - h / 2, 2, y1 - y0, h));
      }
    }
  }
  // Mounting tabs on both ends, with M3 holes a whole number of centimetres
  // apart so they line up with the chassis plate's 10 mm grid.
  if (on(v, "tabs")) {
    const span = Math.ceil((L.outerL + 8) / 10) * 10;
    const x0 = (L.outerL - span) / 2;
    for (const hx of [x0, x0 + span]) {
      const left = hx < L.outerL / 2;
      const xa = left ? hx - 5 : L.outerL - 5;
      const xb = left ? 5 : hx + 5;
      base = base.add(roundedRect(k, xa, L.outerW / 2 - 6, xb - xa, 12, 3).extrude(3));
    }
    for (const hx of [x0, x0 + span]) base = base.subtract(zHole(k, hx, L.outerW / 2, 3.4));
  }
  parts.push(base);

  // Lid, printed outside face down next to the base. Flipped over, its lip drops into the base.
  const ly = L.outerW + 8; // where the lid sits on the bed
  let lid = roundedRect(k, 0, 0, L.outerL, L.outerW, r).extrude(2);
  const lipOuter = roundedRect(k, L.wall + L.fit, L.wall + L.fit, L.innerL - 2 * L.fit, L.innerW - 2 * L.fit, 1);
  const lipInner = roundedRect(k, L.wall + L.fit + LIP, L.wall + L.fit + LIP, L.innerL - 2 * (L.fit + LIP), L.innerW - 2 * (L.fit + LIP), 0.5);
  lid = lid.add(lipOuter.subtract(lipInner).extrude(LIP_H).translate([0, 0, 2 - 0.01]));
  if (on(v, "pinSlots")) {
    // Near both ends. On a thumb-sized board that is past the USB socket and the buttons, and just short of the far edge.
    const posts = L.length < 30 ? [4.5, L.length - 7.5] : [pin0 + 9, pin1 - 10];
    lid = addHoldDowns(k, lid, L, Math.min(L.rows / 2 - 1, L.innerW / 2 - L.fit - 2), posts.map((x) => [L.boardX + x, 1.8]));
  }
  // Lid features. Flipping the lid over the X axis keeps X and mirrors Y; everything is centred in Y.
  if (L.oled) {
    const [ww, wh] = OLED.window;
    lid = lid.subtract(roundedRect(k, L.oledX - wh / 2 - OLED.windowOffset, L.outerW / 2 - ww / 2, wh, ww, 1).extrude(10).translate([0, 0, -1]));
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) lid = lid.subtract(zHole(k, L.oledX + (sx * OLED.holes[1]) / 2, L.outerW / 2 + (sy * OLED.holes[0]) / 2, OLED.hole));
  }
  if (L.button > 0) lid = lid.subtract(k.Manifold.cylinder(10, L.button / 2, L.button / 2, SEG).translate([L.buttonX, L.outerW / 2, -1]));
  if (L.stick) {
    // Four posts for the joystick's board, holes for M3 screws to cut their own thread, and the stick's hole.
    const posts: Manifold[] = [];
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      const [px, py] = [L.stickX + (sx * STICK.holes[0]) / 2, L.outerW / 2 + (sy * STICK.holes[1]) / 2];
      posts.push(k.Manifold.cylinder(L.stickDrop + 0.01, 3, 3, SEG).translate([px, py, 2 - 0.01]));
    }
    lid = lid.add(k.Manifold.union(posts));
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) lid = lid.subtract(zHole(k, L.stickX + (sx * STICK.holes[0]) / 2, L.outerW / 2 + (sy * STICK.holes[1]) / 2, 2.6, 0.6));
    const d = num(v, "stickHole");
    lid = lid.subtract(k.Manifold.cylinder(10, d / 2, d / 2, SEG).translate([L.stickX, L.outerW / 2, -1]));
  }
  parts.push(lid.translate([0, ly, 0]));
  return k.Manifold.union(parts);
}

/**
 * What an ESP32-S3-CAM rests on. Its underside carries the microSD socket, the
 * regulator and the USB sockets' legs, so a frame around it would hold the board
 * up crooked. Instead: a block under each corner at the USB end, up to the first
 * header pin, and a strip along each side between the headers and the socket.
 */
function addCamRest(k: Kernel, base: Manifold, L: { boardX: number; boardY: number; boardZ: number; length: number; width: number; wall: number; floor: number; under: number; outerW: number }): Manifold {
  const parts: Manifold[] = [];
  const z = L.floor - 0.01;
  const h = L.under + 0.01;
  const d = L.boardY + 2.9 - L.wall + 0.5;
  for (const y of [L.wall - 0.5, L.outerW - L.wall + 0.5 - d]) parts.push(box(k, L.boardX, y, z, 8.5, d, h));
  const x0 = L.boardX + 18;
  const x1 = L.boardX + L.length - 13;
  const out = L.width / 2 - 2.95; // clear of the plastic under the header rows
  const t = 1.8;
  for (const y of [L.outerW / 2 - out, L.outerW / 2 + out - t]) parts.push(box(k, x0, y, z, x1 - x0, t, h));
  // Low walls across tie the strips together, well below the parts.
  for (const x of [x0, x1 - t]) parts.push(box(k, x, L.outerW / 2 - out, z, t, 2 * out, Math.max(1, L.under - 4)));
  return base.add(k.Manifold.union(parts));
}

// --- Camera case ----------------------------------------------------------------

/** Every measurement of an ESP32-S3-CAM case, shared with tests and assembly. */
export function camCaseLayout(v: Values) {
  const length = num(v, "length");
  const width = num(v, "width");
  const c = num(v, "clearance");
  const wall = num(v, "wall");
  const floor = 2;
  const fit = num(v, "fit");
  const under = num(v, "under");
  const above = Math.max(num(v, "above"), 8);
  const lensHole = num(v, "lensHole");
  const lensOffset = num(v, "lensOffset");
  const usbWidth = num(v, "usbWidth");
  const sdSlot = on(v, "sdSlot");
  const innerL = length + 2 * c;
  const innerW = width + 2 * c;
  const outerL = innerL + 2 * wall;
  const outerW = innerW + 2 * wall;
  const height = floor + under + PCB + above;
  const boardX = wall + c;
  const boardY = (outerW - width) / 2;
  const boardZ = floor + under;
  const maxLensD = Math.max(6, innerW - 2 * (LIP + fit + 1.5));
  const lensD = Math.min(lensHole, maxLensD);
  const maxShift = Math.max(0, (innerL - 2 * (LIP + fit + 1.5) - lensD) / 2);
  const lensX = outerL / 2 + Math.max(-maxShift, Math.min(maxShift, lensOffset));
  const lensY = outerW / 2;
  return {
    length, width, c, wall, floor, fit, under, above,
    lensHole, lensOffset, lensD, lensX, lensY, usbWidth, sdSlot,
    innerL, innerW, outerL, outerW, height,
    boardX, boardY, boardZ,
  };
}

function camCase(k: Kernel, v: Values): Manifold {
  const L = camCaseLayout(v);
  const r = L.wall + 1.5;
  const parts: Manifold[] = [];

  // Base: rounded box with hollow cavity.
  let base = roundedRect(k, 0, 0, L.outerL, L.outerW, r).extrude(L.height);
  base = base.subtract(roundedRect(k, L.wall, L.wall, L.innerL, L.innerW, 1).extrude(L.height).translate([0, 0, L.floor]));
  base = addCamRest(k, base, L);
  // Wide USB-C opening for both OTG and TTL ports at the bottom end.
  const usbZ = L.boardZ + PCB + 1.6;
  const usbW = Math.min(L.usbWidth, L.innerW - 2);
  base = base.subtract(xOpening(k, -1, L.wall + 1, L.outerW / 2, usbZ, usbW, USB_H_TWO, 2));
  // Optional slots in the floor under both pin rows, so jumper wires plug in from below.
  const pinSlots = on(v, "pinSlots");
  if (pinSlots) base = cutPinSlots(k, base, L, L.boardX + 9.1, L.boardX + L.length - 5.9, L.width / 2 - 2.95, L.innerW / 2, L.boardX + 11);
  // Optional way out for the microSD card: its socket is under the board and opens
  // towards the antenna, so the slot is in the far end wall.
  if (L.sdSlot) {
    const h = Math.max(2.5, Math.min(6, L.under - 1));
    base = base.subtract(xOpening(k, L.outerL - L.wall - 1, L.outerL + 1, L.outerW / 2, L.boardZ - h / 2, Math.min(16, L.innerW - 4), h, 1));
  }
  // Optional vents along both long walls above the board.
  if (on(v, "vents")) {
    const z = L.boardZ + PCB + Math.min(L.above, 10) / 2 + 0.5;
    const h = Math.max(1.5, Math.min(2, L.above - 4));
    for (let x = L.wall + 8; x + 6 < L.outerL - L.wall - 6; x += 5) {
      for (const [y0, y1] of [[-1, L.wall + 1], [L.outerW - L.wall - 1, L.outerW + 1]]) {
        base = base.subtract(box(k, x, y0, z - h / 2, 2, y1 - y0, h));
      }
    }
  }
  // Optional mounting tabs on both ends matching the 10 mm M3 grid.
  if (on(v, "tabs")) {
    const span = Math.ceil((L.outerL + 8) / 10) * 10;
    const x0 = (L.outerL - span) / 2;
    for (const hx of [x0, x0 + span]) {
      const left = hx < L.outerL / 2;
      const xa = left ? hx - 5 : L.outerL - 5;
      const xb = left ? 5 : hx + 5;
      base = base.add(roundedRect(k, xa, L.outerW / 2 - 6, xb - xa, 12, 3).extrude(3));
    }
    for (const hx of [x0, x0 + span]) base = base.subtract(zHole(k, hx, L.outerW / 2, 3.4));
  }
  parts.push(base);

  // Lid, printed outside face down next to the base.
  const ly = L.outerW + 8;
  let lid = roundedRect(k, 0, 0, L.outerL, L.outerW, r).extrude(2);
  const lipOuter = roundedRect(k, L.wall + L.fit, L.wall + L.fit, L.innerL - 2 * L.fit, L.innerW - 2 * L.fit, 1);
  const lipInner = roundedRect(k, L.wall + L.fit + LIP, L.wall + L.fit + LIP, L.innerL - 2 * (L.fit + LIP), L.innerW - 2 * (L.fit + LIP), 0.5);
  lid = lid.add(lipOuter.subtract(lipInner).extrude(LIP_H).translate([0, 0, 2 - 0.01]));
  // Posts that keep the board down while plugs are pushed in from below: on the bare
  // corners beside the USB sockets, and just over the soldered pin ends at the antenna.
  if (pinSlots) lid = addHoldDowns(k, lid, L, L.width / 2 - 3, [[L.boardX + 0.8, 0.3], [L.boardX + L.length - 10, 1.8]]);
  // Camera lens hole in the lid.
  lid = lid.subtract(k.Manifold.cylinder(10, L.lensD / 2, L.lensD / 2, SEG).translate([L.lensX, L.lensY, -1]));
  parts.push(lid.translate([0, ly, 0]));
  return k.Manifold.union(parts);
}

// --- ESP32-CAM on its USB programmer board ----------------------------------------

/**
 * An AI-Thinker ESP32-CAM plugged into an ESP32-CAM-MB. The stack is pushed
 * against the far (microSD) end, so the lens is always in the same place; the MB
 * board can be up to 3 mm further out at the USB end.
 */
export function camMbCaseLayout(v: Values) {
  const length = num(v, "length");
  const width = num(v, "width");
  const c = num(v, "clearance");
  const wall = num(v, "wall");
  const fit = num(v, "fit");
  const stackGap = num(v, "stackGap");
  const above = num(v, "above");
  const floor = 2;
  const mbShift = 3; // how far the MB board may stick out past the camera board
  const stubs = 3.5; // the solder joints under the MB board
  const mbZ = floor + stubs;
  const usbZ = mbZ + PCB + 1.5;
  const boardZ = mbZ + PCB + stackGap;
  const innerL = length + mbShift + 1 + 2 * c;
  const innerW = width + 2 * c + 3; // the MB's buttons stick out of both sides
  const outerL = innerL + 2 * wall;
  const outerW = innerW + 2 * wall;
  const height = boardZ + PCB + above;
  const farX = outerL - wall - c; // the microSD end of the boards
  const boardX = farX - length;
  const boardY = (outerW - width) / 2;
  const lensD = Math.min(num(v, "lensHole"), innerW - 2 * (LIP + fit + 1.5));
  const edge = wall + fit + LIP + lensD / 2;
  const lensX = Math.max(edge, Math.min(outerL - edge, boardX + length / 2 + num(v, "lensOffset")));
  const lensY = outerW / 2;
  return { length, width, c, wall, fit, floor, stackGap, above, mbShift, mbZ, usbZ, boardZ, innerL, innerW, outerL, outerW, height, farX, boardX, boardY, lensD, lensX, lensY, flashX: farX - 30.2, flashY: outerW / 2 - 11 };
}

function camMbCase(k: Kernel, v: Values): Manifold {
  const L = camMbCaseLayout(v);
  const r = L.wall + 1.5;
  const mid = L.outerW / 2;
  let base = roundedRect(k, 0, 0, L.outerL, L.outerW, r).extrude(L.height);
  base = base.subtract(roundedRect(k, L.wall, L.wall, L.innerL, L.innerW, 1).extrude(L.height).translate([0, 0, L.floor]));
  // Two bars under the middle of the MB board, between its rows of solder joints.
  for (const x of [L.farX - 28, L.farX - 14]) base = base.add(box(k, x, mid - 7, L.floor - 0.01, 4, 14, L.mbZ - L.floor + 0.01));
  // Guides that centre both boards, at the end without buttons.
  const guide = (L.innerW - L.width) / 2 - L.c + 0.5;
  for (const y of [L.wall - 0.5, L.outerW - L.wall + 0.5 - guide]) base = base.add(box(k, L.farX - 13, y, L.floor - 0.01, 8, guide, L.boardZ + PCB - L.floor));
  // USB plug, sized for a fat micro-USB or USB-C overmould.
  base = base.subtract(xOpening(k, -1, L.wall + 1, mid, L.usbZ, Math.min(num(v, "usbWidth"), L.innerW - 2), 10, 2));
  // The IO0 and RST buttons, reached with a paperclip.
  for (const [y0, y1] of [[-1, L.wall + 0.5], [L.outerW - L.wall - 0.5, L.outerW + 1]]) base = base.subtract(yOpening(k, y0, y1, L.farX - L.length + 4.4, L.mbZ + PCB + 1.8, 12, 4.5, 1));
  // The microSD socket is on the camera side and opens at the far end.
  if (on(v, "sdSlot")) base = base.subtract(xOpening(k, L.outerL - L.wall - 1, L.outerL + 1, mid, L.boardZ + PCB + 1.2, 14, 4, 1));
  if (on(v, "vents")) {
    const z = L.boardZ + PCB + 5.5;
    for (let x = L.wall + 8; x + 6 < L.outerL - L.wall - 6; x += 5) {
      for (const y0 of [-1, L.outerW - L.wall - 1]) base = base.subtract(box(k, x, y0, z - 1, 2, L.wall + 2, 2));
    }
  }
  if (on(v, "tabs")) {
    const span = Math.ceil((L.outerL + 8) / 10) * 10;
    const x0 = (L.outerL - span) / 2;
    base = base.add(roundedRect(k, x0 - 5, mid - 6, 10 - x0, 12, 3).extrude(L.floor));
    base = base.add(roundedRect(k, L.outerL - 5, mid - 6, x0 + span + 10 - L.outerL, 12, 3).extrude(L.floor));
    for (const hx of [x0, x0 + span]) base = base.subtract(zHole(k, hx, mid, 3.4, -1, L.floor + 1));
  }

  let lid = roundedRect(k, 0, 0, L.outerL, L.outerW, r).extrude(2);
  const lipOuter = roundedRect(k, L.wall + L.fit, L.wall + L.fit, L.innerL - 2 * L.fit, L.innerW - 2 * L.fit, 1);
  const lipInner = roundedRect(k, L.wall + L.fit + LIP, L.wall + L.fit + LIP, L.innerL - 2 * (L.fit + LIP), L.innerW - 2 * (L.fit + LIP), 0.5);
  lid = lid.add(lipOuter.subtract(lipInner).extrude(LIP_H).translate([0, 0, 2 - 0.01]));
  lid = lid.subtract(k.Manifold.cylinder(10, L.lensD / 2, L.lensD / 2, SEG).translate([L.lensX, L.lensY, -1]));
  // The flash LED's hole; the lid is printed face down, so Y is mirrored.
  if (on(v, "flashHole")) lid = lid.subtract(k.Manifold.cylinder(10, 3.5, 3.5, SEG).translate([L.flashX, L.outerW - L.flashY, -1]));
  return k.Manifold.union([base, lid.translate([0, L.outerW + 8, 0])]);
}

// --- Shared by the sealed cases --------------------------------------------------

/** Room past the board for the second gland's lock nut and the wires leaving it. */
const FAR_ROOM = 14;
/** The narrowest inside that takes a PG7 lock nut. */
const NUT_ROOM = 20;
/** A stop that keeps the board out of the cable's space: thickness, and how far it reaches over the board's corner. */
const STOP_T = 2;
const STOP_IN = 2;
/** How far the corner posts reach under each end of the board: short of the first pin and the reset button. */
const CORNER_REST = 2.6;

/** Height of the gland's centre: level with the board, with its lock nut clear of the floor and the rim. */
const glandHeight = (floor: number, height: number, hole: number, boardZ: number) =>
  Math.min(height - hole / 2 - 3.6, Math.max(floor + hole / 2 + 3.6, boardZ + PCB / 2));

/**
 * Ribs on the side walls at the board's corners. They stop it from sliding into
 * the space for the plug, and at the other end into the space for the second
 * gland, and leave the middle open for the sockets, the antenna and the wires.
 */
function addBoardStops(k: Kernel, base: Manifold, L: { boardX: number; boardY: number; boardZ: number; length: number; width: number; c: number; wall: number; floor: number; outerL: number; outerW: number }): Manifold {
  const ribs: Manifold[] = [];
  const top = L.boardZ + PCB + 1.5;
  const rib = (x: number, reach: number) => {
    const d = L.boardY + reach - L.wall + 0.5;
    ribs.push(box(k, x, L.wall - 0.5, L.floor - 0.01, STOP_T, d, top - L.floor));
    ribs.push(box(k, x, L.outerW - L.wall + 0.5 - d, L.floor - 0.01, STOP_T, d, top - L.floor));
  };
  if (L.boardX - L.c - L.wall > STOP_T + 1) rib(L.boardX - L.c - STOP_T, STOP_IN);
  const end = L.boardX + L.length + L.c;
  // An antenna often hangs over this end, so these reach further in.
  if (L.outerL - L.wall - end > STOP_T + 1) rib(end, Math.max(STOP_IN, L.width / 2 - 7));
  return ribs.length ? base.add(k.Manifold.union(ribs)) : base;
}

// --- Weather-resistant (sealed) camera case ------------------------------------

/** Every measurement of the gasketed, bolted camera case, shared with tests and assembly. */
export function camCaseSealedLayout(v: Values) {
  const length = num(v, "length");
  const width = num(v, "width");
  const c = num(v, "clearance");
  const wall = num(v, "wall");
  const floor = 3.2;
  const lidT = 3.2;
  const under = num(v, "under");
  const plugRoom = num(v, "plugRoom");
  const above = Math.max(num(v, "above"), 10);
  const glandHole = num(v, "glandHole");
  const lensHole = num(v, "lensHole");
  const lensOffset = num(v, "lensOffset");
  const windowPocket = num(v, "windowPocket");
  const pocketDepth = 1.6;
  const grooveW = 2.0;
  const grooveD = 1.2;
  const bossR = 5.2;
  const bossOut = 1.8;
  const innerL = plugRoom + length + 2 * c;
  const innerW = Math.max(width + 2 * c, NUT_ROOM);
  const outerL = innerL + 2 * wall;
  const outerW = innerW + 2 * wall;
  const minHForGland = floor + glandHole + 7.2;
  const height = Math.max(floor + under + PCB + above, minHForGland);
  const boardX = wall + plugRoom + c;
  const boardY = (outerW - width) / 2;
  const boardZ = floor + under;
  const lensD = Math.min(lensHole, Math.max(6, innerW - 6));
  const pocketD = Math.max(lensD + 3, Math.min(windowPocket, Math.max(lensD + 3, innerW - 2)));
  // The lens is placed from the board's middle, not the case's: the plug's space is at one end only.
  const lensMin = wall + pocketD / 2; // the disc stays inside the wall, clear of the gasket
  const lensX = Math.max(lensMin, Math.min(outerL - lensMin, boardX + length / 2 + lensOffset));
  const lensY = outerW / 2;
  const glandZ = glandHeight(floor, height, glandHole, boardZ);
  const bolts: [number, number][] = [];
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      bolts.push([outerL / 2 + sx * (outerL / 2 + bossOut), outerW / 2 + sy * (outerW / 2 + bossOut)]);
    }
  }
  return {
    length, width, c, wall, floor, lidT, under, above, plugRoom,
    glandHole, glandZ, lensHole, lensOffset, lensD, lensX, lensY,
    windowPocket, pocketD, pocketDepth, grooveW, grooveD,
    bossR, bossOut, bolts,
    innerL, innerW, outerL, outerW, height,
    boardX, boardY, boardZ,
  };
}

function camCaseSealed(k: Kernel, v: Values): Manifold {
  const L = camCaseSealedLayout(v);
  const r = L.wall + 1.5;
  const parts: Manifold[] = [];

  const bodyFootprint = () => roundedRect(k, 0, 0, L.outerL, L.outerW, r);
  const addBosses = (solid: Manifold, h: number) => {
    const pieces: Manifold[] = [];
    for (const [bx, by] of L.bolts) {
      pieces.push(k.Manifold.cylinder(h, L.bossR, L.bossR, SEG).translate([bx, by, 0]));
      const cx = bx < L.outerL / 2 ? bx : L.outerL - L.wall;
      const cy = by < L.outerW / 2 ? by : L.outerW - L.wall;
      const wx = bx < L.outerL / 2 ? L.wall - bx + L.bossR : bx - (L.outerL - L.wall) + L.bossR;
      const wy = by < L.outerW / 2 ? L.wall - by + L.bossR : by - (L.outerW - L.wall) + L.bossR;
      pieces.push(box(k, bx < L.outerL / 2 ? bx : cx, by < L.outerW / 2 ? by : cy, 0, Math.max(L.bossR, wx - L.bossR), Math.max(L.bossR, wy - L.bossR), h));
    }
    return solid.add(k.Manifold.union(pieces));
  };

  // Base: thick rounded box with full-height corner bolt bosses (zero overhangs).
  let base = addBosses(bodyFootprint().extrude(L.height), L.height);
  base = base.subtract(roundedRect(k, L.wall, L.wall, L.innerL, L.innerW, 1).extrude(L.height).translate([0, 0, L.floor]));
  if (on(v, "cornerRest")) {
    // Four corner posts, for a board with parts underneath and pins close to one end.
    const reach = 4;
    const d = L.boardY + reach - L.wall + 0.5;
    for (const x0 of [L.boardX - L.c, L.boardX + L.length - CORNER_REST]) {
      for (const y0 of [L.wall - 0.5, L.outerW - L.wall + 0.5 - d]) base = base.add(box(k, x0, y0, L.floor - 0.01, CORNER_REST + L.c, d, L.under + 0.01));
    }
  } else {
    base = addCamRest(k, base, L);
  }
  base = addBoardStops(k, base, L);
  // Continuous O-ring / silicone gasket groove around the top rim of the wall.
  const gHalf = L.grooveW / 2;
  const gOuter = roundedRect(k, L.wall / 2 - gHalf, L.wall / 2 - gHalf, L.outerL - L.wall + L.grooveW, L.outerW - L.wall + L.grooveW, 2);
  const gInner = roundedRect(k, L.wall / 2 + gHalf, L.wall / 2 + gHalf, L.outerL - L.wall - L.grooveW, L.outerW - L.wall - L.grooveW, 1);
  base = base.subtract(gOuter.subtract(gInner).extrude(L.grooveD + 1).translate([0, 0, L.height - L.grooveD]));
  // Self-tapping M3 pilot holes in the four corner bosses.
  for (const [bx, by] of L.bolts) {
    base = base.subtract(zHole(k, bx, by, 2.6, Math.max(L.floor, L.height - 12), L.height + 1));
  }
  // Round cable-gland hole on the USB end wall (a PG7 thread is 12.5 mm).
  base = base.subtract(k.Manifold.cylinder(L.wall + 4, L.glandHole / 2, L.glandHole / 2, SEG).rotate([0, 90, 0]).translate([-2, L.outerW / 2, L.glandZ]));
  // Optional mounting tabs on both ends matching the 10 mm M3 grid.
  if (on(v, "tabs")) {
    const span = Math.ceil((L.outerL + 2 * (L.bossOut + L.bossR) + 6) / 10) * 10;
    const x0 = (L.outerL - span) / 2;
    for (const hx of [x0, x0 + span]) {
      const left = hx < L.outerL / 2;
      const xa = left ? hx - 5 : L.outerL - 5;
      const xb = left ? 5 : hx + 5;
      base = base.add(roundedRect(k, xa, L.outerW / 2 - 6, xb - xa, 12, 3).extrude(L.floor));
    }
    for (const hx of [x0, x0 + span]) base = base.subtract(zHole(k, hx, L.outerW / 2, 3.4, -1, L.floor + 2));
  }
  parts.push(base);

  // Lid, printed outside face down next to the base. Inside pocket for a clear lens disc faces up.
  const ly = L.outerW + 2 * (L.bossOut + L.bossR) + 6;
  let lid = addBosses(bodyFootprint().extrude(L.lidT), L.lidT);
  // M3 clearance holes in the four corners.
  for (const [bx, by] of L.bolts) lid = lid.subtract(zHole(k, bx, by, 3.4, -1, L.lidT + 1));
  // Through-hole for the camera lens.
  lid = lid.subtract(k.Manifold.cylinder(L.lidT + 2, L.lensD / 2, L.lensD / 2, SEG).translate([L.lensX, L.lensY, -1]));
  // Inside circular recess for a clear acrylic/glass disc sealed with silicone.
  lid = lid.subtract(k.Manifold.cylinder(L.pocketDepth + 1, L.pocketD / 2, L.pocketD / 2, SEG).translate([L.lensX, L.lensY, L.lidT - L.pocketDepth]));
  parts.push(lid.translate([0, ly, 0]));
  return k.Manifold.union(parts);
}

// --- Weather-resistant (sealed) board case -------------------------------------

/** Every measurement of the gasketed, bolted ESP32 board case. */
export function boardCaseSealedLayout(v: Values) {
  const length = num(v, "length");
  const width = num(v, "width");
  const rows = num(v, "rows");
  const c = num(v, "clearance");
  const wall = num(v, "wall");
  const floor = 3.2;
  const lidT = 3.2;
  const under = num(v, "under");
  const plugRoom = num(v, "plugRoom");
  const above = Math.max(num(v, "above"), 10);
  const glandHole = num(v, "glandHole");
  const twoGlands = on(v, "twoGlands");
  const grooveW = 2.0;
  const grooveD = 1.2;
  const bossR = 5.2;
  const bossOut = 1.8;
  const farRoom = twoGlands ? FAR_ROOM : 0;
  const innerL = plugRoom + length + 2 * c + farRoom;
  const innerW = Math.max(width + 2 * c, NUT_ROOM);
  const outerL = innerL + 2 * wall;
  const outerW = innerW + 2 * wall;
  const minHForGland = floor + glandHole + 7.2;
  const height = Math.max(floor + under + PCB + above, minHForGland);
  const boardX = wall + plugRoom + c;
  const boardY = (outerW - width) / 2;
  const boardZ = floor + under;
  const railW = Math.max(4, rows - 2 * (1.27 + 1.0));
  const glandZ = glandHeight(floor, height, glandHole, boardZ);
  const bolts: [number, number][] = [];
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      bolts.push([outerL / 2 + sx * (outerL / 2 + bossOut), outerW / 2 + sy * (outerW / 2 + bossOut)]);
    }
  }
  return {
    length, width, rows, c, wall, floor, lidT, under, above, plugRoom,
    glandHole, glandZ, twoGlands, grooveW, grooveD,
    bossR, bossOut, bolts,
    innerL, innerW, outerL, outerW, height,
    boardX, boardY, boardZ, railW,
  };
}

function addCornerBosses(k: Kernel, solid: Manifold, outerL: number, outerW: number, wall: number, bolts: [number, number][], bossR: number, h: number): Manifold {
  const pieces: Manifold[] = [];
  for (const [bx, by] of bolts) {
    pieces.push(k.Manifold.cylinder(h, bossR, bossR, SEG).translate([bx, by, 0]));
    const cx = bx < outerL / 2 ? bx : outerL - wall;
    const cy = by < outerW / 2 ? by : outerW - wall;
    const wx = bx < outerL / 2 ? wall - bx + bossR : bx - (outerL - wall) + bossR;
    const wy = by < outerW / 2 ? wall - by + bossR : by - (outerW - wall) + bossR;
    pieces.push(box(k, bx < outerL / 2 ? bx : cx, by < outerW / 2 ? by : cy, 0, Math.max(bossR, wx - bossR), Math.max(bossR, wy - bossR), h));
  }
  return solid.add(k.Manifold.union(pieces));
}

function boardCaseSealed(k: Kernel, v: Values): Manifold {
  const L = boardCaseSealedLayout(v);
  const r = L.wall + 1.5;
  const parts: Manifold[] = [];
  const body = () => roundedRect(k, 0, 0, L.outerL, L.outerW, r);

  let base = addCornerBosses(k, body().extrude(L.height), L.outerL, L.outerW, L.wall, L.bolts, L.bossR, L.height);
  base = base.subtract(roundedRect(k, L.wall, L.wall, L.innerL, L.innerW, 1).extrude(L.height).translate([0, 0, L.floor]));
  // Hollow rail under the board between its pin rows.
  base = addBoardRest(k, base, String(v.board), L);
  base = addBoardStops(k, base, L);
  // Continuous O-ring / silicone gasket groove around the top rim.
  const gHalf = L.grooveW / 2;
  const gOuter = roundedRect(k, L.wall / 2 - gHalf, L.wall / 2 - gHalf, L.outerL - L.wall + L.grooveW, L.outerW - L.wall + L.grooveW, 2);
  const gInner = roundedRect(k, L.wall / 2 + gHalf, L.wall / 2 + gHalf, L.outerL - L.wall - L.grooveW, L.outerW - L.wall - L.grooveW, 1);
  base = base.subtract(gOuter.subtract(gInner).extrude(L.grooveD + 1).translate([0, 0, L.height - L.grooveD]));
  // Self-tapping M3 pilot holes in the four corner bosses.
  for (const [bx, by] of L.bolts) base = base.subtract(zHole(k, bx, by, 2.6, Math.max(L.floor, L.height - 12), L.height + 1));
  // PG7 cable gland hole on the USB end (and optional second gland on the far end for a probe cable).
  base = base.subtract(k.Manifold.cylinder(L.wall + 4, L.glandHole / 2, L.glandHole / 2, SEG).rotate([0, 90, 0]).translate([-2, L.outerW / 2, L.glandZ]));
  if (L.twoGlands) {
    base = base.subtract(k.Manifold.cylinder(L.wall + 4, L.glandHole / 2, L.glandHole / 2, SEG).rotate([0, 90, 0]).translate([L.outerL - L.wall - 2, L.outerW / 2, L.glandZ]));
  }
  // Optional mounting tabs on both ends matching the 10 mm M3 grid.
  if (on(v, "tabs")) {
    const span = Math.ceil((L.outerL + 2 * (L.bossOut + L.bossR) + 6) / 10) * 10;
    const x0 = (L.outerL - span) / 2;
    for (const hx of [x0, x0 + span]) {
      const left = hx < L.outerL / 2;
      const xa = left ? hx - 5 : L.outerL - 5;
      const xb = left ? 5 : hx + 5;
      base = base.add(roundedRect(k, xa, L.outerW / 2 - 6, xb - xa, 12, 3).extrude(L.floor));
    }
    for (const hx of [x0, x0 + span]) base = base.subtract(zHole(k, hx, L.outerW / 2, 3.4, -1, L.floor + 2));
  }
  parts.push(base);

  // Solid lid with 4 corner M3 clearance holes, printed flat.
  const ly = L.outerW + 2 * (L.bossOut + L.bossR) + 6;
  let lid = addCornerBosses(k, body().extrude(L.lidT), L.outerL, L.outerW, L.wall, L.bolts, L.bossR, L.lidT);
  for (const [bx, by] of L.bolts) lid = lid.subtract(zHole(k, bx, by, 3.4, -1, L.lidT + 1));
  parts.push(lid.translate([0, ly, 0]));
  return k.Manifold.union(parts);
}

// --- Weather-resistant (sealed) e-paper case -----------------------------------

/** Every measurement of the gasketed, bolted e-paper case. */
export function epaperCaseSealedLayout(v: Values) {
  const length = num(v, "length");
  const width = num(v, "width");
  const rows = num(v, "rows");
  const c = num(v, "clearance");
  const wall = num(v, "wall");
  const floor = 3.2;
  const lidT = 3.2;
  const under = num(v, "under");
  const plugRoom = num(v, "plugRoom");
  const above = Math.max(num(v, "above"), 20);
  const panelLength = num(v, "panelLength");
  const panelWidth = num(v, "panelWidth");
  const windowLength = num(v, "windowLength");
  const windowWidth = num(v, "windowWidth");
  const windowOffset = num(v, "windowOffset");
  const windowRise = num(v, "windowRise");
  const glandHole = num(v, "glandHole");
  const twoGlands = on(v, "twoGlands");
  const pocketDepth = 1.6;
  const grooveW = 2.0;
  const grooveD = 1.2;
  const bossR = 5.2;
  const bossOut = 1.8;
  const farRoom = twoGlands ? FAR_ROOM : 0;
  const innerL = Math.max(plugRoom + length + 2 * c + farRoom, panelLength + 2);
  const innerW = Math.max(width + 2 * c, panelWidth + 2);
  const outerL = innerL + 2 * wall;
  const outerW = innerW + 2 * wall;
  const minHForGland = floor + glandHole + 7.2;
  const height = Math.max(floor + under + PCB + above, minHForGland);
  const boardX = outerL - wall - farRoom - c - length; // any length to spare goes to the plug
  const boardY = (outerW - width) / 2;
  const boardZ = floor + under;
  const railW = Math.max(4, rows - 2 * (1.27 + 1.0));
  const panelX = outerL / 2;
  const panelY = outerW / 2;
  const maxWinL = Math.max(10, innerL - 6);
  const maxWinW = Math.max(10, innerW - 6);
  const winL = Math.min(windowLength, maxWinL);
  const winW = Math.min(windowWidth, maxWinW);
  const winMaxShift = Math.max(0, (maxWinL - winL) / 2);
  const winX = panelX - Math.max(-winMaxShift, Math.min(winMaxShift, windowOffset));
  // The lid is printed face down, so up on the closed case is toward low y here.
  const winMaxRise = Math.max(0, (maxWinW - winW) / 2);
  const winY = panelY - Math.max(-winMaxRise, Math.min(winMaxRise, windowRise));
  const pocketL = Math.min(winL + 4, innerL - 2);
  const pocketW = Math.min(winW + 4, innerW - 2);
  const glandZ = glandHeight(floor, height, glandHole, boardZ);
  const bolts: [number, number][] = [];
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      bolts.push([outerL / 2 + sx * (outerL / 2 + bossOut), outerW / 2 + sy * (outerW / 2 + bossOut)]);
    }
  }
  return {
    length, width, rows, c, wall, floor, lidT, under, above, plugRoom,
    panelLength, panelWidth, windowLength, windowWidth, windowOffset,
    winL, winW, winX, winY, pocketL, pocketW, pocketDepth,
    glandHole, glandZ, twoGlands, grooveW, grooveD,
    bossR, bossOut, bolts,
    innerL, innerW, outerL, outerW, height,
    boardX, boardY, boardZ, railW, panelX, panelY,
  };
}

function epaperCaseSealed(k: Kernel, v: Values): Manifold {
  const L = epaperCaseSealedLayout(v);
  const r = L.wall + 1.5;
  const parts: Manifold[] = [];
  const body = () => roundedRect(k, 0, 0, L.outerL, L.outerW, r);

  let base = addCornerBosses(k, body().extrude(L.height), L.outerL, L.outerW, L.wall, L.bolts, L.bossR, L.height);
  base = base.subtract(roundedRect(k, L.wall, L.wall, L.innerL, L.innerW, 1).extrude(L.height).translate([0, 0, L.floor]));
  base = addBoardRest(k, base, String(v.board), L);
  base = addBoardStops(k, base, L);
  // Continuous O-ring / silicone gasket groove around the top rim.
  const gHalf = L.grooveW / 2;
  const gOuter = roundedRect(k, L.wall / 2 - gHalf, L.wall / 2 - gHalf, L.outerL - L.wall + L.grooveW, L.outerW - L.wall + L.grooveW, 2);
  const gInner = roundedRect(k, L.wall / 2 + gHalf, L.wall / 2 + gHalf, L.outerL - L.wall - L.grooveW, L.outerW - L.wall - L.grooveW, 1);
  base = base.subtract(gOuter.subtract(gInner).extrude(L.grooveD + 1).translate([0, 0, L.height - L.grooveD]));
  for (const [bx, by] of L.bolts) base = base.subtract(zHole(k, bx, by, 2.6, Math.max(L.floor, L.height - 12), L.height + 1));
  base = base.subtract(k.Manifold.cylinder(L.wall + 4, L.glandHole / 2, L.glandHole / 2, SEG).rotate([0, 90, 0]).translate([-2, L.outerW / 2, L.glandZ]));
  if (L.twoGlands) {
    base = base.subtract(k.Manifold.cylinder(L.wall + 4, L.glandHole / 2, L.glandHole / 2, SEG).rotate([0, 90, 0]).translate([L.outerL - L.wall - 2, L.outerW / 2, L.glandZ]));
  }
  if (on(v, "tabs")) {
    const span = Math.ceil((L.outerL + 2 * (L.bossOut + L.bossR) + 6) / 10) * 10;
    const x0 = (L.outerL - span) / 2;
    for (const hx of [x0, x0 + span]) {
      const left = hx < L.outerL / 2;
      const xa = left ? hx - 5 : L.outerL - 5;
      const xb = left ? 5 : hx + 5;
      base = base.add(roundedRect(k, xa, L.outerW / 2 - 6, xb - xa, 12, 3).extrude(L.floor));
    }
    for (const hx of [x0, x0 + span]) base = base.subtract(zHole(k, hx, L.outerW / 2, 3.4, -1, L.floor + 2));
  }
  parts.push(base);

  // Lid, printed outer face down so the inside clear-acrylic pocket faces UP (no supports).
  const ly = L.outerW + 2 * (L.bossOut + L.bossR) + 6;
  let lid = addCornerBosses(k, body().extrude(L.lidT), L.outerL, L.outerW, L.wall, L.bolts, L.bossR, L.lidT);
  for (const [bx, by] of L.bolts) lid = lid.subtract(zHole(k, bx, by, 3.4, -1, L.lidT + 1));
  lid = lid.subtract(roundedRect(k, L.winX - L.winL / 2, L.winY - L.winW / 2, L.winL, L.winW, 1).extrude(L.lidT + 2).translate([0, 0, -1]));
  lid = lid.subtract(roundedRect(k, L.winX - L.pocketL / 2, L.winY - L.pocketW / 2, L.pocketL, L.pocketW, 1.5).extrude(L.pocketDepth + 1).translate([0, 0, L.lidT - L.pocketDepth]));
  parts.push(lid.translate([0, ly, 0]));
  return k.Manifold.union(parts);
}

// --- E-paper case ---------------------------------------------------------------

/** Every measurement of an e-paper case, worked out once and shared with the tests. */
export function epaperCaseLayout(v: Values) {
  const length = num(v, "length");
  const width = num(v, "width");
  const rows = num(v, "rows");
  const c = num(v, "clearance");
  const wall = num(v, "wall");
  const floor = 2;
  const fit = num(v, "fit");
  const under = num(v, "under");
  const above = Math.max(num(v, "above"), 20);
  const panelLength = num(v, "panelLength");
  const panelWidth = num(v, "panelWidth");
  const windowLength = num(v, "windowLength");
  const windowWidth = num(v, "windowWidth");
  const windowOffset = num(v, "windowOffset");
  const windowRise = num(v, "windowRise");
  const holeX = num(v, "holeX");
  const holeY = num(v, "holeY");
  const probeSlot = on(v, "probeSlot");
  const wireRoom = num(v, "wireRoom"); // beside the display, for plugs that leave it at the end
  const innerL = Math.max(length + 2 * c, panelLength + 2 * (LIP + fit + 1) + wireRoom);
  const innerW = Math.max(width + 2 * c, panelWidth + 2 * (LIP + fit + 1));
  const outerL = innerL + 2 * wall;
  const outerW = innerW + 2 * wall;
  const height = floor + under + PCB + above;
  const boardX = wall + c;
  const boardY = (outerW - width) / 2;
  const boardZ = floor + under;
  const railW = Math.max(4, rows - 2 * (1.27 + 1.0));
  const panelX = (outerL - wireRoom) / 2;
  const panelY = outerW / 2;
  const maxWinL = Math.max(10, innerL - wireRoom - 2 * (LIP + fit + 1.5));
  const maxWinW = Math.max(10, innerW - 2 * (LIP + fit + 1.5));
  const winL = Math.min(windowLength, maxWinL);
  const winW = Math.min(windowWidth, maxWinW);
  const winMaxShift = Math.max(0, (maxWinL - winL) / 2);
  const winX = panelX - Math.max(-winMaxShift, Math.min(winMaxShift, windowOffset));
  // The lid is printed face down, so up on the closed case is toward low y here.
  const winMaxRise = Math.max(0, (maxWinW - winW) / 2);
  const winY = panelY - Math.max(-winMaxRise, Math.min(winMaxRise, windowRise));
  return {
    length, width, rows, c, wall, floor, fit, under, above,
    panelLength, panelWidth, windowLength, windowWidth, windowOffset,
    winL, winW, winX, winY, holeX, holeY, probeSlot, wireRoom,
    innerL, innerW, outerL, outerW, height,
    boardX, boardY, boardZ, railW, panelX, panelY,
  };
}

function epaperCase(k: Kernel, v: Values): Manifold {
  const L = epaperCaseLayout(v);
  const board = CASE_BOARDS[String(v.board)] ?? CASE_BOARDS.custom;
  const r = L.wall + 1.5;
  const parts: Manifold[] = [];

  // Base: a rounded box with the cavity cut out.
  let base = roundedRect(k, 0, 0, L.outerL, L.outerW, r).extrude(L.height);
  base = base.subtract(roundedRect(k, L.wall, L.wall, L.innerL, L.innerW, 1).extrude(L.height).translate([0, 0, L.floor]));
  // Hollow rail under the ESP32 board, between the header rows.
  base = addBoardRest(k, base, String(v.board), L);
  // USB plug openings in the left end wall.
  const usbZ = L.boardZ + PCB + 1.6;
  for (const u of board.usb) {
    const w = Math.min(u.w, L.innerW - 2);
    base = base.subtract(xOpening(k, -1, L.wall + 1, L.outerW / 2 + u.y, usbZ, w, u.h ?? USB_H, 2));
  }
  // DS18B20 probe cable slot in the far end wall.
  if (L.probeSlot) {
    const h = Math.max(5, Math.min(8, L.under - 3));
    const w = Math.min(L.innerW - 4, 10);
    base = base.subtract(xOpening(k, L.outerL - L.wall - 1, L.outerL + 1, L.outerW / 2, L.floor + 1.5 + h / 2, w, h, 2));
  }
  // Vents along both long walls, above the board.
  if (on(v, "vents")) {
    const z = L.boardZ + PCB + Math.min(L.above, 12) / 2 + 0.5;
    const h = Math.max(1.5, Math.min(2, L.above - 4));
    for (let x = L.wall + 8; x + 6 < L.outerL - L.wall - 6; x += 5) {
      for (const [y0, y1] of [[-1, L.wall + 1], [L.outerW - L.wall - 1, L.outerW + 1]]) {
        base = base.subtract(box(k, x, y0, z - h / 2, 2, y1 - y0, h));
      }
    }
  }
  // Mounting tabs on both ends, matching the 10 mm M3 grid.
  if (on(v, "tabs")) {
    const span = Math.ceil((L.outerL + 8) / 10) * 10;
    const x0 = (L.outerL - span) / 2;
    for (const hx of [x0, x0 + span]) {
      const left = hx < L.outerL / 2;
      const xa = left ? hx - 5 : L.outerL - 5;
      const xb = left ? 5 : hx + 5;
      base = base.add(roundedRect(k, xa, L.outerW / 2 - 6, xb - xa, 12, 3).extrude(3));
    }
    for (const hx of [x0, x0 + span]) base = base.subtract(zHole(k, hx, L.outerW / 2, 3.4));
  }
  // Optional wall-mount keyhole ears along the top edge (printed flat, zero supports).
  const wallMount = on(v, "wallMount");
  if (wallMount) {
    const earW = 16;
    const earH = 16;
    const earT = 3;
    for (const ex of [L.outerL * 0.25, L.outerL * 0.75]) {
      base = base.add(roundedRect(k, ex - earW / 2, L.outerW - 3, earW, earH + 3, 4).extrude(earT));
      // Keyhole: wide entry circle for screw head, narrow slot going upward to lock onto the shaft.
      base = base.subtract(zHole(k, ex, L.outerW + 4.5, 7.6, -1, earT + 1));
      base = base.subtract(zSlot(k, ex, L.outerW + 7.5, 4.0, 9, "y", -1, earT + 1));
    }
  }
  parts.push(base);

  // Lid, printed outside face down next to the base. Flipped over, its lip drops into the base.
  const ly = L.outerW + (wallMount ? 24 : 8);
  let lid = roundedRect(k, 0, 0, L.outerL, L.outerW, r).extrude(2);
  const lipOuter = roundedRect(k, L.wall + L.fit, L.wall + L.fit, L.innerL - 2 * L.fit, L.innerW - 2 * L.fit, 1);
  const lipInner = roundedRect(k, L.wall + L.fit + LIP, L.wall + L.fit + LIP, L.innerL - 2 * (L.fit + LIP), L.innerW - 2 * (L.fit + LIP), 0.5);
  lid = lid.add(lipOuter.subtract(lipInner).extrude(LIP_H).translate([0, 0, 2 - 0.01]));
  // Viewing window for the 2.9 inch e-paper active area.
  lid = lid.subtract(roundedRect(k, L.winX - L.winL / 2, L.winY - L.winW / 2, L.winL, L.winW, 1).extrude(10).translate([0, 0, -1]));
  // Four M2 mounting holes for the e-paper module PCB.
  if (L.holeX > 0 && L.holeY > 0) {
    const maxHX = L.innerL - 2 * (L.fit + LIP + 1.5);
    const maxHY = L.innerW - 2 * (L.fit + LIP + 1.5);
    const hx = Math.min(L.holeX, maxHX);
    const hy = Math.min(L.holeY, maxHY);
    if (hx > 10 && hy > 10) {
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          lid = lid.subtract(zHole(k, L.panelX + (sx * hx) / 2, L.panelY + (sy * hy) / 2, 2.3));
        }
      }
    }
  }
  // Stops that keep the display out of the wire room, open in the middle for its plug.
  if (L.wireRoom > 4) {
    const x = L.panelX + L.panelLength / 2 + 0.5;
    const edge = L.wall + L.fit + 0.5;
    const reach = L.outerW / 2 - Math.min(10, L.panelWidth / 2 - 2) - edge;
    for (const y of [edge, L.outerW - edge - reach]) lid = lid.add(box(k, x, y, 2 - 0.01, 2, reach, 8));
  }
  parts.push(lid.translate([0, ly, 0]));
  return k.Manifold.union(parts);
}

// --- Robot plates: TT motors, wheel wells, 10 mm grid ----------------------------

/** Every measurement of a plate with two TT motors under it, shared with the tests. */
export function motorLayout(v: Values, length: number, width: number, axleX: number) {
  const mW = num(v, "motorWidth");
  const mH = num(v, "motorHeight");
  const mL = num(v, "motorLength");
  const inset = num(v, "axleInset");
  const R = num(v, "wheel") / 2;
  const g = mW / 2 + 0.3; // half the gap between the rails
  const motorY = width / 2 - (g + 8); // centre line of each motor, from the plate's middle
  const rear = axleX - inset; // gearbox end of the motor
  const front = rear + mL;
  const well = R + 3; // half the length of the wheel well
  const deck = R + mH / 2; // height of the plate's underside above the floor
  return { mW, mH, mL, inset, R, g, motorY, rear, front, well, deck, axleX };
}

/**
 * A plate in the XY plane, centred on the origin, `t` thick. Features that hang
 * under the plate in use (motor rails, the skid) point up here: print it as it
 * comes and turn it over.
 */
function motorPlate(k: Kernel, v: Values, o: { length: number; width: number; axleX: number; skid: boolean; corners: boolean }): Manifold {
  const t = num(v, "thickness");
  const M = motorLayout(v, o.length, o.width, o.axleX);
  let plate = roundedRect(k, -o.length / 2, -o.width / 2, o.length, o.width, 8).extrude(t);
  const cut: Manifold[] = [];
  const keepOut: ((x: number, y: number) => boolean)[] = [];

  for (const side of [-1, 1]) {
    const my = side * M.motorY;
    // Rails either side of the motor, 4 mm tall, and a stop at the front end.
    const railH = 4;
    for (const s of [-1, 1]) {
      const y0 = s > 0 ? my + M.g : my - M.g - 3;
      plate = plate.add(box(k, M.rear + 3, y0, t - 0.01, M.mL - 3, 3, railH + 0.01));
    }
    plate = plate.add(box(k, M.front + 0.3, my - M.g - 3, t - 0.01, 3, 2 * M.g + 6, railH + 0.01));
    // Zip tie slots either side of the motor, ahead of the wheel well.
    const slotXs = [M.front - 8, Math.max(M.axleX + M.well + 5, M.front - 24)].filter((x, i, a) => i === 0 || Math.abs(x - a[0]) > 8);
    for (const sx of slotXs) for (const s of [-1, 1]) cut.push(zSlot(k, sx, my + s * (M.g + 5), 2.2, 4.5, "x"));
    // Wheel well: no plate between the motor's outer face and the edge, beside the wheel.
    const wy0 = side > 0 ? my + M.g : -o.width / 2 - 1;
    const wy1 = side > 0 ? o.width / 2 + 1 : my - M.g;
    cut.push(box(k, M.axleX - M.well, wy0, -1, 2 * M.well, wy1 - wy0, 50));
    keepOut.push((x, y) => x > M.rear - 4 && x < M.front + 8 && Math.abs(y - my) < M.g + 9);
    keepOut.push((x, y) => Math.abs(x - M.axleX) < M.well + 4 && side * y > M.motorY);
  }

  if (o.skid) {
    // A skid at the front: a post with a round foot, as tall as the axle is high plus half the motor.
    const sx = o.length / 2 - 15;
    const rad = 7;
    plate = plate.add(k.Manifold.cylinder(M.deck - rad, rad, rad, SEG).translate([sx, 0, t - 0.01]));
    plate = plate.add(k.Manifold.sphere(rad, SEG).translate([sx, 0, t + M.deck - rad]));
    keepOut.push((x, y) => Math.hypot(x - sx, y) < rad + 4);
  }

  const corners: [number, number][] = [];
  if (o.corners) {
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) corners.push([sx * (o.length / 2 - 6), sy * (o.width / 2 - 6)]);
    for (const [x, y] of corners) cut.push(zHole(k, x, y, 3.4));
    keepOut.push((x, y) => corners.some(([cx, cy]) => Math.hypot(x - cx, y - cy) < 8));
  }

  // The 10 mm grid of M3 holes for standoffs, boards, battery holders and zip ties.
  for (let x = -Math.floor(o.length / 20) * 10; x <= o.length / 2 - 6; x += 10) {
    for (let y = -Math.floor(o.width / 20) * 10; y <= o.width / 2 - 6; y += 10) {
      if (Math.abs(x) > o.length / 2 - 6 || Math.abs(y) > o.width / 2 - 6) continue;
      if (keepOut.some((f) => f(x, y))) continue;
      cut.push(zHole(k, x, y, 3.4, -1, t + 1));
    }
  }
  return plate.subtract(k.Manifold.union(cut));
}

const motorParams = (): Param[] => [
  { key: "wheel", kind: "number", value: 65, min: 40, max: 90, step: 0.5 },
  { key: "motorLength", kind: "number", value: 70, min: 55, max: 80, step: 0.5 },
  { key: "motorWidth", kind: "number", value: 22.5, min: 18, max: 28, step: 0.1 },
  { key: "motorHeight", kind: "number", value: 18.8, min: 15, max: 25, step: 0.1 },
  { key: "axleInset", kind: "number", value: 11, min: 6, max: 20, step: 0.5 },
];

// --- Sensor mounts --------------------------------------------------------------

/**
 * HC-SR04 bracket, printed with its face on the bed. In use the face stands
 * up at the front of the car, the foot bolts to the deck behind it, and the
 * module sits behind the face with its transducers through the holes,
 * pins pointing up.
 */
export function sonarLayout(v: Values) {
  const t = num(v, "thickness");
  const hole = num(v, "hole");
  const spacing = num(v, "spacing");
  const centre = num(v, "centre");
  const width = Math.max(52, spacing + hole + 8);
  const faceH = t + centre + hole / 2 + 4;
  return { t, hole, spacing, centre, width, faceH, foot: num(v, "foot") };
}

function sonarBracket(k: Kernel, v: Values): Manifold {
  const S = sonarLayout(v);
  // Face in XY (Y is height above the deck in use), thickness along Z.
  const face = roundedRect(k, -S.width / 2, 0, S.width, S.faceH, 3).extrude(S.t);
  // Foot along the bottom edge, standing up here; in use it lies on the deck.
  const foot = box(k, -S.width / 2, 0, 0, S.width, S.t, S.t + S.foot);
  let part = face.add(foot);
  // Gussets at both ends: triangles in the YZ plane, 3 mm thick.
  const g = Math.min(12, S.foot - 2, S.faceH - S.t - 2);
  const tri = k.CrossSection.ofPolygons([[[0, 0], [g, 0], [0, g]]]);
  for (const x of [-S.width / 2, S.width / 2 - 3]) part = part.add(alongX(tri.translate([S.t - 0.01, S.t - 0.01]), x, x + 3));
  // Transducer holes.
  for (const s of [-1, 1]) part = part.subtract(k.Manifold.cylinder(S.t + 2, S.hole / 2, S.hole / 2, 64).translate([(s * S.spacing) / 2, S.t + S.centre, -1]));
  // Slots in the foot, 30 mm apart to suit the 10 mm grid, 8 mm long to slide the bracket.
  for (const s of [-1, 1]) part = part.subtract(yOpening(k, -1, S.t + 1, s * 15, S.t + S.foot / 2 + 1, 3.4, 8, 1.7));
  return part;
}

/**
 * Line sensor mount: a bar that bolts under the front of the chassis plate
 * (holes 40 mm apart, on the grid) with two tabs hanging down. Each TCRT5000
 * module bolts to a tab through a slot, so its height above the floor can be
 * set. Printed bar down, tabs up.
 */
export function lineLayout(v: Values) {
  return { spacing: num(v, "spacing"), drop: num(v, "drop"), bar: 4, tabW: 10, tabT: 3, length: Math.max(60, num(v, "spacing") + 22), depth: 14 };
}

function lineMount(k: Kernel, v: Values): Manifold {
  const L = lineLayout(v);
  let part = roundedRect(k, -L.length / 2, 0, L.length, L.depth, 3).extrude(L.bar);
  for (const s of [-1, 1]) {
    const x = (s * L.spacing) / 2;
    part = part.add(box(k, x - L.tabW / 2, 0, L.bar - 0.01, L.tabW, L.tabT, L.drop + 0.01));
    // Slot through the tab, running down its length, so the module's height can be set.
    const len = Math.max(3.4, L.drop - 5);
    part = part.subtract(yOpening(k, -1, L.tabT + 1, x, L.bar + 3 + len / 2, 3.4, len, 1.7));
  }
  for (const s of [-1, 1]) part = part.subtract(zHole(k, s * 20, L.depth / 2 + 1.5, 3.4));
  return part;
}

/** The balance base puts its axle as near the middle as the motor allows, so the wheels sit under the frame. */
export const balanceAxleX = (v: Values) => {
  const length = num(v, "length");
  return Math.max(-length / 2 + num(v, "axleInset") + 4, num(v, "axleInset") - num(v, "motorLength") / 2);
};

// --- Servo mounts: SG90 pan and tilt ------------------------------------------------

/**
 * Every measurement of the pan and tilt mount, shared with the tests. The servo
 * is an SG90 class micro servo: `tabZ` is the underside of its mounting tabs
 * above the bottom of its body, and the output shaft sits off-centre, 5.9 mm
 * from one end. Pieces lie side by side on the bed, each centred on x = 0.
 */
export function servoLayout(v: Values) {
  const l = num(v, "bodyLength");
  const w = num(v, "bodyWidth");
  const tabZ = num(v, "tabHeight");
  const holes = num(v, "holeSpacing");
  const c = num(v, "clearance");
  const tilt = on(v, "tilt");
  const t = 3;
  const body = { h: 22.5, tabT: 2.5, tabL: holes + 4.7, shaftX: l / 2 - 5.9 };
  // Pan base: a plate with two side walls and a bridge under each tab.
  const wallY = w / 2 + c; // inner face of each side wall
  const reach = Math.max(holes / 2 + 3, l / 2 + c + 3); // the walls' ends
  const base = { l: Math.max(56, 2 * reach + 12), w: 36, bridge: 4, bolts: [20, 10] as [number, number] };
  // Tilt bracket: a wall the tilt servo goes through, printed flat, with a foot
  // standing up from one edge that screws to the pan servo's horn.
  const wallW = Math.max(30, w + 2 * c + 12);
  const winY0 = t + 4 + holes / 2 - (l / 2 + c); // the window's lower edge, above the foot
  const winYc = t + 4 + holes / 2;
  const wallH = winYc + holes / 2 + 4;
  const foot = 30;
  const tiltY = base.w / 2 + 8; // where the bracket sits on the bed
  // Head plate: screws to the last horn; holes for the Sharp IR sensor and the 10 mm grid.
  const head = { l: 50, w: 24, sharp: 37 };
  const headY = (tilt ? tiltY + wallH : base.w / 2) + 8 + head.w / 2;
  return { l, w, tabZ, holes, c, tilt, t, body, wallY, reach, base, wallW, winY0, winYc, wallH, foot, tiltY, head, headY };
}

/** A hole for the horn's hub screw, and a slot either side for the screws through the horn's arm. */
function hornHoles(k: Kernel, x: number, y: number, z0: number, z1: number, along: "x" | "y"): Manifold {
  const out = [zHole(k, x, y, 7, z0, z1)];
  for (const s of [-1, 1]) out.push(zSlot(k, along === "x" ? x + s * 9 : x, along === "y" ? y + s * 9 : y, 2, 10, along, z0, z1));
  return k.Manifold.union(out);
}

function panTilt(k: Kernel, v: Values): Manifold {
  const S = servoLayout(v);
  const t = S.t;
  const parts: Manifold[] = [];

  // Pan base. The servo stands on the plate, shaft up, between the walls; its tabs
  // rest on the bridges, and its cable leaves under a bridge.
  let base = roundedRect(k, -S.base.l / 2, -S.base.w / 2, S.base.l, S.base.w, 3).extrude(t);
  for (const s of [-1, 1]) {
    const y0 = s > 0 ? S.wallY : -S.wallY - 3;
    base = base.add(box(k, -S.reach, y0, t - 0.01, 2 * S.reach, 3, S.tabZ + 0.01));
    const x0 = s > 0 ? S.l / 2 + S.c : -S.reach;
    base = base.add(box(k, x0, -S.wallY - 3, t + S.tabZ - S.base.bridge, S.reach - S.l / 2 - S.c, 2 * S.wallY + 6, S.base.bridge));
  }
  for (const s of [-1, 1]) base = base.subtract(zHole(k, (s * S.holes) / 2, 0, 1.8, t + S.tabZ - S.base.bridge - 1));
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) base = base.subtract(zHole(k, sx * S.base.bolts[0], sy * S.base.bolts[1], 3.4));
  parts.push(base);

  if (S.tilt) {
    // The bracket's wall lies on the bed; the servo's body goes through the window,
    // long side up in use, and its tabs screw to the face on the bed.
    let wall = roundedRect(k, -S.wallW / 2, 0, S.wallW, S.wallH, 2).extrude(t);
    wall = wall.subtract(roundedRect(k, -(S.w / 2 + S.c), S.winY0, S.w + 2 * S.c, S.l + 2 * S.c, 1).extrude(t + 2).translate([0, 0, -1]));
    for (const s of [-1, 1]) wall = wall.subtract(zHole(k, 0, S.winYc + (s * S.holes) / 2, 1.8));
    // The foot stands up from the bottom edge; in use it lies on the pan servo's horn.
    let foot = box(k, -S.wallW / 2, 0, 0, S.wallW, t, S.foot);
    const footHoles = [zHole(k, 0, 0, 7, -1, t + 1).rotate([-90, 0, 0]).translate([0, 0, S.foot / 2])];
    for (const s of [-1, 1]) footHoles.push(yOpening(k, -1, t + 1, 0, S.foot / 2 + s * 9, 2, 10, 1));
    foot = foot.subtract(k.Manifold.union(footHoles));
    let bracket = wall.add(foot);
    // Gussets at both sides, clear of the servo's body.
    const g = 12;
    const tri = k.CrossSection.ofPolygons([[[0, 0], [g, 0], [0, g]]]);
    for (const x of [-S.wallW / 2, S.wallW / 2 - 3]) bracket = bracket.add(alongX(tri.translate([t - 0.01, t - 0.01]), x, x + 3));
    parts.push(bracket.translate([0, S.tiltY, 0]));
  }

  // Head plate, for the last horn: what the turret aims, or the IR sensor.
  let head = roundedRect(k, -S.head.l / 2, -S.head.w / 2, S.head.l, S.head.w, 3).extrude(t);
  head = head.subtract(hornHoles(k, 0, 0, -1, t + 1, "x"));
  for (const s of [-1, 1]) head = head.subtract(zHole(k, (s * S.head.sharp) / 2, 0, 3.4));
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) head = head.subtract(zHole(k, sx * 10, sy * 8, 3.4));
  parts.push(head.translate([0, S.headY, 0]));
  return k.Manifold.union(parts);
}

// --- Scale plates: a bar load cell between a base and a platform -------------------------

/**
 * Every measurement of the scale plates, shared with the tests. The bar load
 * cell is centred under the plates: one end is bolted to a pad on the base,
 * the other to a pad under the platform, so the middle (where the strain
 * gauges are) is free to bend.
 */
export function scaleLayout(v: Values) {
  const size = num(v, "size");
  const t = num(v, "thickness");
  const pad = num(v, "pad");
  const cl = num(v, "cellLength");
  const cw = num(v, "cellWidth");
  const spacing = Math.min(num(v, "boltSpacing"), cl / 2 - num(v, "boltInset") - 6);
  const inset = num(v, "boltInset");
  const padL = inset + spacing + 5;
  /** x of the two holes at the base's end of the cell; the platform's are their mirror image. */
  const holesX = [-cl / 2 + inset, -cl / 2 + inset + spacing];
  return { size, t, pad, cl, cw, spacing, inset, padL, holesX, baseHole: num(v, "baseHole"), topHole: num(v, "topHole") };
}

function scalePlate(k: Kernel, v: Values, which: "base" | "top"): Manifold {
  const S = scaleLayout(v);
  const side = which === "base" ? 1 : -1; // the platform's pad is at the other end
  const hole = which === "base" ? S.baseHole : S.topHole;
  let plate = roundedRect(k, -S.size / 2, -S.size / 2, S.size, S.size, 8).extrude(S.t);
  const x0 = side > 0 ? -S.cl / 2 : S.cl / 2 - S.padL;
  plate = plate.add(roundedRect(k, x0, -(S.cw / 2 + 3), S.padL, S.cw + 6, 1).extrude(S.pad + 0.01).translate([0, 0, S.t - 0.01]));
  for (const hx of S.holesX) {
    const x = side * hx;
    plate = plate.subtract(zHole(k, x, 0, hole));
    // Room for the bolt's head in the outside face, which is on the bed.
    plate = plate.subtract(k.Manifold.cylinder(Math.min(3, S.t - 2) + 1, hole / 2 + 2, hole / 2 + 2, HOLE_SEG).translate([x, 0, -1]));
  }
  return plate;
}

const scaleParams = (): Param[] => [
  { key: "size", kind: "number", value: 120, min: 100, max: 200, step: 1 },
  { key: "thickness", kind: "number", value: 6, min: 5, max: 10, step: 0.5 },
  { key: "pad", kind: "number", value: 6, min: 3, max: 12, step: 0.5 },
  { key: "cellLength", kind: "number", value: 80, min: 60, max: 100, step: 0.5 },
  { key: "cellWidth", kind: "number", value: 12.7, min: 10, max: 20, step: 0.1 },
  { key: "boltSpacing", kind: "number", value: 15, min: 8, max: 25, step: 0.5 },
  { key: "boltInset", kind: "number", value: 5, min: 3, max: 10, step: 0.5 },
  { key: "baseHole", kind: "number", value: 4.4, min: 3.4, max: 6.5, step: 0.1 },
  { key: "topHole", kind: "number", value: 5.4, min: 3.4, max: 6.5, step: 0.1 },
];

// --- Display frame: a front for a display module, with a stand ---------------------

/**
 * Every measurement of the display frame, shared with the tests. The defaults
 * are a 16x2 character LCD (HD44780): an 80 x 36 mm board with M3 holes 75 x 31
 * apart, and a metal frame 71 x 24 mm standing about 7 mm off the board's front.
 */
export const LCD1602 = { frame: [71.2, 24.2] as [number, number] };

export function frameLayout(v: Values) {
  const pcb = [num(v, "boardWidth"), num(v, "boardHeight")] as [number, number];
  const holes = [Math.min(num(v, "holesX"), pcb[0] - 2), Math.min(num(v, "holesY"), pcb[1] - 2)] as [number, number];
  const win = [Math.min(num(v, "windowWidth"), pcb[0] - 4), Math.min(num(v, "windowHeight"), pcb[1] - 4)] as [number, number];
  const border = num(v, "border");
  const t = num(v, "thickness");
  const depth = num(v, "depth");
  const outer = [pcb[0] + 2 * border, pcb[1] + 2 * border] as [number, number];
  const legT = Math.min(3, border - 1);
  return { pcb, holes, win, winX: num(v, "windowX"), winY: num(v, "windowY"), border, t, depth, outer, legT, stand: on(v, "stand"), pilot: num(v, "pilot") };
}

function displayFrame(k: Kernel, v: Values): Manifold {
  const F = frameLayout(v);
  // The front, face down on the bed.
  let frame = roundedRect(k, -F.outer[0] / 2, -F.outer[1] / 2, F.outer[0], F.outer[1], 3).extrude(F.t);
  // Posts the board screws to from behind; the screws cut their own thread.
  const posts: Manifold[] = [];
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) posts.push(k.Manifold.cylinder(F.depth + 0.01, 3, 3, SEG).translate([(sx * F.holes[0]) / 2, (sy * F.holes[1]) / 2, F.t - 0.01]));
  frame = frame.add(k.Manifold.union(posts));
  if (F.stand) {
    // A leg at each end, beside the board: it props the frame up, leaning back about 20 degrees.
    const y0 = -F.outer[1] / 2;
    const d = 30;
    const a = Math.min(30, F.outer[1] * 0.7);
    const e = (F.t + d) * Math.tan((20 * Math.PI) / 180);
    const tri = k.CrossSection.ofPolygons([[[y0, F.t - 0.01], [y0 + a, F.t - 0.01], [y0 - e, F.t + d]]]);
    for (const s of [-1, 1]) {
      const x0 = s > 0 ? F.pcb[0] / 2 + 0.5 : -F.pcb[0] / 2 - 0.5 - F.legT;
      frame = frame.add(alongX(tri, x0, x0 + F.legT));
    }
  }
  frame = frame.subtract(roundedRect(k, F.winX - F.win[0] / 2, F.winY - F.win[1] / 2, F.win[0], F.win[1], 1).extrude(F.t + F.depth + 2).translate([0, 0, -1]));
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) frame = frame.subtract(zHole(k, (sx * F.holes[0]) / 2, (sy * F.holes[1]) / 2, F.pilot, F.t + 0.6));
  return frame;
}

// --- Fit test -------------------------------------------------------------------

/**
 * One small print that checks a printer's tolerances before a whole set: a peg
 * and three square pockets 0.1, 0.2 and 0.3 mm bigger each side (the case
 * lid's "fit" setting), marked with one, two and three dots; M3 holes for a
 * bolt (3.4 mm) and for a screw to cut its thread (2.6 mm), an M2 hole for the
 * display screws, and the 16.6 mm transducer hole.
 */
export const FIT_TEST = { peg: 10, gaps: [0.1, 0.2, 0.3], t: 3, w: 76, h: 44, pegH: 8 };
export const fitPocketX = (i: number) => 12 + i * 15;

function fitTest(k: Kernel): Manifold {
  const F = FIT_TEST;
  let plate = roundedRect(k, 0, 0, F.w, F.h, 3).extrude(F.t);
  F.gaps.forEach((g, i) => {
    const side = F.peg + 2 * g;
    plate = plate.subtract(roundedRect(k, fitPocketX(i) - side / 2, 14 - side / 2, side, side, 0.5).extrude(F.t + 2).translate([0, 0, -1]));
    for (let d = 0; d <= i; d++) plate = plate.subtract(k.Manifold.cylinder(1, 0.8, 0.8, 16).translate([fitPocketX(i) - i * 1.5 + d * 3, 4, F.t - 0.8]));
  });
  plate = plate.subtract(zHole(k, 54, 10, 3.4));
  plate = plate.subtract(zHole(k, 54, 22, 2.6));
  plate = plate.subtract(zHole(k, 64, 10, 2.3));
  plate = plate.subtract(k.Manifold.cylinder(F.t + 2, 8.3, 8.3, 64).translate([62, 32, -1]));
  // The peg, beside the plate.
  const peg = roundedRect(k, fitPocketX(0) - F.peg / 2, F.h + 6, F.peg, F.peg, 0.5).extrude(F.pegH);
  return plate.add(peg);
}

// --- Weather radiation shield --------------------------------------------------------

/**
 * A stack of rings that shades a temperature sensor from the sun and rain
 * while air flows through, like a small Stevenson screen. Every piece prints
 * flat with its skirt and posts up; in use they point down, each ring resting
 * on the posts of the one above, all held by three M3 threaded rods.
 */
export function shieldLayout(v: Values) {
  const D = num(v, "diameter");
  const opening = Math.min(num(v, "opening"), D - 30);
  const gap = num(v, "gap");
  const skirt = Math.min(num(v, "skirt"), gap - 4);
  const t = 2;
  const postR = (opening / 2 + D / 2) / 2;
  const posts = [90, 210, 330].map((a) => [postR * Math.cos((a * Math.PI) / 180), postR * Math.sin((a * Math.PI) / 180)] as [number, number]);
  return { D, opening, gap, skirt, t, posts };
}

function shieldPiece(k: Kernel, v: Values, kind: "plate" | "top" | "base"): Manifold {
  const S = shieldLayout(v);
  const R = S.D / 2;
  if (kind === "base") {
    const t = S.t + 2;
    let base = k.CrossSection.circle(R, 96).extrude(t);
    // A tab to screw it to a post or a wall, with two holes for 4 mm wood screws.
    base = base.add(roundedRect(k, -20, -R - 32, 40, 40, 4).extrude(t));
    base = base.subtract(zHole(k, -10, -R - 20, 4.5)).subtract(zHole(k, 10, -R - 20, 4.5));
    base = base.subtract(zHole(k, 0, 0, 10)); // the sensor's cable
    for (const [x, y] of S.posts) base = base.subtract(zHole(k, x, y, 3.4));
    return base;
  }
  let piece = (kind === "top" ? k.CrossSection.circle(R, 96) : k.CrossSection.circle(R, 96).subtract(k.CrossSection.circle(S.opening / 2, 96))).extrude(S.t);
  piece = piece.add(k.CrossSection.circle(R, 96).subtract(k.CrossSection.circle(R - 1.6, 96)).extrude(S.skirt + 0.01).translate([0, 0, S.t - 0.01]));
  for (const [x, y] of S.posts) piece = piece.add(k.Manifold.cylinder(S.gap + 0.01, 4.5, 4.5, SEG).translate([x, y, S.t - 0.01]));
  for (const [x, y] of S.posts) piece = piece.subtract(zHole(k, x, y, 3.4));
  return piece;
}

const shieldParams = (): Param[] => [
  { key: "diameter", kind: "number", value: 100, min: 70, max: 150, step: 1 },
  { key: "opening", kind: "number", value: 50, min: 30, max: 100, step: 1 },
  { key: "gap", kind: "number", value: 16, min: 10, max: 30, step: 0.5 },
  { key: "skirt", kind: "number", value: 10, min: 4, max: 24, step: 0.5 },
];

// --- The parts -------------------------------------------------------------------

const PARTS: PartDef[] = [
  {
    id: "board-case",
    params: [
      {
        key: "board",
        kind: "choice",
        value: "esp32",
        options: Object.keys(CASE_BOARDS),
        presets: Object.fromEntries(Object.entries(CASE_BOARDS).map(([id, b]) => [id, { length: b.length, width: b.width, rows: b.rows }])),
      },
      { key: "length", kind: "number", value: 55, min: 15, max: 120, step: 0.1 },
      { key: "width", kind: "number", value: 28, min: 12, max: 60, step: 0.1 },
      { key: "rows", kind: "number", value: 25.4, min: 7.62, max: 55, step: 0.01 },
      { key: "clearance", kind: "number", value: 0.5, min: 0.1, max: 2, step: 0.1 },
      { key: "under", kind: "number", value: 16, min: 6, max: 40, step: 0.5 },
      { key: "above", kind: "number", value: 12, min: 10, max: 50, step: 0.5 },
      { key: "wall", kind: "number", value: 2, min: 1.2, max: 4, step: 0.1 },
      { key: "fit", kind: "number", value: 0.2, min: 0, max: 0.6, step: 0.05 },
      { key: "oled", kind: "bool", value: false },
      { key: "button", kind: "number", value: 0, min: 0, max: 16, step: 0.5 },
      { key: "joystick", kind: "bool", value: false },
      { key: "stickHole", kind: "number", value: 24, min: 18, max: 26, step: 0.5 },
      { key: "stickDrop", kind: "number", value: 10, min: 4, max: 20, step: 0.5 },
      { key: "wireSlot", kind: "bool", value: true },
      { key: "pinSlots", kind: "bool", value: false },
      { key: "vents", kind: "bool", value: true },
      { key: "tabs", kind: "bool", value: false },
    ],
    make: boardCase,
  },
  {
    id: "epaper-case",
    params: [
      {
        key: "board",
        kind: "choice",
        value: "esp32",
        options: Object.keys(CASE_BOARDS),
        presets: Object.fromEntries(Object.entries(CASE_BOARDS).map(([id, b]) => [id, { length: b.length, width: b.width, rows: b.rows }])),
      },
      { key: "length", kind: "number", value: 55, min: 15, max: 120, step: 0.1 },
      { key: "width", kind: "number", value: 28, min: 12, max: 60, step: 0.1 },
      { key: "rows", kind: "number", value: 25.4, min: 7.62, max: 55, step: 0.01 },
      { key: "clearance", kind: "number", value: 0.5, min: 0.1, max: 2, step: 0.1 },
      { key: "under", kind: "number", value: 16, min: 8, max: 40, step: 0.5 },
      { key: "above", kind: "number", value: 24, min: 20, max: 50, step: 0.5 },
      { key: "wall", kind: "number", value: 2, min: 1.2, max: 4, step: 0.1 },
      { key: "fit", kind: "number", value: 0.2, min: 0, max: 0.6, step: 0.05 },
      { key: "panelLength", kind: "number", value: 89.5, min: 60, max: 140, step: 0.1 },
      { key: "panelWidth", kind: "number", value: 38, min: 25, max: 70, step: 0.1 },
      { key: "windowLength", kind: "number", value: 68.5, min: 40, max: 135, step: 0.1 },
      { key: "windowWidth", kind: "number", value: 30.5, min: 20, max: 60, step: 0.1 },
      { key: "windowOffset", kind: "number", value: 2.5, min: -15, max: 15, step: 0.1 },
      { key: "windowRise", kind: "number", value: 0, min: -10, max: 10, step: 0.1 },
      { key: "holeX", kind: "number", value: 84.5, min: 0, max: 115, step: 0.1 },
      { key: "holeY", kind: "number", value: 33, min: 0, max: 65, step: 0.1 },
      { key: "wireRoom", kind: "number", value: 0, min: 0, max: 30, step: 1 },
      { key: "probeSlot", kind: "bool", value: true },
      { key: "vents", kind: "bool", value: true },
      { key: "tabs", kind: "bool", value: false },
      { key: "wallMount", kind: "bool", value: false },
    ],
    make: epaperCase,
  },
  {
    id: "chassis-plate",
    params: [
      { key: "length", kind: "number", value: 160, min: 130, max: 200, step: 1 },
      { key: "width", kind: "number", value: 120, min: 100, max: 160, step: 1 },
      { key: "thickness", kind: "number", value: 4, min: 3, max: 6, step: 0.5 },
      ...motorParams(),
    ],
    make: (k, v) => {
      const length = num(v, "length");
      return motorPlate(k, v, { length, width: num(v, "width"), axleX: -length / 2 + 30, skid: true, corners: false });
    },
  },
  {
    id: "sonar-bracket",
    params: [
      { key: "hole", kind: "number", value: 16.6, min: 15.5, max: 18, step: 0.1 },
      { key: "spacing", kind: "number", value: 26, min: 23, max: 30, step: 0.1 },
      { key: "centre", kind: "number", value: 10.5, min: 9, max: 30, step: 0.5 },
      { key: "foot", kind: "number", value: 18, min: 12, max: 30, step: 1 },
      { key: "thickness", kind: "number", value: 3, min: 2, max: 5, step: 0.5 },
    ],
    make: sonarBracket,
  },
  {
    id: "line-mount",
    params: [
      { key: "spacing", kind: "number", value: 26, min: 20, max: 60, step: 1 },
      { key: "drop", kind: "number", value: 22, min: 12, max: 40, step: 1 },
    ],
    make: lineMount,
  },
  {
    id: "balance-base",
    params: [
      { key: "length", kind: "number", value: 90, min: 80, max: 130, step: 1 },
      { key: "width", kind: "number", value: 120, min: 100, max: 160, step: 1 },
      { key: "thickness", kind: "number", value: 4, min: 3, max: 6, step: 0.5 },
      ...motorParams(),
    ],
    make: (k, v) => motorPlate(k, v, { length: num(v, "length"), width: num(v, "width"), axleX: balanceAxleX(v), skid: false, corners: true }),
  },
  {
    id: "balance-deck",
    params: [
      { key: "length", kind: "number", value: 90, min: 80, max: 130, step: 1 },
      { key: "width", kind: "number", value: 120, min: 100, max: 160, step: 1 },
      { key: "thickness", kind: "number", value: 3, min: 2, max: 6, step: 0.5 },
    ],
    make: (k, v) => {
      const length = num(v, "length");
      const width = num(v, "width");
      const t = num(v, "thickness");
      let plate = roundedRect(k, -length / 2, -width / 2, length, width, 8).extrude(t);
      const cut: Manifold[] = [];
      const corners: [number, number][] = [];
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) corners.push([sx * (length / 2 - 6), sy * (width / 2 - 6)]);
      for (const [x, y] of corners) cut.push(zHole(k, x, y, 3.4));
      for (let x = -Math.floor(length / 20) * 10; x <= length / 2 - 6; x += 10) {
        for (let y = -Math.floor(width / 20) * 10; y <= width / 2 - 6; y += 10) {
          if (Math.abs(x) > length / 2 - 6 || Math.abs(y) > width / 2 - 6) continue;
          if (corners.some(([cx, cy]) => Math.hypot(x - cx, y - cy) < 8)) continue;
          cut.push(zHole(k, x, y, 3.4));
        }
      }
      return plate.subtract(k.Manifold.union(cut));
    },
  },
  { id: "shield-plate", params: shieldParams(), make: (k, v) => shieldPiece(k, v, "plate") },
  { id: "shield-top", params: shieldParams(), make: (k, v) => shieldPiece(k, v, "top") },
  { id: "shield-base", params: shieldParams(), make: (k, v) => shieldPiece(k, v, "base") },
  { id: "fit-test", params: [], make: (k) => fitTest(k) },
  {
    id: "pan-tilt",
    params: [
      { key: "bodyLength", kind: "number", value: 22.8, min: 20, max: 26, step: 0.1 },
      { key: "bodyWidth", kind: "number", value: 12.6, min: 11, max: 15, step: 0.1 },
      { key: "tabHeight", kind: "number", value: 15.8, min: 12, max: 20, step: 0.1 },
      { key: "holeSpacing", kind: "number", value: 27.8, min: 26, max: 32, step: 0.1 },
      { key: "clearance", kind: "number", value: 0.3, min: 0.1, max: 1, step: 0.05 },
      { key: "tilt", kind: "bool", value: true },
    ],
    make: panTilt,
  },
  { id: "scale-base", params: scaleParams(), make: (k, v) => scalePlate(k, v, "base") },
  { id: "scale-top", params: scaleParams(), make: (k, v) => scalePlate(k, v, "top") },
  {
    id: "display-frame",
    params: [
      { key: "boardWidth", kind: "number", value: 80, min: 30, max: 160, step: 0.1 },
      { key: "boardHeight", kind: "number", value: 36, min: 20, max: 100, step: 0.1 },
      { key: "holesX", kind: "number", value: 75, min: 20, max: 155, step: 0.1 },
      { key: "holesY", kind: "number", value: 31, min: 10, max: 95, step: 0.1 },
      { key: "windowWidth", kind: "number", value: 66, min: 10, max: 150, step: 0.5 },
      { key: "windowHeight", kind: "number", value: 17, min: 5, max: 90, step: 0.5 },
      { key: "windowX", kind: "number", value: 0, min: -20, max: 20, step: 0.5 },
      { key: "windowY", kind: "number", value: 0, min: -20, max: 20, step: 0.5 },
      { key: "depth", kind: "number", value: 7.5, min: 2, max: 20, step: 0.5 },
      { key: "border", kind: "number", value: 5, min: 4, max: 15, step: 0.5 },
      { key: "thickness", kind: "number", value: 2.5, min: 2, max: 5, step: 0.5 },
      { key: "pilot", kind: "number", value: 2.6, min: 2, max: 3.4, step: 0.1 },
      { key: "stand", kind: "bool", value: true },
    ],
    make: displayFrame,
  },
  {
    id: "cam-case",
    params: [
      { key: "length", kind: "number", value: 67.6, min: 40, max: 110, step: 0.1 },
      { key: "width", kind: "number", value: 28.1, min: 20, max: 60, step: 0.1 },
      { key: "clearance", kind: "number", value: 0.5, min: 0.1, max: 2, step: 0.1 },
      { key: "under", kind: "number", value: 10, min: 4, max: 30, step: 0.5 },
      { key: "above", kind: "number", value: 14, min: 8, max: 35, step: 0.5 },
      { key: "wall", kind: "number", value: 2, min: 1.2, max: 4, step: 0.1 },
      { key: "fit", kind: "number", value: 0.2, min: 0, max: 0.6, step: 0.05 },
      { key: "lensHole", kind: "number", value: 16, min: 8, max: 24, step: 0.5 },
      { key: "lensOffset", kind: "number", value: 16, min: -30, max: 30, step: 0.5 },
      { key: "usbWidth", kind: "number", value: 27, min: 10, max: 36, step: 0.5 },
      { key: "sdSlot", kind: "bool", value: true },
      { key: "pinSlots", kind: "bool", value: false },
      { key: "vents", kind: "bool", value: true },
      { key: "tabs", kind: "bool", value: false },
    ],
    make: camCase,
  },
  {
    id: "cam-mb-case",
    params: [
      { key: "length", kind: "number", value: 40.5, min: 38, max: 60, step: 0.1 },
      { key: "width", kind: "number", value: 27, min: 24, max: 40, step: 0.1 },
      { key: "clearance", kind: "number", value: 0.5, min: 0.1, max: 2, step: 0.1 },
      { key: "stackGap", kind: "number", value: 11, min: 9, max: 16, step: 0.5 },
      { key: "above", kind: "number", value: 14, min: 10, max: 35, step: 0.5 },
      { key: "wall", kind: "number", value: 2, min: 1.2, max: 4, step: 0.1 },
      { key: "fit", kind: "number", value: 0.2, min: 0, max: 0.6, step: 0.05 },
      { key: "lensHole", kind: "number", value: 14, min: 8, max: 20, step: 0.5 },
      { key: "lensOffset", kind: "number", value: 10.5, min: -20, max: 20, step: 0.5 },
      { key: "usbWidth", kind: "number", value: 15.5, min: 10, max: 20, step: 0.5 },
      { key: "sdSlot", kind: "bool", value: true },
      { key: "flashHole", kind: "bool", value: true },
      { key: "vents", kind: "bool", value: true },
      { key: "tabs", kind: "bool", value: false },
    ],
    make: camMbCase,
  },
  {
    id: "cam-case-sealed",
    params: [
      { key: "length", kind: "number", value: 67.6, min: 40, max: 110, step: 0.1 },
      { key: "width", kind: "number", value: 28.1, min: 20, max: 60, step: 0.1 },
      { key: "clearance", kind: "number", value: 0.5, min: 0.1, max: 2, step: 0.1 },
      { key: "under", kind: "number", value: 10, min: 4, max: 30, step: 0.5 },
      { key: "above", kind: "number", value: 14, min: 10, max: 35, step: 0.5 },
      { key: "wall", kind: "number", value: 4, min: 3, max: 5, step: 0.1 },
      { key: "plugRoom", kind: "number", value: 30, min: 0, max: 50, step: 1 },
      { key: "glandHole", kind: "number", value: 13, min: 6, max: 20, step: 0.5 },
      { key: "lensHole", kind: "number", value: 16, min: 8, max: 24, step: 0.5 },
      { key: "lensOffset", kind: "number", value: 16, min: -30, max: 30, step: 0.5 },
      { key: "windowPocket", kind: "number", value: 22, min: 14, max: 27, step: 0.5 },
      { key: "cornerRest", kind: "bool", value: false },
      { key: "tabs", kind: "bool", value: true },
    ],
    make: camCaseSealed,
  },
  {
    id: "board-case-sealed",
    params: [
      {
        key: "board",
        kind: "choice",
        value: "esp32",
        options: Object.keys(CASE_BOARDS),
        presets: Object.fromEntries(Object.entries(CASE_BOARDS).map(([id, b]) => [id, { length: b.length, width: b.width, rows: b.rows }])),
      },
      { key: "length", kind: "number", value: 55, min: 15, max: 120, step: 0.1 },
      { key: "width", kind: "number", value: 28, min: 12, max: 60, step: 0.1 },
      { key: "rows", kind: "number", value: 25.4, min: 7.62, max: 55, step: 0.01 },
      { key: "clearance", kind: "number", value: 0.5, min: 0.1, max: 2, step: 0.1 },
      { key: "under", kind: "number", value: 16, min: 6, max: 40, step: 0.5 },
      { key: "above", kind: "number", value: 14, min: 10, max: 50, step: 0.5 },
      { key: "wall", kind: "number", value: 4, min: 3, max: 5, step: 0.1 },
      { key: "plugRoom", kind: "number", value: 30, min: 0, max: 50, step: 1 },
      { key: "glandHole", kind: "number", value: 13, min: 6, max: 20, step: 0.5 },
      { key: "twoGlands", kind: "bool", value: true },
      { key: "tabs", kind: "bool", value: true },
    ],
    make: boardCaseSealed,
  },
  {
    id: "epaper-case-sealed",
    params: [
      {
        key: "board",
        kind: "choice",
        value: "esp32",
        options: Object.keys(CASE_BOARDS),
        presets: Object.fromEntries(Object.entries(CASE_BOARDS).map(([id, b]) => [id, { length: b.length, width: b.width, rows: b.rows }])),
      },
      { key: "length", kind: "number", value: 55, min: 15, max: 120, step: 0.1 },
      { key: "width", kind: "number", value: 28, min: 12, max: 60, step: 0.1 },
      { key: "rows", kind: "number", value: 25.4, min: 7.62, max: 55, step: 0.01 },
      { key: "clearance", kind: "number", value: 0.5, min: 0.1, max: 2, step: 0.1 },
      { key: "under", kind: "number", value: 16, min: 8, max: 40, step: 0.5 },
      { key: "above", kind: "number", value: 24, min: 20, max: 50, step: 0.5 },
      { key: "wall", kind: "number", value: 4, min: 3, max: 5, step: 0.1 },
      { key: "panelLength", kind: "number", value: 89.5, min: 60, max: 140, step: 0.1 },
      { key: "panelWidth", kind: "number", value: 38, min: 25, max: 70, step: 0.1 },
      { key: "windowLength", kind: "number", value: 68.5, min: 40, max: 135, step: 0.1 },
      { key: "windowWidth", kind: "number", value: 30.5, min: 20, max: 60, step: 0.1 },
      { key: "windowOffset", kind: "number", value: 2.5, min: -15, max: 15, step: 0.1 },
      { key: "windowRise", kind: "number", value: 0, min: -10, max: 10, step: 0.1 },
      { key: "plugRoom", kind: "number", value: 30, min: 0, max: 50, step: 1 },
      { key: "glandHole", kind: "number", value: 13, min: 6, max: 20, step: 0.5 },
      { key: "twoGlands", kind: "bool", value: true },
      { key: "tabs", kind: "bool", value: true },
    ],
    make: epaperCaseSealed,
  },
];

const SHELLS: Record<string, (v: Values) => { outerL: number; outerW: number; height: number; wall: number; floor: number; boardZ: number; boardX: number; boardY: number; length: number; width: number; fit?: number; lidT?: number; grooveD?: number }> = {
  "board-case": caseLayout,
  "epaper-case": epaperCaseLayout,
  "cam-case": camCaseLayout,
  "cam-mb-case": camMbCaseLayout,
  "board-case-sealed": boardCaseSealedLayout,
  "epaper-case-sealed": epaperCaseSealedLayout,
  "cam-case-sealed": camCaseSealedLayout,
};

/** The box around a case, for placing openings in it; undefined for parts that are not a case. */
export function caseShell(part: string, v: Values): CaseShell | undefined {
  const L = SHELLS[part]?.(v);
  if (!L) return undefined;
  const { outerL, outerW, height, wall, floor, boardZ, boardX, boardY, length, width } = L;
  // The sealed cases have a flat lid on a gasket; the others a lid with a rim inside the walls.
  const sealed = L.grooveD !== undefined;
  return { outerL, outerW, height, wall, floor, boardZ, boardX, boardY, length, width, lidT: L.lidT ?? 2, rim: sealed ? 0 : LIP + num(v, "fit"), top: sealed ? L.grooveD! + 2 : 1.5 };
}

/** Every part, and on each case the option of extra openings. */
export const PART_DEFS: PartDef[] = PARTS.map((d) =>
  d.id in SHELLS
    ? { ...d, params: [...d.params, { key: "openings", kind: "openings", value: "" }], make: (k, v) => cutOpenings(k, d.make(k, v), caseShell(d.id, v)!, parseOpenings(String(v.openings ?? ""))) }
    : d,
);

/** How many separate pieces a part prints as. */
export function pieceCount(part: string, v: Values): number {
  if (part === "board-case" || part === "board-case-sealed" || part === "epaper-case" || part === "epaper-case-sealed" || part === "cam-case" || part === "cam-mb-case" || part === "cam-case-sealed" || part === "fit-test") return 2;
  if (part === "pan-tilt") return on(v, "tilt") ? 3 : 2;
  return 1;
}

export const partDef = (id: string): PartDef | undefined => PART_DEFS.find((d) => d.id === id);

