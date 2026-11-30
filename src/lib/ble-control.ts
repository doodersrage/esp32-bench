// What the ble-control sketch (src/data/modules.ts) and its control panel agree
// on. tests/ble-control.test.ts checks that the sketch uses the same IDs.
export const BLE_SERVICE = "12427573-3704-487e-85cd-5d45adf2e89f";
export const BLE_LED = "a2ac84ea-480f-4442-9788-938d70627e73";
export const BLE_STATE = "f4a5d0dd-aae4-49ed-9b16-407c22534ac6";

export interface BoardState {
  led: boolean;
  button: boolean;
  /** Seconds since the board started */
  uptime: number;
}

/** The board's six-byte state: LED, button, then uptime (lowest byte first). Null if it is too short. */
export function parseState(v: DataView): BoardState | null {
  if (v.byteLength < 6) return null;
  return { led: v.getUint8(0) !== 0, button: v.getUint8(1) !== 0, uptime: v.getUint32(2, true) };
}
