// The 3D-printable parts: every catalog entry builds into one clean solid that
// fits a 220 x 220 mm bed, every part builds across its parameter ranges, and
// the things each part is for (boards, lids, motors, wheels, transducers) fit
// it with nothing overlapping. Run with:
//   node --experimental-strip-types tests/prints.test.ts
import assert from "node:assert/strict";
import { build, loadKernel, type Kernel, type Manifold } from "../src/lib/print/kernel.ts";
import { CASE_BOARDS, FIT_TEST, LCD1602, PART_DEFS, balanceAxleX, boardCaseSealedLayout, camCaseLayout, camCaseSealedLayout, camMbCaseLayout, caseLayout, caseShell, cleanValues, defaults, epaperCaseLayout, epaperCaseSealedLayout, fitPocketX, frameLayout, lineLayout, motorLayout, partDef, pieceCount, scaleLayout, servoLayout, shieldLayout, sonarLayout, type Values } from "../src/lib/print/parts.ts";
import { SIDES, fitOpening, formatOpenings, openingRange, meetsBoard, parseOpenings, startAt } from "../src/lib/print/openings.ts";
import { BED, CASE_FOR_BOARD, PRINTS, pinsCaseFor, printBoards, printFeatures } from "../src/data/prints.ts";
import { parseStl, to3mf, toStl } from "../src/lib/print/formats.ts";
import { renderPng } from "../src/lib/print/render.ts";
import { HAS_ASSEMBLY, assembly } from "../src/lib/print/assembly.ts";
import { buildAssembly } from "../src/lib/print/kernel.ts";
import { unzipSync, strFromU8 } from "fflate";

const k = await loadKernel();
let failures = 0;
let passed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
  } catch (e) {
    failures++;
    console.error(`FAIL ${name}\n  ${(e as Error).message.split("\n").join("\n  ")}`);
  }
}

const cube = (k: Kernel, x: number, y: number, z: number, w: number, d: number, h: number) => k.Manifold.cube([w, d, h]).translate([x, y, z]);
/** Volume shared by two solids, in mm³. */
const overlap = (a: Manifold, b: Manifold) => a.intersect(b).volume();
const valuesOf = (id: string, extra: Values = {}) => ({ ...defaults(partDef(id)!), ...extra });

// --- The catalog ------------------------------------------------------------------

const ids = new Set<string>();
for (const item of PRINTS) {
  test(`${item.id}: catalog entry`, () => {
    assert.ok(!ids.has(item.id), "duplicate id");
    ids.add(item.id);
    assert.match(item.id, /^[a-z0-9-]+$/);
    const def = partDef(item.part);
    assert.ok(def, `no part "${item.part}"`);
    for (const key of Object.keys(item.values ?? {})) assert.ok(def.params.some((p) => p.key === key), `unknown parameter ${key}`);
    if (item.tested) assert.match(item.tested.date, /^\d{4}-\d{2}-\d{2}$/);
  });
  test(`${item.id}: builds, one solid per piece, fits the bed`, () => {
    const def = partDef(item.part)!;
    const values = cleanValues(def, { ...defaults(def), ...item.values });
    const { mesh } = build(k, (k) => def.make(k, values));
    assert.ok(mesh.volume > 1000, `volume ${mesh.volume}`);
    assert.ok(mesh.size[0] <= BED.x && mesh.size[1] <= BED.y && mesh.size[2] <= BED.z, `too big for the bed: ${mesh.size.join(" x ")}`);
    assert.equal(mesh.pieces, pieceCount(item.part, values), "pieces on the bed");
    // Formats round-trip.
    const stl = toStl(mesh, item.id);
    const back = parseStl(stl.buffer as ArrayBuffer);
    assert.equal(back.positions.length, mesh.triangles.length * 3);
    const files = unzipSync(to3mf(mesh, item.id, "PLA, 0.2 mm layers & more"));
    const model = strFromU8(files["3D/3dmodel.model"]);
    assert.match(model, /unit="millimeter"/);
    assert.match(model, /<metadata name="Description">PLA, 0.2 mm layers &amp; more<\/metadata>/);
    assert.equal((model.match(/<triangle /g) ?? []).length, mesh.triangles.length / 3);
    const png = renderPng(mesh, { width: 64, height: 40 });
    assert.deepEqual([...png.subarray(1, 4)], [80, 78, 71]);
  });
}

test("every board with a case suggestion has a case in the catalog", () => {
  for (const [board, id] of Object.entries(CASE_FOR_BOARD)) {
    assert.ok(PRINTS.some((p) => p.id === id), `${board}: no ${id}`);
    const item = PRINTS.find((p) => p.id === id)!;
    assert.ok(printBoards(item).includes(board) || board === "esp32-doit", `${board}: ${id} is not listed as taking it`);
    if (item.part !== "board-case") continue; // the camera cases have their own shape
    const shape = item.values?.board;
    assert.ok(CASE_BOARDS[String(shape)], `${board}: no case board shape`);
  }
});

// --- Every part across its ranges ---------------------------------------------------

let seed = 7;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
for (const def of PART_DEFS) {
  test(`${def.id}: builds at the ends of every range and at random values`, () => {
    const sets: Values[] = [];
    const lo: Values = {}, hi: Values = {};
    for (const p of def.params) {
      if (p.kind === "number") (lo[p.key] = p.min), (hi[p.key] = p.max);
      if (p.kind === "bool") (lo[p.key] = false), (hi[p.key] = true);
      if (p.kind === "openings") (lo[p.key] = SIDES.map((x) => `${x}_r_0_0_1_1`).join("*")), (hi[p.key] = SIDES.map((x) => `${x}_r_300_300_200_200`).join("*"));
    }
    sets.push(lo, hi);
    for (let i = 0; i < 12; i++) {
      const v: Values = {};
      for (const p of def.params) {
        if (p.kind === "number") v[p.key] = p.min + Math.round(((p.max - p.min) * rand()) / p.step) * p.step;
        else if (p.kind === "bool") v[p.key] = rand() > 0.5;
        else if (p.kind === "openings") v[p.key] = Array.from({ length: Math.floor(rand() * 5) }, () => [SIDES[Math.floor(rand() * 6)], rand() > 0.5 ? "o" : "r", ...[80, 40, 40, 30].map((m) => Math.round(rand() * m))].join("_")).join("*");
        else v[p.key] = p.options[Math.floor(rand() * p.options.length)];
      }
      sets.push(v);
    }
    for (const s of sets) {
      const v = cleanValues(def, s);
      try {
        build(k, (k) => def.make(k, v));
      } catch (e) {
        throw new Error(`${JSON.stringify(v)}: ${(e as Error).message}`);
      }
    }
  });
}

test("cleanValues clamps numbers and ignores unknown choices", () => {
  const def = partDef("board-case")!;
  const v = cleanValues(def, { length: "9999", board: "nope", oled: "1", wall: "abc" });
  assert.equal(v.length, 120);
  assert.equal(v.board, "esp32");
  assert.equal(v.oled, true);
  assert.equal(v.wall, 2);
});

// --- Fit: board cases ----------------------------------------------------------------

for (const board of Object.keys(CASE_BOARDS)) {
  for (const extra of [{}, { oled: true, button: 12, tabs: true }, { joystick: true, oled: true }] as Values[]) {
    const shape = CASE_BOARDS[board];
    const v = valuesOf("board-case", { board, length: shape.length, width: shape.width, rows: shape.rows, ...extra });
    const L = caseLayout(v);
    test(`case for ${board} ${JSON.stringify(extra)}: board, plug and lid fit`, () => {
      build(k, (kk) => partDef("board-case")!.make(kk, v), (solid) => {
        const [base, lid] = solid.decompose().sort((a, b) => a.boundingBox().min[1] - b.boundingBox().min[1]);
        // The board, and the header pins and plugs under its edges, sit in free space.
        assert.ok(overlap(base, cube(k, L.boardX, L.boardY, L.boardZ, L.length, L.width, 1.6)) < 0.01, "the board hits the case");
        const rowY0 = L.boardY + (L.width - L.rows) / 2;
        for (const y of [rowY0, rowY0 + L.rows]) {
          assert.ok(overlap(base, cube(k, L.boardX, y - 1.6, L.boardZ - 11, L.length, 3.2, 11)) < 0.01, "a header row hits the rail");
        }
        // The rail holds it up.
        assert.ok(overlap(base, cube(k, L.boardX, L.boardY, L.boardZ - 0.2, L.length, L.width, 0.2)) > 1, "nothing under the board");
        // A USB plug goes straight in from outside to the board's end.
        assert.ok(overlap(base, cube(k, -5, L.outerW / 2 - 5, L.boardZ + 1.6 + 1.6 - 3, L.boardX + 5, 10, 6)) < 0.01, "the USB plug is blocked");
        // The lid, turned over onto the base, overlaps nothing.
        const flipped = lid.rotate([180, 0, 0]);
        const fb = flipped.boundingBox();
        const placed = flipped.translate([0, -fb.min[1], L.height + 2 - fb.max[2]]);
        assert.ok(overlap(base, placed) < 0.01, `the lid collides with the base: ${overlap(base, placed).toFixed(2)} mm³`);
        // Nothing under the lid (joystick posts) reaches the board or what stands on it.
        assert.ok(overlap(placed, cube(k, L.boardX, L.boardY, L.boardZ, L.length, L.width, 1.6 + 5)) < 0.01, "the lid's posts hit the board");
        if (L.stick) {
          // The joystick's board fits under its posts, clear of the lip and the walls.
          const jb = cube(k, L.stickX - 20, L.outerW / 2 - 13.5, L.height - L.stickDrop - 1.6, 40, 27, 1.6);
          assert.ok(overlap(placed, jb) < 0.01 && overlap(base, jb) < 0.01, "the joystick board does not fit under the lid");
          assert.ok(overlap(placed, cube(k, L.stickX - 20, L.outerW / 2 - 13.5, L.height - L.stickDrop, 40, 27, 0.3)) > 0.5, "the posts do not reach the joystick board");
          // The stick's hole is open.
          assert.ok(overlap(placed, k.Manifold.cylinder(10, 8, 8, 32).translate([L.stickX, L.outerW / 2, L.height - 2])) < 0.01, "the stick's hole is blocked");
        }
        // And it is snug: the lip is no more than the fit clearance away from the walls.
        const grown = placed.translate([L.fit + 0.15, 0, 0]);
        assert.ok(overlap(base, grown) > 0.01, "the lid is loose");
        // Everything sits on the bed.
        assert.equal(solid.boundingBox().min[2], 0);
        return null;
      });
    });
  }
}

// --- Fit: e-paper cases --------------------------------------------------------------

for (const board of ["esp32", "esp32s3", "esp32c3-supermini"]) {
  for (const extra of [{}, { tabs: true }, { probeSlot: false }, { wallMount: true }] as Values[]) {
    const shape = CASE_BOARDS[board];
    const v = valuesOf("epaper-case", { board, length: shape.length, width: shape.width, rows: shape.rows, ...extra });
    const L = epaperCaseLayout(v);
    test(`epaper-case for ${board} ${JSON.stringify(extra)}: board, plug, probe, panel and lid fit`, () => {
      build(k, (kk) => partDef("epaper-case")!.make(kk, v), (solid) => {
        const [base, lid] = solid.decompose().sort((a, b) => a.boundingBox().min[1] - b.boundingBox().min[1]);
        // Board and header pins sit in free space, resting on the rail.
        assert.ok(overlap(base, cube(k, L.boardX, L.boardY, L.boardZ, L.length, L.width, 1.6)) < 0.01, "the board hits the case");
        const rowY0 = L.boardY + (L.width - L.rows) / 2;
        for (const y of [rowY0, rowY0 + L.rows]) {
          assert.ok(overlap(base, cube(k, L.boardX, y - 1.6, L.boardZ - 11, L.length, 3.2, 11)) < 0.01, "a header row hits the rail");
        }
        assert.ok(overlap(base, cube(k, L.boardX, L.boardY, L.boardZ - 0.2, L.length, L.width, 0.2)) > 1, "nothing under the board");
        // USB plug goes straight in from outside to the board's end.
        assert.ok(overlap(base, cube(k, -5, L.outerW / 2 - 5, L.boardZ + 1.6 + 1.6 - 3, L.boardX + 5, 10, 6)) < 0.01, "the USB plug is blocked");
        // DS18B20 probe cable passes straight through the far end wall when enabled.
        if (L.probeSlot) {
          assert.ok(overlap(base, cube(k, L.outerL - L.wall - 1, L.outerW / 2 - 2, L.floor + 2.5, L.wall + 5, 4, 4)) < 0.01, "the probe slot is blocked");
        }
        // Lid flips onto the base with zero overlap and snug lip.
        const flipped = lid.rotate([180, 0, 0]);
        const fb = flipped.boundingBox();
        const placed = flipped.translate([0, -fb.min[1], L.height + 2 - fb.max[2]]);
        assert.ok(overlap(base, placed) < 0.01, `the lid collides with the base: ${overlap(base, placed).toFixed(2)} mm³`);
        const grown = placed.translate([L.fit + 0.15, 0, 0]);
        assert.ok(overlap(base, grown) > 0.01, "the lid is loose");
        // The 2.9 inch e-paper module PCB fits inside the lid lip with zero overlap.
        const panel = cube(k, L.panelX - L.panelLength / 2, L.panelY - L.panelWidth / 2, L.height - 4 - 1.6, L.panelLength, L.panelWidth, 1.6);
        assert.ok(overlap(placed, panel) < 0.01, "the e-paper panel hits the lid lip");
        assert.ok(overlap(base, panel) < 0.01, "the e-paper panel hits the base");
        // The viewing window is completely open.
        assert.ok(overlap(lid, cube(k, L.winX - L.winL / 2 + 1, L.winY - L.winW / 2 + 1, -1, L.winL - 2, L.winW - 2, 10)) < 0.01, "the viewing window is blocked");
        // All four M2 screw holes are open.
        for (const sx of [-1, 1]) {
          for (const sy of [-1, 1]) {
            const bolt = k.Manifold.cylinder(10, 1, 1, 16).translate([L.panelX + (sx * L.holeX) / 2, L.panelY + (sy * L.holeY) / 2, -1]);
            assert.ok(overlap(lid, bolt) < 0.01, "an M2 mounting hole is blocked");
          }
        }
        assert.equal(solid.boundingBox().min[2], 0);
        return null;
      });
    });
  }
}

// --- Fit: camera case -----------------------------------------------------------------

for (const extra of [{}, { tabs: true }, { sdSlot: false }] as Values[]) {
  const v = valuesOf("cam-case", extra);
  const L = camCaseLayout(v);
  test(`cam-case ${JSON.stringify(extra)}: board, dual USB-C, SD slot, lens hole and lid fit`, () => {
    build(k, (kk) => partDef("cam-case")!.make(kk, v), (solid) => {
      const [base, lid] = solid.decompose().sort((a, b) => a.boundingBox().min[1] - b.boundingBox().min[1]);
      // Board sits cleanly above the hollow rail with nothing colliding.
      assert.ok(overlap(base, cube(k, L.boardX, L.boardY, L.boardZ, L.length, L.width, 1.6)) < 0.01, "the board hits the case");
      assert.ok(overlap(base, cube(k, L.boardX, L.boardY, L.boardZ - 0.2, L.length, L.width, 0.2)) > 1, "nothing under the board");
      // Dual USB-C opening is clear.
      assert.ok(overlap(base, cube(k, -5, L.outerW / 2 - 10, L.boardZ + 1.6 + 1.6 - 2, L.boardX + 5, 20, 4)) < 0.01, "the dual USB-C opening is blocked");
      // Lid flips onto the base with zero overlap and snug lip.
      const flipped = lid.rotate([180, 0, 0]);
      const fb = flipped.boundingBox();
      const placed = flipped.translate([0, -fb.min[1], L.height + 2 - fb.max[2]]);
      assert.ok(overlap(base, placed) < 0.01, `the lid collides with the base: ${overlap(base, placed).toFixed(2)} mm³`);
      const grown = placed.translate([L.fit + 0.15, 0, 0]);
      assert.ok(overlap(base, grown) > 0.01, "the lid is loose");
      // Camera lens hole is open.
      assert.ok(overlap(lid, k.Manifold.cylinder(10, 4, 4, 24).translate([L.lensX, L.lensY, -1])) < 0.01, "the camera lens hole is blocked");
      assert.equal(solid.boundingBox().min[2], 0);
      return null;
    });
  });
}

// --- Fit: sealed camera case ----------------------------------------------------------

for (const extra of [{}, { tabs: false }, { glandHole: 16 }] as Values[]) {
  const v = valuesOf("cam-case-sealed", extra);
  const L = camCaseSealedLayout(v);
  test(`cam-case-sealed ${JSON.stringify(extra)}: board, gland, bolts, gasket groove and lens pocket fit`, () => {
    build(k, (kk) => partDef("cam-case-sealed")!.make(kk, v), (solid) => {
      const [base, lid] = solid.decompose().sort((a, b) => a.boundingBox().min[1] - b.boundingBox().min[1]);
      // Board sits cleanly on the rail with nothing colliding.
      assert.ok(overlap(base, cube(k, L.boardX, L.boardY, L.boardZ, L.length, L.width, 1.6)) < 0.01, "the board hits the case");
      assert.ok(overlap(base, cube(k, L.boardX, L.boardY, L.boardZ - 0.2, L.length, L.width, 0.2)) > 1, "nothing under the board");
      // Cable gland hole goes straight through the end wall.
      assert.ok(overlap(base, k.Manifold.cylinder(L.wall + 6, L.glandHole / 2 - 0.5, L.glandHole / 2 - 0.5, 24).rotate([0, 90, 0]).translate([-3, L.outerW / 2, L.glandZ])) < 0.01, "the cable gland hole is blocked");
      // Gasket groove is open around the top rim.
      assert.ok(overlap(base, cube(k, L.outerL / 2 - 5, L.wall / 2 - 0.5, L.height - L.grooveD + 0.1, 10, 1, L.grooveD)) < 0.01, "the gasket groove is missing");
      // Lid sits flat onto the base rim with zero overlap.
      const flipped = lid.rotate([180, 0, 0]);
      const fb = flipped.boundingBox();
      const bb = base.boundingBox();
      const placed = flipped.translate([0, bb.min[1] - fb.min[1], L.height + L.lidT - fb.max[2]]);
      assert.ok(overlap(base, placed) < 0.01, `the lid collides with the base: ${overlap(base, placed).toFixed(2)} mm³`);
      // All four corner bolt holes align and are open in both lid and base rim.
      for (const [bx, by] of L.bolts) {
        const bolt = k.Manifold.cylinder(L.lidT + 6, 1.0, 1.0, 16).translate([bx, by, L.height - 2]);
        assert.ok(overlap(placed, bolt) < 0.01, "a lid corner bolt hole is blocked");
        assert.ok(overlap(base, bolt) < 0.01, "a base corner pilot hole is blocked");
      }
      // Lens through-hole and inner clear-disc recess are open.
      assert.ok(overlap(lid, k.Manifold.cylinder(L.lidT + 2, L.lensD / 2 - 0.5, L.lensD / 2 - 0.5, 24).translate([L.lensX, L.lensY, -1])) < 0.01, "the lens hole is blocked");
      assert.ok(overlap(lid, k.Manifold.cylinder(L.pocketDepth - 0.2, L.pocketD / 2 - 0.5, L.pocketD / 2 - 0.5, 24).translate([L.lensX, L.lensY, L.lidT - L.pocketDepth + 0.1])) < 0.01, "the lens disc pocket is blocked");
      assert.equal(solid.boundingBox().min[2], 0);
      return null;
    });
  });
}

// --- Fit: sealed board case -----------------------------------------------------------

for (const board of ["esp32", "esp32s3", "esp32c3-supermini"]) {
  const shape = CASE_BOARDS[board];
  const v = valuesOf("board-case-sealed", { board, length: shape.length, width: shape.width, rows: shape.rows });
  const L = boardCaseSealedLayout(v);
  test(`board-case-sealed ${board}: board, glands, bolts, gasket groove and lid fit`, () => {
    build(k, (kk) => partDef("board-case-sealed")!.make(kk, v), (solid) => {
      const [base, lid] = solid.decompose().sort((a, b) => a.boundingBox().min[1] - b.boundingBox().min[1]);
      assert.ok(overlap(base, cube(k, L.boardX, L.boardY, L.boardZ, L.length, L.width, 1.6)) < 0.01, "the board hits the case");
      assert.ok(overlap(base, cube(k, L.boardX, L.boardY, L.boardZ - 0.2, L.length, L.width, 0.2)) > 1, "nothing under the board");
      assert.ok(overlap(base, k.Manifold.cylinder(L.wall + 6, L.glandHole / 2 - 0.5, L.glandHole / 2 - 0.5, 24).rotate([0, 90, 0]).translate([-3, L.outerW / 2, L.glandZ])) < 0.01, "the primary gland hole is blocked");
      if (L.twoGlands) {
        assert.ok(overlap(base, k.Manifold.cylinder(L.wall + 6, L.glandHole / 2 - 0.5, L.glandHole / 2 - 0.5, 24).rotate([0, 90, 0]).translate([L.outerL - L.wall - 3, L.outerW / 2, L.glandZ])) < 0.01, "the secondary gland hole is blocked");
      }
      assert.ok(overlap(base, cube(k, L.outerL / 2 - 5, L.wall / 2 - 0.5, L.height - L.grooveD + 0.1, 10, 1, L.grooveD)) < 0.01, "the gasket groove is missing");
      const flipped = lid.rotate([180, 0, 0]);
      const fb = flipped.boundingBox();
      const bb = base.boundingBox();
      const placed = flipped.translate([0, bb.min[1] - fb.min[1], L.height + L.lidT - fb.max[2]]);
      assert.ok(overlap(base, placed) < 0.01, `the lid collides with the base: ${overlap(base, placed).toFixed(2)} mm³`);
      for (const [bx, by] of L.bolts) {
        const bolt = k.Manifold.cylinder(L.lidT + 6, 1.0, 1.0, 16).translate([bx, by, L.height - 2]);
        assert.ok(overlap(placed, bolt) < 0.01, "a lid corner bolt hole is blocked");
        assert.ok(overlap(base, bolt) < 0.01, "a base corner pilot hole is blocked");
      }
      assert.equal(solid.boundingBox().min[2], 0);
      return null;
    });
  });
}

// Where the lit picture sits on each module, measured from photos of the first prints:
// millimetres from the middle of its board, seen from the front with the USB end on the left.
const PICTURES = [
  { panel: 61.1, size: [40.8, 30.6], right: 2.3, up: 0 },
  { panel: 90.5, size: [66.9, 29.06], right: -2.95, up: 0.95 },
];
for (const item of PRINTS) {
  const pic = PICTURES.find((x) => x.panel === item.values?.panelLength);
  if (!pic) continue;
  test(`${item.id}: the whole picture shows through the window of the closed case`, () => {
    const v = valuesOf(item.part, item.values as Values);
    const L = item.part === "epaper-case-sealed" ? epaperCaseSealedLayout(v) : epaperCaseLayout(v);
    build(k, (kk) => partDef(item.part)!.make(kk, v), (solid) => {
      const lid = solid.decompose().sort((a, b) => b.boundingBox().min[1] - a.boundingBox().min[1])[0].rotate([180, 0, 0]);
      const b = lid.boundingBox(); // the lid is centred on the case, bosses or not
      const x = (b.min[0] + b.max[0]) / 2 + pic.right, y = (b.min[1] + b.max[1]) / 2 + pic.up;
      const [w, h] = pic.size;
      assert.ok(overlap(lid, cube(k, x - w / 2 + 0.3, y - h / 2 + 0.3, b.min[2] - 1, w - 0.6, h - 0.6, 20)) < 0.01, "the lid covers part of the picture");
      assert.ok(Math.abs(L.winX - L.panelX - pic.right) < 0.15, "the window is not centred on the picture");
      return null;
    });
  });
}

test("openings: a warning exactly when the board is in the way", () => {
  for (const def of PART_DEFS) {
    const v = defaults(def), c = caseShell(def.id, v);
    if (!c) continue;
    const board = cube(k, c.boardX, c.boardY, c.boardZ, c.length, c.width, 1.6);
    for (const side of ["usb", "end", "left", "right"] as const) {
      const r = openingRange(c, side);
      for (const up of [c.floor + 2, c.boardZ + 0.8, c.boardZ + 7]) for (const t of [0.1, 0.5, 0.9]) {
        const o = fitOpening(c, { side, round: false, across: r.across[0] + t * (r.across[1] - r.across[0]), up, w: 4, h: 3 });
        // A bar pushed 10 mm in through the opening, placed from the wording of the form.
        const L = c.outerL, W = c.outerW, d = c.wall + 10, z = o.up - o.h / 2;
        const [x, y, l, w] = { usb: [0, W - o.across - 2, d, 4], end: [L - d, o.across - 2, d, 4], right: [o.across - 2, 0, 4, d], left: [L - o.across - 2, W - d, 4, d] }[side];
        const hit = overlap(board, cube(k, x, y, z, l, w, o.h)) > 0.01;
        assert.equal(meetsBoard(c, o) === "board", hit, `${def.id} ${side} across ${o.across.toFixed(1)} up ${o.up.toFixed(1)}`);
      }
    }
    assert.equal(meetsBoard(c, { side: "floor", round: true, across: c.boardX + c.length / 2, up: c.boardY + c.width / 2, w: 5, h: 5 }), "rest");
    assert.equal(meetsBoard(c, { side: "lid", round: true, across: c.boardX + c.length / 2, up: c.boardY + c.width / 2, w: 5, h: 5 }), undefined);
    for (const side of ["usb", "end", "left", "right"] as const) {
      const o = { side, round: true, w: 8, h: 8 };
      assert.ok(!fitOpening(c, { ...o, ...startAt(c, o) }).moved, `${def.id}: a new opening on the ${side} side does not fit`);
    }
  }
});

test("every board with a pin-access case is offered it", () => {
  assert.equal(pinsCaseFor("esp32"), "case-esp32-pins");
  assert.equal(pinsCaseFor("esp32s3"), "case-esp32s3-pins");
  assert.equal(pinsCaseFor("esp32s3-cam"), "case-esp32s3-cam-pins");
  assert.equal(pinsCaseFor("esp32c6"), "case-esp32c6-pins");
  assert.equal(pinsCaseFor("esp32c3"), "case-esp32c3-pins");
  assert.equal(pinsCaseFor("xiao-esp32c3"), "case-xiao-pins");
  assert.equal(pinsCaseFor("xiao-esp32s3"), "case-xiao-pins");
  assert.equal(pinsCaseFor("esp32c3-supermini"), "case-esp32c3-supermini-pins");
  assert.equal(pinsCaseFor("esp32-cam"), undefined);
});

// --- Fit: sealed e-paper case ---------------------------------------------------------

for (const extra of [{}, { panelLength: 90.5, windowOffset: 0, above: 30 }] as Values[]) {
  const v = valuesOf("epaper-case-sealed", extra);
  const L = epaperCaseSealedLayout(v);
  test(`epaper-case-sealed ${JSON.stringify(extra)}: board, panel, window, pocket, bolts and lid fit`, () => {
    build(k, (kk) => partDef("epaper-case-sealed")!.make(kk, v), (solid) => {
      const [base, lid] = solid.decompose().sort((a, b) => a.boundingBox().min[1] - b.boundingBox().min[1]);
      assert.ok(overlap(base, cube(k, L.boardX, L.boardY, L.boardZ, L.length, L.width, 1.6)) < 0.01, "the board hits the case");
      assert.ok(overlap(base, cube(k, L.outerL / 2 - 5, L.wall / 2 - 0.5, L.height - L.grooveD + 0.1, 10, 1, L.grooveD)) < 0.01, "the gasket groove is missing");
      const flipped = lid.rotate([180, 0, 0]);
      const fb = flipped.boundingBox();
      const bb = base.boundingBox();
      const placed = flipped.translate([0, bb.min[1] - fb.min[1], L.height + L.lidT - fb.max[2]]);
      assert.ok(overlap(base, placed) < 0.01, `the lid collides with the base: ${overlap(base, placed).toFixed(2)} mm³`);
      for (const [bx, by] of L.bolts) {
        const bolt = k.Manifold.cylinder(L.lidT + 6, 1.0, 1.0, 16).translate([bx, by, L.height - 2]);
        assert.ok(overlap(placed, bolt) < 0.01, "a lid corner bolt hole is blocked");
        assert.ok(overlap(base, bolt) < 0.01, "a base corner pilot hole is blocked");
      }
      assert.ok(overlap(lid, cube(k, L.winX - L.winL / 2 + 1, L.winY - L.winW / 2 + 1, -1, L.winL - 2, L.winW - 2, L.lidT + 2)) < 0.01, "the viewing window is blocked");
      assert.ok(overlap(lid, cube(k, L.winX - L.pocketL / 2 + 1, L.winY - L.pocketW / 2 + 1, L.lidT - L.pocketDepth + 0.1, L.pocketL - 2, L.pocketW - 2, L.pocketDepth - 0.2)) < 0.01, "the acrylic pocket is blocked");
      assert.equal(solid.boundingBox().min[2], 0);
      return null;
    });
  });
}

// --- Fit: real plugs, glands and the lens ----------------------------------------------
//
// Sizes of the real things, kept apart from the part code on purpose: a hole and
// a check that share one wrong number always agree.

/** The largest USB-C plug overmould the USB-C spec allows, with a little slack: width, height, and its length with the cable's strain relief. */
const PLUG = { w: 12.35, h: 6.5, len: 24 };
/** A PG7 lock nut: across its corners, and how far it stands into the case. */
const NUT = { d: 19.6, t: 5 };
/**
 * GOOUUU ESP32-S3-CAM V1.5: socket centres across the board, and the lens from
 * the board's middle (16.8 with a tape on the same board, 16.4 on a product
 * photo, about 15 on photos of a printed case; the camera is loose on its ribbon).
 */
const S3_CAM = { usb: [-5.5, 5.5], lens: 16.2 };
/**
 * What stands out under that board, read off a photo of its back with the pins
 * as the ruler: from the USB end, across from the middle (both ways round, so
 * the check holds whichever side is which), length, width, height.
 */
const S3_CAM_UNDER: [string, number, number, number, number, number][] = [
  ["the microSD socket", 45, -8.8, 15.6, 17.6, 2],
  ["the voltage regulator", 9.6, -10.5, 7, 21, 1.8],
  ["the USB sockets' legs", 1.4, -10.8, 6.2, 21.6, 1.2],
  ["the small parts by the socket", 57, -10.5, 3, 21, 1],
  ["a header row", 9.6, -14, 51.6, 2.5, 10],
  ["a header row", 9.6, 11.5, 51.6, 2.5, 10],
];

const PLUG_R = 2; // its corners are rounded
const plugAt = (x1: number, y: number, boardZ: number, len: number) => {
  const pegs = [-1, 1].flatMap((sy) => [-1, 1].map((sz) =>
    k.Manifold.cylinder(len, PLUG_R, PLUG_R, 24).rotate([0, 90, 0]).translate([x1 - len, y + sy * (PLUG.w / 2 - PLUG_R), boardZ + 1.6 + 1.6 + sz * (PLUG.h / 2 - PLUG_R)])));
  return k.Manifold.hull(pegs);
};
const nutAt = (x: number, y: number, z: number) => k.Manifold.cylinder(NUT.t, NUT.d / 2, NUT.d / 2, 6).rotate([0, 90, 0]).translate([x, y, z]);

for (const item of PRINTS.filter((p) => ["board-case", "epaper-case", "cam-case"].includes(p.part))) {
  const def = partDef(item.part)!;
  const v = cleanValues(def, { ...defaults(def), ...item.values });
  test(`${item.id}: a USB plug reaches every socket through the wall`, () => {
    const L = item.part === "cam-case" ? camCaseLayout(v) : item.part === "epaper-case" ? epaperCaseLayout(v) : caseLayout(v);
    const twoPorts = item.part === "cam-case" || v.board === "esp32s3" || v.board === "esp32c6";
    // The C6-DevKitC-1's sockets are further apart, from Espressif's drawing.
    const ports = v.board === "esp32c6" ? [-7.2, 7.2] : v.board === "esp32s3" ? [-6.7, ...S3_CAM.usb, 6.7] : twoPorts ? S3_CAM.usb : [0];
    build(k, (kk) => def.make(kk, v), (solid) => {
      const base = solid.decompose().sort((a, b) => a.boundingBox().min[1] - b.boundingBox().min[1])[0];
      // Two-port boards get 1 mm of slack above and below: many cables are thicker than the spec allows.
      const slack = twoPorts ? 0.9 : 0;
      for (const y of ports) {
        for (const dz of [-slack, slack]) {
          assert.ok(overlap(base, plugAt(L.boardX, L.outerW / 2 + y, L.boardZ + dz, L.boardX + 5)) < 0.01, `the plug at ${y} mm is blocked`);
        }
      }
      return null;
    });
  });
}

test("case-epaper-lafvin-wall-s3: holds the S3 DevKitC-1 and the 30-pin ESP32", () => {
  const item = PRINTS.find((p) => p.id === "case-epaper-lafvin-wall-s3")!;
  const def = partDef(item.part)!;
  const v = cleanValues(def, { ...defaults(def), ...item.values });
  const L = epaperCaseLayout(v);
  build(k, (kk) => def.make(kk, v), (solid) => {
    const [base, lid] = solid.decompose().sort((a, b) => a.boundingBox().min[1] - b.boundingBox().min[1]);
    const flipped = lid.rotate([180, 0, 0]);
    const fb = flipped.boundingBox();
    const placed = flipped.translate([0, -fb.min[1], L.height + 2 - fb.max[2]]);
    for (const id of ["esp32s3", "esp32-doit"]) {
      const b = CASE_BOARDS[id];
      const y0 = L.outerW / 2 - b.width / 2;
      const board = cube(k, L.boardX, y0, L.boardZ, b.length, b.width, 1.6 + 5);
      assert.ok(overlap(base, board) < 0.01 && overlap(placed, board) < 0.01, `${id}: the board hits the case`);
      assert.ok(overlap(base, cube(k, L.boardX, y0, L.boardZ - 0.2, b.length, b.width, 0.2)) > 1, `${id}: nothing under the board`);
      for (const s of [-1, 1]) assert.ok(overlap(base, cube(k, L.boardX, L.outerW / 2 + (s * b.rows) / 2 - 1.27, L.boardZ - 11, b.length, 2.54, 11)) < 0.01, `${id}: a header row hits the frame`);
      for (const y of id === "esp32s3" ? S3_CAM.usb : [0]) assert.ok(overlap(base, plugAt(L.boardX, L.outerW / 2 + y, L.boardZ, L.boardX + 5)) < 0.01, `${id}: the plug at ${y} mm is blocked`);
    }
    return null;
  });
});

for (const item of PRINTS.filter((p) => p.part.endsWith("-sealed"))) {
  const def = partDef(item.part)!;
  const v = cleanValues(def, { ...defaults(def), ...item.values });
  test(`${item.id}: the gland's nut and a plugged-in USB cable fit beside the board`, () => {
    const L = item.part === "cam-case-sealed" ? camCaseSealedLayout(v) : item.part === "epaper-case-sealed" ? epaperCaseSealedLayout(v) : boardCaseSealedLayout(v);
    build(k, (kk) => def.make(kk, v), (solid) => {
      const base = solid.decompose().sort((a, b) => a.boundingBox().min[1] - b.boundingBox().min[1])[0];
      const board = cube(k, L.boardX, L.boardY, L.boardZ, L.length, L.width, 1.6 + 3.2);
      const nuts = [nutAt(L.wall + 0.05, L.outerW / 2, L.glandZ)];
      if ("twoGlands" in L && L.twoGlands) nuts.push(nutAt(L.outerL - L.wall - NUT.t - 0.05, L.outerW / 2, L.glandZ));
      for (const nut of nuts) {
        assert.ok(overlap(board, nut) < 0.01, "the gland's nut hits the board");
        assert.ok(overlap(base, nut) < 0.01, "the gland's nut hits the case");
      }
      // The AI-Thinker ESP32-CAM has no USB socket: its supply goes to the pins.
      if (item.id !== "case-esp32-cam-sealed") {
        for (const y of item.id === "case-esp32s3-cam-sealed" ? S3_CAM.usb : [0]) {
          const plug = plugAt(L.boardX, L.outerW / 2 + y, L.boardZ, PLUG.len);
          assert.ok(overlap(base, plug) < 0.01, `no room for the plug at ${y} mm`);
          assert.ok(overlap(nuts[0], plug) < 0.01, "the plug hits the gland's nut");
        }
      }
      // The board cannot slide into the cable's space, or towards the second gland.
      const slid = cube(k, L.boardX - L.c - 1, L.boardY, L.boardZ, L.length, L.width, 1.6);
      assert.ok(overlap(base, slid) > 0.5, "nothing stops the board from sliding to the gland");
      return null;
    });
  });
}

for (const id of ["case-esp32s3-cam", "case-esp32s3-cam-sealed"]) {
  const item = PRINTS.find((p) => p.id === id)!;
  const def = partDef(item.part)!;
  const v = cleanValues(def, { ...defaults(def), ...item.values });
  test(`${id}: the lens looks out through the middle of its hole`, () => {
    const L = item.part === "cam-case" ? camCaseLayout(v) : camCaseSealedLayout(v);
    assert.ok(Math.abs(L.lensX - (L.boardX + L.length / 2 + S3_CAM.lens)) < 0.51, `the hole is ${(L.lensX - (L.boardX + L.length / 2 + S3_CAM.lens)).toFixed(1)} mm off the lens`);
  });
}

for (const id of ["case-esp32s3-cam", "case-esp32s3-cam-sealed"]) {
  const item = PRINTS.find((p) => p.id === id)!;
  const def = partDef(item.part)!;
  const v = cleanValues(def, { ...defaults(def), ...item.values });
  test(`${id}: the board lies flat, clear of the parts underneath it`, () => {
    const L = item.part === "cam-case" ? camCaseLayout(v) : camCaseSealedLayout(v);
    const mid = L.outerW / 2;
    const wrong: string[] = [];
    build(k, (kk) => def.make(kk, v), (solid) => {
      const base = solid.decompose().sort((a, b) => a.boundingBox().min[1] - b.boundingBox().min[1])[0];
      for (const [what, x, y, l, w, h] of S3_CAM_UNDER) {
        if (overlap(base, cube(k, L.boardX + x, mid + y, L.boardZ - h, l, w, h)) >= 0.01) wrong.push(`${what} hits the case`);
      }
      // Held at the USB end, where plugs push, and past the middle, on both sides.
      for (const [x, l] of [[0, 9], [L.length / 2, 21]]) for (const y of [-14, 0]) {
        if (overlap(base, cube(k, L.boardX + x, mid + y, L.boardZ - 0.2, l, 14, 0.2)) < 1) wrong.push(`nothing under the board at ${x} mm`);
      }
      if (item.part === "cam-case") {
        // A microSD card slides out past the antenna, through the end wall.
        if (overlap(base, cube(k, L.boardX + 60.6, mid - 6, L.boardZ - 2, L.outerL + 5 - L.boardX - 60.6, 12, 1.5)) >= 0.01) wrong.push("the microSD card's way out is blocked");
      }
      return null;
    });
    assert.deepEqual(wrong, []);
  });
}

/**
 * AI-Thinker ESP32-CAM, from published drawings and other people's measured
 * models: 2x8 header rows 22.86 mm apart with pin 1 4.58 mm from the microSD
 * end, an ESP32-S module on the underside at the antenna end, and the lens
 * 8 to 11 mm from the microSD end (it is taped on by hand).
 */
const AI_CAM = { rows: 22.86, pin1: 4.58, pins: 8, module: { l: 25.5, w: 18, h: 3.2 }, reset: { from: 2.75, l: 6.5, h: 3 }, lens: [8, 11] };

test("the board and feature filters find every case", () => {
  for (const item of PRINTS) {
    const isCase = /^(board|epaper|cam)(-mb)?-case/.test(item.part);
    assert.equal(printBoards(item).length > 0, isCase, `${item.id}: boards`);
  }
  // A board's own case is among the ones its filter shows.
  for (const [board, id] of Object.entries(CASE_FOR_BOARD)) assert.ok(printBoards(PRINTS.find((p) => p.id === id)!).includes(board), `${board}: ${id}`);
  const pins = PRINTS.filter((p) => printFeatures(p).includes("pins")).map((p) => p.id);
  assert.deepEqual(pins.sort(), ["case-esp32-pins", "case-esp32c3-pins", "case-esp32c3-supermini-pins", "case-esp32c6-pins", "case-esp32s3-cam-pins", "case-esp32s3-pins", "case-xiao-pins"]);
});

// Real boards, tried in every case that says it takes them: the bare board's length
// and width, how far the antenna sticks out, the header rows' distance and first and
// last pin from the USB end, and the sockets. DevKits: measured in Espressif's CAD files.
const REAL: Record<string, { l: number; w: number; ant?: [number, number]; rows: number; pins: [number, number]; usb: number[] }> = {
  "S3-DevKitC-1": { l: 62.87, w: 25.4, ant: [6.3, 18], rows: 22.86, pins: [8, 61.34], usb: [-6.7, 6.7] },
  "S2-DevKitC-1": { l: 62.87, w: 25.4, ant: [6.3, 18], rows: 22.86, pins: [8, 61.34], usb: [-6.7, 6.7] },
  "C6-DevKitC-1": { l: 51.8, w: 25.4, ant: [6.35, 18], rows: 22.86, pins: [12.12, 50.23], usb: [-7.2, 7.2] },
  "C3-DevKitM-1": { l: 38.91, w: 25.4, ant: [5.38, 13.2], rows: 22.86, pins: [1.68, 37.24], usb: [0] },
  XIAO: { l: 21, w: 17.8, rows: 15.24, pins: [2.88, 18.12], usb: [0] }, // Seeed's size
  SuperMini: { l: 22.5, w: 18, rows: 15.24, pins: [2.36, 20.14], usb: [0] }, // 8 pins a side, centred
  "S3-CAM": { l: 67.6, w: 28.1, rows: 25.4, pins: [11, 59.9], usb: S3_CAM.usb },
  "30-pin ESP32": { l: 51.5, w: 28.5, rows: 22.86, pins: [7, 45], usb: [0] },
  "38-pin ESP32": { l: 54.4, w: 27.9, rows: 25.4, pins: [2, 48], usb: [0] },
};
const layoutOf = (part: string, v: Values) => (part === "board-case" ? caseLayout(v) : part === "epaper-case" ? epaperCaseLayout(v) : part === "board-case-sealed" ? boardCaseSealedLayout(v) : epaperCaseSealedLayout(v));
for (const item of PRINTS.filter((p) => ["board-case", "epaper-case", "board-case-sealed", "epaper-case-sealed"].includes(p.part))) {
  const def = partDef(item.part)!;
  const v = cleanValues(def, { ...defaults(def), ...item.values });
  const roomy = item.part.startsWith("epaper"); // the display makes the inside wide enough for any of them
  const names: string[] =
    v.board === "esp32s3" ? (roomy ? ["S3-DevKitC-1", "S3-CAM", "30-pin ESP32", "38-pin ESP32", "S2-DevKitC-1"] : ["S3-DevKitC-1", "S2-DevKitC-1", "S3-CAM"])
    : v.board === "esp32c6" ? ["C6-DevKitC-1"] : v.board === "esp32c3" ? ["C3-DevKitM-1"] : v.board === "xiao" ? ["XIAO"] : v.board === "esp32c3-supermini" ? ["SuperMini"]
    : v.board === "esp32" && v.rows === 22.86 ? ["30-pin ESP32", "38-pin ESP32"] : [];
  for (const name of names) {
    test(`${item.id}: the ${name} lies flat in it`, () => {
      const b = REAL[name];
      const L = layoutOf(item.part, v);
      const mid = L.outerW / 2;
      const wrong: string[] = [];
      build(k, (kk) => def.make(kk, v), (solid) => {
        const base = solid.decompose().sort((a, c) => a.boundingBox().min[1] - c.boundingBox().min[1])[0];
        const hits = (what: string, m: Manifold) => { if (overlap(base, m) >= 0.01) wrong.push(`${what} hits the case`); };
        hits("the board", cube(k, L.boardX, mid - b.w / 2, L.boardZ, b.l, b.w, 1.6));
        if (b.ant) hits("the antenna", cube(k, L.boardX + b.l, mid - b.ant[1] / 2, L.boardZ + 1.6, b.ant[0], b.ant[1], 0.8));
        for (const side of [-1, 1]) hits("a header row", cube(k, L.boardX + b.pins[0] - 1.27, mid + (side * b.rows) / 2 - 1.27, L.boardZ - 9, b.pins[1] - b.pins[0] + 2.54, 2.54, 9));
        if (name === "S3-CAM") for (const [what, x, y, l, w, h] of S3_CAM_UNDER) if (!what.startsWith("a header")) hits(what, cube(k, L.boardX + x, mid + y, L.boardZ - h, l, w, h));
        // Slid as far to each side as the case lets it, its plugs must still go in. The one-port
        // ESP32 opening is left out: it is the one on the two test-printed cases.
        if (!item.part.endsWith("sealed") && !name.endsWith("-pin ESP32")) {
          const solids = (dy: number) => k.Manifold.union([
            cube(k, L.boardX, mid + dy - b.w / 2, L.boardZ + 0.01, b.l, b.w, 1.6),
            ...[-1, 1].map((side) => cube(k, L.boardX + b.pins[0] - 1.27, mid + dy + (side * b.rows) / 2 - 1.27, L.boardZ - 2.5, b.pins[1] - b.pins[0] + 2.54, 2.54, 2.5)),
          ]);
          for (const side of [-1, 1]) {
            let play = 0;
            while (play < 3 && overlap(base, solids(side * (play + 0.1))) < 0.01) play += 0.1;
            for (const y of b.usb) hits(`the plug at ${y} mm, board ${(side * play).toFixed(1)} mm off`, plugAt(L.boardX, mid + side * play + y, L.boardZ, L.boardX + 5));
          }
        }
        // Held near the USB end and past the middle, so a plug cannot tip it.
        for (const [x0, x1] of [[0, 12], [b.l / 2, b.l]]) if (overlap(base, cube(k, L.boardX + x0, mid - b.w / 2, L.boardZ - 0.2, x1 - x0, b.w, 0.2)) < 1) wrong.push(`nothing under it from ${x0} to ${x1} mm`);
        return null;
      });
      assert.deepEqual(wrong, []);
    });
  }
}

test("case-epaper-lafvin-wall-s3: the ESP32-S3-CAM's camera clears the display", () => {
  const item = PRINTS.find((p) => p.id === "case-epaper-lafvin-wall-s3")!;
  const def = partDef(item.part)!;
  const v = cleanValues(def, { ...defaults(def), ...item.values });
  const L = epaperCaseLayout(v);
  const mid = L.outerW / 2;
  build(k, (kk) => def.make(kk, v), (solid) => {
    const [base, lid] = solid.decompose().sort((a, b) => a.boundingBox().min[1] - b.boundingBox().min[1]);
    const flipped = lid.rotate([180, 0, 0]);
    const fb = flipped.boundingBox();
    const placed = flipped.translate([0, -fb.min[1], L.height + 2 - fb.max[2]]);
    const camera = cube(k, L.boardX + 33.8 + S3_CAM.lens - 4.3, mid - 4.3, L.boardZ + 1.6, 8.6, 8.6, 10.5);
    // The LAFVIN module with the header on its back: 14 mm deep at most.
    const display = cube(k, L.panelX - 45.25, mid - 19, L.height - 14, 90.5, 38, 14);
    assert.ok(overlap(base, camera) < 0.01 && overlap(placed, camera) < 0.01, "the camera hits the case");
    assert.ok(overlap(display, camera) < 0.01, "the camera hits the display");
    return null;
  });
});

test("case-esp32s3-cam-pins: a jumper plug reaches every pin from below, and the lid holds the board down", () => {
  const item = PRINTS.find((p) => p.id === "case-esp32s3-cam-pins")!;
  const def = partDef(item.part)!;
  const v = cleanValues(def, { ...defaults(def), ...item.values });
  const L = camCaseLayout(v);
  const mid = L.outerW / 2;
  build(k, (kk) => def.make(kk, v), (solid) => {
    const pieces = solid.decompose().sort((a, b) => a.boundingBox().min[1] - b.boundingBox().min[1]);
    assert.equal(pieces.length, 2, "the slots cut the base apart");
    const [base, lid] = pieces;
    const flipped = lid.rotate([180, 0, 0]);
    const fb = flipped.boundingBox();
    const placed = flipped.translate([0, -fb.min[1], L.height + 2 - fb.max[2]]);
    const wrong = new Set<string>();
    const b = REAL["S3-CAM"];
    const pitch = (b.pins[1] - b.pins[0]) / 19;
    // 20 pins a side; a plug housing is 2.54 mm square and 14 mm long. The board can sit 0.3 mm off.
    for (const side of [-1, 1]) for (const dy of [-0.3, 0.3]) for (let n = 0; n < 20; n++) {
      const plug = cube(k, L.boardX + b.pins[0] + n * pitch - 1.27, mid + dy + (side * b.rows) / 2 - 1.27, L.boardZ - 16.5, 2.54, 2.54, 14);
      if (overlap(base, plug) >= 0.01) wrong.add(`pin ${n + 1} on side ${side} is blocked`);
    }
    // The pins, 8.5 mm with their plastic, end inside the floor; the plug leaves enough to grip.
    assert.ok(L.boardZ - 8.5 > 1, "the pins stick out of the case");
    assert.ok(16.5 - L.boardZ > 4, "the plugs disappear in the case");
    // Above the board: sockets, module with the camera on it, and the soldered pin ends.
    const above: [string, Manifold][] = [
      ["the USB sockets", cube(k, L.boardX, mid - 10, L.boardZ + 1.6, 8, 20, 3.3)],
      ["the module", cube(k, L.boardX + 43, mid - 9.6, L.boardZ + 1.6, 24.6, 19.2, 3.3)],
      ["the camera", cube(k, L.boardX + 33.8 + S3_CAM.lens - 6, mid - 6, L.boardZ + 1.6, 12, 12, 10.5)],
      ["the pin ends", cube(k, L.boardX + 9.6, mid - 14, L.boardZ + 1.6, 51.6, 2.6, 1.6)],
      ["the pin ends", cube(k, L.boardX + 9.6, mid + 11.4, L.boardZ + 1.6, 51.6, 2.6, 1.6)],
      ["the board", cube(k, L.boardX, mid - 14.05, L.boardZ, 67.6, 28.1, 1.6)],
      ["the case", base],
    ];
    for (const [what, m] of above) if (overlap(placed, m) >= 0.01) wrong.add(`the lid hits ${what}`);
    // Pushed up 0.5 mm at the USB end, or 2 mm at the antenna end, the board meets the posts.
    if (overlap(placed, cube(k, L.boardX, mid - 14.05, L.boardZ + 0.5, 8, 28.1, 1.6)) < 1) wrong.add("nothing holds the USB end down");
    if (overlap(placed, cube(k, L.boardX + 55, mid - 14.05, L.boardZ + 2, 6, 28.1, 1.6)) < 1) wrong.add("nothing holds the antenna end down");
    assert.deepEqual([...wrong], []);
    return null;
  });
});

// Which boards, and how far off the middle each can sit. The 30-pin ESP32 is sold with
// rows 0.9 and 1 inch apart; a printed case that fits the 1 inch one has slots 25.4 mm apart.
for (const [id, boards] of [
  ["case-esp32-pins", [["30-pin ESP32", 22.86], ["30-pin ESP32", 25.4], ["38-pin ESP32", 25.4]]],
  ["case-esp32s3-pins", [["S3-DevKitC-1", 22.86], ["S2-DevKitC-1", 22.86], ["S3-DevKitC-1", 25.4]]],
  ["case-esp32c6-pins", [["C6-DevKitC-1", 22.86]]],
  ["case-esp32c3-pins", [["C3-DevKitM-1", 22.86]]],
  ["case-xiao-pins", [["XIAO", 15.24]]],
  ["case-esp32c3-supermini-pins", [["SuperMini", 15.24]]],
] as [string, [string, number][]][]) {
  test(`${id}: a jumper plug reaches every pin from below, and the lid holds the board down`, () => {
    const item = PRINTS.find((p) => p.id === id)!;
    const def = partDef(item.part)!;
    const v = cleanValues(def, { ...defaults(def), ...item.values });
    const L = caseLayout(v);
    const mid = L.outerW / 2;
    build(k, (kk) => def.make(kk, v), (solid) => {
      const pieces = solid.decompose().sort((a, b) => a.boundingBox().min[1] - b.boundingBox().min[1]);
      assert.equal(pieces.length, 2, "the slots cut the base apart");
      const [base, lid] = pieces;
      const flipped = lid.rotate([180, 0, 0]);
      const fb = flipped.boundingBox();
      const placed = flipped.translate([0, -fb.min[1], L.height + 2 - fb.max[2]]);
      const wrong = new Set<string>();
      if (overlap(placed, base) >= 0.01) wrong.add("the lid hits the base");
      for (const [name, rows] of boards) {
        const b = REAL[name];
        const count = Math.round((b.pins[1] - b.pins[0]) / 2.54);
        for (const side of [-1, 1]) for (const dy of [-0.3, 0.3]) for (let n = 0; n <= count; n++) {
          const plug = cube(k, L.boardX + b.pins[0] + n * 2.54 - 1.27, mid + dy + (side * rows) / 2 - 1.27, L.boardZ - 16.5, 2.54, 2.54, 14);
          if (overlap(base, plug) >= 0.01) wrong.add(`${name}, rows ${rows}: pin ${n + 1} on side ${side} is blocked`);
        }
        const row = (side: number, z: number, h: number) => cube(k, L.boardX + b.pins[0] - 1, mid + (side * rows) / 2 - 1, z, b.pins[1] - b.pins[0] + 2, 2, h);
        for (const side of [-1, 1]) {
          if (overlap(placed, row(side, L.boardZ + 1.6, 1.6)) >= 0.01) wrong.add(`${name}: the lid presses on the pin ends`);
          for (const [x0, x1] of [[0, L.length / 2], [L.length / 2, L.length]]) {
            if (overlap(placed, row(side, L.boardZ + 1.6, 2.2).intersect(cube(k, L.boardX + x0, 0, 0, x1 - x0, 100, 100))) < 0.5) wrong.add(`${name}, rows ${rows}: nothing holds ${x0} to ${x1} mm down`);
          }
        }
        // Between the rows: buttons, sockets and the module, all within 9.5 mm of the middle (6 on the small boards).
        const half = Math.min(9.5, rows / 2 - 1.6);
        if (overlap(placed, cube(k, L.boardX, mid - half, L.boardZ + 1.6, L.length, 2 * half, 4)) >= 0.01) wrong.add("the lid hits parts on the board");
      }
      assert.ok(L.boardZ - 8.5 > 1, "the pins stick out of the case");
      // The dimple is clearly on the 5V row's side: that half of the floor's skin lacks its area, the other half none.
      const skin = (side: number) => overlap(base, cube(k, 0, side > 0 ? mid : 0, 0.7, L.outerL, mid, 0.05)) / 0.05;
      assert.ok(skin(-1) - skin(1) > 5, "the dimple does not point at one row");
      const nearMid = cube(k, 5, mid - 1, 0.1, L.outerL - 10, 2, 0.05);
      assert.ok(nearMid.volume() - overlap(base, nearMid) < 0.001, "the dimple is in the middle");
      assert.deepEqual([...wrong], []);
      return null;
    });
  });
}

test("building a part again and again does not use up memory", () => {
  const def = partDef("board-case")!;
  const v = defaults(def);
  const used = () => process.memoryUsage().external;
  for (let i = 0; i < 5; i++) build(k, (kk) => def.make(kk, v));
  const before = used();
  for (let i = 0; i < 30; i++) build(k, (kk) => def.make(kk, v));
  const grown = (used() - before) / 1e6;
  assert.ok(grown < 60, `30 builds left ${grown.toFixed(0)} MB behind`); // it was 8 MB each when solids were not freed
});

// --- Extra openings ----------------------------------------------------------------

test("openings: text goes both ways, and nonsense is dropped", () => {
  const text = "left_o_30_12_8_8*lid_r_20_15.5_10_6";
  assert.equal(formatOpenings(parseOpenings(text)), text);
  assert.deepEqual(parseOpenings("roof_o_1_1_1_1*left_x_1_1_1_1*left_o_1_1*left_o_a_1_1_1*left_r_1__1_1*"), []);
  assert.equal(parseOpenings(Array(40).fill("lid_o_9_9_3_3").join("*")).length, 12);
  assert.equal(cleanValues(partDef("board-case")!, { openings: "<b>*usb_o_5_9_3_3" }).openings, "usb_o_5_9_3_3");
});

for (const def of PART_DEFS.filter((d) => caseShell(d.id, defaults(d)))) {
  test(`${def.id}: an opening on each side goes through where it was put, on the closed case`, () => {
    // No vents or slots of the case's own, so only the new openings can let the pins through.
    const plain = { ...defaults(def), ...("vents" in defaults(def) ? { vents: false } : {}) };
    const c = caseShell(def.id, plain)!;
    const L = c.outerL, W = c.outerW;
    for (const side of SIDES) {
      const r = openingRange(c, side);
      // Off the middle both ways, so a mirrored opening is caught; on walls, right up under the lid.
      const across = Math.round(r.across[0] + (r.across[1] - r.across[0]) * 0.2) + 1;
      const wall = side !== "lid" && side !== "floor";
      const up = wall ? r.up[1] - 2.5 : Math.round(r.up[0] + 4);
      const v = cleanValues(def, { ...plain, openings: `${side}_r_${across}_${up}_5_4` });
      const o = fitOpening(c, parseOpenings(String(v.openings))[0]);
      assert.ok(!o.moved, `${side}: moved`);
      const [a, z] = [o.across, o.up];
      // A 4 x 3 mm pin pushed 1 mm past the wall and the lid's rim, from outside. Worked out here from the words in the
      // part maker: walls from their left edge as you face them, lid and floor from the USB end and the right side.
      const deep = c.wall + c.rim + 0.2;
      const pinAt = (side_: string, aa: number, zz: number) => ({
        usb: () => cube(k, -1, W - aa - 2, zz - 1.5, deep + 1, 4, 3),
        end: () => cube(k, L - deep, aa - 2, zz - 1.5, deep + 1, 4, 3),
        right: () => cube(k, aa - 2, -1, zz - 1.5, 4, deep + 1, 3),
        left: () => cube(k, L - aa - 2, W - deep, zz - 1.5, 4, deep + 1, 3),
        lid: () => cube(k, aa - 2, zz - 1.5, c.height - 1, 4, 3, c.lidT + 2),
        floor: () => cube(k, aa - 2, zz - 1.5, -1, 4, 3, c.floor + 1.5),
      })[side_]!();
      build(k, (kk) => def.make(kk, v), (solid) => {
        const [base, lid] = solid.decompose().sort((x, y) => x.boundingBox().min[1] - y.boundingBox().min[1]);
        const flipped = lid.rotate([180, 0, 0]);
        const fb = flipped.boundingBox();
        const placed = flipped.translate([0, W / 2 - (fb.min[1] + fb.max[1]) / 2, c.height + c.lidT - fb.max[2]]);
        assert.equal(solid.decompose().length, 2, `${side}: pieces`);
        const blocked = (m: Manifold) => overlap(base, m) + overlap(placed, m);
        assert.ok(blocked(pinAt(side, a, z)) < 0.01, `${side}: the opening is blocked`);
        return null;
      });
      // The untouched case is solid there, so the pin went through the new opening.
      build(k, (kk) => def.make(kk, plain), (solid) => {
        const [base, lid] = solid.decompose().sort((x, y) => x.boundingBox().min[1] - y.boundingBox().min[1]);
        const fb = lid.rotate([180, 0, 0]).boundingBox();
        const placed = lid.rotate([180, 0, 0]).translate([0, W / 2 - (fb.min[1] + fb.max[1]) / 2, c.height + c.lidT - fb.max[2]]);
        assert.ok(overlap(base, pinAt(side, a, z)) + overlap(placed, pinAt(side, a, z)) > 1, `${side}: nothing was there to cut`);
        return null;
      });
    }
  });
}

test("case-led-matrix: the module, its plug and the board fit, and every LED shows", () => {
  const item = PRINTS.find((p) => p.id === "case-led-matrix")!;
  const def = partDef(item.part)!;
  const v = cleanValues(def, { ...defaults(def), ...item.values });
  const L = epaperCaseLayout(v);
  build(k, (kk) => def.make(kk, v), (solid) => {
    const [base, lid] = solid.decompose().sort((a, b) => a.boundingBox().min[1] - b.boundingBox().min[1]);
    const flipped = lid.rotate([180, 0, 0]);
    const fb = flipped.boundingBox();
    const placed = flipped.translate([0, -fb.min[1], L.height + 2 - fb.max[2]]);
    const mid = L.outerW / 2;
    // The longest one measured is 131 x 32 x 14 mm; a 5-pin plug on its end stands out 16 mm.
    const module = cube(k, L.panelX - 65.5, mid - 16, L.height - 14, 131, 32, 14);
    const plug = cube(k, L.panelX + 65.5, mid - 7, L.height - 14, 16, 14, 8);
    assert.ok(overlap(placed, module) < 0.01 && overlap(base, module) < 0.01, "the module does not fit");
    assert.ok(overlap(placed, plug) < 0.01 && overlap(base, plug) < 0.01, "its plug does not fit");
    // The board below, with the tallest thing on it: an S3-CAM's camera.
    assert.ok(overlap(module, cube(k, L.boardX, mid - 14, L.boardZ, 68, 28, 1.6 + 10.5)) < 0.01, "the module hits the board");
    // 32 x 8 LEDs, 3 mm across, about 4 mm apart: 127 x 31 mm in all.
    const leds = cube(k, L.panelX - 63.4, mid - 15.4, L.height - 1, 126.8, 30.8, 4);
    assert.ok(overlap(placed, leds) < 0.05 * 126.8, "the frame covers LEDs");
    // A 128 mm module cannot fall through its window.
    assert.ok(L.winL < 128 && L.winW < 32, "the window is larger than the module");
    return null;
  });
});

test("case-esp32-cam-usb: the stacked boards, plug, buttons, lens, LED and card fit", () => {
  const def = partDef("cam-mb-case")!;
  const L = camMbCaseLayout(defaults(def));
  const mid = L.outerW / 2;
  const end = L.farX;
  build(k, (kk) => def.make(kk, defaults(def)), (solid) => {
    const [base, lid] = solid.decompose().sort((a, b) => a.boundingBox().min[1] - b.boundingBox().min[1]);
    const flipped = lid.rotate([180, 0, 0]);
    const fb = flipped.boundingBox();
    const placed = flipped.translate([0, -fb.min[1], L.height + 2 - fb.max[2]]);
    const wrong: string[] = [];
    const clear = (what: string, m: Manifold) => { if (overlap(base, m) >= 0.01 || overlap(placed, m) >= 0.01) wrong.push(what); };
    clear("the camera board", cube(k, end - 40.5, mid - 13.5, L.boardZ, 40.5, 27, 1.6 + 2.5));
    clear("the camera", cube(k, end - 11 - 4.3, mid - 4.3, L.boardZ + 1.6, 11.6, 8.6, 10.5));
    for (const shift of [0, 3]) {
      const x = end - 40.5 - shift; // the MB board's USB end
      const top = L.boardZ - 11;
      clear("the MB board", cube(k, x, mid - 13.5, top - 1.6, 40.5, 27, 1.6));
      for (const s of [-1, 1]) clear("the MB's solder joints", cube(k, x + 15, mid + s * 11.43 - 1.3, top - 4.6, 22, 2.6, 3));
      clear("the MB's buttons", cube(k, x + 1.5, mid - 15, top, 8, 30, 3.5));
// The fattest moulding found is 13 x 8 mm; the board can sit half a millimetre off.
      for (const dy of [-0.5, 0.5]) for (const dz of [-0.4, 0.4]) {
        const z = top + 1.5 + dz;
        clear("the USB plug", k.Manifold.union(cube(k, -5, mid + dy - 6.5, z - 3, x + 5, 13, 6), cube(k, -5, mid + dy - 5.5, z - 4, x + 5, 11, 8)));
      }
      if (overlap(base, cube(k, x, mid - 13.5, top - 1.8, 40.5, 27, 0.2)) < 5) wrong.push("nothing under the MB board");
    }
    for (const d of AI_CAM.lens) clear("the lens's view", k.Manifold.cylinder(20, 3.75, 3.75, 24).translate([end - d, mid, L.boardZ + 1.6 + 8]));
    clear("the flash LED's light", k.Manifold.cylinder(20, 2.5, 2.5, 24).translate([end - 30.2, mid - 11, L.boardZ + 3.5]));
    clear("the microSD card's way out", cube(k, end - 10, mid - 6, L.boardZ + 1.6 + 0.4, 20, 12, 1.5));
    assert.deepEqual(wrong, []);
    assert.ok(overlap(base, placed) < 0.01, "the lid hits the base");
    return null;
  });
});

/** A jumper wire's housing on a header pin, below the header's plastic, and the bend of its wire. */
const JUMPER = 2.5 + 14 + 2;

test("case-esp32-cam-sealed: pins with jumper wires, the module underneath and the lens fit", () => {
  const item = PRINTS.find((p) => p.id === "case-esp32-cam-sealed")!;
  const def = partDef(item.part)!;
  const v = cleanValues(def, { ...defaults(def), ...item.values });
  const L = camCaseSealedLayout(v);
  const sdEnd = L.boardX + L.length;
  const mid = L.outerW / 2;
  const wrong: string[] = [];
  build(k, (kk) => def.make(kk, v), (solid) => {
    const base = solid.decompose().sort((a, b) => a.boundingBox().min[1] - b.boundingBox().min[1])[0];
    const hits = (what: string, m: Manifold) => { if (overlap(base, m) >= 0.01) wrong.push(`${what} hits the case`); };
    const x0 = sdEnd - AI_CAM.pin1 - (AI_CAM.pins - 1) * 2.54 - 1.27;
    for (const side of [-1, 1]) hits("a header row with jumper wires", cube(k, x0, mid + (side * AI_CAM.rows) / 2 - 1.27, L.boardZ - JUMPER, AI_CAM.pins * 2.54, 2.54, JUMPER));
    hits("the ESP32-S module", cube(k, L.boardX, mid - AI_CAM.module.w / 2, L.boardZ - AI_CAM.module.h, AI_CAM.module.l, AI_CAM.module.w, AI_CAM.module.h));
    // The reset button is underneath too, beside the module; keep both sides free.
    for (const y of [mid - L.width / 2, mid + L.width / 2 - 4]) hits("the reset button", cube(k, L.boardX + AI_CAM.reset.from, y, L.boardZ - AI_CAM.reset.h, AI_CAM.reset.l, 4, AI_CAM.reset.h));
    // It rests on something at both ends, so it cannot tip.
    for (const x of [L.boardX, sdEnd - 3]) if (overlap(base, cube(k, x, L.boardY, L.boardZ - 0.2, 3, L.width, 0.2)) < 1) wrong.push("nothing under one end of the board");
    return null;
  });
  const [near, far] = AI_CAM.lens.map((d) => sdEnd - d);
  // Wherever the camera is taped, the 7.5 mm lens barrel is inside the hole.
  if (Math.max(Math.abs(near - L.lensX), Math.abs(far - L.lensX)) + 3.75 > L.lensD / 2) wrong.push(`the lens is ${(Math.min(near, far) - L.lensX).toFixed(1)} to ${(Math.max(near, far) - L.lensX).toFixed(1)} mm off the middle of a ${L.lensD} mm hole`);
  assert.deepEqual(wrong, []);
});

// --- Fit: robot plates ------------------------------------------------------------------

for (const [id, axle] of [
  ["chassis-plate", (v: Values) => -Number(v.length) / 2 + 30],
  ["balance-base", balanceAxleX],
] as const) {
  for (const extra of [{}, { wheel: 90, motorLength: 80, motorWidth: 28 }, { wheel: 40, motorWidth: 18 }] as Values[]) {
    const v = valuesOf(id, extra);
    test(`${id} ${JSON.stringify(extra)}: motors and wheels clear the plate`, () => {
      const t = Number(v.thickness);
      const M = motorLayout(v, Number(v.length), Number(v.width), axle(v));
      assert.ok(M.rear >= -Number(v.length) / 2 - 0.01 && M.front + 3.3 <= Number(v.length) / 2, "the motor hangs off the plate");
      build(k, (kk) => partDef(id)!.make(kk, v), (plate) => {
        for (const side of [-1, 1]) {
          const my = side * M.motorY;
          // The motor body, under the plate (up, as printed).
          const motor = cube(k, M.rear, my - M.mW / 2, t, M.mL, M.mW, M.mH);
          assert.ok(overlap(plate, motor) < 0.01, "a motor hits the plate or its rails");
          // The rails hold it: they touch a slightly wider motor.
          assert.ok(overlap(plate, cube(k, M.rear + 5, my - M.mW / 2 - 0.5, t, M.mL - 10, M.mW + 1, 2)) > 0.1, "no rails beside the motor");
          // The wheel, on the shaft beside the motor.
          const y0 = side > 0 ? my + M.mW / 2 + 2 : my - M.mW / 2 - 2 - 26;
          const wheel = k.Manifold.cylinder(26, M.R, M.R, 48).rotate([-90, 0, 0]).translate([M.axleX, y0, t + M.mH / 2]);
          assert.ok(overlap(plate, wheel) < 0.01, `a wheel rubs the plate: ${overlap(plate, wheel).toFixed(2)} mm³`);
        }
        if (id === "chassis-plate") {
          // The skid reaches the floor: its tip is as far from the plate as the floor is.
          const top = plate.boundingBox().max[2];
          assert.ok(Math.abs(top - (t + M.deck)) < 0.05, `skid ends at ${top}, floor at ${t + M.deck}`);
        }
        return null;
      });
    });
  }
}

test("sonar bracket: both transducers pass through, foot slots on the 10 mm grid", () => {
  const v = valuesOf("sonar-bracket");
  const S = sonarLayout(v);
  build(k, (kk) => partDef("sonar-bracket")!.make(kk, v), (part) => {
    for (const s of [-1, 1]) {
      const can = k.Manifold.cylinder(20, 8, 8, 64).translate([(s * S.spacing) / 2, S.t + S.centre, -5]);
      assert.ok(overlap(part, can) < 0.01, "a transducer hits the face");
      // The module's board (45 x 20) sits behind the face, above the foot.
      assert.ok(overlap(part, cube(k, -22.5, S.t + S.centre - 10, S.t, 45, 20, 1.6)) < 0.01, "the module's board hits the bracket");
      // An M3 bolt through each slot.
      const bolt = k.Manifold.cylinder(10, 1.5, 1.5, 24).rotate([-90, 0, 0]).translate([s * 15, -2, S.t + S.foot / 2 + 1]);
      assert.ok(overlap(part, bolt) < 0.01, "no slot for the bolt");
    }
    return null;
  });
});

test("line sensor mount: bolts on the grid, slots run down each tab", () => {
  const v = valuesOf("line-mount");
  const L = lineLayout(v);
  build(k, (kk) => partDef("line-mount")!.make(kk, v), (part) => {
    for (const s of [-1, 1]) {
      const down = k.Manifold.cylinder(10, 1.5, 1.5, 24).translate([s * 20, L.depth / 2 + 1.5, -2]);
      assert.ok(overlap(part, down) < 0.01, "no hole for the bolt into the plate");
      for (const z of [L.bar + 4.8, L.bar + L.drop - 4]) {
        const bolt = k.Manifold.cylinder(10, 1.5, 1.5, 24).rotate([-90, 0, 0]).translate([(s * L.spacing) / 2, -2, z]);
        assert.ok(overlap(part, bolt) < 0.01, `the slot does not reach ${z.toFixed(1)}`);
      }
    }
    return null;
  });
});

test("fit test: the peg slides into every pocket, which are 0.1, 0.2 and 0.3 mm bigger each side", () => {
  build(k, (kk) => partDef("fit-test")!.make(kk, {}), (solid) => {
    const [plate, peg] = solid.decompose().sort((a, b) => a.boundingBox().min[1] - b.boundingBox().min[1]);
    const pb = peg.boundingBox();
    assert.ok(Math.abs(pb.max[0] - pb.min[0] - FIT_TEST.peg) < 0.01, "peg size");
    FIT_TEST.gaps.forEach((g, i) => {
      const inPocket = peg.translate([fitPocketX(i) - (pb.min[0] + pb.max[0]) / 2, 14 - (pb.min[1] + pb.max[1]) / 2, 0]);
      assert.ok(overlap(plate, inPocket) < 0.01, `the peg does not fit pocket ${i + 1}`);
      // ...and it is the stated gap: a peg 2 x (gap + 0.05) bigger would not.
      const bigger = k.Manifold.cube([FIT_TEST.peg + 2 * g + 0.1, FIT_TEST.peg + 2 * g + 0.1, 2]).translate([fitPocketX(i) - FIT_TEST.peg / 2 - g - 0.05, 14 - FIT_TEST.peg / 2 - g - 0.05, 0.5]);
      assert.ok(overlap(plate, bigger) > 0.01, `pocket ${i + 1} is bigger than ${g} mm each side`);
    });
    return null;
  });
});

test("radiation shield: rings stack on their posts with air between, rods pass through every piece", () => {
  for (const extra of [{}, { gap: 10, skirt: 24 }, { diameter: 150, opening: 100 }] as Values[]) {
    const v = valuesOf("shield-plate", extra);
    const S = shieldLayout(v);
    for (const id of ["shield-plate", "shield-top", "shield-base"]) {
      build(k, (kk) => partDef(id)!.make(kk, v), (m) => {
        // Turned over as used: posts and skirt point down. Keep a copy beyond the free.
        const turned = m.rotate([180, 0, 0]);
        const tb = turned.boundingBox();
        // Rest the turned piece on z = 0, then on another ring.
        const ring = turned.translate([0, 0, -tb.min[2]]);
        const below = ring; // a second ring under it
        const above = ring.translate([0, 0, S.gap + S.t]);
        assert.ok(overlap(below, above) < 0.01, `${id}: stacked pieces overlap`);
        // Air between the skirt above and the ring below it: at least 3 mm over the lower ring's top.
        const airLayer = k.CrossSection.circle(S.D / 2 - 0.5, 64).subtract(k.CrossSection.circle(S.D / 2 - 3, 64)).extrude(3).translate([0, 0, S.gap + S.t + 0.01]);
        if (id !== "shield-base") assert.ok(overlap(below.add(above), airLayer) < 0.01, `${id}: no air gap under the skirt`);
        for (const [x, y] of S.posts) {
          const rod = k.Manifold.cylinder(200, 1.5, 1.5, 24).translate([x, -y, -50]);
          assert.ok(overlap(turned, rod) < 0.01, `${id}: no hole for the rod at ${x.toFixed(1)}, ${y.toFixed(1)}`);
        }
        return null;
      });
    }
  }
});

for (const extra of [{}, { tilt: false }, { bodyLength: 23.5, bodyWidth: 13, tabHeight: 16.5, holeSpacing: 28.5, clearance: 0.5 }] as Values[]) {
  test(`pan and tilt mount ${JSON.stringify(extra)}: servos, tabs, screws and cable fit`, () => {
    const v = valuesOf("pan-tilt", extra);
    const S = servoLayout(v);
    build(k, (kk) => partDef("pan-tilt")!.make(kk, v), (solid) => {
      assert.equal(solid.decompose().length, pieceCount("pan-tilt", v));
      // The pan servo stands on the base between the walls, its tabs on the bridges.
      assert.ok(overlap(solid, cube(k, -S.l / 2, -S.w / 2, S.t, S.l, S.w, S.body.h)) < 0.01, "the pan servo's body hits the base");
      assert.ok(overlap(solid, cube(k, -S.body.tabL / 2, -S.w / 2, S.t + S.tabZ, S.body.tabL, S.w, S.body.tabT)) < 0.01, "the tabs hit the base");
      for (const s of [-1, 1]) {
        assert.ok(overlap(solid, cube(k, (s * S.holes) / 2 - 1.5, -S.w / 2, S.t + S.tabZ - 0.3, 3, S.w, 0.3)) > 0.1, "nothing under a tab");
        assert.ok(overlap(solid, k.Manifold.cylinder(4, 0.6, 0.6, 12).translate([(s * S.holes) / 2, 0, S.t + S.tabZ - 3.5])) < 0.01, "no hole for a tab screw");
        // The cable leaves the body's end under the bridge.
        assert.ok(overlap(solid, cube(k, s > 0 ? S.l / 2 : -S.reach - 1, -2, S.t + 0.5, S.reach - S.l / 2 + 1, 4, 3)) < 0.01, "no way out for the cable");
      }
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
        assert.ok(overlap(solid, k.Manifold.cylinder(20, 1.5, 1.5, 16).translate([sx * S.base.bolts[0], sy * S.base.bolts[1], -1])) < 0.01, "no hole for a base bolt");
      }
      if (S.tilt) {
        // The tilt servo goes through the bracket's window, its tabs flat on the face on the bed.
        const y = S.tiltY + S.winYc;
        assert.ok(overlap(solid, cube(k, -S.w / 2, y - S.l / 2, -(S.body.h - S.tabZ), S.w, S.l, S.body.h)) < 0.01, "the tilt servo does not go through the window");
        for (const s of [-1, 1]) assert.ok(overlap(solid, k.Manifold.cylinder(5, 0.6, 0.6, 12).translate([0, y + (s * S.holes) / 2, -1])) < 0.01, "no hole for a tilt tab screw");
        assert.ok(overlap(solid, cube(k, -S.body.tabL / 2, y - 2, 0, S.body.tabL, 4, 0.5)) > 0.1, "the tabs have nothing to screw to");
      }
      // The head plate's holes for the horn and the Sharp sensor are open.
      for (const x of [0, -18.5, 18.5]) assert.ok(overlap(solid, k.Manifold.cylinder(10, 1.4, 1.4, 16).translate([x, S.headY, -1])) < 0.01, `no hole at ${x} in the head plate`);
      return null;
    });
  });
}

for (const extra of [{}, { cellLength: 60, cellWidth: 10, boltSpacing: 10 }, { cellLength: 100, cellWidth: 20, pad: 3, thickness: 10 }] as Values[]) {
  test(`scale plates ${JSON.stringify(extra)}: the load cell bolts to both pads and its middle is free`, () => {
    const v = valuesOf("scale-base", extra);
    const S = scaleLayout(v);
    build(k, (kk) => {
      const base = partDef("scale-base")!.make(kk, v);
      const top = partDef("scale-top")!.make(kk, v);
      const z = S.t + S.pad; // the cell's underside
      const cell = cube(k, -S.cl / 2, -S.cw / 2, z, S.cl, S.cw, S.cw);
      const platform = top.rotate([180, 0, 0]).translate([0, 0, z + S.cw + S.pad + S.t]);
      assert.ok(overlap(base, cell) < 0.01 && overlap(platform, cell) < 0.01, "the cell hits a plate");
      assert.ok(overlap(base, cube(k, -S.cl / 2, -S.cw / 2, z - 0.3, 10, S.cw, 0.3)) > 1, "the base's pad does not hold the cell");
      assert.ok(overlap(platform, cube(k, S.cl / 2 - 10, -S.cw / 2, z + S.cw, 10, S.cw, 0.3)) > 1, "the platform's pad does not hold the cell");
      // The middle of the cell can bend: nothing within 2 mm of it between the pads.
      const mid = cube(k, -S.cl / 2 + S.padL + 0.5, -S.cw / 2 - 2, z - 2, S.cl - 2 * S.padL - 1, S.cw + 4, S.cw + 4);
      assert.ok(overlap(base, mid) < 0.01 && overlap(platform, mid) < 0.01, "a plate touches the middle of the cell");
      for (const hx of S.holesX) {
        assert.ok(overlap(base, k.Manifold.cylinder(z + 1, S.baseHole / 2 - 0.2, S.baseHole / 2 - 0.2, 16).translate([hx, 0, -0.5])) < 0.01, "no bolt hole in the base");
        assert.ok(overlap(platform, k.Manifold.cylinder(S.pad + S.t + 1, S.topHole / 2 - 0.2, S.topHole / 2 - 0.2, 16).translate([-hx, 0, z + S.cw])) < 0.01, "no bolt hole in the platform");
      }
      return base;
    });
  });
}

for (const extra of [{}, { stand: false }, { boardWidth: 60, boardHeight: 40, holesX: 54, holesY: 34, windowWidth: 45, windowHeight: 30, depth: 4 }] as Values[]) {
  test(`display frame ${JSON.stringify(extra)}: the display and its board fit, screws reach the posts`, () => {
    const v = valuesOf("display-frame", extra);
    const F = frameLayout(v);
    build(k, (kk) => partDef("display-frame")!.make(kk, v), (frame) => {
      assert.ok(overlap(frame, cube(k, -F.pcb[0] / 2 - 0.3, -F.pcb[1] / 2 - 0.3, F.t + F.depth, F.pcb[0] + 0.6, F.pcb[1] + 0.6, 1.6)) < 0.01, "the board hits the frame");
      assert.ok(overlap(frame, cube(k, -F.pcb[0] / 2, -F.pcb[1] / 2, F.t + F.depth - 0.3, F.pcb[0], F.pcb[1], 0.3)) > 1, "the posts do not reach the board");
      if (!("boardWidth" in extra)) {
        assert.ok(overlap(frame, cube(k, -LCD1602.frame[0] / 2, -LCD1602.frame[1] / 2, F.t, LCD1602.frame[0], LCD1602.frame[1], F.depth)) < 0.01, "the LCD's metal frame hits a post");
      }
      assert.ok(overlap(frame, cube(k, F.winX - F.win[0] / 2 + 0.5, F.winY - F.win[1] / 2 + 0.5, -1, F.win[0] - 1, F.win[1] - 1, F.t + 2)) < 0.01, "the window is blocked");
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
        const screw = k.Manifold.cylinder(F.depth + 3, 1.2, 1.2, 16).translate([(sx * F.holes[0]) / 2, (sy * F.holes[1]) / 2, F.t + 0.7]);
        assert.ok(overlap(frame, screw) < 0.01, "no pilot hole in a post");
      }
      assert.equal(frame.boundingBox().max[2] > F.t + F.depth + 1, F.stand, "legs only with the stand");
      return null;
    });
  });
}

for (const def of PART_DEFS) {
  test(`${def.id}: assembly picture ${HAS_ASSEMBLY.has(def.id) ? "builds" : "is not offered"}`, () => {
    const v = defaults(def);
    if (!HAS_ASSEMBLY.has(def.id)) {
      assert.equal(build(k, (kk) => def.make(kk, v)).checked, undefined);
      return;
    }
    const { mesh, triangleParts } = buildAssembly(k, (kk) => assembly(kk, def.id, v)!.map((p) => p.solid));
    assert.ok(mesh.pieces >= 2, "an assembly has the part and what fits it");
    assert.equal(triangleParts.length, mesh.triangles.length / 3);
  });
}

test("chassis assembly: the wheels and the skid both stand on the floor", () => {
  const v = valuesOf("chassis-plate");
  const length = Number(v.length), width = Number(v.width);
  build(k, (kk) => {
    const pieces = assembly(kk, "chassis-plate", v)!;
    const plate = pieces[0].solid;
    const wheels = pieces.filter((p) => p.colour[0] === 52);
    const floor = Math.min(...wheels.map((w) => w.solid.boundingBox().min[2]));
    assert.ok(Math.abs(floor) < 0.05, `wheels bottom at ${floor}`);
    assert.ok(Math.abs(plate.boundingBox().min[2] - floor) < 0.05, `skid bottom at ${plate.boundingBox().min[2]}, floor at ${floor}`);
    assert.ok(length > 0 && width > 0);
    return plate;
  });
});

console.log(`${passed} passed, ${failures} failed`);
if (failures) process.exit(1);
