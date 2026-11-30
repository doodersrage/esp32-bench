// Parts the wiring pad knows how to connect. Ids match DRAWER in projects.ts,
// so a project's `needs` can be loaded straight onto the pad.
import type { DrawerPart } from "./projects";

/**
 * How a part pin behaves:
 * power3 / power5  needs that supply
 * gnd              ground
 * in               the board drives it (board output)
 * out              the part drives it (board input)
 * bidir            both directions, such as a one-wire or I2C data line
 */
export type PinKind = "power3" | "power5" | "gnd" | "in" | "out" | "bidir";

export interface PartPin {
  name: string;
  kind: PinKind;
  /** I2C role. Bus pins from several parts share the same two pads. */
  bus?: "sda" | "scl";
  /** The part drives this pin at 5 V */
  level5?: boolean;
  /** Extra component or caution for this pin */
  note?: string;
}

export interface Part {
  id: DrawerPart;
  name: string;
  pins: PartPin[];
}

export const PARTS: Part[] = [
  {
    id: "dht22", name: "DHT22",
    pins: [
      { name: "VCC", kind: "power3" },
      { name: "DATA", kind: "bidir", note: "10 kΩ pull-up to 3V3 on a bare sensor. Breakout boards include it." },
      { name: "GND", kind: "gnd" },
    ],
  },
  {
    id: "ds18b20", name: "DS18B20 probe",
    pins: [
      { name: "VDD", kind: "power3" },
      { name: "DATA", kind: "bidir", note: "4.7 kΩ pull-up from DATA to 3V3." },
      { name: "GND", kind: "gnd" },
    ],
  },
  {
    id: "i2c", name: "I2C sensor module",
    pins: [
      { name: "VIN", kind: "power3" },
      { name: "GND", kind: "gnd" },
      { name: "SDA", kind: "bidir", bus: "sda" },
      { name: "SCL", kind: "in", bus: "scl" },
    ],
  },
  {
    id: "oled", name: "SSD1306 OLED",
    pins: [
      { name: "VCC", kind: "power3" },
      { name: "GND", kind: "gnd" },
      { name: "SDA", kind: "bidir", bus: "sda" },
      { name: "SCL", kind: "in", bus: "scl" },
    ],
  },
  {
    id: "hcsr04", name: "HC-SR04",
    pins: [
      { name: "VCC", kind: "power5" },
      { name: "TRIG", kind: "in" },
      { name: "ECHO", kind: "out", level5: true, note: "Put 1 kΩ in series and 2 kΩ from the GPIO to GND." },
      { name: "GND", kind: "gnd" },
    ],
  },
  {
    id: "button", name: "Push button",
    pins: [
      { name: "A", kind: "out", note: "Uses the internal pull-up: pinMode(pin, INPUT_PULLUP). Pressed reads LOW." },
      { name: "B", kind: "gnd" },
    ],
  },
  {
    id: "reed", name: "Reed switch",
    pins: [
      { name: "A", kind: "out", note: "Uses the internal pull-up. Magnet near reads LOW." },
      { name: "B", kind: "gnd" },
    ],
  },
  {
    id: "wires", name: "Leak contacts",
    pins: [
      { name: "A", kind: "out", note: "Uses the internal pull-up. Water across the contacts reads LOW." },
      { name: "B", kind: "gnd" },
    ],
  },
  {
    id: "powersense", name: "Power sense module",
    pins: [
      { name: "OUT", kind: "out", note: "Use a module with an isolated output. Never connect mains to the board." },
      { name: "GND", kind: "gnd" },
    ],
  },
  {
    id: "max31855", name: "MAX31855 thermocouple amp",
    pins: [
      { name: "VIN", kind: "power3" },
      { name: "GND", kind: "gnd" },
      { name: "CS", kind: "in" },
      { name: "CLK", kind: "in" },
      { name: "DO", kind: "out" },
    ],
  },
  {
    id: "max6675", name: "MAX6675 module",
    pins: [
      { name: "VCC", kind: "power3" },
      { name: "GND", kind: "gnd" },
      { name: "CS", kind: "in" },
      { name: "SCK", kind: "in" },
      { name: "SO", kind: "out" },
    ],
  },
  {
    id: "neopixel", name: "NeoPixel strip",
    pins: [
      { name: "5V", kind: "power5", note: "About 60 mA per LED at full white. Past a few LEDs, power the strip from its own 5 V supply and join the grounds." },
      { name: "GND", kind: "gnd" },
      { name: "DIN", kind: "in", note: "300 to 500 Ω in series. A 74AHCT125 lifts the 3.3 V signal to 5 V if the first LED misses data." },
    ],
  },
  {
    id: "servo", name: "Hobby servo",
    pins: [
      { name: "V+", kind: "power5", note: "One micro servo runs from USB. Larger servos need their own 5 V supply with the grounds joined." },
      { name: "GND", kind: "gnd" },
      { name: "SIG", kind: "in", note: "A 3.3 V signal works with most hobby servos." },
    ],
  },
  {
    id: "relay", name: "Relay module",
    pins: [
      { name: "VCC", kind: "power5", note: "Use 3V3 instead for modules made for 3 V logic." },
      { name: "GND", kind: "gnd" },
      { name: "IN", kind: "in", note: "Use a module with a driver transistor and flyback diode. Never drive a bare relay coil from a GPIO." },
    ],
  },
  {
    id: "epaper", name: "SPI e-paper",
    pins: [
      { name: "VCC", kind: "power3" },
      { name: "GND", kind: "gnd" },
      { name: "DIN", kind: "in" },
      { name: "CLK", kind: "in" },
      { name: "CS", kind: "in" },
      { name: "DC", kind: "in" },
      { name: "RST", kind: "in" },
      { name: "BUSY", kind: "out" },
    ],
  },
  {
    id: "buzzer", name: "Passive buzzer",
    pins: [
      { name: "+", kind: "in", note: "A passive buzzer or piezo plays tones with tone(). An active buzzer only beeps at one pitch." },
      { name: "-", kind: "gnd" },
    ],
  },
  {
    id: "pot", name: "Potentiometer",
    pins: [
      { name: "END A", kind: "power3", note: "3V3, never 5 V: the wiper would put 5 V on the GPIO." },
      { name: "WIPER", kind: "out", note: "Needs an ADC1 pin. On the classic ESP32 that is GPIO 32 to 39." },
      { name: "END B", kind: "gnd" },
    ],
  },
  {
    id: "soil", name: "Soil moisture sensor",
    pins: [
      { name: "VCC", kind: "power3", note: "Capacitive v1.2 boards run on 3.3 V, which also keeps AOUT below 3.3 V." },
      { name: "GND", kind: "gnd" },
      { name: "AOUT", kind: "out", note: "Needs an ADC1 pin. On the classic ESP32 that is GPIO 32 to 39." },
    ],
  },
  {
    id: "led", name: "LED",
    pins: [
      { name: "ANODE", kind: "in", note: "220 Ω resistor in series." },
      { name: "CATHODE", kind: "gnd" },
    ],
  },
  {
    id: "sharpir", name: "Sharp IR distance sensor",
    pins: [
      { name: "VCC", kind: "power5", note: "Needs 5 V. Put a 100 µF capacitor across VCC and GND at the sensor." },
      { name: "GND", kind: "gnd" },
      { name: "VO", kind: "out", note: "Analog, below about 3.1 V. Needs an ADC1 pin; on the classic ESP32 that is GPIO 32 to 39." },
    ],
  },
  {
    id: "mpu6050", name: "MPU-6050",
    pins: [
      { name: "VCC", kind: "power3" },
      { name: "GND", kind: "gnd" },
      { name: "SDA", kind: "bidir", bus: "sda" },
      { name: "SCL", kind: "in", bus: "scl" },
    ],
  },
  {
    id: "joystick", name: "Analog joystick",
    pins: [
      { name: "VCC", kind: "power3", note: "3V3 even if it says +5V: at 5 V the outputs could reach 5 V." },
      { name: "GND", kind: "gnd" },
      { name: "VRX", kind: "out", note: "Needs an ADC1 pin. On the classic ESP32 that is GPIO 32 to 39." },
      { name: "VRY", kind: "out", note: "Needs an ADC1 pin. On the classic ESP32 that is GPIO 32 to 39." },
      { name: "SW", kind: "out", note: "Pulls low when pressed: use INPUT_PULLUP." },
    ],
  },
  {
    id: "pir", name: "PIR motion sensor",
    pins: [
      { name: "VCC", kind: "power5", note: "The HC-SR501 needs 5 V or more to run." },
      { name: "OUT", kind: "out", note: "Goes to about 3.3 V on motion, so it is safe for the ESP32." },
      { name: "GND", kind: "gnd" },
    ],
  },
  {
    id: "ldr", name: "Photoresistor",
    pins: [
      { name: "LEG A", kind: "power3", note: "3V3, with a 10 kΩ resistor from the other leg's pin to GND." },
      { name: "LEG B", kind: "out", note: "Needs an ADC1 pin. On the classic ESP32 that is GPIO 32 to 39." },
    ],
  },
  {
    id: "lcd1602", name: "16x2 LCD (HD44780)",
    pins: [
      { name: "VDD", kind: "power5", note: "The LCD runs on 5 V. Tie RW to GND so it never drives 5 V back; contrast (V0) goes to a trimmer wiper." },
      { name: "VSS", kind: "gnd" },
      { name: "RS", kind: "in", note: "3.3 V signals are enough: the HD44780 reads 2.2 V and up as high at 5 V." },
      { name: "E", kind: "in" },
      { name: "D4", kind: "in" },
      { name: "D5", kind: "in" },
      { name: "D6", kind: "in" },
      { name: "D7", kind: "in" },
    ],
  },
  {
    id: "encoder", name: "Rotary encoder",
    pins: [
      { name: "A / CLK", kind: "out", note: "Internal pull-up. The encoder's common pin goes to GND." },
      { name: "B / DT", kind: "out" },
      { name: "SW", kind: "out", note: "Push switch to GND, internal pull-up." },
      { name: "GND", kind: "gnd" },
    ],
  },
  {
    id: "nrf24", name: "nRF24L01+ radio",
    pins: [
      { name: "VCC", kind: "power3", note: "3.3 V only: 5 V destroys it. Put 10 µF across VCC and GND at the module." },
      { name: "GND", kind: "gnd" },
      { name: "CE", kind: "in" },
      { name: "CSN", kind: "in" },
      { name: "SCK", kind: "in" },
      { name: "MOSI", kind: "in" },
      { name: "MISO", kind: "out" },
    ],
  },
  {
    id: "rgbled", name: "RGB LED",
    pins: [
      { name: "RED", kind: "in", note: "220 Ω in series on each colour." },
      { name: "GREEN", kind: "in" },
      { name: "BLUE", kind: "in" },
      { name: "COMMON", kind: "gnd", note: "Common cathode to GND. A common-anode LED goes to 3V3 instead, with the colours inverted in code." },
    ],
  },
  {
    id: "rc522", name: "RC522 RFID reader",
    pins: [
      { name: "3.3V", kind: "power3", note: "3.3 V only: the RC522 is not 5 V tolerant." },
      { name: "GND", kind: "gnd" },
      { name: "RST", kind: "in" },
      { name: "SDA (SS)", kind: "in", note: "The SPI chip select, despite the label." },
      { name: "SCK", kind: "in" },
      { name: "MOSI", kind: "in" },
      { name: "MISO", kind: "out" },
    ],
  },
  {
    id: "irreceiver", name: "IR receiver",
    pins: [
      { name: "VCC", kind: "power3", note: "Most receivers work at 3.3 V; at 5 V the output would be 5 V too." },
      { name: "GND", kind: "gnd" },
      { name: "OUT", kind: "out", note: "Low while it sees the remote's 38 kHz light." },
    ],
  },
  {
    id: "stepper", name: "ULN2003 stepper driver (28BYJ-48)",
    pins: [
      { name: "IN1", kind: "in" },
      { name: "IN2", kind: "in" },
      { name: "IN3", kind: "in" },
      { name: "IN4", kind: "in" },
      { name: "-", kind: "gnd", note: "Shared with the motor supply's ground." },
    ],
  },
  {
    id: "keypad", name: "4x4 keypad",
    pins: [
      { name: "R1", kind: "bidir" },
      { name: "R2", kind: "bidir" },
      { name: "R3", kind: "bidir" },
      { name: "R4", kind: "bidir" },
      { name: "C1", kind: "bidir" },
      { name: "C2", kind: "bidir" },
      { name: "C3", kind: "bidir" },
      { name: "C4", kind: "bidir", note: "Rows and columns are just switches: no power pins." },
    ],
  },
  {
    id: "max7219", name: "MAX7219 LED matrix",
    pins: [
      { name: "VCC", kind: "power5", note: "5 V. Four modules at full brightness draw close to 1 A; keep the brightness low on USB." },
      { name: "GND", kind: "gnd" },
      { name: "DIN", kind: "in", note: "3.3 V is below the MAX7219's rated high level at 5 V. Most modules still work; a 74AHCT125 makes it certain." },
      { name: "CS", kind: "in" },
      { name: "CLK", kind: "in" },
    ],
  },
  {
    id: "ds3231", name: "DS3231 real-time clock",
    pins: [
      { name: "VCC", kind: "power3" },
      { name: "GND", kind: "gnd" },
      { name: "SDA", kind: "bidir", bus: "sda" },
      { name: "SCL", kind: "in", bus: "scl" },
      { name: "SQW", kind: "out", note: "Alarm and square-wave output, open drain. Optional: the sketch polls the alarm over I2C." },
    ],
  },
  {
    id: "tft", name: "ST7789 colour TFT",
    pins: [
      { name: "VCC", kind: "power3" },
      { name: "GND", kind: "gnd" },
      { name: "SCL", kind: "in", note: "SPI clock, despite the name. Not an I2C pin." },
      { name: "SDA", kind: "in", note: "SPI data (MOSI), despite the name. Not an I2C pin." },
      { name: "RST", kind: "in" },
      { name: "DC", kind: "in" },
      { name: "CS", kind: "in" },
      { name: "BLK", kind: "in", note: "Backlight. High is on." },
    ],
  },
  {
    id: "sdcard", name: "MicroSD card module",
    pins: [
      { name: "VCC", kind: "power5", note: "Modules with a regulator need 5 V. A bare 3.3 V breakout goes to 3V3 instead." },
      { name: "GND", kind: "gnd" },
      { name: "SCK", kind: "in" },
      { name: "MOSI", kind: "in" },
      { name: "MISO", kind: "out" },
      { name: "CS", kind: "in" },
    ],
  },
  {
    id: "motordriver", name: "TB6612FNG motor driver",
    pins: [
      { name: "VCC", kind: "power3", note: "Logic supply only. The motors' battery goes to VM, never to a board pin, and its minus to GND." },
      { name: "GND", kind: "gnd" },
      { name: "STBY", kind: "power3", note: "Tie to 3V3 to keep the driver awake." },
      { name: "PWMA", kind: "in", note: "Left motor speed: a PWM pin, 20 kHz so the motor does not whine." },
      { name: "AIN1", kind: "in" },
      { name: "AIN2", kind: "in" },
      { name: "PWMB", kind: "in", note: "Right motor speed." },
      { name: "BIN1", kind: "in" },
      { name: "BIN2", kind: "in" },
    ],
  },
  {
    id: "linesensor", name: "IR line sensors (TCRT5000)",
    pins: [
      { name: "VCC", kind: "power3", note: "Both modules. At 3.3 V their outputs are safe for the ESP32." },
      { name: "GND", kind: "gnd" },
      { name: "LEFT DO", kind: "out", note: "The digital output. Turn the module's trimmer until it reads 1 over the tape and 0 over the floor." },
      { name: "RIGHT DO", kind: "out" },
    ],
  },
  {
    id: "ina219", name: "INA219 current sensor",
    pins: [
      { name: "VCC", kind: "power3", note: "Wire the supply and load to Vin+ and Vin-, never to a board pin. 26 V DC at most." },
      { name: "GND", kind: "gnd" },
      { name: "SDA", kind: "bidir", bus: "sda" },
      { name: "SCL", kind: "in", bus: "scl" },
    ],
  },
  {
    id: "hx711", name: "HX711 load cell amplifier",
    pins: [
      { name: "VCC", kind: "power3", note: "3V3, so the data signal stays at 3.3 V." },
      { name: "GND", kind: "gnd" },
      { name: "DT", kind: "out" },
      { name: "SCK", kind: "in" },
    ],
  },
  {
    id: "ld2410", name: "LD2410 presence radar",
    pins: [
      { name: "VCC", kind: "power5" },
      { name: "GND", kind: "gnd" },
      { name: "TX", kind: "out" },
    ],
  },
  {
    id: "inmp441", name: "INMP441 microphone",
    pins: [
      { name: "VDD", kind: "power3" },
      { name: "GND", kind: "gnd" },
      { name: "L/R", kind: "gnd", note: "Tie to GND for the left channel." },
      { name: "SCK", kind: "in" },
      { name: "WS", kind: "in" },
      { name: "SD", kind: "out" },
    ],
  },
  {
    id: "max98357a", name: "MAX98357A amplifier",
    pins: [
      { name: "VIN", kind: "power5", note: "5 V. Loud sound can draw more than a USB port supplies." },
      { name: "GND", kind: "gnd" },
      { name: "BCLK", kind: "in" },
      { name: "LRC", kind: "in" },
      { name: "DIN", kind: "in" },
    ],
  },
  {
    id: "scd40", name: "SCD40 CO2 sensor",
    pins: [
      { name: "VCC", kind: "power3" },
      { name: "GND", kind: "gnd" },
      { name: "SDA", kind: "bidir", bus: "sda" },
      { name: "SCL", kind: "in", bus: "scl" },
    ],
  },
  {
    id: "vl53l0x", name: "VL53L0X distance sensor",
    pins: [
      { name: "VIN", kind: "power3" },
      { name: "GND", kind: "gnd" },
      { name: "SDA", kind: "bidir", bus: "sda" },
      { name: "SCL", kind: "in", bus: "scl" },
    ],
  },
];

export const partById = (id: string): Part | undefined => PARTS.find((p) => p.id === id);
