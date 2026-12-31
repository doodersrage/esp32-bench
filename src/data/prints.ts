// The 3D-printable parts catalog (/prints/). Each entry is one download: a part
// from src/lib/print/parts.ts with its parameter values, the projects it
// belongs to, and how to print it. Names, summaries and notes are UI strings in
// src/i18n/strings/prints.ts, keyed by `id`.
//
// Test-printed or draft: an entry without `tested` is a draft, built from
// nominal dimensions and checked only in code (tests/prints.test.ts). After
// printing one and fitting the real parts, add `tested` with the date, the
// printer and anything that needed changing. Change the defaults first if
// something did not fit, so the download is the version that worked.
import type { Values } from "../lib/print/parts";

export interface PrintTest {
  /** YYYY-MM-DD */
  date: string;
  printer: string;
  material: string;
  /** what was fitted to it, in English */
  fitted: string;
}

export interface PrintItem {
  id: string;
  /** a part in PART_DEFS */
  part: string;
  /** parameter values that differ from the part's defaults */
  values?: Values;
  /** projects this part is made for */
  projects?: string[];
  /** also show it on any project whose parts list matches */
  forParts?: RegExp;
  /** a parts line this can stand in for, wholly or partly; the project page offers it there (text: replace.<id>) */
  replaces?: RegExp;
  /** catalog section */
  group?: "start" | "robots" | "projects" | "weather" | "cases";
  /** boards it takes, where printBoards() cannot tell from the part's values */
  boards?: string[];
  /** how many to print for one build */
  copies?: number;
  material: string;
  /** layer height in mm */
  layer: number;
  /** infill in percent */
  infill: number;
  /** perimeters */
  walls: number;
  tested?: PrintTest;
}

export const BED = { x: 220, y: 220, z: 250 };

const CARS = ["wifi-car", "remote-car", "obstacle-car", "line-follower"];
const WEATHER = ["outdoor-weather", "bme280-web"];

/**
 * A frame for the 30-pin board's rows (0.9 inch) also fits between the 38-pin
 * board's (1 inch), so the DevKitC cases take either.
 */
const BOTH_ROWS = 22.86;

export const PRINTS: PrintItem[] = [
  { id: "fit-test", part: "fit-test", group: "start", material: "PLA", layer: 0.2, infill: 20, walls: 3 },
  { id: "chassis-plate", part: "chassis-plate", projects: CARS, replaces: /robot car chassis/i, material: "PLA or PETG", layer: 0.2, infill: 25, walls: 3 },
  { id: "sonar-bracket", part: "sonar-bracket", projects: ["obstacle-car", "hcsr04", "theremin"], material: "PLA", layer: 0.2, infill: 30, walls: 3 },
  { id: "line-mount", part: "line-mount", projects: ["line-follower"], material: "PLA", layer: 0.2, infill: 30, walls: 3 },
  { id: "balance-base", part: "balance-base", projects: ["balance-bot"], material: "PLA or PETG", layer: 0.2, infill: 30, walls: 3 },
  { id: "balance-deck", part: "balance-deck", projects: ["balance-bot"], copies: 2, material: "PLA", layer: 0.2, infill: 20, walls: 3 },
  {
    id: "remote-case",
    part: "board-case",
    values: { board: "esp32", rows: BOTH_ROWS, joystick: true, wireSlot: false, vents: false },
    projects: ["remote-car"],
    group: "robots",
    material: "PLA",
    layer: 0.2,
    infill: 15,
    walls: 3,
  },
  { id: "shield-plate", part: "shield-plate", projects: WEATHER, group: "weather", copies: 5, material: "PETG or ASA, white", layer: 0.2, infill: 20, walls: 3 },
  { id: "shield-top", part: "shield-top", projects: WEATHER, group: "weather", material: "PETG or ASA, white", layer: 0.2, infill: 20, walls: 3 },
  { id: "shield-base", part: "shield-base", projects: WEATHER, group: "weather", replaces: /radiation shield/i, material: "PETG or ASA, white", layer: 0.2, infill: 30, walls: 3 },
  { id: "case-esp32", part: "board-case", values: { board: "esp32", rows: BOTH_ROWS }, material: "PLA", layer: 0.2, infill: 15, walls: 3 },
  { id: "case-esp32-doit", part: "board-case", values: { board: "esp32-doit", length: 51.5, width: 28.5, rows: 22.86 }, material: "PLA", layer: 0.2, infill: 15, walls: 3 },
  { id: "case-esp32s3", part: "board-case", values: { board: "esp32s3", length: 69.2, width: 28.1, rows: 22.86 }, material: "PLA", layer: 0.2, infill: 15, walls: 3 },
  // Pins reached from below: the board sits lower, so the pins end just inside the floor's slots.
  { id: "case-esp32-pins", part: "board-case", values: { board: "esp32", rows: BOTH_ROWS, under: 9, wireSlot: false, pinSlots: true }, material: "PLA", layer: 0.2, infill: 15, walls: 3 },
  { id: "case-esp32s3-pins", part: "board-case", values: { board: "esp32s3", length: 69.2, width: 28.1, rows: 22.86, under: 9, wireSlot: false, pinSlots: true }, material: "PLA", layer: 0.2, infill: 15, walls: 3 },
  { id: "case-esp32c6-pins", part: "board-case", values: { board: "esp32c6", length: 58.2, width: 29.2, rows: 22.86, under: 9, wireSlot: false, pinSlots: true }, material: "PLA", layer: 0.2, infill: 15, walls: 3 },
  { id: "case-esp32c3-pins", part: "board-case", values: { board: "esp32c3", length: 44.4, width: 25.4, rows: 22.86, under: 9, wireSlot: false, pinSlots: true }, material: "PLA", layer: 0.2, infill: 15, walls: 3 },
  { id: "case-xiao-pins", part: "board-case", values: { board: "xiao", length: 21, width: 17.8, rows: 15.24, under: 9, wireSlot: false, pinSlots: true }, material: "PLA", layer: 0.2, infill: 15, walls: 3 },
  { id: "case-esp32c3-supermini-pins", part: "board-case", values: { board: "esp32c3-supermini", length: 22.5, width: 18, rows: 15.24, under: 9, wireSlot: false, pinSlots: true }, material: "PLA", layer: 0.2, infill: 15, walls: 3 },
  { id: "case-esp32c6", part: "board-case", values: { board: "esp32c6", length: 58.2, width: 29.2, rows: 22.86 }, material: "PLA", layer: 0.2, infill: 15, walls: 3 },
  { id: "case-esp32c3", part: "board-case", values: { board: "esp32c3", length: 44.4, width: 25.4, rows: 22.86 }, material: "PLA", layer: 0.2, infill: 15, walls: 3 },
  { id: "case-xiao", part: "board-case", values: { board: "xiao", length: 21, width: 17.8, rows: 15.24, tabs: true }, material: "PLA", layer: 0.2, infill: 15, walls: 3 },
  {
    id: "case-esp32c3-supermini",
    part: "board-case",
    values: { board: "esp32c3-supermini", length: 22.5, width: 18, rows: 15.24, tabs: true },
    material: "PLA",
    layer: 0.2,
    infill: 15,
    walls: 3,
  },
  {
    id: "case-esp32-oled",
    part: "board-case",
    values: { board: "esp32", rows: BOTH_ROWS, oled: true },
    forParts: /SSD1306 OLED/,
    material: "PLA",
    layer: 0.2,
    infill: 15,
    walls: 3,
  },
  {
    id: "case-esp32s3-oled",
    part: "board-case",
    values: { board: "esp32s3", length: 69.2, width: 28.1, rows: 22.86, oled: true },
    forParts: /SSD1306 OLED/,
    material: "PLA",
    layer: 0.2,
    infill: 15,
    walls: 3,
  },
  { id: "case-esp32-button", part: "board-case", values: { board: "esp32", rows: BOTH_ROWS, button: 12 }, projects: ["deep-sleep"], material: "PLA", layer: 0.2, infill: 15, walls: 3 },
  {
    id: "case-esp32-oled-button",
    part: "board-case",
    values: { board: "esp32", rows: BOTH_ROWS, oled: true, button: 12 },
    projects: ["dice"],
    material: "PLA",
    layer: 0.2,
    infill: 15,
    walls: 3,
  },
  {
    id: "case-epaper",
    part: "epaper-case",
    values: { board: "esp32s3", length: 69.2, width: 28.1, rows: 22.86 },
    projects: ["epaper"],
    group: "cases",
    material: "PLA",
    layer: 0.2,
    infill: 15,
    walls: 3,
  },
  {
    id: "case-epaper-lafvin",
    part: "epaper-case",
    values: {
      board: "esp32s3", length: 69.2, width: 28.1, rows: 22.86,
      panelLength: 90.5,
      panelWidth: 38,
      windowLength: 68.5,
      windowWidth: 30.5,
      windowOffset: 2.9,
      windowRise: 1,
      holeX: 0,
      holeY: 0,
      above: 30,
    },
    projects: ["epaper", "epaper-4c", "ph-epaper-4c"],
    group: "cases",
    material: "PLA",
    layer: 0.2,
    infill: 15,
    walls: 3,
  },
  {
    id: "case-tft-2in",
    part: "epaper-case",
    values: {
      board: "esp32",
      panelLength: 61.1,
      panelWidth: 36.5,
      windowLength: 42.0,
      windowWidth: 31.8,
      windowOffset: -2.3,
      holeX: 0,
      holeY: 0,
      probeSlot: false,
      above: 24,
    },
    projects: ["tft-display", "ph-tft"],
    group: "cases",
    material: "PLA",
    layer: 0.2,
    infill: 15,
    walls: 3,
    tested: {
      date: "2026-12-30",
      printer: "FDM",
      material: "Black PLA",
      fitted: "ESP32 and 2.0 inch 320×240 ST7789 SPI TFT running ph-tft; the case and USB cutout fit. The window sat 2.3 mm off the picture on this print and has been moved since; the new position is not printed yet.",
    },
  },
  {
    id: "case-esp32s3-cam",
    boards: ["esp32s3-cam"],
    part: "cam-case",
    projects: ["esp32-s3-cam-stream"],
    group: "cases",
    material: "PLA",
    layer: 0.2,
    infill: 15,
    walls: 3,
  },
  {
    // Low enough that the pins end just inside the floor's slots.
    id: "case-esp32s3-cam-pins",
    boards: ["esp32s3-cam"],
    part: "cam-case",
    values: { pinSlots: true, under: 9 },
    projects: ["esp32-s3-cam-stream"],
    group: "cases",
    material: "PLA",
    layer: 0.2,
    infill: 15,
    walls: 3,
    tested: {
      date: "2026-12-30",
      printer: "FDM",
      material: "Black PLA",
      fitted: "ESP32-S3-CAM (OV3660) with a USB-C cable plugged in; the lens shows through its hole and the pins line up with the slots.",
    },
  },
  {
    id: "case-esp32s3-cam-sealed",
    boards: ["esp32s3-cam"],
    part: "cam-case-sealed",
    projects: ["esp32-s3-cam-stream"],
    group: "cases",
    material: "PETG or ASA",
    layer: 0.16,
    infill: 30,
    walls: 4,
  },
  {
    id: "case-esp32-cam-sealed",
    boards: ["esp32-cam"],
    part: "cam-case-sealed",
    values: {
      length: 40.5,
      width: 27,
      lensHole: 14,
      lensOffset: 10.5,
      windowPocket: 20,
      plugRoom: 15,
      above: 14,
      under: 19,
      cornerRest: true,
    },
    projects: ["esp32-cam-stream"],
    group: "cases",
    material: "PETG or ASA",
    layer: 0.16,
    infill: 30,
    walls: 4,
  },
  {
    id: "case-esp32-sealed",
    part: "board-case-sealed",
    values: { board: "esp32", rows: BOTH_ROWS, twoGlands: true },
    projects: ["outdoor-weather", "bme280-web", "battery-sensor", "probeharbor-probe", "mqtt-ha", "talking-plant"],
    group: "cases",
    material: "PETG or ASA",
    layer: 0.16,
    infill: 30,
    walls: 4,
  },
  {
    id: "case-epaper-sealed",
    part: "epaper-case-sealed",
    values: { board: "esp32", rows: BOTH_ROWS },
    projects: ["epaper"],
    group: "cases",
    material: "PETG or ASA",
    layer: 0.16,
    infill: 30,
    walls: 4,
  },
  {
    id: "case-epaper-lafvin-sealed",
    part: "epaper-case-sealed",
    values: {
      board: "esp32", rows: BOTH_ROWS,
      panelLength: 90.5,
      panelWidth: 38,
      windowLength: 68.5,
      windowWidth: 30.5,
      windowOffset: 2.9,
      windowRise: 1,
      above: 30,
    },
    projects: ["epaper", "epaper-4c", "ph-epaper-4c"],
    group: "cases",
    material: "PETG or ASA",
    layer: 0.16,
    infill: 30,
    walls: 4,
  },
  {
    id: "case-epaper-lafvin-wall",
    part: "epaper-case",
    values: {
      board: "esp32-doit",
      length: 51.5,
      width: 28.5,
      rows: 22.86,
      panelLength: 90.5,
      panelWidth: 38,
      windowLength: 68.5,
      windowWidth: 30.5,
      windowOffset: 2.9,
      windowRise: 1,
      holeX: 0,
      holeY: 0,
      probeSlot: false,
      wallMount: true,
      above: 30,
    },
    projects: ["ph-epaper-4c", "epaper-4c", "epaper"],
    group: "cases",
    material: "PLA or PETG",
    layer: 0.2,
    infill: 20,
    walls: 3,
    tested: {
      date: "2026-12-30",
      printer: "FDM",
      material: "Black filament",
      fitted: "30-pin ESP32 and LAFVIN 2.9 inch 4-color e-paper running ph-epaper-4c; the case fits. The window sat 2.9 mm sideways and 1 mm low of the picture on this print and has been moved since; the new position is not printed yet.",
    },
  },
  {
    // The same case with the S3's two-port opening. Its rest also holds the 30-pin and 38-pin ESP32.
    id: "case-epaper-lafvin-wall-s3",
    boards: ["esp32s3", "esp32s3-cam", "esp32s2", "esp32", "esp32-doit"],
    part: "epaper-case",
    values: {
      board: "esp32s3",
      length: 69.2,
      width: 28.1,
      rows: 22.86,
      panelLength: 90.5,
      panelWidth: 38,
      windowLength: 68.5,
      windowWidth: 30.5,
      windowOffset: 2.9,
      windowRise: 1,
      holeX: 0,
      holeY: 0,
      probeSlot: false,
      wallMount: true,
      above: 30,
    },
    projects: ["ph-epaper-4c", "epaper-4c", "epaper"],
    group: "cases",
    material: "PLA or PETG",
    layer: 0.2,
    infill: 20,
    walls: 3,
  },
  {
    id: "case-tft-2in-s3",
    part: "epaper-case",
    values: { board: "esp32s3", length: 69.2, width: 28.1, rows: 22.86, panelLength: 61.1, panelWidth: 36.5, windowLength: 42, windowWidth: 31.8, windowOffset: -2.3, holeX: 0, holeY: 0, probeSlot: false, above: 24 },
    projects: ["tft-display", "ph-tft"],
    group: "cases", material: "PLA", layer: 0.2, infill: 15, walls: 3,
  },
  {
    // FC-16 style 4-in-1 modules are 128 to 131 mm long, 32 mm wide and about 14 mm deep, with the plug on the end.
    id: "case-led-matrix",
    boards: ["esp32s3", "esp32s3-cam", "esp32s2", "esp32", "esp32-doit"],
    part: "epaper-case",
    values: { board: "esp32s3", length: 69.2, width: 28.1, rows: 22.86, panelLength: 131.5, panelWidth: 33, windowLength: 127, windowWidth: 31, windowOffset: 0, holeX: 0, holeY: 0, wireRoom: 20, probeSlot: false, above: 34 },
    projects: ["led-matrix"],
    group: "cases", material: "PLA", layer: 0.2, infill: 15, walls: 3,
  },
  { id: "case-esp32-cam-usb", boards: ["esp32-cam"], part: "cam-mb-case", projects: ["esp32-cam-stream"], group: "cases", material: "PLA", layer: 0.2, infill: 15, walls: 3 },
  {
    id: "case-esp32s3-sealed",
    part: "board-case-sealed",
    values: { board: "esp32s3", length: 69.2, width: 28.1, rows: 22.86, twoGlands: true },
    projects: ["outdoor-weather", "bme280-web", "battery-sensor", "probeharbor-probe", "mqtt-ha", "talking-plant"],
    group: "cases", material: "PETG or ASA", layer: 0.16, infill: 30, walls: 4,
  },
  {
    id: "case-epaper-sealed-s3",
    part: "epaper-case-sealed",
    values: { board: "esp32s3", length: 69.2, width: 28.1, rows: 22.86 },
    projects: ["epaper"],
    group: "cases", material: "PETG or ASA", layer: 0.16, infill: 30, walls: 4,
  },
  {
    id: "case-epaper-lafvin-sealed-s3",
    part: "epaper-case-sealed",
    values: { board: "esp32s3", length: 69.2, width: 28.1, rows: 22.86, panelLength: 90.5, panelWidth: 38, windowLength: 68.5, windowWidth: 30.5, windowOffset: 2.9, windowRise: 1, above: 30 },
    projects: ["epaper", "epaper-4c", "ph-epaper-4c"],
    group: "cases", material: "PETG or ASA", layer: 0.16, infill: 30, walls: 4,
  },
  { id: "pan-tilt", part: "pan-tilt", projects: ["joystick-turret"], replaces: /pan-tilt bracket/i, group: "projects", material: "PLA or PETG", layer: 0.2, infill: 30, walls: 3 },
  { id: "servo-mount", part: "pan-tilt", values: { tilt: false }, projects: ["ir-sweep"], group: "projects", material: "PLA or PETG", layer: 0.2, infill: 30, walls: 3 },
  { id: "scale-base", part: "scale-base", projects: ["scale"], replaces: /stiff plates/i, group: "projects", material: "PETG or PLA", layer: 0.2, infill: 40, walls: 4 },
  { id: "scale-top", part: "scale-top", projects: ["scale"], group: "projects", material: "PETG or PLA", layer: 0.2, infill: 40, walls: 4 },
  { id: "lcd-frame", part: "display-frame", projects: ["ph-lcd"], group: "projects", material: "PLA", layer: 0.2, infill: 20, walls: 3 },
];

export const printById = (id: string) => PRINTS.find((p) => p.id === id);

/** The catalog section an entry is listed under. */
export const printGroup = (item: PrintItem): NonNullable<PrintItem["group"]> =>
  item.group ?? (item.part === "board-case" || item.part === "board-case-sealed" || item.part === "epaper-case" || item.part === "epaper-case-sealed" || item.part === "cam-case" || item.part === "cam-mb-case" || item.part === "cam-case-sealed" ? "cases" : "robots");

/** The boards a case takes, as ids from src/data/boards.ts; none for parts that hold no board. */
export function printBoards(item: PrintItem): string[] {
  if (item.boards) return item.boards;
  if (!/^(board|epaper)-case/.test(item.part)) return [];
  const board = String(item.values?.board ?? "esp32");
  if (board === "esp32") return item.values?.rows === BOTH_ROWS ? ["esp32", "esp32-doit"] : ["esp32"];
  // The display cases are wide enough for the ESP32 boards too.
  if (board === "esp32s3") return ["esp32s3", "esp32s2", ...(item.part.startsWith("epaper") ? ["esp32", "esp32-doit"] : [])];
  return board === "xiao" ? ["xiao-esp32c3", "xiao-esp32s3"] : [board];
}

export const PRINT_FEATURES = ["pins", "display", "weather", "wall", "tested"] as const;

/** What the catalog's feature filter finds an entry by. */
export function printFeatures(item: PrintItem): (typeof PRINT_FEATURES)[number][] {
  const v = item.values ?? {};
  const has = {
    pins: Boolean(v.pinSlots),
    display: item.part.startsWith("epaper-case") || Boolean(v.oled) || item.part === "display-frame",
    weather: item.part.endsWith("-sealed") || item.group === "weather",
    wall: Boolean(v.wallMount),
    tested: Boolean(item.tested),
  };
  return PRINT_FEATURES.filter((f) => has[f]);
}

/** The board case to suggest for a board on the site, if there is one. */
export const CASE_FOR_BOARD: Record<string, string> = {
  esp32: "case-esp32",
  "esp32-doit": "case-esp32-doit",
  esp32s3: "case-esp32s3",
  esp32s2: "case-esp32s3", // the same outline
  esp32c6: "case-esp32c6",
  esp32c3: "case-esp32c3",
  "esp32c3-supermini": "case-esp32c3-supermini",
  "xiao-esp32c3": "case-xiao",
  "xiao-esp32s3": "case-xiao",
  "esp32s3-cam": "case-esp32s3-cam",
};

/** The case that leaves a board's pins reachable from outside, if there is one. */
export const pinsCaseFor = (board: string): string | undefined => PRINTS.find((p) => p.values?.pinSlots && printBoards(p).includes(board))?.id;
