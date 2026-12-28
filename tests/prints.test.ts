// The 3D-printable parts: every catalog entry builds into one clean solid that
// fits a 220 x 220 mm bed, every part builds across its parameter ranges, and
// the things each part is for (boards, lids, motors, wheels, transducers) fit
// it with nothing overlapping. Run with:
//   node --experimental-strip-types tests/prints.test.ts
import assert from "node:assert/strict";
import { build, loadKernel, type Kernel, type Manifold } from "../src/lib/print/kernel.ts";
import { CASE_BOARDS, FIT_TEST, LCD1602, PART_DEFS, balanceAxleX, boardCaseSealedLayout, camCaseLayout, camCaseSealedLayout, caseLayout, cleanValues, defaults, epaperCaseLayout, epaperCaseSealedLayout, fitPocketX, frameLayout, lineLayout, motorLayout, partDef, pieceCount, scaleLayout, servoLayout, shieldLayout, sonarLayout, type Values } from "../src/lib/print/parts.ts";
import { BED, CASE_FOR_BOARD, PRINTS } from "../src/data/prints.ts";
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
    assert.ok(CASE_BOARDS[board], `${board}: no case board shape`);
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
    }
    sets.push(lo, hi);
    for (let i = 0; i < 12; i++) {
      const v: Values = {};
      for (const p of def.params) {
        if (p.kind === "number") v[p.key] = p.min + Math.round(((p.max - p.min) * rand()) / p.step) * p.step;
        else if (p.kind === "bool") v[p.key] = rand() > 0.5;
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
        assert.ok(overlap(lid, cube(k, L.winX - L.winL / 2 + 1, L.panelY - L.winW / 2 + 1, -1, L.winL - 2, L.winW - 2, 10)) < 0.01, "the viewing window is blocked");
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
      assert.ok(overlap(lid, cube(k, L.winX - L.winL / 2 + 1, L.panelY - L.winW / 2 + 1, -1, L.winL - 2, L.winW - 2, L.lidT + 2)) < 0.01, "the viewing window is blocked");
      assert.ok(overlap(lid, cube(k, L.winX - L.pocketL / 2 + 1, L.panelY - L.pocketW / 2 + 1, L.lidT - L.pocketDepth + 0.1, L.pocketL - 2, L.pocketW - 2, L.pocketDepth - 0.2)) < 0.01, "the acrylic pocket is blocked");
      assert.equal(solid.boundingBox().min[2], 0);
      return null;
    });
  });
}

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
