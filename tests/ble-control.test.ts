// Run: node --experimental-strip-types tests/ble-control.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BLE_LED, BLE_SERVICE, BLE_STATE, parseState } from "../src/lib/ble-control.ts";

const view = (...bytes: number[]) => new DataView(new Uint8Array(bytes).buffer);
assert.deepEqual(parseState(view(1, 0, 0x2c, 0x01, 0, 0)), { led: true, button: false, uptime: 300 });
assert.deepEqual(parseState(view(0, 1, 0xff, 0xff, 0xff, 0xff)), { led: false, button: true, uptime: 4294967295 });
assert.equal(parseState(view(1, 0, 0)), null);
// A view that starts partway into its buffer, as a browser may hand over.
assert.deepEqual(parseState(new DataView(new Uint8Array([9, 9, 1, 1, 5, 0, 0, 0]).buffer, 2)), { led: true, button: true, uptime: 5 });

const sketches = readFileSync(new URL("../src/data/modules.ts", import.meta.url), "utf8");
for (const [name, id] of [["SERVICE_UUID", BLE_SERVICE], ["LED_UUID", BLE_LED], ["STATE_UUID", BLE_STATE]]) {
  assert.ok(sketches.includes(`#define ${name} "${id}"`), `the sketch and the panel use the same ${name}`);
}
console.log("ble control: all checks pass");
