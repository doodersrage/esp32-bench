// Control panel for the ble-control project (src/components/BleControl.astro).
import { BLE_LED, BLE_SERVICE, BLE_STATE, parseState } from "../lib/ble-control";
import { BLE_UI } from "../i18n/strings/ble-control";
import { pageLocale, translator } from "../i18n/t";

// The parts of Web Bluetooth used here; TypeScript's own types leave it out.
interface Characteristic extends EventTarget {
  value?: DataView;
  readValue(): Promise<DataView>;
  writeValueWithResponse(value: BufferSource): Promise<void>;
  startNotifications(): Promise<Characteristic>;
}
interface Service {
  getCharacteristic(id: string): Promise<Characteristic>;
}
interface Gatt {
  connected: boolean;
  connect(): Promise<Gatt>;
  disconnect(): void;
  getPrimaryService(id: string): Promise<Service>;
}
interface Device extends EventTarget {
  gatt?: Gatt;
}
interface Bluetooth {
  requestDevice(options: { filters: { services: string[] }[] }): Promise<Device>;
}

const t = translator(BLE_UI, pageLocale());
const bluetooth = (navigator as Navigator & { bluetooth?: Bluetooth }).bluetooth;

for (const root of document.querySelectorAll<HTMLElement>("[data-ble]")) {
  const el = <T extends HTMLElement>(name: string) => root.querySelector<T>(`[${name}]`)!;
  const connectButton = el<HTMLButtonElement>("data-connect");
  const ledButton = el<HTMLButtonElement>("data-led");
  const status = el("data-status");
  const ledState = el("data-led-state");
  const buttonState = el("data-button-state");
  const uptime = el("data-uptime");

  if (!bluetooth) {
    connectButton.disabled = true;
    status.textContent = t(window.isSecureContext ? "unsupported" : "insecure");
    continue;
  }

  let gatt: Gatt | undefined;
  let led: Characteristic | undefined;
  let ledOn = false;
  let failure = "";
  const seen = new WeakSet<Device>();

  const show = (value: DataView | undefined) => {
    const state = value && parseState(value);
    if (!state) return;
    ledOn = state.led;
    ledButton.textContent = t(ledOn ? "ledOff" : "ledOn");
    ledState.textContent = t(ledOn ? "on" : "off");
    buttonState.textContent = t(state.button ? "pressed" : "released");
    uptime.textContent = t("seconds", { n: state.uptime });
  };

  const closed = () => {
    gatt = led = undefined;
    ledOn = false;
    ledButton.disabled = true;
    ledButton.textContent = t("ledOn");
    connectButton.textContent = t("connect");
    for (const value of [ledState, buttonState, uptime]) value.textContent = "-";
    status.textContent = failure || t("disconnected");
    failure = "";
  };

  const problem = (e: unknown) => t("failed", { message: e instanceof Error ? e.message : String(e) });

  connectButton.addEventListener("click", async () => {
    if (gatt?.connected) {
      gatt.disconnect();
      return;
    }
    connectButton.disabled = true;
    try {
      const device = await bluetooth.requestDevice({ filters: [{ services: [BLE_SERVICE] }] });
      status.textContent = t("connecting");
      // The browser returns the same device object each time; `closed` is only added once to each.
      if (!seen.has(device)) {
        seen.add(device);
        device.addEventListener("gattserverdisconnected", () => closed());
      }
      gatt = device.gatt;
      if (!gatt) throw new Error("GATT");
      await gatt.connect();
      const service = await gatt.getPrimaryService(BLE_SERVICE);
      const ledChar = await service.getCharacteristic(BLE_LED);
      const state = await service.getCharacteristic(BLE_STATE);
      state.addEventListener("characteristicvaluechanged", () => show(state.value));
      await state.startNotifications();
      show(await state.readValue());
      if (!gatt?.connected) throw new Error(t("disconnected"));
      led = ledChar;
      ledButton.disabled = false;
      connectButton.textContent = t("disconnect");
      status.textContent = t("connected");
    } catch (e) {
      if (e instanceof DOMException && e.name === "NotFoundError" && !gatt?.connected) {
        status.textContent = t("noDevice");
      } else {
        failure = problem(e);
        if (gatt?.connected) gatt.disconnect(); // `closed` then shows the failure
        else closed();
      }
    } finally {
      connectButton.disabled = false;
    }
  });

  ledButton.addEventListener("click", async () => {
    if (!led) return;
    ledButton.disabled = true;
    try {
      // The board's next state report updates the page.
      await led.writeValueWithResponse(new Uint8Array([ledOn ? 0 : 1]));
    } catch (e) {
      if (led) status.textContent = problem(e);
    } finally {
      ledButton.disabled = !led;
    }
  });
}
