// Sound, sensing, power and Bluetooth/USB device projects. Except for the
// VL53L0X and the OLED, the sketches talk to their modules without a library.
// Spread into PROJECTS in projects.ts.
import type { BoardId } from "./boards";
import type { Project } from "./projects";
import { WIFI, benchSettings } from "./bench-settings";
import { BOM } from "../lib/shop";

const R = String.raw;
const ADDED = "2026-11-30";
const UNTESTED = ["Not tested on hardware yet. Compiles for every board listed with Arduino-ESP32 cores 3.3.12 and 4.0.0."];

const THREE: BoardId[] = ["esp32", "esp32s3", "esp32c3"];
const I2C_VARS: Project["vars"] = {
  esp32: { SDA: "21", SCL: "22" },
  esp32s3: { SDA: "8", SCL: "9" },
  esp32c3: { SDA: "6", SCL: "7" },
};
const BOARD_PARTS: [number, string, string?][] = [
  [1, "ESP32 dev board", BOM.esp32DevKit],
  [1, "or ESP32-S3-DevKitC-1", BOM.esp32S3DevKitC],
  [1, "or ESP32-C3-DevKitM-1", BOM.esp32C3DevKitM],
];

/** Collects typed commands without holding up the sketch. */
const READ_LINE = R`bool readLine(String& out) {  // true when a whole line has been typed
  static String line;
  while (Serial.available()) {
    const char c = Serial.read();
    if (c == '\n' || c == '\r') {
      if (line.length() == 0) continue;
      out = line;
      line = "";
      out.trim();
      return true;
    }
    if (line.length() < 160) line += c;
  }
  return false;
}`;

export const MODULE_PROJECTS: Project[] = [
  {
    id: "ble-control", needs: [], name: "Bluetooth LE control panel", level: "Intermediate", mins: 10, tags: ["no-parts", "wireless", "lights"], added: ADDED,
    sum: "Switch the board's LED and watch its BOOT button over Bluetooth LE, from a control panel on this page. No app, Wi-Fi or extra parts needed.",
    boards: THREE,
    vars: {
      esp32: { LED: "2", BTN: "0", RGB: "false", ON: "HIGH" },
      esp32s3: { LED: "38", BTN: "0", RGB: "true", ON: "HIGH" },
      esp32c3: { LED: "8", BTN: "9", RGB: "true", ON: "HIGH" },
      "esp32c3-supermini": { LED: "8", BTN: "9", RGB: "false", ON: "LOW" },
    },
    pins: ["%LED%", "%BTN%"], libs: ["BLE (built in)"], baud: 115200,
    parts: BOARD_PARTS,
    wiring: [
      ["Onboard LED", "GPIO %LED%", "Already on most boards"],
      ["BOOT button", "GPIO %BTN%", "Already on the board"],
    ],
    code: R`// Bluetooth LE control panel: a browser writes the LED's state, and the board
// sends back the LED, the BOOT button and its uptime.
// Arduino-ESP32 core 4 has a new Bluetooth library, so the Bluetooth code is
// here twice: core 4 first, then core 3.
#if ESP_ARDUINO_VERSION_MAJOR >= 4
#include <BLE.h>
#else
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#if defined(CONFIG_BLUEDROID_ENABLED)
#include <BLE2902.h>
#endif
#endif

// The control panel on the project page looks for these.
#define SERVICE_UUID "12427573-3704-487e-85cd-5d45adf2e89f"
#define LED_UUID "a2ac84ea-480f-4442-9788-938d70627e73"
#define STATE_UUID "f4a5d0dd-aae4-49ed-9b16-407c22534ac6"

const int LED = %LED%;
const bool LED_IS_RGB = %RGB%;  // an addressable RGB LED rather than a plain one
const int LED_ON = %ON%;        // the level that lights a plain LED
const int BUTTON = %BTN%;       // the BOOT button

// Set by the Bluetooth task, acted on in loop().
volatile bool connected = false, ledWanted = false;
bool wasConnected = false, ledOn = false, wasPressed = false;
unsigned long lastSent = 0;

#if ESP_ARDUINO_VERSION_MAJOR >= 4

BLECharacteristic stateChar;

void startAdvertising() {
  BLE.startAdvertising();
}

void publishState(const uint8_t* data, size_t length) {
  stateChar.setValue(data, length);
  if (connected) stateChar.notify();
}

bool startBluetooth() {
  if (!BLE.begin("ESP32 Bench")) return false;
  BLEServer server = BLE.createServer();
  server.onConnect([](BLEServer&, const BLEConnInfo&) { connected = true; });
  server.onDisconnect([](BLEServer&, const BLEConnInfo&, uint8_t) { connected = false; });
  server.advertiseOnDisconnect(false);  // loop() does this
  BLEService service = server.createService(BLEUUID(SERVICE_UUID));
  BLECharacteristic ledChar = service.createCharacteristic(BLEUUID(LED_UUID), BLEProperty::Write, BLEPermission::WriteOpen);
  ledChar.onWrite([](BLECharacteristic& c, const BLEConnInfo&) {
    size_t length = 0;
    const uint8_t* data = c.getValue(&length);
    if (length == 1) ledWanted = data[0] != 0;
  });
  stateChar = service.createCharacteristic(BLEUUID(STATE_UUID), BLEProperty::Read | BLEProperty::Notify, BLEPermission::ReadOpen);
  if (!server.start()) return false;

  BLEAdvertising advertising = BLE.getAdvertising();
  advertising.addServiceUUID(BLEUUID(SERVICE_UUID));
  advertising.setScanResponse(true);  // the name does not fit next to the long UUID
  return true;
}

#else

BLECharacteristic* stateChar;

class ServerEvents : public BLEServerCallbacks {
  void onConnect(BLEServer*) override { connected = true; }
  void onDisconnect(BLEServer*) override { connected = false; }
};

class LedEvents : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic* c) override {
    if (c->getLength() == 1) ledWanted = c->getData()[0] != 0;
  }
};

void startAdvertising() {
  BLEDevice::startAdvertising();
}

void publishState(const uint8_t* data, size_t length) {
  stateChar->setValue(data, length);
  if (connected) stateChar->notify();
}

bool startBluetooth() {
  BLEDevice::init("ESP32 Bench");
  BLEServer* server = BLEDevice::createServer();
  server->setCallbacks(new ServerEvents());
  BLEService* service = server->createService(SERVICE_UUID);
  BLECharacteristic* ledChar = service->createCharacteristic(LED_UUID, BLECharacteristic::PROPERTY_WRITE);
  ledChar->setCallbacks(new LedEvents());
  stateChar = service->createCharacteristic(STATE_UUID, BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_NOTIFY);
#if defined(CONFIG_BLUEDROID_ENABLED)
  stateChar->addDescriptor(new BLE2902());  // lets the browser turn notifications on; NimBLE adds its own
#endif
  service->start();

  BLEAdvertising* advertising = BLEDevice::getAdvertising();
  advertising->addServiceUUID(SERVICE_UUID);
  advertising->setScanResponse(true);  // the name does not fit next to the long UUID
  return true;
}

#endif

void setLed(bool on) {
  ledOn = on;
  if (LED_IS_RGB) rgbLedWrite(LED, 0, on ? 64 : 0, 0);
  else digitalWrite(LED, on ? LED_ON : !LED_ON);
}

// Six bytes: LED, button, then uptime in seconds (lowest byte first).
void sendState(bool pressed) {
  const uint32_t s = millis() / 1000;
  const uint8_t state[6] = {ledOn, pressed, (uint8_t)s, (uint8_t)(s >> 8), (uint8_t)(s >> 16), (uint8_t)(s >> 24)};
  publishState(state, sizeof(state));
  lastSent = millis();
}

void setup() {
  Serial.begin(115200);
  delay(500);
  pinMode(BUTTON, INPUT_PULLUP);
  if (!LED_IS_RGB) pinMode(LED, OUTPUT);
  setLed(false);

  if (!startBluetooth()) {
    Serial.println("Bluetooth did not start");
    while (true) delay(1000);
  }
  sendState(false);
  startAdvertising();
  Serial.println("BLE ready: connect to ESP32 Bench");
}

void loop() {
  if (connected != wasConnected) {
    wasConnected = connected;
    Serial.println(wasConnected ? "browser connected" : "browser disconnected");
    if (!wasConnected) {
      delay(200);  // let the Bluetooth stack finish closing the connection
      startAdvertising();
    }
  }

  bool changed = false;
  if (ledWanted != ledOn) {
    setLed(ledWanted);
    Serial.printf("led = %d\n", ledOn);
    changed = true;
  }
  const bool pressed = digitalRead(BUTTON) == LOW;
  if (pressed != wasPressed) {
    wasPressed = pressed;
    Serial.printf("button = %d\n", pressed);
    changed = true;
  }
  if (changed || millis() - lastSent >= 1000) sendState(pressed);
  delay(20);
}`,
    open: ["Connecting, switching the LED state and live updates work over Bluetooth on an ESP32, an S3 and a C3. On an S3 with core 4.0.0, the RGB LED lit when switched and every BOOT press was reported. This page's panel has not been tested in a browser yet. Compiles for every board listed with Arduino-ESP32 cores 3.3.12 and 4.0.0."],
    notes: [
      "The control panel needs Web Bluetooth: Chrome or Edge on a computer, or Chrome on Android. Safari and Firefox do not have it, and Chrome on Linux may need it turned on in chrome://flags.",
      "There is no pairing or password, so anyone in range can connect and switch the LED. Add authentication before you use this to control anything that matters.",
      "Only one browser can connect at a time. The board can be found again as soon as that browser disconnects.",
      "Early ESP32-S3-DevKitC-1 boards (v1.0) have the RGB LED on GPIO 48 instead of 38. If the LED stays dark, change LED in the sketch.",
      "The Bluetooth stack is large. In the Arduino IDE, pick Tools, Partition Scheme, Huge APP if the sketch is too big.",
    ],
    sample: ["BLE ready: connect to ESP32 Bench", "browser connected", "led = 1", "button = 1", "button = 0", "led = 0", "browser disconnected"],
  },
  {
    id: "power-meter", needs: [["ina219"]], name: "INA219 power meter", level: "Starter", mins: 20, tags: ["sensors", "logging"], added: ADDED,
    sum: "Measure a DC device's voltage, current, power and energy use with an INA219, and chart them in the plotter. No library needed.",
    boards: THREE, vars: I2C_VARS,
    pins: ["3V3", "GND", "%SDA%", "%SCL%"], libs: ["Wire (built in)"], baud: 115200,
    parts: [...BOARD_PARTS, [1, "INA219 current sensor module with a 0.1 Ω shunt (marked R100)"], [8, "Jumper wires"]],
    wiring: [
      ["INA219 VCC", "3V3", ""],
      ["INA219 GND", "GND", ""],
      ["INA219 SDA", "GPIO %SDA%", ""],
      ["INA219 SCL", "GPIO %SCL%", ""],
      ["Supply +", "INA219 Vin+", "The supply for the device you are measuring, 26 V at most"],
      ["INA219 Vin-", "Load +", "The load is the device you are measuring"],
      ["Load -", "GND", ""],
      ["Supply -", "GND", "The supply, load, module and board must share a ground"],
    ],
    code: R`// INA219 power meter: voltage, current, power and energy, with no library.
// Type reset to start the energy count again.
#include <Wire.h>

const int SDA_PIN = %SDA%, SCL_PIN = %SCL%;
const uint8_t ADDRESS = 0x40;
const float SHUNT_OHMS = 0.1f;          // the resistor marked R100
const unsigned long READ_MS = 500;

bool found = false;
double energyMwh = 0;
unsigned long lastRead = 0, lastSample = 0;

${READ_LINE}

bool writeRegister(uint8_t reg, uint16_t value) {
  Wire.beginTransmission(ADDRESS);
  Wire.write(reg);
  Wire.write(value >> 8);
  Wire.write(value & 0xFF);
  return Wire.endTransmission() == 0;
}

bool readRegister(uint8_t reg, uint16_t& value) {
  Wire.beginTransmission(ADDRESS);
  Wire.write(reg);
  if (Wire.endTransmission() != 0 || Wire.requestFrom(ADDRESS, (uint8_t)2) != 2) return false;
  const uint8_t high = Wire.read(), low = Wire.read();
  value = ((uint16_t)high << 8) | low;
  return true;
}

void setup() {
  Serial.begin(115200);
  delay(500);
  Wire.begin(SDA_PIN, SCL_PIN);
  Serial.println("INA219 power meter. Command: reset");
}

void loop() {
  String text;
  if (readLine(text) && text == "reset") {
    energyMwh = 0;
    Serial.println("energy reset");
  }
  if (millis() - lastRead < READ_MS) return;
  lastRead = millis();

  if (!found) {
    // 32 V range, +-320 mV across the shunt, 12-bit, measuring all the time.
    found = writeRegister(0x00, 0x399F);
    Serial.println(found ? "INA219 found" : "INA219 not found at 0x40");
    lastSample = 0;
    return;  // the first measurement is ready by the next pass
  }

  uint16_t shuntRaw, busRaw;
  if (!readRegister(0x01, shuntRaw) || !readRegister(0x02, busRaw)) {
    found = false;
    return;
  }
  const float shuntMv = (int16_t)shuntRaw * 0.01f;  // 10 uV per step
  const float busV = (busRaw >> 3) * 0.004f;        // 4 mV per step
  const float currentMa = shuntMv / SHUNT_OHMS;
  const float powerMw = busV * currentMa;
  const unsigned long now = millis();
  if (lastSample) energyMwh += powerMw * (now - lastSample) / 3600000.0;
  lastSample = now;

  if (fabsf(shuntMv) >= 319.9f) Serial.println("over range: more than 3.2 A");
  Serial.printf("bus_v = %.3f  current_ma = %.1f  power_mw = %.1f  energy_mwh = %.3f\n", busV, currentMa, powerMw, energyMwh);
}`,
    open: UNTESTED,
    notes: [
      "Never connect this to mains voltage. It measures DC only, up to 26 V and 3.2 A. Module terminals and thin jumper wires may be rated for less.",
      "The current passes through the module, so wire it in series with the load's positive wire. Connecting Vin+ and Vin- across a supply shorts it.",
      "If the current is negative, swap Vin+ and Vin-.",
      "The smallest step is 0.1 mA, and the sensor's offset can be larger than that. It shows what a board uses while awake, but not its deep-sleep current in microamps.",
      "Check the shunt. If it is not marked R100, set SHUNT_OHMS to its value; the 3.2 A limit changes too.",
      "The energy count starts again at zero when the board restarts.",
    ],
    sample: [
      "INA219 power meter. Command: reset", "INA219 found",
      "bus_v = 5.020  current_ma = 82.4  power_mw = 413.6  energy_mwh = 0.000",
      "bus_v = 5.016  current_ma = 83.1  power_mw = 416.8  energy_mwh = 0.058",
      "bus_v = 4.988  current_ma = 141.7  power_mw = 706.8  energy_mwh = 0.156",
      "energy reset",
    ],
  },
  {
    id: "scale", needs: [["hx711"]], name: "HX711 digital scale", level: "Intermediate", mins: 40, tags: ["sensors"], added: ADDED,
    sum: "Build a kitchen or filament spool scale from a load cell and an HX711. Set zero and calibrate it from the bench; both are saved on the board.",
    boards: THREE,
    vars: { esp32: { DT: "18", SCK: "19" }, esp32s3: { DT: "4", SCK: "5" }, esp32c3: { DT: "4", SCK: "5" } },
    pins: ["3V3", "GND", "%DT%", "%SCK%"], libs: ["Preferences (built in)"], baud: 115200,
    parts: [
      ...BOARD_PARTS,
      [1, "HX711 load cell amplifier module"],
      [1, "Four-wire bar load cell, 1 kg or 5 kg"],
      [2, "Stiff plates for the base and platform, with screws and spacers"],
      [4, "Jumper wires"],
    ],
    wiring: [
      ["HX711 VCC", "3V3", "3.3 V keeps the data signal safe for the ESP32"],
      ["HX711 GND", "GND", ""],
      ["HX711 DT", "GPIO %DT%", "May be marked DOUT"],
      ["HX711 SCK", "GPIO %SCK%", ""],
      ["Load cell wire, red", "HX711 E+", "Colours vary, so check the load cell's datasheet"],
      ["Load cell wire, black", "HX711 E-", ""],
      ["Load cell wire, white", "HX711 A-", ""],
      ["Load cell wire, green", "HX711 A+", ""],
    ],
    code: R`// HX711 digital scale, with no library. Commands:
//   tare       set zero with the platform empty
//   cal 500    calibrate with a known weight on the platform, in grams
#include <Preferences.h>

const int PIN_DT = %DT%, PIN_SCK = %SCK%;
const int SAMPLES = 5;  // readings averaged for each line

Preferences prefs;
portMUX_TYPE mux = portMUX_INITIALIZER_UNLOCKED;
int32_t zero = 0;
float countsPerGram = 0;  // 0 until calibrated
int32_t latest = 0;
bool haveReading = false;
int64_t sum = 0;
int count = 0;
unsigned long lastReady = 0, lastWarning = 0;

${READ_LINE}

int32_t readHx711() {
  uint32_t value = 0;
  // Holding SCK high for over 60 us turns the HX711 off, so nothing may interrupt this.
  portENTER_CRITICAL(&mux);
  for (int i = 0; i < 24; i++) {
    digitalWrite(PIN_SCK, HIGH);
    delayMicroseconds(1);
    value = (value << 1) | (uint32_t)digitalRead(PIN_DT);
    digitalWrite(PIN_SCK, LOW);
    delayMicroseconds(1);
  }
  digitalWrite(PIN_SCK, HIGH);  // a 25th pulse: channel A, gain 128 next time
  delayMicroseconds(1);
  digitalWrite(PIN_SCK, LOW);
  portEXIT_CRITICAL(&mux);
  if (value & 0x800000) value |= 0xFF000000;  // extend the 24-bit sign
  return (int32_t)value;
}

void command(const String& text) {
  if (text != "tare" && !text.startsWith("cal ")) {
    Serial.println("Commands: tare, cal <grams>");
    return;
  }
  if (!haveReading) {
    Serial.println("no reading yet");
    return;
  }
  if (text == "tare") {
    zero = latest;
    prefs.putInt("zero", zero);
    Serial.println("zero saved");
    return;
  }
  const float grams = text.substring(4).toFloat();
  const int64_t change = (int64_t)latest - zero;
  if (!(grams > 0) || llabs(change) < 1000) {
    Serial.println("calibration failed: tare, add a known weight, then type cal and its grams");
    return;
  }
  countsPerGram = change / grams;
  prefs.putFloat("scale", countsPerGram);
  Serial.printf("calibration saved: %.2f counts per gram\n", countsPerGram);
}

void setup() {
  Serial.begin(115200);
  delay(500);
  pinMode(PIN_SCK, OUTPUT);
  digitalWrite(PIN_SCK, LOW);
  pinMode(PIN_DT, INPUT_PULLUP);  // reads "not ready" when no module is connected
  prefs.begin("scale");
  zero = prefs.getInt("zero", 0);
  countsPerGram = prefs.getFloat("scale", 0);
  Serial.println("HX711 scale. Commands: tare, cal <grams>");
  lastReady = millis();
}

void loop() {
  String text;
  if (readLine(text)) command(text);

  if (digitalRead(PIN_DT) == HIGH) {  // no reading ready
    if (millis() - lastReady > 1000 && millis() - lastWarning > 2000) {
      Serial.println("HX711 not answering: check power, DT and SCK");
      lastWarning = millis();
      haveReading = false;
      sum = 0;
      count = 0;
    }
    delay(1);
    return;
  }

  lastReady = millis();
  const int32_t raw = readHx711();
  if (raw == 0x7FFFFF || raw == -0x800000) {
    haveReading = false;
    sum = 0;
    count = 0;
    if (millis() - lastWarning > 1000) {
      Serial.println("out of range: check the load cell's wires and the weight");
      lastWarning = millis();
    }
    return;
  }
  sum += raw;
  if (++count < SAMPLES) return;
  latest = sum / count;
  haveReading = true;
  sum = 0;
  count = 0;
  if (countsPerGram == 0) Serial.printf("raw = %ld  (not calibrated)\n", (long)latest);
  else Serial.printf("weight_g = %.1f  raw = %ld\n", ((double)latest - zero) / countsPerGram, (long)latest);
}`,
    open: UNTESTED,
    notes: [
      "Fix one end of the load cell to the base and the other to the platform, with the arrow pointing the way the load pushes. Leave a gap so the middle can bend; if the platform touches the base, readings will be low.",
      "To calibrate, empty the platform and type tare. Add a known weight, wait for the raw number to settle, then type cal and the weight in grams, such as cal 500.",
      "If readings are noisy or don't change, check the load cell's wires. If weight makes the raw number fall, calibration still works.",
      "Let the scale warm up for a few minutes before you calibrate it. Load cells drift with temperature and under a constant load, so tare it again before each use.",
      "Stay below the load cell's limit, including the weight of the platform. Do not use this scale for trade, medicine or safety.",
    ],
    sample: [
      "HX711 scale. Commands: tare, cal <grams>", "raw = 84211  (not calibrated)", "zero saved",
      "raw = 294216  (not calibrated)", "calibration saved: 420.01 counts per gram",
      "weight_g = 500.0  raw = 294220", "weight_g = 247.3  raw = 188080",
    ],
  },
  {
    id: "presence-radar", needs: [["ld2410"]], name: "LD2410 presence radar", level: "Starter", mins: 15, tags: ["sensors"], added: ADDED,
    sum: "Detect people with an LD2410 radar, even when they are sitting still, and print whether they are moving and how far away they are. No library needed.",
    boards: THREE,
    vars: { esp32: { RX: "16" }, esp32s3: { RX: "18" }, esp32c3: { RX: "4" } },
    pins: ["5V", "GND", "%RX%"], libs: [], baud: 115200,
    parts: [...BOARD_PARTS, [1, "HLK-LD2410, LD2410B or LD2410C presence radar"], [3, "Jumper wires"]],
    wiring: [
      ["LD2410 VCC", "5V", "The radar needs 5 V, but its signals are 3.3 V"],
      ["LD2410 GND", "GND", ""],
      ["LD2410 TX", "GPIO %RX%", "Check the pin names on your version; their order varies"],
    ],
    code: R`// LD2410 presence radar: reads the module's serial reports, with no library.
const int RADAR_RX = %RX%;           // to the radar's TX pin
const unsigned long RADAR_BAUD = 256000;

const uint8_t HEAD[4] = {0xF4, 0xF3, 0xF2, 0xF1};
const uint8_t TAIL[4] = {0xF8, 0xF7, 0xF6, 0xF5};

uint8_t frame[64];
size_t used = 0;
int lastState = -1;
unsigned long lastFrame = 0, lastPrint = 0, lastWarning = 0;

// Adds one byte. Returns true when frame[] holds a complete, valid report.
bool addByte(uint8_t b) {
  if (used < 4 && b != HEAD[used]) {
    used = 0;
    if (b != HEAD[0]) return false;
  }
  frame[used++] = b;
  if (used < 6) return false;
  const size_t length = frame[4] | (frame[5] << 8);
  if (length < 13 || length > sizeof(frame) - 10) {
    used = 0;
    return false;
  }
  if (used < length + 10) return false;
  used = 0;
  return memcmp(frame + 6 + length, TAIL, 4) == 0 && (frame[6] == 1 || frame[6] == 2) && frame[7] == 0xAA && frame[4 + length] == 0x55;
}

void report() {
  lastFrame = millis();
  const int state = frame[8] & 3;  // bit 0: moving, bit 1: still
  if (state == lastState && millis() - lastPrint < 1000) return;
  lastState = state;
  lastPrint = millis();
  const int distance = frame[15] | (frame[16] << 8);
  Serial.printf("presence = %d  moving = %d  still = %d  distance_cm = %d\n", state != 0, state & 1, state >> 1, state ? distance : 0);
}

void setup() {
  Serial.begin(115200);
  delay(500);
  Serial1.setRxBufferSize(1024);
  Serial1.begin(RADAR_BAUD, SERIAL_8N1, RADAR_RX, -1);  // receive only
  Serial.println("LD2410 presence radar");
}

void loop() {
  while (Serial1.available()) {
    if (addByte(Serial1.read())) report();
  }
  if (millis() - lastFrame > 3000 && millis() - lastWarning > 3000) {
    lastWarning = millis();
    lastState = -1;
    Serial.println("no radar data: check power and the radar's TX wire");
  }
  delay(2);
}`,
    open: UNTESTED,
    notes: [
      "The sketch expects the standard LD2410 reports at 256000 baud. If someone changed the speed in the HLKRadarTool app, set RADAR_BAUD to match. The LD2410S uses a different format and will not work.",
      "The radar can see through thin plastic, wood and plasterboard, so it may detect someone in the next room. Use HLKRadarTool to reduce its range.",
      "Fans, curtains and pets can set it off. Mount it firmly and point it away from them, with no metal in front.",
      "It detects that someone is there, not who they are or how many people there are. Do not rely on it for safety or security.",
      "The module also has an OUT pin that goes high when it detects someone. This sketch reads the serial reports instead, to get the distance.",
    ],
    sample: [
      "LD2410 presence radar",
      "presence = 0  moving = 0  still = 0  distance_cm = 0",
      "presence = 1  moving = 1  still = 0  distance_cm = 218",
      "presence = 1  moving = 1  still = 1  distance_cm = 164",
      "presence = 1  moving = 0  still = 1  distance_cm = 142",
    ],
  },
  {
    id: "sound-meter", needs: [["inmp441"]], name: "INMP441 sound level meter", level: "Intermediate", mins: 20, tags: ["sensors"], added: ADDED,
    sum: "Measure how loud a room is with an INMP441 digital microphone, and chart the level in the plotter. Sound is measured on the board and never saved or sent.",
    boards: THREE,
    vars: { esp32: { BCLK: "26", WS: "25", SD: "33" }, esp32s3: { BCLK: "4", WS: "5", SD: "6" }, esp32c3: { BCLK: "4", WS: "5", SD: "6" } },
    pins: ["3V3", "GND", "%BCLK%", "%WS%", "%SD%"], libs: ["ESP_I2S (built in)"], baud: 115200,
    parts: [...BOARD_PARTS, [1, "INMP441 I2S microphone module"], [6, "Jumper wires"]],
    wiring: [
      ["INMP441 VDD", "3V3", "3.3 V only"],
      ["INMP441 GND", "GND", ""],
      ["INMP441 L/R", "GND", "Selects the left channel, which the sketch reads"],
      ["INMP441 SCK", "GPIO %BCLK%", "The bit clock"],
      ["INMP441 WS", "GPIO %WS%", "The left/right clock"],
      ["INMP441 SD", "GPIO %SD%", "Sound data from the microphone"],
    ],
    code: R`// INMP441 sound level meter: four readings a second. No audio is stored.
#include <ESP_I2S.h>

const int PIN_BCLK = %BCLK%, PIN_WS = %WS%, PIN_SD = %SD%;
const uint32_t SAMPLE_RATE = 16000;
const uint32_t WINDOW = SAMPLE_RATE / 4;  // samples in each reading
// The INMP441 gives -26 dBFS for a 94 dB sound, so 0 dBFS is 120 dB.
// Adjust this against a real sound meter.
const float DB_AT_FULL_SCALE = 120.0f;

I2SClass i2s;
int32_t block[256];
double sum = 0, sumSquares = 0;
int32_t lowest = INT32_MAX, highest = INT32_MIN;
uint32_t count = 0, settle = SAMPLE_RATE / 2;  // skip the microphone's first half second

void startWindow() {
  sum = sumSquares = 0;
  lowest = INT32_MAX;
  highest = INT32_MIN;
  count = 0;
}

void report() {
  if (lowest == highest) {
    Serial.println("no microphone signal: check power, L/R and SD");
    return;
  }
  // Take out the constant offset, so silence is not counted as sound.
  const double mean = sum / count;
  const double rms = sqrt(max(sumSquares / count - mean * mean, 1.0));
  const double level = 20 * log10(rms * sqrt(2.0) / 8388608.0);  // a full-scale sine is 0 dBFS
  Serial.printf("level_dbfs = %.1f  approx_db = %.1f\n", level, level + DB_AT_FULL_SCALE);
}

void setup() {
  Serial.begin(115200);
  delay(500);
  i2s.setPins(PIN_BCLK, PIN_WS, -1, PIN_SD);
  if (!i2s.begin(I2S_MODE_STD, SAMPLE_RATE, I2S_DATA_BIT_WIDTH_32BIT, I2S_SLOT_MODE_MONO, I2S_STD_SLOT_LEFT)) {
    Serial.println("I2S failed to start");
    while (true) delay(1000);
  }
  Serial.println("Sound meter ready");
}

void loop() {
  const size_t bytes = i2s.readBytes((char*)block, sizeof(block));
  if (bytes == 0) {
    delay(10);
    return;
  }
  for (size_t i = 0; i < bytes / sizeof(block[0]); i++) {
    if (settle > 0) {
      settle--;
      continue;
    }
    const int32_t sample = block[i] >> 8;  // 24 bits of sound in a 32-bit slot
    sum += sample;
    sumSquares += (double)sample * sample;
    lowest = min(lowest, sample);
    highest = max(highest, sample);
    if (++count == WINDOW) {
      report();
      startWindow();
    }
  }
}`,
    open: UNTESTED,
    notes: [
      "approx_db is an estimate with no A-weighting, the filter sound meters use to match human hearing. Use it to compare levels, not to judge whether noise is safe for your hearing.",
      "To adjust it, play steady noise beside a real sound meter and change DB_AT_FULL_SCALE by the difference.",
      "The sound enters through the small hole in the module. Don't cover it, and keep the wires short, especially SCK.",
      "The sketch reads the left channel. If L/R goes to 3V3 instead of ground, the microphone uses the right channel and the reading will be wrong.",
      "It uses the ESP_I2S library from the 3.x Arduino core and will not compile on 2.x.",
    ],
    sample: ["Sound meter ready", "level_dbfs = -78.4  approx_db = 41.6", "level_dbfs = -77.9  approx_db = 42.1", "level_dbfs = -52.6  approx_db = 67.4", "level_dbfs = -49.8  approx_db = 70.2"],
  },
  {
    id: "i2s-speaker", needs: [["max98357a"]], name: "MAX98357A I2S speaker", level: "Intermediate", mins: 25, tags: ["games"], added: ADDED,
    sum: "Play clean tones and a short tune through a small speaker with a MAX98357A amplifier. Choose the note and volume from the bench.",
    boards: THREE,
    vars: { esp32: { BCLK: "26", WS: "25", DOUT: "27" }, esp32s3: { BCLK: "4", WS: "5", DOUT: "6" }, esp32c3: { BCLK: "4", WS: "5", DOUT: "6" } },
    pins: ["5V", "GND", "%BCLK%", "%WS%", "%DOUT%"], libs: ["ESP_I2S (built in)"], baud: 115200,
    parts: [...BOARD_PARTS, [1, "MAX98357A I2S amplifier module"], [1, "Small speaker, 4 Ω or 8 Ω, 3 W"], [7, "Jumper wires"]],
    wiring: [
      ["MAX98357A VIN", "5V", "Keep the volume low when powered from USB"],
      ["MAX98357A GND", "GND", ""],
      ["MAX98357A BCLK", "GPIO %BCLK%", ""],
      ["MAX98357A LRC", "GPIO %WS%", ""],
      ["MAX98357A DIN", "GPIO %DOUT%", ""],
      ["Speaker +", "MAX98357A output +", ""],
      ["Speaker -", "MAX98357A output -", "Connect this only to the amplifier, never to a ground pin"],
    ],
    code: R`// MAX98357A I2S speaker. Commands: play, tone 440, stop, vol 20
#include <ESP_I2S.h>

const int PIN_BCLK = %BCLK%, PIN_WS = %WS%, PIN_DOUT = %DOUT%;
const uint32_t SAMPLE_RATE = 22050;
const int FRAMES = 128;

struct Note { float hz; uint16_t ms; };  // 0 Hz is a rest
const Note TUNE[] = {{262, 160}, {330, 160}, {392, 160}, {523, 320}, {0, 80}, {440, 160}, {349, 160}, {392, 480}};
const size_t TUNE_LENGTH = sizeof(TUNE) / sizeof(TUNE[0]);

I2SClass i2s;
int16_t samples[FRAMES * 2];  // left and right
bool playing = false;
size_t note = 0;
uint32_t framesLeft = 0;
float toneHz = 0, phase = 0, level = 0;
int volume = 20;  // percent

${READ_LINE}

void startNote() {
  if (TUNE[note].hz > 0) toneHz = TUNE[note].hz;
  framesLeft = TUNE[note].ms * SAMPLE_RATE / 1000;
}

void command(const String& text) {
  if (text == "play") {
    playing = true;
    note = 0;
    startNote();
    Serial.println("playing");
  } else if (text == "stop") {
    playing = false;
    toneHz = 0;
    Serial.println("stopped");
  } else if (text.startsWith("tone ")) {
    const float hz = text.substring(5).toFloat();
    if (hz < 50 || hz > 8000) {
      Serial.println("tone must be 50 to 8000 Hz");
      return;
    }
    playing = false;
    toneHz = hz;
    Serial.printf("tone = %.0f Hz\n", hz);
  } else if (text.startsWith("vol ")) {
    volume = constrain(text.substring(4).toInt(), 0, 100);
    Serial.printf("volume = %d\n", volume);
  } else {
    Serial.println("Commands: play, tone <Hz>, stop, vol <0-100>");
  }
}

void fillBlock() {
  static float soundingHz = 0;
  for (int i = 0; i < FRAMES; i++) {
    bool rest = false;
    if (playing) {
      if (framesLeft == 0) {
        if (++note == TUNE_LENGTH) {
          playing = false;
          toneHz = 0;
          Serial.println("finished");
        } else {
          startNote();
        }
      }
      if (playing) {
        rest = TUNE[note].hz == 0 || framesLeft < SAMPLE_RATE / 100;  // a 10 ms gap between notes
        framesLeft--;
      }
    }
    // Fade in and out over a few milliseconds, so notes do not click.
    const float target = (toneHz > 0 && !rest) ? volume / 100.0f : 0;
    const float step = 0.005f;
    if (level < target) level = min(level + step, target);
    else level = max(level - step, target);
    if (toneHz > 0) soundingHz = toneHz;  // keep the old note going while it fades out
    phase += 2 * PI * soundingHz / SAMPLE_RATE;
    if (phase >= 2 * PI) phase -= 2 * PI;
    const int16_t value = (int16_t)(sinf(phase) * level * 30000);
    samples[i * 2] = samples[i * 2 + 1] = value;
  }
}

void setup() {
  Serial.begin(115200);
  delay(500);
  i2s.setPins(PIN_BCLK, PIN_WS, PIN_DOUT);
  if (!i2s.begin(I2S_MODE_STD, SAMPLE_RATE, I2S_DATA_BIT_WIDTH_16BIT, I2S_SLOT_MODE_STEREO)) {
    Serial.println("I2S failed to start");
    while (true) delay(1000);
  }
  Serial.println("Speaker ready. Commands: play, tone <Hz>, stop, vol <0-100>");
}

void loop() {
  String text;
  if (readLine(text)) command(text);
  fillBlock();
  i2s.write((const uint8_t*)samples, sizeof(samples));  // waits for room, which sets the pace
}`,
    open: UNTESTED,
    notes: [
      "Start at the default 20% volume. At full volume the amplifier can draw more current than a USB port supplies and reset the board. Use a separate 5 V supply for loud sound, and connect its ground to the board's.",
      "Both speaker wires carry the signal. Never connect either one to ground, headphones or another amplifier.",
      "Leave GAIN and SD unconnected. On most modules that gives 9 dB of gain and mixes the left and right channels. The sketch sends the same sound to both.",
      "To change the tune, edit the notes in TUNE. Each has a pitch in Hz and a length in milliseconds.",
      "It uses the ESP_I2S library from the 3.x Arduino core and will not compile on 2.x.",
    ],
    sample: ["Speaker ready. Commands: play, tone <Hz>, stop, vol <0-100>", "playing", "finished", "volume = 10", "tone = 440 Hz", "stopped"],
  },
  {
    id: "co2-monitor", needs: [["scd40"], ["oled"]], name: "SCD40 CO2 monitor", level: "Intermediate", mins: 25, tags: ["sensors", "display"], added: ADDED,
    sum: "See when a room needs fresh air. An SCD40 measures CO2, temperature and humidity every five seconds and shows them on an OLED.",
    boards: THREE, vars: I2C_VARS,
    pins: ["3V3", "GND", "%SDA%", "%SCL%"], libs: ["Adafruit SSD1306", "Adafruit GFX Library"], baud: 115200,
    parts: [...BOARD_PARTS, [1, "SCD40 or SCD41 CO2 sensor module"], [1, "0.96 inch SSD1306 OLED, I2C, address 0x3C"], [8, "Jumper wires"]],
    wiring: [
      ["SCD40 VCC", "3V3", "May be marked VIN or VDD"],
      ["SCD40 GND", "GND", ""],
      ["SCD40 SDA", "GPIO %SDA%", ""],
      ["SCD40 SCL", "GPIO %SCL%", ""],
      ["OLED VCC", "3V3", ""],
      ["OLED GND", "GND", ""],
      ["OLED SDA", "GPIO %SDA%", "Shares the sensor's I2C bus"],
      ["OLED SCL", "GPIO %SCL%", ""],
    ],
    code: R`// SCD40 or SCD41 CO2 monitor with an OLED. The sensor needs no library.
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

const int SDA_PIN = %SDA%, SCL_PIN = %SCL%;
const uint8_t SENSOR = 0x62, SCREEN = 0x3C;

Adafruit_SSD1306 display(128, 64, &Wire, -1);
bool hasDisplay = false, running = false;
unsigned long lastCheck = 0, lastReading = 0;

bool sendCommand(uint16_t command) {
  Wire.beginTransmission(SENSOR);
  Wire.write(command >> 8);
  Wire.write(command & 0xFF);
  return Wire.endTransmission() == 0;
}

// Sensirion's checksum, sent after every two bytes.
uint8_t crc8(const uint8_t* data) {
  uint8_t crc = 0xFF;
  for (int i = 0; i < 2; i++) {
    crc ^= data[i];
    for (int bit = 0; bit < 8; bit++) crc = (crc & 0x80) ? (crc << 1) ^ 0x31 : crc << 1;
  }
  return crc;
}

bool readWords(uint16_t command, uint16_t* words, int count) {
  if (!sendCommand(command)) return false;
  delay(2);
  const size_t bytes = count * 3;
  if (Wire.requestFrom(SENSOR, bytes) != bytes) return false;
  for (int i = 0; i < count; i++) {
    uint8_t b[3];
    for (uint8_t& x : b) x = Wire.read();
    if (crc8(b) != b[2]) return false;
    words[i] = ((uint16_t)b[0] << 8) | b[1];
  }
  return true;
}

bool startSensor() {
  sendCommand(0x3F86);  // stop, in case it was still measuring when the board restarted
  delay(500);
  return sendCommand(0x21B1);  // measure every five seconds
}

const char* advice(int ppm) {
  if (ppm < 800) return "Fresh";
  if (ppm < 1200) return "Getting stuffy";
  return "Open a window";
}

void show(int ppm, float tempC, float humidity) {
  if (!hasDisplay) return;
  display.clearDisplay();
  display.setTextSize(3);
  display.setCursor(0, 0);
  display.print(ppm);
  display.setTextSize(1);
  display.print(" ppm");
  display.setCursor(0, 32);
  display.print(advice(ppm));
  display.setCursor(0, 50);
  display.printf("%.1f C   %.0f %%RH", tempC, humidity);
  display.display();
}

void showMessage(const char* message) {
  if (!hasDisplay) return;
  display.clearDisplay();
  display.setTextSize(1);
  display.setCursor(0, 0);
  display.print(message);
  display.display();
}

void setup() {
  Serial.begin(115200);
  delay(1000);  // the sensor needs up to a second after power-on
  Wire.begin(SDA_PIN, SCL_PIN);
  Wire.beginTransmission(SCREEN);
  hasDisplay = Wire.endTransmission() == 0 && display.begin(SSD1306_SWITCHCAPVCC, SCREEN);
  if (hasDisplay) display.setTextColor(SSD1306_WHITE);
  Serial.println(hasDisplay ? "Display ready" : "OLED not found at 0x3C, using serial only");
}

void loop() {
  if (!running) {
    running = startSensor();
    if (!running) {
      Serial.println("SCD40 not found at 0x62");
      showMessage("SCD40 not found");
      delay(3000);
      return;
    }
    Serial.println("SCD40 started, first reading in 5 s");
    showMessage("Warming up");
    lastReading = millis();
  }
  if (millis() - lastCheck < 500) return;
  lastCheck = millis();

  if (millis() - lastReading > 15000) {
    Serial.println("no CO2 reading: restarting the sensor");
    showMessage("No CO2 reading");
    running = false;
    return;
  }

  uint16_t ready, words[3];
  if (!readWords(0xE4B8, &ready, 1) || (ready & 0x07FF) == 0) return;
  if (!readWords(0xEC05, words, 3) || words[0] == 0) return;
  lastReading = millis();
  const float tempC = -45 + 175.0f * words[1] / 65535;
  const float humidity = 100.0f * words[2] / 65535;
  Serial.printf("co2_ppm = %u  temp_c = %.1f  humidity = %.1f\n", words[0], tempC, humidity);
  show(words[0], tempC, humidity);
}`,
    open: UNTESTED,
    notes: [
      "CO2 shows how stale the air is, but this is not a carbon monoxide (CO) alarm. Never use it for safety.",
      "The sensor calibrates itself, assuming its lowest readings are fresh outdoor air at about 400 ppm. Let it have fresh air regularly, at least once a week. In a room that never gets any, it will slowly read too low.",
      "Keep your breath away from the sensor, because it raises the reading. Give it a few minutes to settle after you turn it on or move it.",
      "The sensor warms itself, so its temperature can read high. Keep it away from the board and out of the sun, with space for air to move around it.",
      "It briefly draws about 200 mA for each reading. If the board resets, power the sensor from a stronger 3.3 V supply and connect the grounds.",
      "Without an OLED, the readings still appear on the bench.",
    ],
    sample: ["Display ready", "SCD40 started, first reading in 5 s", "co2_ppm = 742  temp_c = 22.8  humidity = 41.6", "co2_ppm = 751  temp_c = 22.8  humidity = 41.5", "co2_ppm = 1263  temp_c = 23.1  humidity = 44.2"],
  },
  {
    id: "macro-pad", needs: [["button"]], name: "USB macro pad", level: "Intermediate", mins: 25, tags: ["input"], added: ADDED,
    sum: "Turn an ESP32-S3 into a USB keyboard with copy, paste and undo buttons. It needs no driver, and you can change the shortcuts.",
    boards: ["esp32s3"],
    pins: ["4", "5", "6", "GND"], libs: ["USB (built in)"], baud: 115200,
    parts: [
      [1, "ESP32-S3-DevKitC-1", BOM.esp32S3DevKitC],
      [3, "Push buttons", BOM.tactileButtons],
      [2, "USB cables, or one cable moved between the two ports"],
      [6, "Jumper wires"],
    ],
    wiring: [
      ["Copy button, side A", "GPIO 4", "The internal pull-ups do the rest"],
      ["Copy button, side B", "GND", ""],
      ["Paste button, side A", "GPIO 5", ""],
      ["Paste button, side B", "GND", ""],
      ["Undo button, side A", "GPIO 6", ""],
      ["Undo button, side B", "GND", ""],
    ],
    code: R`// USB macro pad for the ESP32-S3: three buttons send keyboard shortcuts.
// Flash and watch it on the UART port. It is a keyboard on the port marked USB.
#include <USB.h>
#include <USBHIDKeyboard.h>

const uint8_t MODIFIER = KEY_LEFT_CTRL;  // on a Mac, use KEY_LEFT_GUI (Command)

struct Key {
  int pin;
  char letter;
  const char* name;
  bool down;
  unsigned long changed;
};
Key keys[] = {
  {4, 'c', "copy", false, 0},
  {5, 'v', "paste", false, 0},
  {6, 'z', "undo", false, 0},
};

USBHIDKeyboard Keyboard;

void setup() {
  Serial.begin(115200);
  delay(500);
  for (Key& k : keys) pinMode(k.pin, INPUT_PULLUP);
  Keyboard.begin();
  USB.begin();
  Serial.println("Macro pad ready: connect the USB port");
}

void loop() {
  for (Key& k : keys) {
    const bool down = digitalRead(k.pin) == LOW;
    if (down == k.down || millis() - k.changed < 30) continue;  // ignore contact bounce
    k.down = down;
    k.changed = millis();
    if (!down) continue;
    if (!USB) {
      Serial.printf("%s: USB port not connected\n", k.name);
      continue;
    }
    Keyboard.press(MODIFIER);
    Keyboard.press(k.letter);
    delay(20);
    Keyboard.releaseAll();
    Serial.printf("%s sent\n", k.name);
  }
  delay(2);
}`,
    open: [...UNTESTED, "Built with the board's default USB mode. Switching the USB port to keyboard mode has not been checked on a board."],
    notes: [
      "The board has two USB ports. Flash it and open the bench through the one marked UART, then connect the one marked USB to the computer you want to control. Both can be connected at once.",
      "In the Arduino IDE, choose Tools, USB Mode, USB-OTG (TinyUSB), leave USB CDC On Boot disabled, and upload through the UART port.",
      "On a Mac, change MODIFIER to KEY_LEFT_GUI so the buttons use Command.",
      "To change a shortcut, edit its letter and name in keys. The letters follow a US keyboard layout, so some may differ on other layouts.",
      "Shortcuts go to whichever window is active. Never store passwords in the sketch: anyone with the board can read them or press the buttons.",
      "This needs a chip with USB device support, such as the S3. The C3's USB port only does serial and JTAG, and the classic ESP32 has no USB of its own.",
    ],
    sample: ["Macro pad ready: connect the USB port", "copy sent", "paste sent", "undo sent"],
  },
  {
    id: "approval-key", needs: [], name: "USB approval key", level: "Advanced", mins: 20, tags: ["no-parts", "input"], added: ADDED,
    sum: "Learn how security keys approve requests. The computer sends a random challenge, and the board signs it with HMAC-SHA256 only after you press BOOT.",
    boards: THREE,
    vars: { esp32: { BTN: "0" }, esp32s3: { BTN: "0" }, esp32c3: { BTN: "9" } },
    pins: ["%BTN%"], libs: ["Preferences (built in)", "WiFi (built in)"], baud: 115200,
    parts: BOARD_PARTS,
    wiring: [["BOOT button", "GPIO %BTN%", "Already on the board"]],
    code: R`// USB approval key: signs a challenge with HMAC-SHA256 after you press BOOT.
// A learning project, not a secure hardware key. Commands:
//   pair          make a new secret and show it once
//   sign <hex>    sign a challenge of 16 to 64 bytes, written as hex
#include <Preferences.h>
#include <WiFi.h>
#include <esp_random.h>
#include <psa/crypto.h>

const int BUTTON = %BTN%;  // the BOOT button
const unsigned long APPROVE_MS = 15000;
const size_t SECRET_BYTES = 32;

Preferences prefs;

${READ_LINE}

bool hmac(const uint8_t* key, size_t keyLength, const uint8_t* data, size_t length, uint8_t out[32]) {
  const psa_algorithm_t algorithm = PSA_ALG_HMAC(PSA_ALG_SHA_256);
  psa_key_attributes_t attributes = PSA_KEY_ATTRIBUTES_INIT;
  psa_set_key_type(&attributes, PSA_KEY_TYPE_HMAC);
  psa_set_key_usage_flags(&attributes, PSA_KEY_USAGE_SIGN_MESSAGE);
  psa_set_key_algorithm(&attributes, algorithm);

  psa_key_id_t id;
  if (psa_crypto_init() != PSA_SUCCESS) return false;
  if (psa_import_key(&attributes, key, keyLength, &id) != PSA_SUCCESS) return false;
  size_t written = 0;
  const psa_status_t status = psa_mac_compute(id, algorithm, data, length, out, 32, &written);
  psa_destroy_key(id);  // wipes this copy of the secret
  return status == PSA_SUCCESS && written == 32;
}

void printHex(const char* label, const uint8_t* data, size_t length) {
  Serial.print(label);
  for (size_t i = 0; i < length; i++) Serial.printf("%02x", data[i]);
  Serial.println();
}

int hexDigit(char c) {
  if (c >= '0' && c <= '9') return c - '0';
  if (c >= 'a' && c <= 'f') return c - 'a' + 10;
  if (c >= 'A' && c <= 'F') return c - 'A' + 10;
  return -1;
}

// Returns the number of bytes, or 0 if the text is not 16 to 64 bytes of hex.
size_t parseHex(const String& text, uint8_t* out) {
  const size_t length = text.length() / 2;
  if (text.length() % 2 || length < 16 || length > 64) return 0;
  for (size_t i = 0; i < length; i++) {
    const int high = hexDigit(text[i * 2]), low = hexDigit(text[i * 2 + 1]);
    if (high < 0 || low < 0) return 0;
    out[i] = (high << 4) | low;
  }
  return length;
}

// Needs a fresh press: the button must be up first, then held for 50 ms.
bool approved(const char* what) {
  Serial.printf("press BOOT to %s\n", what);
  const unsigned long start = millis();
  unsigned long downSince = 0;
  bool wasUp = false;
  while (millis() - start < APPROVE_MS) {
    if (digitalRead(BUTTON) == HIGH) {
      wasUp = true;
      downSince = 0;
    } else if (wasUp) {
      if (downSince == 0) downSince = millis();
      if (millis() - downSince >= 50) return true;
    }
    delay(5);
  }
  Serial.println("not approved: timed out");
  return false;
}

void pair() {
  if (!approved("replace the secret")) return;
  uint8_t secret[SECRET_BYTES];
  WiFi.mode(WIFI_STA);  // the radio feeds the random number generator
  delay(100);
  esp_fill_random(secret, sizeof(secret));
  WiFi.mode(WIFI_OFF);
  if (prefs.putBytes("secret", secret, sizeof(secret)) == sizeof(secret)) printHex("secret ", secret, sizeof(secret));
  else Serial.println("could not save the secret");
  memset(secret, 0, sizeof(secret));
}

void sign(const String& text) {
  uint8_t challenge[64], secret[SECRET_BYTES], result[32];
  const size_t length = parseHex(text, challenge);
  if (length == 0) {
    Serial.println("the challenge must be 16 to 64 bytes of hex");
    return;
  }
  if (prefs.getBytesLength("secret") != SECRET_BYTES) {
    Serial.println("no secret yet: type pair");
    return;
  }
  if (!approved("sign")) return;
  prefs.getBytes("secret", secret, sizeof(secret));
  if (hmac(secret, sizeof(secret), challenge, length, result)) printHex("signature ", result, sizeof(result));
  else Serial.println("signing failed");
  memset(secret, 0, sizeof(secret));
}

// A published test (RFC 4231, case 2), so a broken build never signs anything.
bool selfTest() {
  const uint8_t expected[32] = {
    0x5b, 0xdc, 0xc1, 0x46, 0xbf, 0x60, 0x75, 0x4e, 0x6a, 0x04, 0x24, 0x26, 0x08, 0x95, 0x75, 0xc7,
    0x5a, 0x00, 0x3f, 0x08, 0x9d, 0x27, 0x39, 0x83, 0x9d, 0xec, 0x58, 0xb9, 0x64, 0xec, 0x38, 0x43};
  const char* data = "what do ya want for nothing?";
  uint8_t result[32];
  return hmac((const uint8_t*)"Jefe", 4, (const uint8_t*)data, strlen(data), result) && memcmp(result, expected, 32) == 0;
}

void setup() {
  Serial.begin(115200);
  delay(500);
  pinMode(BUTTON, INPUT_PULLUP);
  if (!selfTest()) {
    Serial.println("HMAC self-test failed");
    while (true) delay(1000);
  }
  prefs.begin("approval");
  Serial.println("HMAC self-test passed");
  Serial.println("Approval key ready. Commands: pair, sign <hex>");
}

void loop() {
  String text;
  if (readLine(text)) {
    if (text == "pair") pair();
    else if (text.startsWith("sign ")) sign(text.substring(5));
    else Serial.println("Commands: pair, sign <hex>");
  }
  delay(5);
}`,
    open: ["The start-up check and commands work on an ESP32, an S3 and a C3. On an S3 with core 4.0.0, pairing and signing worked only after a BOOT press, every signature was correct, and the secret was kept after a restart. Compiles for every board listed with Arduino-ESP32 cores 3.3.12 and 4.0.0."],
    notes: [
      "This is for learning only. Anyone who can plug in the board may be able to read the secret from its flash or replace the sketch. To protect an account, use a certified FIDO2 security key.",
      "Type pair, press BOOT and copy the secret. It appears only once, but the bench log may keep it, so clear the log and never share it. Pairing again replaces the old secret.",
      "To make a challenge, run: python3 -c \"import secrets; print(secrets.token_hex(16))\". Then type sign, a space and the challenge, and press BOOT within 15 seconds.",
      "To check a signature, run this with your own secret and challenge, and compare the result: python3 -c \"import hmac; print(hmac.new(bytes.fromhex('SECRET'), bytes.fromhex('CHALLENGE'), 'sha256').hexdigest())\"",
      "A real program must use each challenge only once, let it expire quickly and compare signatures with hmac.compare_digest. Otherwise an old signature could be used again.",
      "The button proves that someone approved a request, not what the request was for. The board has no screen to show what you are approving.",
      "Press BOOT only when the bench asks. Holding it while the board resets starts download mode instead.",
    ],
    sample: [
      "HMAC self-test passed", "Approval key ready. Commands: pair, sign <hex>",
      "press BOOT to replace the secret",
      "secret 000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
      "press BOOT to sign",
      "signature e5177a4a85c9b1d83ab080674e9736a6a1ca1d1aaa794f3008de6d20f3f7c627",
    ],
  },
  {
    id: "plant-waterer", needs: [["soil"], ["pump"], ["transistor"]], name: "Automatic plant waterer", level: "Intermediate", mins: 45, tags: ["sensors", "motion"], added: ADDED,
    sum: "Water a plant when its soil gets dry, using a small pump. Short runs, long waits and a lockout help limit spills if something goes wrong.",
    boards: THREE,
    vars: { esp32: { SOIL: "34", PUMP: "25" }, esp32s3: { SOIL: "2", PUMP: "5" }, esp32c3: { SOIL: "3", PUMP: "5" } },
    pins: ["5V", "3V3", "GND", "%SOIL%", "%PUMP%"], libs: ["Preferences (built in)"], baud: 115200,
    parts: [
      ...BOARD_PARTS,
      [1, "Capacitive soil moisture sensor, v1.2 or similar, with analog output"],
      [1, "Small 5 V water pump, 200 mA or less, with tubing"],
      [1, "NPN transistor, PN2222 or 2N2222", BOM.pn2222],
      [1, "1N4001 diode", BOM.diode1n4001],
      [1, "470 Ω resistor, for the transistor's base"],
      [1, "10 kΩ resistor, to keep the pump off during start-up"],
      [10, "Jumper wires"],
    ],
    wiring: [
      ["Sensor VCC", "3V3", "3.3 V keeps the analog output inside the ESP32's range"],
      ["Sensor GND", "GND", ""],
      ["Sensor AOUT", "GPIO %SOIL%", "An ADC1 pin"],
      ["Pump +", "5V", "From USB or a separate 5 V supply, never from a GPIO pin"],
      ["Pump -", "Transistor collector", ""],
      ["Transistor emitter", "GND", "Check your transistor's pin order, because it varies by part"],
      ["Transistor base, through 470 Ω", "GPIO %PUMP%", ""],
      ["10 kΩ resistor", "GPIO %PUMP% to GND", "Keeps the pump off while the board starts"],
      ["1N4001 across the pump", "Stripe to pump +, other end to pump -", "Catches the voltage spike when the pump stops. Backwards it shorts the supply"],
    ],
    code: R`// Automatic plant waterer. It starts with automatic watering off. Commands:
//   dry, wet    save the sensor's reading in dry soil, then in damp soil
//   auto on     water by itself (needs both readings); auto off stops that
//   water       run the pump once; stop turns it off and leaves auto off
//   reset       clear a lockout
#include <Preferences.h>

const int SOIL = %SOIL%;  // an ADC1 pin
const int PUMP = %PUMP%;

const int WATER_BELOW = 30;                           // percent
const unsigned long RUN_MS = 3000;                    // the longest the pump ever runs
const unsigned long REST_MS = 30UL * 60 * 1000;       // time for water to soak in
const int MIN_RISE = 3;                               // percent each watering should add
const int MAX_FAILS = 3;                              // waterings without that rise before a lockout
const int RAW_MIN = 300, RAW_MAX = 3900;              // outside this, the sensor is probably unplugged

Preferences prefs;
int dryRaw = 0, wetRaw = 0, fails = 0, before = 0;
bool autoOn = false, locked = false, pumping = false, checkRise = false;
unsigned long pumpStarted = 0, restStarted = 0, lastPrint = 0;

${READ_LINE}

int readRaw() {
  long sum = 0;
  for (int i = 0; i < 16; i++) sum += analogRead(SOIL);
  return sum / 16;
}

bool sensorOk(int raw) { return raw >= RAW_MIN && raw <= RAW_MAX; }
bool calibrated() { return sensorOk(dryRaw) && sensorOk(wetRaw) && dryRaw - wetRaw >= 200; }
int percent(int raw) { return constrain(map(raw, dryRaw, wetRaw, 0, 100), 0, 100); }

void stopPump() {
  digitalWrite(PUMP, LOW);
  if (!pumping) return;
  pumping = false;
  restStarted = millis();
  Serial.println("pump off");
}

void startPump() {
  pumping = true;
  pumpStarted = millis();
  digitalWrite(PUMP, HIGH);
  Serial.println("pump on");
}

void setAuto(bool on) {
  autoOn = on;
  prefs.putBool("auto", on);
  Serial.printf("auto = %s\n", on ? "on" : "off");
}

void setFails(int n) {
  fails = n;
  locked = n >= MAX_FAILS;
  prefs.putInt("fails", n);  // saved, so a restart does not clear a lockout
}

void command(const String& text) {
  if (text == "stop") {
    stopPump();
    checkRise = false;
    setAuto(false);
  } else if (text == "dry" || text == "wet") {
    const int raw = readRaw();
    if (pumping || !sensorOk(raw)) {
      Serial.println("not saved: stop the pump and check the sensor");
      return;
    }
    (text == "dry" ? dryRaw : wetRaw) = raw;
    prefs.putInt(text.c_str(), raw);
    checkRise = false;  // the percentages just changed
    Serial.printf("%s saved: raw = %d\n", text.c_str(), raw);
    if (autoOn && !calibrated()) setAuto(false);
  } else if (text == "auto on") {
    if (calibrated()) setAuto(true);
    else Serial.println("calibrate first: type dry in dry soil, then wet in damp soil");
  } else if (text == "auto off") {
    stopPump();
    checkRise = false;
    setAuto(false);
  } else if (text == "reset") {
    setFails(0);
    checkRise = false;
    Serial.println("lockout cleared");
  } else if (text == "water") {
    if (locked) Serial.println("locked: check the water, tube and sensor, then type reset");
    else if (!pumping) {
      checkRise = false;  // only automatic runs count towards a lockout
      startPump();
    }
  } else {
    Serial.println("Commands: dry, wet, auto on, auto off, water, stop, reset");
  }
}

void setup() {
  digitalWrite(PUMP, LOW);  // before anything else
  pinMode(PUMP, OUTPUT);
  digitalWrite(PUMP, LOW);
  Serial.begin(115200);
  delay(500);
  analogReadResolution(12);
  prefs.begin("waterer");
  dryRaw = prefs.getInt("dry", 0);
  wetRaw = prefs.getInt("wet", 0);
  setFails(prefs.getInt("fails", 0));
  autoOn = prefs.getBool("auto", false) && calibrated();
  restStarted = millis();  // always wait after a restart, so a reset loop cannot flood the plant
  Serial.printf("Plant waterer ready, auto = %s\n", autoOn ? "on" : "off");
  Serial.println("Commands: dry, wet, auto on, auto off, water, stop, reset");
}

void loop() {
  if (pumping && millis() - pumpStarted >= RUN_MS) stopPump();

  String text;
  if (readLine(text)) command(text);

  if (!pumping && millis() - lastPrint >= 5000) {
    lastPrint = millis();
    const int raw = readRaw();
    if (!sensorOk(raw)) {
      Serial.printf("sensor fault: raw = %d, automatic watering paused\n", raw);
    } else if (!calibrated()) {
      Serial.printf("raw = %d  (not calibrated)\n", raw);
    } else {
      const int moisture = percent(raw);
      Serial.printf("moisture = %d  raw = %d  locked = %d\n", moisture, raw, locked);
      if (millis() - restStarted >= REST_MS) {
        if (checkRise) {  // did the last automatic run help?
          checkRise = false;
          setFails(moisture >= before + MIN_RISE ? 0 : fails + 1);
          if (locked) Serial.println("locked: check the water, tube and sensor, then type reset");
        }
        if (autoOn && !locked && moisture < WATER_BELOW) {
          before = moisture;
          checkRise = true;
          startPump();
        }
      }
    }
  }
  delay(5);
}`,
    open: UNTESTED,
    notes: [
      "Test the pump with a small container of water, and stay with it. Keep the board, supply and connections above the water, and put the plant in a tray. A stuck transistor can leave the pump running, so use only as much water as the tray can hold.",
      "Keep the end of the tube above the water level in the container. Otherwise water can keep flowing after the pump stops. Never run a submersible pump dry.",
      "To calibrate, put the sensor in dry soil and type dry, then in damp soil and type wet. Keep it in the same place in the pot, then type auto on.",
      "Automatic watering runs the pump for 3 seconds at most, then waits 30 minutes. It also waits 30 minutes after a restart. Typing water skips the wait, so check the soil first.",
      "If three automatic runs in a row don't raise the moisture by at least 3%, watering locks, even after a restart. Check the water, tube and sensor, then type reset.",
      "Use a pump that needs no more than 200 mA. A larger one can overheat the transistor and needs a MOSFET driver and its own supply. With a separate supply, connect its ground to the board's.",
    ],
    sample: [
      "Plant waterer ready, auto = off", "Commands: dry, wet, auto on, auto off, water, stop, reset",
      "raw = 2510  (not calibrated)", "dry saved: raw = 2512", "wet saved: raw = 1420", "auto = on",
      "moisture = 26  raw = 2228  locked = 0", "pump on", "pump off", "moisture = 41  raw = 2064  locked = 0",
    ],
  },
  {
    id: "laser-distance", needs: [["vl53l0x"]], name: "VL53L0X laser distance sensor", level: "Starter", mins: 15, tags: ["sensors"], added: ADDED,
    sum: "Measure distances up to about 1 metre with a tiny VL53L0X laser sensor, and print them in millimetres for the plotter.",
    boards: THREE, vars: I2C_VARS,
    pins: ["3V3", "GND", "%SDA%", "%SCL%"], libs: ["VL53L0X (Pololu)"], baud: 115200,
    parts: [...BOARD_PARTS, [1, "VL53L0X laser distance sensor module"], [4, "Jumper wires"]],
    wiring: [
      ["VL53L0X VIN", "3V3", "May be marked VCC"],
      ["VL53L0X GND", "GND", ""],
      ["VL53L0X SDA", "GPIO %SDA%", ""],
      ["VL53L0X SCL", "GPIO %SCL%", ""],
    ],
    code: R`// VL53L0X laser distance sensor: ten readings a second.
#include <Wire.h>
#include <VL53L0X.h>

const int SDA_PIN = %SDA%, SCL_PIN = %SCL%;

VL53L0X sensor;
bool found = false;

void setup() {
  Serial.begin(115200);
  delay(500);
  Wire.begin(SDA_PIN, SCL_PIN);
  sensor.setTimeout(500);
  Serial.println("VL53L0X distance sensor");
}

void loop() {
  if (!found) {
    found = sensor.init();
    if (!found) {
      Serial.println("VL53L0X not found at 0x29");
      delay(2000);
      return;
    }
    Serial.println("VL53L0X found");
    sensor.startContinuous(100);  // one reading every 100 ms
  }

  const uint16_t mm = sensor.readRangeContinuousMillimeters();
  if (sensor.timeoutOccurred()) {
    Serial.println("sensor timed out: check the wires");
    found = false;
  } else if (mm >= 8190) {  // the sensor's value for "nothing in range"
    Serial.println("out of range");
  } else {
    Serial.printf("distance_mm = %u\n", mm);
  }
}`,
    open: UNTESTED,
    notes: [
      "Peel the thin protective film off the sensor before using it.",
      "The sensor sees a cone about 25 degrees wide, not a thin beam. It reports an average of everything in view, so small objects can be missed.",
      "Dark surfaces and bright sunlight shorten its range. Glass, mirrors and shiny objects can give wrong readings.",
      "The library needs the original VL53L0X. The VL53L1X looks similar but needs a different library.",
      "Every VL53L0X starts at address 0x29. To use more than one, connect each XSHUT pin to its own GPIO, then turn the sensors on one at a time and give each a new address.",
    ],
    sample: ["VL53L0X distance sensor", "VL53L0X found", "distance_mm = 412", "distance_mm = 409", "distance_mm = 187", "out of range"],
  },
  {
    id: "phone-alert", needs: [["reed", "button"]], name: "Phone alerts with ntfy", level: "Intermediate", mins: 20, tags: ["sensors", "wireless"], added: ADDED,
    sum: "Get a phone notification when a door opens, using a reed switch and the free ntfy app. You don't need an account, and the connection is encrypted.",
    boards: THREE,
    vars: { esp32: { DOOR: "27" }, esp32s3: { DOOR: "4" }, esp32c3: { DOOR: "4" } },
    pins: ["GND", "%DOOR%"], libs: ["WiFi (built in)", "HTTPClient (built in)"], baud: 115200,
    parts: [
      ...BOARD_PARTS,
      [1, "Reed switch and magnet, closed when the magnet is near", BOM.reedSwitch],
      [1, "or a push button, for testing", BOM.tactileButtons],
      [2, "Jumper wires"],
      [1, "The ntfy app or ntfy.sh website, a free notification service"],
    ],
    wiring: [
      ["Reed switch, wire A", "GPIO %DOOR%", "Uses the internal pull-up. Low means the door is closed"],
      ["Reed switch, wire B", "GND", ""],
    ],
    code: R`// Phone alerts: sends a notification through ntfy.sh when a door opens.
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>

const char* WIFI_NAME = "your-network";
const char* WIFI_PASS = "your-password";
const char* NTFY_TOPIC = "your-secret-topic";  // anyone who knows this can read and send alerts
const int DOOR = %DOOR%;
const unsigned long MIN_GAP_MS = 10000;        // at most one attempt every 10 seconds
${benchSettings(["wifi_ssid", "wifi_pass", "ntfy_topic"])}

// The trusted root certificates that come with the ESP32 core.
extern const uint8_t caStart[] asm("_binary_x509_crt_bundle_start");
extern const uint8_t caEnd[] asm("_binary_x509_crt_bundle_end");

String topic;
bool ready = false, doorOpen = false, lastRaw = false, pending = false, wasOnline = false;
unsigned long rawChanged = 0, lastTry = 0, waitMs = 0;

// Only the characters ntfy allows, so the topic cannot change the web address.
bool validTopic(const String& t) {
  if (t.length() == 0 || t.length() > 64 || t == "your-secret-topic") return false;
  for (const char c : t) {
    if (!isalnum((unsigned char)c) && c != '-' && c != '_') return false;
  }
  return true;
}

int sendAlert() {
  WiFiClientSecure tls;
  tls.setCACertBundle(caStart, caEnd - caStart);
  HTTPClient http;
  http.setConnectTimeout(5000);
  http.setTimeout(5000);
  if (!http.begin(tls, "https://ntfy.sh/" + topic)) return -1;
  http.addHeader("Title", "ESP32 door alert");
  const int code = http.POST(String("The door was opened"));
  http.end();
  return code;
}

void setup() {
  Serial.begin(115200);
  pinMode(DOOR, INPUT_PULLUP);
  benchSettingsBoot();
  const String wifiName = benchSetting("wifi_ssid", WIFI_NAME);
  const String wifiPass = benchSetting("wifi_pass", WIFI_PASS);
  topic = benchSetting("ntfy_topic", NTFY_TOPIC);
  benchNeeds("Wi-Fi name", wifiName, "your-network", "WIFI_NAME");
  benchNeeds("ntfy topic", topic, "your-secret-topic", "NTFY_TOPIC");
  ready = validTopic(topic);
  if (!ready) Serial.println("ntfy topic not valid: use 1 to 64 letters, numbers, - or _");

  doorOpen = lastRaw = digitalRead(DOOR) == HIGH;  // no alert for how it starts
  Serial.printf("door = %s\n", doorOpen ? "open" : "closed");
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(wifiName.c_str(), wifiPass.c_str());
  Serial.println("wifi joining");
}

void loop() {
  benchSettingsPoll();

  const bool online = WiFi.status() == WL_CONNECTED;
  if (online != wasOnline) {
    wasOnline = online;
    if (online) Serial.printf("wifi ok %s\n", WiFi.localIP().toString().c_str());
    else Serial.println("wifi lost, reconnecting");
  }

  const bool raw = digitalRead(DOOR) == HIGH;
  if (raw != lastRaw) {
    lastRaw = raw;
    rawChanged = millis();
  }
  if (raw != doorOpen && millis() - rawChanged >= 50) {  // steady for 50 ms
    doorOpen = raw;
    Serial.printf("door = %s\n", doorOpen ? "open" : "closed");
    if (doorOpen) pending = true;  // kept until it is sent, even if the door closes again
  }

  if (pending && ready && online && millis() - lastTry >= waitMs) {
    const int code = sendAlert();
    lastTry = millis();
    waitMs = MIN_GAP_MS;
    if (code == 200) {
      pending = false;
      Serial.println("alert sent");
    } else {
      if (code == 429) waitMs = 60000;  // ntfy says to slow down
      Serial.printf("alert failed (%d), trying again in %lu s\n", code, waitMs / 1000);
    }
  }
  delay(5);
}`,
    settings: [
      ...WIFI,
      { key: "ntfy_topic", label: "ntfy topic", kind: "password", hint: "1 to 64 letters, numbers, - or _. Make it long and hard to guess.", required: true },
    ],
    open: UNTESTED,
    notes: [
      "Treat the topic like a password. Anyone who knows it can read your alerts and send fake ones. Use a long random name, and don't put private details in messages.",
      "Install the ntfy app, subscribe to your topic, then enter the same topic in the settings form. You can also subscribe at ntfy.sh in a browser.",
      "The board checks ntfy.sh's certificate against the trusted roots that come with the ESP32 core. If a root changes, update the core and flash the board again.",
      "If Wi-Fi or ntfy is down, the board keeps trying until the alert is sent. It holds only one alert, so several openings can become one message, and a restart clears it.",
      "With a button, pressing it counts as closing the door. Letting go counts as opening it and sends the alert.",
      "ntfy limits how many messages you can send, and phones can delay notifications. Don't use this as a burglar, fire or medical alarm.",
    ],
    sample: [
      "SETTINGS\twifi_ssid=set\twifi_pass=set\tntfy_topic=set", "door = closed", "wifi joining", "wifi ok 192.168.1.57",
      "door = open", "alert sent", "door = closed",
    ],
  },
];
