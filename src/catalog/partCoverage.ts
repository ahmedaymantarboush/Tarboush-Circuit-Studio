// What kind of simulation code exists for each catalog part. Shared by scripts/component-coverage.ts and the catalog audit test.
export type Level = 'electrical' | 'bus-model' | 'firmware-api' | 'ack-only' | 'visual';

/** Behaviors with a circuit-level (MNA) model or live electrical state in spiceSolver.ts. */
const ELECTRICAL = new Set([
  'resistor', 'capacitor', 'inductor', 'potentiometer', 'led', 'rgb-led', 'diode', 'zener', 'mosfet-n', 'mosfet-p', 'transistor-npn',
  'buzzer', 'dc-motor', 'vibration-motor', 'power-vcc', 'power-gnd', 'regulator', 'ne555', 'opamp', 'logic-gate', 'pushbutton',
  'toggle-switch', 'dip-switch', 'joystick', 'analog-sensor',
  // Found by probing each part with a real circuit (src/__tests__/electricalProbes.test.ts, relay.test.ts): the solver handles these behaviors.
  'transistor-pnp', 'optocoupler', 'level-shifter', 'h-bridge', 'breadboard',
]);
/** ntc-3950 is a primitive on the resistor kernel (src/parts/ntc-3950). The probes and the multimeter node read the solved node voltages (ideal instruments, no load on the net). */
const ELECTRICAL_KINDS = new Set(['relay-1ch', 'relay-2ch', 'ldr', 'thermistor-ntc', 'traffic-light', 'bridge-rectifier', 'ntc-3950', 'voltage-probe', 'multimeter-node', 'oscilloscope-probe']);
/** I2C parts with a register-level device model on the bus (src/simulation/devices/i2c.ts). */
const BUS_MODELS = new Set(['mpu6050', 'ds3231-rtc', 'oled-sh1106-i2c', 'oled-ssd1306-i2c', 'pn532-nfc', 'inmp441', 'max98357a', 'bme280', 'bmp280']);
const I2S_PARTS = new Set(['inmp441', 'max98357a']);
/** Parts driven through firmware APIs in the interpreter / engine callbacks. */
const FIRMWARE_API = new Set(['lcd', 'oled-ssd1306', 'servo', 'neopixel', 'dht', 'ultrasonic', 'shift-register']);

/** Kinds reached by firmware library calls even though their behavior name is not in FIRMWARE_API: MFRC522 (miguelbalboa) card presence + UID read in cPythonRuntime.ts (src/__tests__/mfrc522.test.ts). */
const FIRMWARE_API_KINDS = new Set(['mfrc522-rfid']);

/** Parts whose model lives in their own src/parts file or a dedicated device/bus model keyed by kind, not by behavior. */
const OWN_MODEL_KINDS = new Set(['ds3231-zs042', 'mpu6050-gy521', 'ov2640-camera', 'pn532-elechouse', 'microsd-module', 'ntag215-card']);

/** Kinds that share a firmware-API behavior name but have no path in the interpreter or engine: DS18B20 (no OneWire/DallasTemperature, the DHT read path only looks for dht22/dht11), 74HC165 (shiftIn is not modelled), SPI OLED and e-paper (the SSD1306 library path probes I2C). */
const NO_FIRMWARE_PATH = new Set(['ds18b20', 'ic-74hc165', 'oled-ssd1306-spi', 'epaper-ssd1680']);

/** Kinds whose behavior name ('logic-gate', 'analog-sensor') is shared with modelled parts but which have no model of their own: CD4017 counter, CD74HC4067 mux, VS1838B IR receiver (see docs/ledgers/known-gaps.json). */
const NO_MODEL = new Set(['ic-cd4017', 'cd74hc4067', 'ir-receiver']);

export function partCoverage(c: { kind: string; behavior: string; i2cAddress?: number }): { level: Level; note: string } {
  if (NO_FIRMWARE_PATH.has(c.kind)) return { level: 'visual', note: 'symbol + pins + datasheet link; shares a firmware behavior name but no library call reaches it' };
  if (NO_MODEL.has(c.kind)) return { level: 'visual', note: 'symbol + pins + datasheet link; shares a behavior name with modelled parts but nothing models this one' };
  if (OWN_MODEL_KINDS.has(c.kind)) return { level: 'bus-model', note: 'own part model (src/parts or dedicated device model); see its validation card' };
  if (I2S_PARTS.has(c.kind)) return { level: 'bus-model', note: 'I2S model: needs BCLK/WS/data wired to the MCU pins the firmware configured, and power; datasheet sensitivity / gain / SD_MODE rules' };
  if (BUS_MODELS.has(c.kind)) return { level: 'bus-model', note: `I2C 0x${(c.i2cAddress ?? 0).toString(16)} register model; needs SDA+SCL wired and VCC powered` };
  if (ELECTRICAL_KINDS.has(c.kind) || ELECTRICAL.has(c.behavior)) return { level: 'electrical', note: 'solved with the circuit (voltages/currents); props change the result' };
  if (FIRMWARE_API_KINDS.has(c.kind) || [...FIRMWARE_API].some((b) => c.behavior.startsWith(b))) return { level: 'firmware-api', note: 'driven by the matching Arduino/ESP-IDF library calls' };
  if (c.behavior === 'i2c-device') return { level: 'ack-only', note: `I2C 0x${(c.i2cAddress ?? 0).toString(16)}: answers address probes (scanner finds it), no register behaviour yet` };
  return { level: 'visual', note: 'symbol + pins + datasheet link; no behaviour model yet' };
}

