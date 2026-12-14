import type { BoardDefinition, BoardRevision, CameraSpec, EspSdkConfig, LanguageMode, PinDef, PinType, TcsBoard } from '../types/circuit';
import { S3_CPU_FREQ_DEFAULT_MHZ, guestClockSpecText, guestCpuDefaultMhz } from '../simulation/guestClock';

function dualHeaderPins(
  leftSpecs: Array<{
    id: string;
    label: string;
    type: PinType;
    gpio?: number;
    adc?: number;
    avrPort?: PinDef['avrPort'];
    avrBit?: number;
    stmPort?: string;
    stmPin?: number;
    fiveVoltTolerant?: boolean;
    strappingNote?: string;
    arduinoName?: string;
    inputOnly?: boolean;
    morphoPos?: string[];
  }>,
  rightSpecs: Array<{
    id: string;
    label: string;
    type: PinType;
    gpio?: number;
    adc?: number;
    avrPort?: PinDef['avrPort'];
    avrBit?: number;
    stmPort?: string;
    stmPin?: number;
    fiveVoltTolerant?: boolean;
    strappingNote?: string;
    arduinoName?: string;
    inputOnly?: boolean;
    morphoPos?: string[];
  }>,
  startY = 36,
  pitch = 16,
  rightStartY = startY
): { pins: PinDef[]; height: number } {
  const pins: PinDef[] = [];
  leftSpecs.forEach((p, idx) => {
    pins.push({
      id: p.id,
      label: p.label,
      side: 'left',
      offset: startY + idx * pitch,
      type: p.type,
      gpioNumber: p.gpio,
      adcChannel: p.adc,
      avrPort: p.avrPort,
      avrBit: p.avrBit,
      stmPort: p.stmPort,
      stmPin: p.stmPin,
      fiveVoltTolerant: p.fiveVoltTolerant,
      strappingNote: p.strappingNote,
      arduinoName: p.arduinoName,
      inputOnly: p.inputOnly,
      morphoPos: p.morphoPos,
    });
  });
  rightSpecs.forEach((p, idx) => {
    pins.push({
      id: p.id,
      label: p.label,
      side: 'right',
      offset: rightStartY + idx * pitch,
      type: p.type,
      gpioNumber: p.gpio,
      adcChannel: p.adc,
      avrPort: p.avrPort,
      avrBit: p.avrBit,
      stmPort: p.stmPort,
      stmPin: p.stmPin,
      fiveVoltTolerant: p.fiveVoltTolerant,
      strappingNote: p.strappingNote,
      arduinoName: p.arduinoName,
      inputOnly: p.inputOnly,
      morphoPos: p.morphoPos,
    });
  });
  // Height covers the lower of the two columns: the right header can start lower than the left one, so both ends are measured.
  const leftEnd = startY + Math.max(0, leftSpecs.length - 1) * pitch;
  const rightEnd = rightStartY + Math.max(0, rightSpecs.length - 1) * pitch;
  return { pins, height: Math.max(leftEnd, rightEnd) + 24 };
}

/**
 * Adafruit Metro M4 Express (SAMD51), the Uno-shaped board: power header and analog header on the left, digital header on the right, ICSP header at the bottom.
 * Pad order and the port pin behind each pad are from the official Adafruit pinout PDF read at 300 dpi (left power header NC IOREF RST 3.3 5V GND GND VIN, analog A0-A5,
 * right header SCL SDA AREF GND D13-D8 and D7-D0, ICSP MISO 24 SCK 25 MOSI 26); the Arduino number of each pad is from the Adafruit SAMD core variants/metro_m4
 * variant.h and variant.cpp (opened 2026-11-27). The SDA and SCL pads are PB02 and PB03, which the core numbers twice: 20 and 21 (A6 and A7, the diagram's "20/A6" and
 * "21/A7") and 22 and 23 (PIN_WIRE_SDA, PIN_WIRE_SCL). The pad carries the Wire number 22 or 23, and analogRead of A6 or A7 reads the same pad.
 * The ICSP header's 5V, RESET and GND are the same nets as the power header, so only MISO, SCK and MOSI get pads. See docs/validation/boards/metro-m4.md.
 */
const metroM4Layout = dualHeaderPins(
  [
    { id: 'IOREF', label: 'IOREF', type: 'vcc' },
    { id: 'RESET', label: 'RST', type: 'passive' },
    { id: '3V3', label: '3.3V', type: 'vcc' },
    { id: '5V', label: '5V', type: 'vcc' },
    { id: 'GND', label: 'GND', type: 'gnd' },
    { id: 'GND2', label: 'GND', type: 'gnd' },
    { id: 'VIN', label: 'VIN', type: 'vcc' },
    { id: 'A0', label: 'A0/PA02', type: 'adc', gpio: 14, adc: 0 },
    { id: 'A1', label: 'A1/PA05', type: 'adc', gpio: 15, adc: 5 },
    { id: 'A2', label: 'A2/PA06', type: 'adc', gpio: 16, adc: 6 },
    { id: 'A3', label: 'A3/PA04', type: 'adc', gpio: 17, adc: 4 },
    { id: 'A4', label: 'A4/PB08', type: 'adc', gpio: 18, adc: 2 },
    { id: 'A5', label: 'A5/PB09', type: 'adc', gpio: 19, adc: 3 },
    { id: 'MISO', label: 'MISO/PA14', type: 'spi_miso', gpio: 24 },
    { id: 'SCK', label: 'SCK/PA13', type: 'spi_sck', gpio: 25 },
    { id: 'MOSI', label: 'MOSI/PA12', type: 'spi_mosi', gpio: 26 },
  ],
  [
    { id: 'SCL', label: 'SCL/A7/PB03', type: 'i2c_scl', gpio: 23, adc: 15 },
    { id: 'SDA', label: 'SDA/A6/PB02', type: 'i2c_sda', gpio: 22, adc: 14 },
    { id: 'AREF', label: 'AREF/PA03', type: 'passive' },
    { id: 'GND3', label: 'GND', type: 'gnd' },
    { id: 'D13', label: 'D13/PA16', type: 'gpio', gpio: 13 },
    { id: 'D12', label: 'D12/PA17', type: 'gpio', gpio: 12 },
    { id: 'D11', label: 'D11/PA19', type: 'gpio', gpio: 11 },
    { id: 'D10', label: 'D10/PA18', type: 'gpio', gpio: 10 },
    { id: 'D9', label: 'D9/PA20', type: 'gpio', gpio: 9 },
    { id: 'D8', label: 'D8/PA21', type: 'gpio', gpio: 8 },
    { id: 'D7', label: 'D7/PB12', type: 'gpio', gpio: 7 },
    { id: 'D6', label: 'D6/PB15', type: 'gpio', gpio: 6 },
    { id: 'D5', label: 'D5/PB14', type: 'gpio', gpio: 5 },
    { id: 'D4', label: 'D4/PB13', type: 'gpio', gpio: 4 },
    { id: 'D3', label: 'D3/PB16', type: 'gpio', gpio: 3 },
    { id: 'D2', label: 'D2/PB17', type: 'gpio', gpio: 2 },
    { id: 'D1', label: 'D1/TX/PA22', type: 'uart_tx', gpio: 1 },
    { id: 'D0', label: 'D0/RX/PA23', type: 'uart_rx', gpio: 0 },
  ],
  36,
  16
);

const METRO_M4_SOURCE = 'Adafruit pinout PDF (Adafruit Metro M4 Express Pinout.pdf, CC BY-SA 3.0, read at 300 dpi) for the pad order and the port pin of each pad: power header NC IOREF RST 3.3 5V GND GND VIN, analog A0-A5 (PA02 PA05 PA06 PA04 PB08 PB09), right header SCL SDA AREF GND D13-D8 and D7-D0, ICSP MISO SCK MOSI; Arduino numbers from the Adafruit SAMD core variants/metro_m4 (variant.h, variant.cpp)';
const METRO_M4_ALIASES: Record<string, string> = { SDA: 'SDA', SCL: 'SCL', MOSI: 'MOSI', MISO: 'MISO', SCK: 'SCK', SS: 'A2' }; // variant.h: SS is PIN_A2

/** Adafruit Feather M0 Express: the same 16 + 12 Feather header as the nRF52840 Feather, with the right header starting four rows lower.
 *  The pad order and the port pin behind each pad are from the official Adafruit pinout PDF read at 300 dpi; the Arduino number of every pad
 *  is from the Adafruit SAMD core variants/feather_m0/variant.h and variant.cpp (opened 2026-11-27), because a sketch's number indexes that
 *  core's pin table. The two sources disagree on five pads and the core wins: the diagram prints SDA 26, SCL 27, MISO 28, MOSI 29 and SCK 30,
 *  while the core numbers them SDA 20, SCL 21, MISO 22, MOSI 23 and SCK 24 (PIN_WIRE_SDA 20, PIN_WIRE_SCL 21, PIN_SPI_MISO 22,
 *  PIN_SPI_MOSI 23, PIN_SPI_SCK 24). AREF is at index 42 in variant.cpp while the diagram prints "41/A12", so the AREF pad carries its port
 *  pin and no Arduino number. See docs/validation/boards/feather-m0.md. */
const featherM0Layout = dualHeaderPins(
  [
    { id: 'RST', label: 'RST', type: 'passive' },
    { id: '3V3', label: '3V', type: 'vcc' },
    { id: 'AREF', label: 'AREF/PA03', type: 'passive' },
    { id: 'GND', label: 'GND', type: 'gnd' },
    { id: 'A0', label: 'A0/PA02', type: 'adc', gpio: 14, adc: 0 },
    { id: 'A1', label: 'A1/PB08', type: 'adc', gpio: 15, adc: 2 },
    { id: 'A2', label: 'A2/PB09', type: 'adc', gpio: 16, adc: 3 },
    { id: 'A3', label: 'A3/PA04', type: 'adc', gpio: 17, adc: 4 },
    { id: 'A4', label: 'A4/PA05', type: 'adc', gpio: 18, adc: 5 },
    { id: 'A5', label: 'A5/PB02', type: 'adc', gpio: 19, adc: 10 },
    { id: 'SCK', label: 'SCK/PB11', type: 'spi_sck', gpio: 24 },
    { id: 'MOSI', label: 'MOSI/PB10', type: 'spi_mosi', gpio: 23 },
    { id: 'MISO', label: 'MISO/PA12', type: 'spi_miso', gpio: 22 },
    { id: 'RX', label: 'RX/PA11/A10', type: 'uart_rx', gpio: 0 },
    { id: 'TX', label: 'TX/PA10/A11', type: 'uart_tx', gpio: 1 },
    { id: 'GND2', label: 'GND', type: 'gnd' },
  ],
  [
    { id: 'VBAT', label: 'VBAT', type: 'vcc' },
    { id: 'EN', label: 'EN', type: 'passive' },
    { id: 'VBUS', label: 'VBUS', type: 'vcc' },
    { id: 'D13', label: 'D13/PA17', type: 'gpio', gpio: 13 },
    { id: 'D12', label: 'D12/PA19', type: 'gpio', gpio: 12 },
    { id: 'D11', label: 'D11/PA16', type: 'gpio', gpio: 11 },
    { id: 'D10', label: 'D10/PA18', type: 'gpio', gpio: 10 },
    { id: 'D9', label: 'D9/A7/PA07', type: 'gpio', gpio: 9, adc: 7 },
    { id: 'D6', label: 'D6/PA20', type: 'gpio', gpio: 6 },
    { id: 'D5', label: 'D5/PA15', type: 'gpio', gpio: 5 },
    { id: 'SCL', label: 'SCL/PA23', type: 'i2c_scl', gpio: 21 },
    { id: 'SDA', label: 'SDA/PA22', type: 'i2c_sda', gpio: 20 },
  ],
  36,
  16,
  100
);

/** Adafruit Feather M4 Express (SAMD51): the 16 + 12 Feather header with the right header starting four rows lower. Pad order and the port
 *  pin behind each pad are from the official Adafruit pinout PDF read at 300 dpi; the Arduino number of each pad is from the Adafruit SAMD
 *  core variants/feather_m4 (variant.h and variant.cpp, opened 2026-11-27), which is the table a sketch's number indexes. The diagram and
 *  the core agree on every number here. See docs/validation/boards/feather-m4.md. */
const featherM4Layout = dualHeaderPins(
  [
    { id: 'RST', label: 'RST', type: 'passive' },
    { id: '3V3', label: '3.3V', type: 'vcc' },
    { id: 'AREF', label: 'AREF/PA03', type: 'passive' },
    { id: 'GND', label: 'GND', type: 'gnd' },
    { id: 'A0', label: 'A0/PA02', type: 'adc', gpio: 14, adc: 0 },
    { id: 'A1', label: 'A1/PA05', type: 'adc', gpio: 15, adc: 5 },
    { id: 'A2', label: 'A2/PB08', type: 'adc', gpio: 16, adc: 2 },
    { id: 'A3', label: 'A3/PB09', type: 'adc', gpio: 17, adc: 3 },
    { id: 'A4', label: 'A4/PA04', type: 'adc', gpio: 18, adc: 4 },
    { id: 'A5', label: 'A5/PA06', type: 'adc', gpio: 19, adc: 6 },
    { id: 'SCK', label: 'SCK/PA17', type: 'spi_sck', gpio: 25 },
    { id: 'MOSI', label: 'MOSI/PB23', type: 'spi_mosi', gpio: 24 },
    { id: 'MISO', label: 'MISO/PB22', type: 'spi_miso', gpio: 23 },
    { id: 'D0', label: 'D0/PB17', type: 'uart_rx', gpio: 0 },
    { id: 'D1', label: 'D1/PB16', type: 'uart_tx', gpio: 1 },
    { id: 'D4', label: 'D4/PA14', type: 'gpio', gpio: 4 },
  ],
  [
    { id: 'VBAT', label: 'VBAT', type: 'vcc' },
    { id: 'EN', label: 'EN', type: 'passive' },
    { id: 'VBUS', label: 'VBUS', type: 'vcc' },
    { id: 'D13', label: 'D13/PA23', type: 'gpio', gpio: 13 },
    { id: 'D12', label: 'D12/PA22', type: 'gpio', gpio: 12 },
    { id: 'D11', label: 'D11/PA21', type: 'gpio', gpio: 11 },
    { id: 'D10', label: 'D10/PA20', type: 'gpio', gpio: 10 },
    { id: 'D9', label: 'D9/PA19', type: 'gpio', gpio: 9 },
    { id: 'D6', label: 'D6/PA18', type: 'gpio', gpio: 6 },
    { id: 'D5', label: 'D5/PA16', type: 'gpio', gpio: 5 },
    { id: 'SCL', label: 'SCL/PA13', type: 'i2c_scl', gpio: 22 },
    { id: 'SDA', label: 'SDA/PA12', type: 'i2c_sda', gpio: 21 },
  ],
  36,
  16,
  100
);

// What the Feather M0 card records, kept beside the layout so the board info panel and docs/validation/boards/feather-m0.md say the same thing.
const FEATHER_M0_SOURCE = 'Adafruit pinout PDF (Adafruit Feather M0 Express pinout.pdf, CC BY-SA 3.0, read at 300 dpi) for the pad order and the port pin of each pad: 16 left pads RST 3V AREF GND A0-A5 SCK MOSI MISO RX TX GND and 12 right pads VBAT EN VBUS D13 D12 D11 D10 D9 D6 D5 SCL SDA, the right header starting four rows lower. Arduino numbers from the Adafruit SAMD core variants/feather_m0/variant.h and variant.cpp: A0 PA02 to A5 PB02, D9 PA07 (also A7, ADC channel 7), D5-D13 = 5-13, SDA 20 / SCL 21, MISO 22 / MOSI 23 / SCK 24, RX 0 / TX 1, LED_BUILTIN 13, AREF at index 42. The diagram prints 26/27 for SDA/SCL, 28/29/30 for MISO/MOSI/SCK and "41/A12" for AREF; the core numbering is the one a sketch uses, so the core wins and the diagram numbers are recorded here as a cross-check only. UNVERIFIED: the header current limits and the charge LED wiring. Not on a header and not modelled: the D8/A6 NeoPixel pad (PA06, ADC channel 6), the bottom-edge GND and 3.3V pads, the SWD pads, the SPI flash chip, the CHG LED';
// What the Feather M4 card records, kept beside the layout so the board info panel and docs/validation/boards/feather-m4.md say the same thing.
const FEATHER_M4_SOURCE = 'Adafruit pinout PDF (Adafruit Feather M4 Express Pinout.pdf, CC BY-SA 3.0, read at 300 dpi) for the pad order and the port pin of each pad: 16 left pads RESET 3.3V AREF GND A0-A5 SCK MOSI MISO D0 D1 D4 and 12 right pads VBAT EN VBUS D13 D12 D11 D10 D9 D6 D5 SCL SDA, the right header starting four rows lower. Arduino numbers from the Adafruit SAMD core variants/feather_m4/variant.cpp, which agrees with the diagram here: A0 PA02 to A5 PA06 (A1 is also DAC1), D5-D13 = 5-13, D4 4, D0 0 / D1 1 (Serial1), SDA 21 / SCL 22, MISO 23 / MOSI 24 / SCK 25, LED_BUILTIN 13, A6 20 (the battery voltage divider, not on a header). UNVERIFIED: the header current limits, the charge LED wiring and the QSPI flash lines. Not on a header and not modelled: the NeoPixel pad (Arduino pin 8, PB03), the A6 divider pad, the bottom-edge GND and 3.3V pads, the SWD pads, the QSPI flash, the CHG LED';

function makeUnoBoard(
  kind: string,
  name: string,
  shortName: string,
  family: BoardDefinition['family'],
  familyLabel: string,
  cpu: string,
  clockMhz: number,
  flashKb: number,
  ramKb: number,
  operatingVoltage: number,
  bodyColor: string,
  accentColor: string,
  supportedLanguages: LanguageMode[],
  datasheetUrl: string,
  /** The Uno R3 digital header (JDIGITAL pin 15) has a GND pin next to AREF; set only where that is checked against the vendor datasheet. */
  digitalGnd = false
): BoardDefinition {
  const layout = dualHeaderPins(
    [
      { id: 'IOREF', label: 'IOREF', type: 'vcc' },
      { id: 'RESET', label: 'RESET', type: 'passive' },
      { id: '3V3', label: '3.3V', type: 'vcc' },
      { id: '5V', label: '5V', type: 'vcc' },
      { id: 'GND', label: 'GND', type: 'gnd' },
      { id: 'GND2', label: 'GND', type: 'gnd' },
      { id: 'VIN', label: 'VIN', type: 'vcc' },
      { id: 'A0', label: 'A0', type: 'adc', gpio: 14, adc: 0, avrPort: 'C', avrBit: 0, fiveVoltTolerant: true },
      { id: 'A1', label: 'A1', type: 'adc', gpio: 15, adc: 1, avrPort: 'C', avrBit: 1, fiveVoltTolerant: true },
      { id: 'A2', label: 'A2', type: 'adc', gpio: 16, adc: 2, avrPort: 'C', avrBit: 2, fiveVoltTolerant: true },
      { id: 'A3', label: 'A3', type: 'adc', gpio: 17, adc: 3, avrPort: 'C', avrBit: 3, fiveVoltTolerant: true },
      { id: 'A4', label: 'A4/SDA', type: 'i2c_sda', gpio: 18, adc: 4, avrPort: 'C', avrBit: 4, fiveVoltTolerant: true },
      { id: 'A5', label: 'A5/SCL', type: 'i2c_scl', gpio: 19, adc: 5, avrPort: 'C', avrBit: 5, fiveVoltTolerant: true },
    ],
    [
      { id: 'AREF', label: 'AREF', type: 'passive' },
      ...(digitalGnd ? [{ id: 'GND3', label: 'GND', type: 'gnd' as PinType }] : []),
      { id: 'D13', label: 'D13/SCK', type: 'spi_sck', gpio: 13, avrPort: 'B', avrBit: 5, fiveVoltTolerant: true },
      { id: 'D12', label: 'D12/MISO', type: 'spi_miso', gpio: 12, avrPort: 'B', avrBit: 4, fiveVoltTolerant: true },
      { id: 'D11', label: 'D11~MOSI', type: 'spi_mosi', gpio: 11, avrPort: 'B', avrBit: 3, fiveVoltTolerant: true },
      { id: 'D10', label: 'D10~SS', type: 'spi_cs', gpio: 10, avrPort: 'B', avrBit: 2, fiveVoltTolerant: true },
      { id: 'D9', label: 'D9~', type: 'pwm', gpio: 9, avrPort: 'B', avrBit: 1, fiveVoltTolerant: true },
      { id: 'D8', label: 'D8', type: 'gpio', gpio: 8, avrPort: 'B', avrBit: 0, fiveVoltTolerant: true },
      { id: 'D7', label: 'D7', type: 'gpio', gpio: 7, avrPort: 'D', avrBit: 7, fiveVoltTolerant: true },
      { id: 'D6', label: 'D6~', type: 'pwm', gpio: 6, avrPort: 'D', avrBit: 6, fiveVoltTolerant: true },
      { id: 'D5', label: 'D5~', type: 'pwm', gpio: 5, avrPort: 'D', avrBit: 5, fiveVoltTolerant: true },
      { id: 'D4', label: 'D4', type: 'gpio', gpio: 4, avrPort: 'D', avrBit: 4, fiveVoltTolerant: true },
      { id: 'D3', label: 'D3~', type: 'pwm', gpio: 3, avrPort: 'D', avrBit: 3, fiveVoltTolerant: true },
      { id: 'D2', label: 'D2', type: 'gpio', gpio: 2, avrPort: 'D', avrBit: 2, fiveVoltTolerant: true },
      { id: 'D1', label: 'D1/TX', type: 'uart_tx', gpio: 1, avrPort: 'D', avrBit: 1, fiveVoltTolerant: true },
      { id: 'D0', label: 'D0/RX', type: 'uart_rx', gpio: 0, avrPort: 'D', avrBit: 0, fiveVoltTolerant: true },
    ],
    44,
    18
  );

  return {
    kind,
    name,
    shortName,
    family,
    familyLabel,
    cpu,
    clockMhz,
    flashKb,
    ramKb,
    operatingVoltage,
    fiveVoltTolerantDefault: operatingVoltage >= 4.5,
    width: 224,
    height: layout.height,
    bodyColor,
    accentColor,
    supportedLanguages,
    defaultLanguage: supportedLanguages[0],
    datasheetUrl,
    specs: {
      CPU: cpu,
      Clock: `${clockMhz} MHz`,
      Flash: `${flashKb} KB`,
      SRAM: `${ramKb} KB`,
      Logic: `${operatingVoltage}V`,
    },
    pins: layout.pins,
    hasUsb: true,
    builtInLedGpio: 13,
  };
}

// ---------- AVR8 Boards & Bare MCUs ----------
/**
 * Arduino Leonardo (A000057, ATmega32U4): power and analog header on the left, digital header on the right. Ports and numbers from the Arduino
 * pinout PDF (docs.arduino.cc A000057-full-pinout.pdf, rendered and read) and ArduinoCore-avr variants/leonardo/pins_arduino.h (D0 PD2 ... D13 PC7, A0 = D18 PF7 ... A5 = D23 PF0).
 * The top pair SCL and SDA of the digital header carry the same nets as D3 and D2, so there is one pin per net (as for the Uno's A4 and A5). SPI is on the ICSP header only, so D10 to D13 have no SPI role.
 */
const leonardoLayout = dualHeaderPins(
  [
    { id: 'IOREF', label: 'IOREF', type: 'vcc' },
    { id: 'RESET', label: 'RESET', type: 'passive' },
    { id: '3V3', label: '3.3V', type: 'vcc' },
    { id: '5V', label: '5V', type: 'vcc' },
    { id: 'GND', label: 'GND', type: 'gnd' },
    { id: 'GND2', label: 'GND', type: 'gnd' },
    { id: 'VIN', label: 'VIN', type: 'vcc' },
    { id: 'A0', label: 'A0', type: 'adc', gpio: 18, adc: 0, avrPort: 'F', avrBit: 7, fiveVoltTolerant: true },
    { id: 'A1', label: 'A1', type: 'adc', gpio: 19, adc: 1, avrPort: 'F', avrBit: 6, fiveVoltTolerant: true },
    { id: 'A2', label: 'A2', type: 'adc', gpio: 20, adc: 2, avrPort: 'F', avrBit: 5, fiveVoltTolerant: true },
    { id: 'A3', label: 'A3', type: 'adc', gpio: 21, adc: 3, avrPort: 'F', avrBit: 4, fiveVoltTolerant: true },
    { id: 'A4', label: 'A4', type: 'adc', gpio: 22, adc: 4, avrPort: 'F', avrBit: 1, fiveVoltTolerant: true },
    { id: 'A5', label: 'A5', type: 'adc', gpio: 23, adc: 5, avrPort: 'F', avrBit: 0, fiveVoltTolerant: true },
  ],
  [
    { id: 'AREF', label: 'AREF', type: 'passive' },
    { id: 'GND3', label: 'GND', type: 'gnd' },
    { id: 'D13', label: 'D13~', type: 'pwm', gpio: 13, avrPort: 'C', avrBit: 7, fiveVoltTolerant: true },
    { id: 'D12', label: 'D12/A11', type: 'gpio', gpio: 12, adc: 11, avrPort: 'D', avrBit: 6, fiveVoltTolerant: true },
    { id: 'D11', label: 'D11~', type: 'pwm', gpio: 11, avrPort: 'B', avrBit: 7, fiveVoltTolerant: true },
    { id: 'D10', label: 'D10~/A10', type: 'pwm', gpio: 10, adc: 10, avrPort: 'B', avrBit: 6, fiveVoltTolerant: true },
    { id: 'D9', label: 'D9~/A9', type: 'pwm', gpio: 9, adc: 9, avrPort: 'B', avrBit: 5, fiveVoltTolerant: true },
    { id: 'D8', label: 'D8/A8', type: 'gpio', gpio: 8, adc: 8, avrPort: 'B', avrBit: 4, fiveVoltTolerant: true },
    { id: 'D7', label: 'D7', type: 'gpio', gpio: 7, avrPort: 'E', avrBit: 6, fiveVoltTolerant: true },
    { id: 'D6', label: 'D6~/A7', type: 'pwm', gpio: 6, adc: 7, avrPort: 'D', avrBit: 7, fiveVoltTolerant: true },
    { id: 'D5', label: 'D5~', type: 'pwm', gpio: 5, avrPort: 'C', avrBit: 6, fiveVoltTolerant: true },
    { id: 'D4', label: 'D4/A6', type: 'gpio', gpio: 4, adc: 6, avrPort: 'D', avrBit: 4, fiveVoltTolerant: true },
    { id: 'D3', label: 'D3~/SCL', type: 'i2c_scl', gpio: 3, avrPort: 'D', avrBit: 0, fiveVoltTolerant: true },
    { id: 'D2', label: 'D2/SDA', type: 'i2c_sda', gpio: 2, avrPort: 'D', avrBit: 1, fiveVoltTolerant: true },
    { id: 'D1', label: 'D1/TX', type: 'uart_tx', gpio: 1, avrPort: 'D', avrBit: 3, fiveVoltTolerant: true },
    { id: 'D0', label: 'D0/RX', type: 'uart_rx', gpio: 0, avrPort: 'D', avrBit: 2, fiveVoltTolerant: true },
  ],
  44,
  18
);

const uno = makeUnoBoard(
  'arduino-uno',
  'Arduino Uno R3',
  'Uno R3',
  'avr8',
  'AVR8 (ATmega)',
  'ATmega328P (8-bit AVR)',
  16,
  32,
  2,
  5.0,
  '#0f5c6e',
  '#14b8a6',
  ['arduino', 'avrc', 'hex'],
  'https://ww1.microchip.com/downloads/en/DeviceDoc/ATmega48A-PA-88A-PA-168A-PA-328-P-DS-DS40002061B.pdf',
  true
);

const nanoLayout = dualHeaderPins(
  [
    { id: 'D12', label: 'D12/MISO', type: 'spi_miso', gpio: 12, avrPort: 'B', avrBit: 4, fiveVoltTolerant: true },
    { id: 'D11', label: 'D11~MOSI', type: 'spi_mosi', gpio: 11, avrPort: 'B', avrBit: 3, fiveVoltTolerant: true },
    { id: 'D10', label: 'D10~SS', type: 'spi_cs', gpio: 10, avrPort: 'B', avrBit: 2, fiveVoltTolerant: true },
    { id: 'D9', label: 'D9~', type: 'pwm', gpio: 9, avrPort: 'B', avrBit: 1, fiveVoltTolerant: true },
    { id: 'D8', label: 'D8', type: 'gpio', gpio: 8, avrPort: 'B', avrBit: 0, fiveVoltTolerant: true },
    { id: 'D7', label: 'D7', type: 'gpio', gpio: 7, avrPort: 'D', avrBit: 7, fiveVoltTolerant: true },
    { id: 'D6', label: 'D6~', type: 'pwm', gpio: 6, avrPort: 'D', avrBit: 6, fiveVoltTolerant: true },
    { id: 'D5', label: 'D5~', type: 'pwm', gpio: 5, avrPort: 'D', avrBit: 5, fiveVoltTolerant: true },
    { id: 'D4', label: 'D4', type: 'gpio', gpio: 4, avrPort: 'D', avrBit: 4, fiveVoltTolerant: true },
    { id: 'D3', label: 'D3~', type: 'pwm', gpio: 3, avrPort: 'D', avrBit: 3, fiveVoltTolerant: true },
    { id: 'D2', label: 'D2', type: 'gpio', gpio: 2, avrPort: 'D', avrBit: 2, fiveVoltTolerant: true },
    { id: 'GND', label: 'GND', type: 'gnd' },
    { id: 'RST', label: 'RST', type: 'passive' },
    { id: 'D0', label: 'RX0', type: 'uart_rx', gpio: 0, avrPort: 'D', avrBit: 0, fiveVoltTolerant: true },
    { id: 'D1', label: 'TX1', type: 'uart_tx', gpio: 1, avrPort: 'D', avrBit: 1, fiveVoltTolerant: true },
  ],
  [
    { id: 'D13', label: 'D13/SCK', type: 'spi_sck', gpio: 13, avrPort: 'B', avrBit: 5, fiveVoltTolerant: true },
    { id: '3V3', label: '3V3', type: 'vcc' },
    { id: 'AREF', label: 'AREF', type: 'passive' },
    { id: 'A0', label: 'A0', type: 'adc', gpio: 14, adc: 0, avrPort: 'C', avrBit: 0, fiveVoltTolerant: true },
    { id: 'A1', label: 'A1', type: 'adc', gpio: 15, adc: 1, avrPort: 'C', avrBit: 1, fiveVoltTolerant: true },
    { id: 'A2', label: 'A2', type: 'adc', gpio: 16, adc: 2, avrPort: 'C', avrBit: 2, fiveVoltTolerant: true },
    { id: 'A3', label: 'A3', type: 'adc', gpio: 17, adc: 3, avrPort: 'C', avrBit: 3, fiveVoltTolerant: true },
    { id: 'A4', label: 'A4/SDA', type: 'i2c_sda', gpio: 18, adc: 4, avrPort: 'C', avrBit: 4, fiveVoltTolerant: true },
    { id: 'A5', label: 'A5/SCL', type: 'i2c_scl', gpio: 19, adc: 5, avrPort: 'C', avrBit: 5, fiveVoltTolerant: true },
    { id: 'A6', label: 'A6', type: 'adc', gpio: 20, adc: 6, inputOnly: true },
    { id: 'A7', label: 'A7', type: 'adc', gpio: 21, adc: 7, inputOnly: true },
    { id: '5V', label: '5V', type: 'vcc' },
    { id: 'RST2', label: 'RST', type: 'passive' },
    { id: 'GND2', label: 'GND', type: 'gnd' },
    { id: 'VIN', label: 'VIN', type: 'vcc' },
  ],
  36,
  16
);

/** TI Tiva C Series TM4C123G LaunchPad (SPMU296 tables 2-3 to 2-6): J1 and J3 on the left, J2 and J4 on the right. GPIO number = port * 8 + pin (A=0 ... F=5). */
/** Energia tivac-core variants/EK-TM4C123GXL/pins_energia.h (opened 2026-11-27): the number a sketch uses for each port pin (PB_5 = 2 ... PF_2 = 40). */
const TIVA_ENERGIA_NUMBER: Record<string, number> = { PB5: 2, PB0: 3, PB1: 4, PE4: 5, PE5: 6, PB4: 7, PA5: 8, PA6: 9, PA7: 10, PA2: 11, PA3: 12, PA4: 13, PB6: 14, PB7: 15, PF0: 17, PE0: 18, PB2: 19,
  PD0: 23, PD1: 24, PD2: 25, PD3: 26, PE1: 27, PE2: 28, PE3: 29, PF1: 30, PF4: 31, PD7: 32, PD6: 33, PC7: 34, PC6: 35, PC5: 36, PC4: 37, PB3: 38, PF3: 39, PF2: 40 };
/** The same file's A0..A11 (A0 = PE_3 ... A11 = PB_5), RED_LED/GREEN_LED/BLUE_LED, PUSH1/PUSH2, and the PF_4 spelling of every port pin. */
const TIVA_SKETCH_ALIASES: Record<string, string> = {
  ...Object.fromEntries(['PE3', 'PE2', 'PE1', 'PE0', 'PD3', 'PD2', 'PD1', 'PD0', 'PE5', 'PE4', 'PB4', 'PB5'].map((id, i) => [`A${i}`, id])),
  RED_LED: 'PF1', GREEN_LED: 'PF3', BLUE_LED: 'PF2', PUSH1: 'PF4', PUSH2: 'PF0',
  ...Object.fromEntries(Object.keys(TIVA_ENERGIA_NUMBER).map((id) => [`${id.slice(0, 2)}_${id.slice(2)}`, id])),
};
const tivaLayout = (() => {
  const g = (id: string, label: string, port: string, bit: number, type: PinType, extra: { adc?: number } = {}) => ({
    id, label, type, gpio: TIVA_ENERGIA_NUMBER[`P${port}${bit}`], ...extra,
    // TM4C123GH6PM datasheet (June 2014) section 10.1 and 24.13.1: every GPIO is 5 V tolerant as an input except PD4, PD5, PB0 and PB1 (limited to 3.6 V).
    fiveVoltTolerant: !(port === 'B' && (bit === 0 || bit === 1)),
  });
  const left = [
    { id: '3V3', label: 'J1.1 3V3', type: 'vcc' as PinType },
    g('PB5', 'J1.2 PB5/AIN11', 'B', 5, 'adc', { adc: 11 }), g('PB0', 'J1.3 PB0/U1Rx', 'B', 0, 'uart_rx'), g('PB1', 'J1.4 PB1/U1Tx', 'B', 1, 'uart_tx'),
    g('PE4', 'J1.5 PE4/AIN9', 'E', 4, 'adc', { adc: 9 }), g('PE5', 'J1.6 PE5/AIN8', 'E', 5, 'adc', { adc: 8 }), g('PB4', 'J1.7 PB4/AIN10', 'B', 4, 'adc', { adc: 10 }),
    g('PA5', 'J1.8 PA5/SSI0Tx', 'A', 5, 'spi_mosi'), g('PA6', 'J1.9 PA6/I2C1SCL', 'A', 6, 'i2c_scl'), g('PA7', 'J1.10 PA7/I2C1SDA', 'A', 7, 'i2c_sda'),
    { id: '5V', label: 'J3.1 5V', type: 'vcc' as PinType }, { id: 'GND2', label: 'J3.2 GND', type: 'gnd' as PinType },
    g('PD0', 'J3.3 PD0/AIN7', 'D', 0, 'adc', { adc: 7 }), g('PD1', 'J3.4 PD1/AIN6', 'D', 1, 'adc', { adc: 6 }), g('PD2', 'J3.5 PD2/AIN5', 'D', 2, 'adc', { adc: 5 }),
    g('PD3', 'J3.6 PD3/AIN4', 'D', 3, 'adc', { adc: 4 }), g('PE1', 'J3.7 PE1/AIN2', 'E', 1, 'adc', { adc: 2 }), g('PE2', 'J3.8 PE2/AIN1', 'E', 2, 'adc', { adc: 1 }),
    g('PE3', 'J3.9 PE3/AIN0', 'E', 3, 'adc', { adc: 0 }), g('PF1', 'J3.10 PF1 (RGB red)', 'F', 1, 'gpio'),
  ];
  const right = [
    { id: 'GND', label: 'J2.1 GND', type: 'gnd' as PinType },
    g('PB2', 'J2.2 PB2/I2C0SCL', 'B', 2, 'i2c_scl'), g('PE0', 'J2.3 PE0/AIN3', 'E', 0, 'adc', { adc: 3 }), g('PF0', 'J2.4 PF0 (SW2)', 'F', 0, 'gpio'),
    { id: 'RESET', label: 'J2.5 RESET', type: 'passive' as PinType },
    g('PB7', 'J2.6 PB7/SSI2Tx', 'B', 7, 'gpio'), g('PB6', 'J2.7 PB6/SSI2Rx', 'B', 6, 'gpio'),
    g('PA4', 'J2.8 PA4/SSI0Rx', 'A', 4, 'spi_miso'), g('PA3', 'J2.9 PA3/SSI0Fss', 'A', 3, 'spi_cs'), g('PA2', 'J2.10 PA2/SSI0Clk', 'A', 2, 'spi_sck'),
    g('PF2', 'J4.1 PF2 (RGB blue)', 'F', 2, 'gpio'), g('PF3', 'J4.2 PF3 (RGB green)', 'F', 3, 'gpio'), g('PB3', 'J4.3 PB3/I2C0SDA', 'B', 3, 'i2c_sda'),
    g('PC4', 'J4.4 PC4', 'C', 4, 'gpio'), g('PC5', 'J4.5 PC5', 'C', 5, 'gpio'), g('PC6', 'J4.6 PC6', 'C', 6, 'gpio'), g('PC7', 'J4.7 PC7', 'C', 7, 'gpio'),
    g('PD6', 'J4.8 PD6', 'D', 6, 'gpio'), g('PD7', 'J4.9 PD7', 'D', 7, 'gpio'), g('PF4', 'J4.10 PF4 (SW1)', 'F', 4, 'gpio'),
  ];
  return dualHeaderPins(left, right, 36, 16);
})();

/** Adafruit Feather nRF52840 Express. Arduino pin numbers and the nRF port pin behind each are from the Adafruit core (variants/feather_nrf52840_express/variant.cpp g_ADigitalPinMap, opened 2026-11-26); the number in gpio is the Arduino pin number a sketch uses. UNVERIFIED: the header edge order (the Adafruit pinout page shows it only as a graphic) and the exact header pin count. */
const nrfFeatherLayout = dualHeaderPins(
  [
    { id: 'RST', label: 'RST', type: 'passive' },
    { id: '3V3', label: '3V', type: 'vcc' },
    { id: 'AREF', label: 'AREF/P0.31', type: 'passive' },
    { id: 'GND', label: 'GND', type: 'gnd' },
    { id: 'A0', label: 'A0/P0.04', type: 'adc', gpio: 14, adc: 0 },
    { id: 'A1', label: 'A1/P0.05', type: 'adc', gpio: 15, adc: 1 },
    { id: 'A2', label: 'A2/P0.30', type: 'adc', gpio: 16, adc: 2 },
    { id: 'A3', label: 'A3/P0.28', type: 'adc', gpio: 17, adc: 3 },
    { id: 'A4', label: 'A4/P0.02', type: 'adc', gpio: 18, adc: 4 },
    { id: 'A5', label: 'A5/P0.03', type: 'adc', gpio: 19, adc: 5 },
    { id: 'D26', label: 'SCK/P0.14', type: 'spi_sck', gpio: 26 },
    { id: 'D25', label: 'MOSI/P0.13', type: 'spi_mosi', gpio: 25 },
    { id: 'D24', label: 'MISO/P0.15', type: 'spi_miso', gpio: 24 },
    { id: 'D1', label: 'RX/P0.24', type: 'uart_rx', gpio: 1 },
    { id: 'D0', label: 'TX/P0.25', type: 'uart_tx', gpio: 0 },
    { id: 'D2', label: 'D2/P0.10 (NFC2)', type: 'gpio', gpio: 2 },
  ],
  [
    { id: 'VBAT', label: 'VBAT', type: 'vcc' },
    { id: 'EN', label: 'EN', type: 'passive' },
    { id: 'USB', label: 'USB', type: 'vcc' },
    { id: 'D13', label: 'D13/P1.09', type: 'gpio', gpio: 13 },
    { id: 'D12', label: 'D12/P0.08', type: 'gpio', gpio: 12 },
    { id: 'D11', label: 'D11/P0.06', type: 'gpio', gpio: 11 },
    { id: 'D10', label: 'D10/P0.27', type: 'gpio', gpio: 10 },
    { id: 'D9', label: 'D9/P0.26', type: 'gpio', gpio: 9 },
    { id: 'D6', label: 'D6/P0.07', type: 'gpio', gpio: 6 },
    { id: 'D5', label: 'D5/P1.08', type: 'gpio', gpio: 5 },
    { id: 'D23', label: 'SCL/P0.11', type: 'i2c_scl', gpio: 23 },
    { id: 'D22', label: 'SDA/P0.12', type: 'i2c_sda', gpio: 22 },
  ]
);

/** Teensy 4.0. From the Teensyduino core pins_arduino.h (opened 2026-11-26): only A0..A13 = pins 14..27 and LED_BUILTIN 13. Serial1 is not modelled, the pin types are labels only. Edge order (left GND, 0-12; right VIN, GND, 3.3V, 23..13; pads 24-39) is confirmed by the official PJRC front card (card10a_rev2_web.pdf) and back card (card10b_rev2_web.pdf), opened 2026-11-27, together with Wire 18/19, SPI 10-13, Serial1 0/1 and the PWM set (the front card shows PWM badges on the top row for 23, 22, 19, 18, 15, 14, 13 only). Signal pins are not 5 V tolerant (back card). */
const teensy40Layout = (() => {
  const d = (n: number, type: PinType = 'gpio', label?: string) => ({ id: `D${n}`, label: label ?? `${n}`, type, gpio: n });
  const a = (n: number, type: PinType = 'adc') => ({ id: `A${n}`, label: `${14 + n}/A${n}`, type, gpio: 14 + n, adc: n });
  const left = [
    { id: 'GND', label: 'GND', type: 'gnd' as PinType },
    d(0, 'uart_rx', '0/RX1'), d(1, 'uart_tx', '1/TX1'), d(2, 'pwm'), d(3, 'pwm'), d(4, 'pwm'), d(5, 'pwm'), d(6, 'pwm'), d(7, 'pwm'), d(8, 'pwm'), d(9, 'pwm'),
    d(10, 'spi_cs', '10/CS'), d(11, 'spi_mosi', '11/MOSI'), d(12, 'spi_miso', '12/MISO'),
    a(10), a(11), a(12), a(13), { ...d(28, 'pwm'), label: '28 (pad)' }, { ...d(29, 'pwm'), label: '29 (pad)' }, { ...d(30), label: '30 (pad)' }, { ...d(31), label: '31 (pad)' },
  ].map((p) => (['A10', 'A11', 'A12', 'A13'].includes(p.id) ? { ...p, label: `${p.label} (pad)` } : p));
  const right = [
    { id: 'VIN', label: 'VIN', type: 'vcc' as PinType }, { id: 'GND2', label: 'GND', type: 'gnd' as PinType }, { id: '3V3', label: '3.3V', type: 'vcc' as PinType },
    a(9), a(8), a(7), a(6), a(5, 'i2c_scl'), a(4, 'i2c_sda'), a(3), a(2), a(1), a(0),
    { ...d(13, 'spi_sck', '13/SCK (LED)') },
    { ...d(32), label: '32 (pad)' }, { ...d(33, 'pwm'), label: '33 (pad)' },
    ...[34, 35, 36, 37, 38, 39].map((n) => ({ ...d(n, 'pwm'), label: `${n} (pad)` })),
  ];
  return dualHeaderPins(left, right, 36, 15);
})();

/** WeAct Black Pill (F401CC / F411CE). Header order from the STM32-base board pages. GPIO number = port base (A 0, B 16, C 32) + pin, as on the Blue Pill. Pin types follow the first-listed peripheral of the STM32duino PeripheralPins tables for these two chips (ADC1 IN0-9 on PA0-7, PB0, PB1; I2C1 on PB6/PB7 and PB8/PB9; USART1 PA9/PA10, USART2 PA2/PA3; SPI1 PA4-PA7; SPI2 PB12-PB15; TIM1_CH1 on PA8). */
const blackPillLayout = (() => {
  const base = { A: 0, B: 16, C: 32 };
  const p = (port: 'A' | 'B' | 'C', bit: number, type: PinType = 'gpio', adc?: number) => ({ id: `P${port}${bit}`, label: `P${port}${bit}`, type, gpio: base[port] + bit, stmPort: port, stmPin: bit, ...(adc !== undefined ? { adc } : {}) });
  const left = [
    { id: '5V', label: '5V', type: 'vcc' as PinType }, { id: 'GND', label: 'GND', type: 'gnd' as PinType }, { id: '3V3', label: '3.3V', type: 'vcc' as PinType },
    p('B', 10), p('B', 2), p('B', 1, 'adc', 9), p('B', 0, 'adc', 8), p('A', 7, 'spi_mosi', 7), p('A', 6, 'spi_miso', 6), p('A', 5, 'spi_sck', 5), p('A', 4, 'spi_cs', 4), p('A', 3, 'uart_rx', 3), p('A', 2, 'uart_tx', 2), p('A', 1, 'adc', 1), p('A', 0, 'adc', 0),
    { id: 'RST', label: 'NRST', type: 'passive' as PinType }, p('C', 15), p('C', 14), { ...p('C', 13), label: 'PC13 (LED)' }, { id: 'VBAT', label: 'VBAT', type: 'vcc' as PinType },
  ];
  const right = [
    p('B', 12, 'spi_cs'), p('B', 13, 'spi_sck'), p('B', 14, 'spi_miso'), p('B', 15, 'spi_mosi'), p('A', 8, 'pwm'), p('A', 9, 'uart_tx'), p('A', 10, 'uart_rx'), p('A', 11), p('A', 12), p('A', 15),
    p('B', 3), p('B', 4), p('B', 5), p('B', 6, 'i2c_scl'), p('B', 7, 'i2c_sda'), p('B', 8, 'i2c_scl'), p('B', 9, 'i2c_sda'),
    { id: '5V_2', label: '5V', type: 'vcc' as PinType }, { id: 'GND2', label: 'GND', type: 'gnd' as PinType }, { id: '3V3_2', label: '3.3V', type: 'vcc' as PinType },
  ];
  return dualHeaderPins(left, right, 36, 15);
})();

/** STM32F4DISCOVERY / STM32F407G-DISC1 (UM1472 Rev 9, Table 7 'STM32 pin description versus board functions'): connector P1 down the left edge, P2 down the right, in connector pin order. The label starts with the connector pin number. GPIO number = port base (A 0, B 16, C 32, D 48, E 64, H 80) + pin. Types: ADC1 IN0-IN7 on PA0-PA7, IN8/IN9 on PB0/PB1, IN10-IN15 on PC0-PC5; USART2 PA2/PA3; SPI1 PA4-PA7; I2C1 PB7 SDA / PB8 SCL as the STM32duino DISCO_F407VG variant sets Wire; the four user LEDs PD12-PD15 are typed pwm (TIM4 CH1-CH4). P1 pin 48 is not listed in Table 7 and has no entry. */
const f407DiscoveryLayout = dualHeaderPins(
  [
    { id: 'GND', label: 'P1-1 GND', type: 'gnd' },
    { id: 'GND2', label: 'P1-2 GND', type: 'gnd' },
    { id: 'VDD', label: 'P1-3 VDD', type: 'vcc' },
    { id: 'VDD2', label: 'P1-4 VDD', type: 'vcc' },
    { id: 'GND3', label: 'P1-5 GND', type: 'gnd' },
    { id: 'RST', label: 'P1-6 NRST', type: 'passive' },
    { id: 'PC1', label: 'P1-7 PC1', type: 'adc', gpio: 33, adc: 11, stmPort: 'C', stmPin: 1 },
    { id: 'PC0', label: 'P1-8 PC0 (USB power switch)', type: 'adc', gpio: 32, adc: 10, stmPort: 'C', stmPin: 0 },
    { id: 'PC3', label: 'P1-9 PC3', type: 'adc', gpio: 35, adc: 13, stmPort: 'C', stmPin: 3 },
    { id: 'PC2', label: 'P1-10 PC2', type: 'adc', gpio: 34, adc: 12, stmPort: 'C', stmPin: 2 },
    { id: 'PA1', label: 'P1-11 PA1', type: 'adc', gpio: 1, adc: 1, stmPort: 'A', stmPin: 1 },
    { id: 'PA0', label: 'P1-12 PA0 (B1 USER)', type: 'adc', gpio: 0, adc: 0, stmPort: 'A', stmPin: 0 },
    { id: 'PA3', label: 'P1-13 PA3', type: 'uart_rx', gpio: 3, adc: 3, stmPort: 'A', stmPin: 3 },
    { id: 'PA2', label: 'P1-14 PA2', type: 'uart_tx', gpio: 2, adc: 2, stmPort: 'A', stmPin: 2 },
    { id: 'PA5', label: 'P1-15 PA5', type: 'spi_sck', gpio: 5, adc: 5, stmPort: 'A', stmPin: 5 },
    { id: 'PA4', label: 'P1-16 PA4', type: 'spi_cs', gpio: 4, adc: 4, stmPort: 'A', stmPin: 4 },
    { id: 'PA7', label: 'P1-17 PA7', type: 'spi_mosi', gpio: 7, adc: 7, stmPort: 'A', stmPin: 7 },
    { id: 'PA6', label: 'P1-18 PA6', type: 'spi_miso', gpio: 6, adc: 6, stmPort: 'A', stmPin: 6 },
    { id: 'PC5', label: 'P1-19 PC5', type: 'adc', gpio: 37, adc: 15, stmPort: 'C', stmPin: 5 },
    { id: 'PC4', label: 'P1-20 PC4', type: 'adc', gpio: 36, adc: 14, stmPort: 'C', stmPin: 4 },
    { id: 'PB1', label: 'P1-21 PB1', type: 'adc', gpio: 17, adc: 9, stmPort: 'B', stmPin: 1 },
    { id: 'PB0', label: 'P1-22 PB0', type: 'adc', gpio: 16, adc: 8, stmPort: 'B', stmPin: 0 },
    { id: 'GND4', label: 'P1-23 GND', type: 'gnd' },
    { id: 'PB2', label: 'P1-24 PB2 (BOOT1)', type: 'gpio', gpio: 18, stmPort: 'B', stmPin: 2 },
    { id: 'PE7', label: 'P1-25 PE7', type: 'gpio', gpio: 71, stmPort: 'E', stmPin: 7 },
    { id: 'PE8', label: 'P1-26 PE8', type: 'gpio', gpio: 72, stmPort: 'E', stmPin: 8 },
    { id: 'PE9', label: 'P1-27 PE9', type: 'gpio', gpio: 73, stmPort: 'E', stmPin: 9 },
    { id: 'PE10', label: 'P1-28 PE10', type: 'gpio', gpio: 74, stmPort: 'E', stmPin: 10 },
    { id: 'PE11', label: 'P1-29 PE11', type: 'gpio', gpio: 75, stmPort: 'E', stmPin: 11 },
    { id: 'PE12', label: 'P1-30 PE12', type: 'gpio', gpio: 76, stmPort: 'E', stmPin: 12 },
    { id: 'PE13', label: 'P1-31 PE13', type: 'gpio', gpio: 77, stmPort: 'E', stmPin: 13 },
    { id: 'PE14', label: 'P1-32 PE14', type: 'gpio', gpio: 78, stmPort: 'E', stmPin: 14 },
    { id: 'PE15', label: 'P1-33 PE15', type: 'gpio', gpio: 79, stmPort: 'E', stmPin: 15 },
    { id: 'PB10', label: 'P1-34 PB10', type: 'uart_tx', gpio: 26, stmPort: 'B', stmPin: 10 },
    { id: 'PB11', label: 'P1-35 PB11', type: 'uart_rx', gpio: 27, stmPort: 'B', stmPin: 11 },
    { id: 'PB12', label: 'P1-36 PB12', type: 'spi_cs', gpio: 28, stmPort: 'B', stmPin: 12 },
    { id: 'PB13', label: 'P1-37 PB13', type: 'spi_sck', gpio: 29, stmPort: 'B', stmPin: 13 },
    { id: 'PB14', label: 'P1-38 PB14', type: 'spi_miso', gpio: 30, stmPort: 'B', stmPin: 14 },
    { id: 'PB15', label: 'P1-39 PB15', type: 'spi_mosi', gpio: 31, stmPort: 'B', stmPin: 15 },
    { id: 'PD8', label: 'P1-40 PD8', type: 'gpio', gpio: 56, stmPort: 'D', stmPin: 8 },
    { id: 'PD9', label: 'P1-41 PD9', type: 'gpio', gpio: 57, stmPort: 'D', stmPin: 9 },
    { id: 'PD10', label: 'P1-42 PD10', type: 'gpio', gpio: 58, stmPort: 'D', stmPin: 10 },
    { id: 'PD11', label: 'P1-43 PD11', type: 'gpio', gpio: 59, stmPort: 'D', stmPin: 11 },
    { id: 'PD12', label: 'P1-44 PD12 (LD4 green)', type: 'pwm', gpio: 60, stmPort: 'D', stmPin: 12 },
    { id: 'PD13', label: 'P1-45 PD13 (LD3 orange)', type: 'pwm', gpio: 61, stmPort: 'D', stmPin: 13 },
    { id: 'PD14', label: 'P1-46 PD14 (LD5 red)', type: 'pwm', gpio: 62, stmPort: 'D', stmPin: 14 },
    { id: 'PD15', label: 'P1-47 PD15 (LD6 blue)', type: 'pwm', gpio: 63, stmPort: 'D', stmPin: 15 },
    { id: 'GND5', label: 'P1-49 GND', type: 'gnd' },
    { id: 'GND6', label: 'P1-50 GND', type: 'gnd' },
  ],
  [
    { id: 'GND7', label: 'P2-1 GND', type: 'gnd' },
    { id: 'GND8', label: 'P2-2 GND', type: 'gnd' },
    { id: '5V', label: 'P2-3 5V', type: 'vcc' },
    { id: '5V_2', label: 'P2-4 5V', type: 'vcc' },
    { id: '3V3', label: 'P2-5 3V', type: 'vcc' },
    { id: '3V3_2', label: 'P2-6 3V', type: 'vcc' },
    { id: 'PH0', label: 'P2-7 PH0 (OSC_IN)', type: 'gpio', gpio: 80, stmPort: 'H', stmPin: 0 },
    { id: 'PH1', label: 'P2-8 PH1 (OSC_OUT)', type: 'gpio', gpio: 81, stmPort: 'H', stmPin: 1 },
    { id: 'PC14', label: 'P2-9 PC14 (OSC32_IN)', type: 'gpio', gpio: 46, stmPort: 'C', stmPin: 14 },
    { id: 'PC15', label: 'P2-10 PC15 (OSC32_OUT)', type: 'gpio', gpio: 47, stmPort: 'C', stmPin: 15 },
    { id: 'PE6', label: 'P2-11 PE6', type: 'gpio', gpio: 70, stmPort: 'E', stmPin: 6 },
    { id: 'PC13', label: 'P2-12 PC13', type: 'gpio', gpio: 45, stmPort: 'C', stmPin: 13 },
    { id: 'PE4', label: 'P2-13 PE4', type: 'gpio', gpio: 68, stmPort: 'E', stmPin: 4 },
    { id: 'PE5', label: 'P2-14 PE5', type: 'gpio', gpio: 69, stmPort: 'E', stmPin: 5 },
    { id: 'PE2', label: 'P2-15 PE2', type: 'gpio', gpio: 66, stmPort: 'E', stmPin: 2 },
    { id: 'PE3', label: 'P2-16 PE3', type: 'gpio', gpio: 67, stmPort: 'E', stmPin: 3 },
    { id: 'PE0', label: 'P2-17 PE0', type: 'gpio', gpio: 64, stmPort: 'E', stmPin: 0 },
    { id: 'PE1', label: 'P2-18 PE1', type: 'gpio', gpio: 65, stmPort: 'E', stmPin: 1 },
    { id: 'PB8', label: 'P2-19 PB8', type: 'i2c_scl', gpio: 24, stmPort: 'B', stmPin: 8 },
    { id: 'PB9', label: 'P2-20 PB9', type: 'gpio', gpio: 25, stmPort: 'B', stmPin: 9 },
    { id: 'BOOT0', label: 'P2-21 BOOT0', type: 'passive' },
    { id: 'VDD3', label: 'P2-22 VDD', type: 'vcc' },
    { id: 'PB6', label: 'P2-23 PB6', type: 'gpio', gpio: 22, stmPort: 'B', stmPin: 6 },
    { id: 'PB7', label: 'P2-24 PB7', type: 'i2c_sda', gpio: 23, stmPort: 'B', stmPin: 7 },
    { id: 'PB4', label: 'P2-25 PB4', type: 'gpio', gpio: 20, stmPort: 'B', stmPin: 4 },
    { id: 'PB5', label: 'P2-26 PB5', type: 'gpio', gpio: 21, stmPort: 'B', stmPin: 5 },
    { id: 'PD7', label: 'P2-27 PD7', type: 'gpio', gpio: 55, stmPort: 'D', stmPin: 7 },
    { id: 'PB3', label: 'P2-28 PB3 (SWO)', type: 'gpio', gpio: 19, stmPort: 'B', stmPin: 3 },
    { id: 'PD5', label: 'P2-29 PD5 (USB overcurrent)', type: 'gpio', gpio: 53, stmPort: 'D', stmPin: 5 },
    { id: 'PD6', label: 'P2-30 PD6', type: 'gpio', gpio: 54, stmPort: 'D', stmPin: 6 },
    { id: 'PD3', label: 'P2-31 PD3', type: 'gpio', gpio: 51, stmPort: 'D', stmPin: 3 },
    { id: 'PD4', label: 'P2-32 PD4', type: 'gpio', gpio: 52, stmPort: 'D', stmPin: 4 },
    { id: 'PD1', label: 'P2-33 PD1', type: 'gpio', gpio: 49, stmPort: 'D', stmPin: 1 },
    { id: 'PD2', label: 'P2-34 PD2', type: 'gpio', gpio: 50, stmPort: 'D', stmPin: 2 },
    { id: 'PC12', label: 'P2-35 PC12', type: 'gpio', gpio: 44, stmPort: 'C', stmPin: 12 },
    { id: 'PD0', label: 'P2-36 PD0', type: 'gpio', gpio: 48, stmPort: 'D', stmPin: 0 },
    { id: 'PC10', label: 'P2-37 PC10', type: 'gpio', gpio: 42, stmPort: 'C', stmPin: 10 },
    { id: 'PC11', label: 'P2-38 PC11', type: 'gpio', gpio: 43, stmPort: 'C', stmPin: 11 },
    { id: 'PA14', label: 'P2-39 PA14 (SWCLK)', type: 'gpio', gpio: 14, stmPort: 'A', stmPin: 14 },
    { id: 'PA15', label: 'P2-40 PA15', type: 'gpio', gpio: 15, stmPort: 'A', stmPin: 15 },
    { id: 'PA10', label: 'P2-41 PA10', type: 'uart_rx', gpio: 10, stmPort: 'A', stmPin: 10 },
    { id: 'PA13', label: 'P2-42 PA13 (SWDIO)', type: 'gpio', gpio: 13, stmPort: 'A', stmPin: 13 },
    { id: 'PA8', label: 'P2-43 PA8', type: 'pwm', gpio: 8, stmPort: 'A', stmPin: 8 },
    { id: 'PA9', label: 'P2-44 PA9 (VBUS sense)', type: 'uart_tx', gpio: 9, stmPort: 'A', stmPin: 9 },
    { id: 'PC8', label: 'P2-45 PC8', type: 'gpio', gpio: 40, stmPort: 'C', stmPin: 8 },
    { id: 'PC9', label: 'P2-46 PC9', type: 'gpio', gpio: 41, stmPort: 'C', stmPin: 9 },
    { id: 'PC6', label: 'P2-47 PC6', type: 'gpio', gpio: 38, stmPort: 'C', stmPin: 6 },
    { id: 'PC7', label: 'P2-48 PC7', type: 'gpio', gpio: 39, stmPort: 'C', stmPin: 7 },
    { id: 'GND9', label: 'P2-49 GND', type: 'gnd' },
    { id: 'GND10', label: 'P2-50 GND', type: 'gnd' },
  ],
  36,
  16
);

/**
 * SparkFun Pro Micro (ATmega32U4, DEV-12640 5V/16MHz and DEV-12587 3.3V/8MHz). Pad order, port pins and Arduino names are from the SparkFun
 * datasheet drawings ProMicro16MHzv2.pdf and ProMicro8MHzv2.pdf (rendered and read; the two pin tables are identical). The Arduino numbers are from the
 * SparkFun Arduino_Boards variants/promicro/pins_arduino.h (opened 2026-11-27): D0 PD2 ... D10 PB6, MISO 14, SCK 15, MOSI 16, A0 18 ... A3 21,
 * A6..A11 = 24..29 on D4, D6, D8, D9, D10, D12. Left edge TXO RXI GND GND 2..9; right edge RAW GND RST VCC A3 A2 A1 A0 15 14 16 10.
 * D11, D12, D13, A4 and A5 (PB7, PD6, PC7, PF1, PF0) are not broken out. See docs/validation/boards/sparkfun-pro-micro-5v.md.
 */
function makeProMicroLayout(tolerant: boolean) {
  const t = tolerant;
  return dualHeaderPins(
    [
      { id: 'D1', label: 'D1/TX', type: 'uart_tx', gpio: 1, avrPort: 'D', avrBit: 3, fiveVoltTolerant: t },
      { id: 'D0', label: 'D0/RX', type: 'uart_rx', gpio: 0, avrPort: 'D', avrBit: 2, fiveVoltTolerant: t },
      { id: 'GND', label: 'GND', type: 'gnd' },
      { id: 'GND2', label: 'GND', type: 'gnd' },
      { id: 'D2', label: 'D2/SDA', type: 'i2c_sda', gpio: 2, avrPort: 'D', avrBit: 1, fiveVoltTolerant: t },
      { id: 'D3', label: 'D3~/SCL', type: 'i2c_scl', gpio: 3, avrPort: 'D', avrBit: 0, fiveVoltTolerant: t },
      { id: 'D4', label: 'D4/A6', type: 'gpio', gpio: 4, adc: 6, avrPort: 'D', avrBit: 4, fiveVoltTolerant: t },
      { id: 'D5', label: 'D5~', type: 'pwm', gpio: 5, avrPort: 'C', avrBit: 6, fiveVoltTolerant: t },
      { id: 'D6', label: 'D6~/A7', type: 'pwm', gpio: 6, adc: 7, avrPort: 'D', avrBit: 7, fiveVoltTolerant: t },
      { id: 'D7', label: 'D7', type: 'gpio', gpio: 7, avrPort: 'E', avrBit: 6, fiveVoltTolerant: t },
      { id: 'D8', label: 'D8/A8', type: 'gpio', gpio: 8, adc: 8, avrPort: 'B', avrBit: 4, fiveVoltTolerant: t },
      { id: 'D9', label: 'D9~/A9', type: 'pwm', gpio: 9, adc: 9, avrPort: 'B', avrBit: 5, fiveVoltTolerant: t },
    ],
    [
      { id: 'RAW', label: 'RAW', type: 'passive' },
      { id: 'GND3', label: 'GND', type: 'gnd' },
      { id: 'RST', label: 'RST', type: 'passive' },
      { id: 'VCC', label: 'VCC', type: 'vcc' },
      { id: 'A3', label: 'A3', type: 'adc', gpio: 21, adc: 3, avrPort: 'F', avrBit: 4, fiveVoltTolerant: t },
      { id: 'A2', label: 'A2', type: 'adc', gpio: 20, adc: 2, avrPort: 'F', avrBit: 5, fiveVoltTolerant: t },
      { id: 'A1', label: 'A1', type: 'adc', gpio: 19, adc: 1, avrPort: 'F', avrBit: 6, fiveVoltTolerant: t },
      { id: 'A0', label: 'A0', type: 'adc', gpio: 18, adc: 0, avrPort: 'F', avrBit: 7, fiveVoltTolerant: t },
      { id: 'D15', label: 'D15/SCK', type: 'spi_sck', gpio: 15, avrPort: 'B', avrBit: 1, fiveVoltTolerant: t },
      { id: 'D14', label: 'D14/MISO', type: 'spi_miso', gpio: 14, avrPort: 'B', avrBit: 3, fiveVoltTolerant: t },
      { id: 'D16', label: 'D16/MOSI', type: 'spi_mosi', gpio: 16, avrPort: 'B', avrBit: 2, fiveVoltTolerant: t },
      { id: 'D10', label: 'D10~/A10', type: 'pwm', gpio: 10, adc: 10, avrPort: 'B', avrBit: 6, fiveVoltTolerant: t },
    ],
    36,
    16
  );
}
/** Names the promicro core defines for its pads (variants/promicro/pins_arduino.h: SDA 2, SCL 3, MOSI 16, MISO 14, SCK 15). SS is 17, the RX LED pin, which has no pad. */
const PRO_MICRO_ALIASES: Record<string, string> = { SDA: 'D2', SCL: 'D3', MOSI: 'D16', MISO: 'D14', SCK: 'D15' };
const proMicroLayout5v = makeProMicroLayout(true);
const proMicroLayout3v3 = makeProMicroLayout(false);

/** Arduino Pro Mini 328 header (SparkFun datasheet ProMini16MHzv2.pdf): the Nano's AVR pins on the Pro Mini's own edges, with RAW/VCC instead of VIN/5V/3V3/AREF. */
const proMiniLayout = (() => {
  const nano = new Map(nanoLayout.pins.map((p) => [p.id, p]));
  const pick = (id: string) => nano.get(id)!;
  const power = (id: string, label: string, type: PinDef['type']): PinDef => ({ id, label, side: 'left', offset: 0, type });
  const left = ['D1', 'D0', 'RST', 'GND', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9'].map((id) => ({ ...pick(id) }));
  const right: PinDef[] = [
    power('RAW', 'RAW (5-16V in, regulator not simulated)', 'passive'),
    { ...pick('GND2') },
    { ...pick('RST2') },
    power('VCC', 'VCC', 'vcc'),
    ...['A3', 'A2', 'A1', 'A0', 'D13', 'D12', 'D11', 'D10', 'A4', 'A5', 'A6', 'A7'].map((id) => ({ ...pick(id) })),
  ];
  const startY = 36, pitch = 16;
  left.forEach((p, i) => { p.side = 'left'; p.offset = startY + i * pitch; });
  right.forEach((p, i) => { p.side = 'right'; p.offset = startY + i * pitch; });
  return { pins: [...left, ...right], height: startY + (right.length - 1) * pitch + 24 };
})();

/** ST Nucleo-64 (F446RE and L476RG): the ARDUINO connectors CN5, CN6, CN8, CN9 as in UM1724 (Table 19 for the F446RE, Table 23 for the L476RG: the same pin map). Pin ids are the STM32 port pins (PA5), as the HAL code path drives them; `arduinoName` gives the D/A names. A4/A5 are PC1/PC0 (ADC) as shipped (SB56/SB51 ON); I2C is D14/D15 = PB9/PB8. The ST morpho connectors CN7 (left) and CN10 (right) are Table 29 (F446RE) / Table 32 (L476RG): a signal on a morpho position and an ARDUINO connector is one pin listing both positions in morphoPos. GPIO number = port base (A 0, B 16, C 32) + pin. */
const nucleo64Layout = (pin18: string) => {
  const base: Record<string, number> = { A: 0, B: 16, C: 32, D: 48, H: 80 };
  const p = (name: string, port: 'A' | 'B' | 'C', bit: number, type: PinType, extra: { adc?: number } = {}) => ({ id: `P${port}${bit}`, label: `${name}/P${port}${bit}`, type, gpio: base[port] + bit, stmPort: port, stmPin: bit, arduinoName: name, ...extra });
  const left = [
    { id: 'IOREF', label: 'IOREF', type: 'vcc' as PinType }, { id: 'RESET', label: 'NRST', type: 'passive' as PinType }, { id: '3V3', label: '3.3V', type: 'vcc' as PinType },
    { id: '5V', label: '5V', type: 'vcc' as PinType }, { id: 'GND', label: 'GND', type: 'gnd' as PinType }, { id: 'GND2', label: 'GND', type: 'gnd' as PinType }, { id: 'VIN', label: 'VIN', type: 'vcc' as PinType },
    p('A0', 'A', 0, 'adc', { adc: 0 }), p('A1', 'A', 1, 'adc', { adc: 1 }), p('A2', 'A', 4, 'adc', { adc: 2 }), p('A3', 'B', 0, 'adc', { adc: 3 }), p('A4', 'C', 1, 'adc', { adc: 4 }), p('A5', 'C', 0, 'adc', { adc: 5 }),
  ];
  const right = [
    p('D15', 'B', 8, 'i2c_scl'), p('D14', 'B', 9, 'i2c_sda'), { id: 'AREF', label: 'AVDD', type: 'passive' as PinType }, { id: 'GND3', label: 'GND', type: 'gnd' as PinType },
    p('D13', 'A', 5, 'spi_sck'), p('D12', 'A', 6, 'spi_miso'), p('D11', 'A', 7, 'spi_mosi'), p('D10', 'B', 6, 'spi_cs'), p('D9', 'C', 7, 'pwm'), p('D8', 'A', 9, 'gpio'),
    p('D7', 'A', 8, 'gpio'), p('D6', 'B', 10, 'pwm'), p('D5', 'B', 4, 'pwm'), p('D4', 'B', 5, 'gpio'), p('D3', 'B', 3, 'pwm'), p('D2', 'A', 10, 'gpio'), p('D1', 'A', 2, 'uart_tx'), p('D0', 'A', 3, 'uart_rx'),
  ];
  // ST morpho connectors CN7 (left) and CN10 (right), UM1724 Rev 17 Table 29 (F446RE) / Table 32 (L476RG), names by position 1..38; '-' is not connected.
  // A signal on a morpho position and on an ARDUINO connector is one net, so it stays one pin and lists both positions in morphoPos.
  const cn7Odd = ['PC10', 'PC12', 'VDD', 'BOOT0', '-', '-', 'PA13', 'PA14', 'PA15', 'GND', 'PB7', 'PC13', 'PC14', 'PC15', 'PH0', 'PH1', 'VBAT', 'PC2', 'PC3'];
  const cn7Even = ['PC11', 'PD2', 'E5V', 'GND', '-', 'IOREF', 'RESET', '+3.3V', '+5V', 'GND', 'GND', 'VIN', '-', 'PA0', 'PA1', 'PA4', 'PB0', 'PC1', 'PC0'];
  const cn10Odd = ['PC9', 'PB8', 'PB9', 'AVDD', 'GND', 'PA5', 'PA6', 'PA7', 'PB6', 'PC7', 'PA9', 'PA8', 'PB10', 'PB4', 'PB5', 'PB3', 'PA10', 'PA2', 'PA3'];
  const cn10Even = ['PC8', 'PC6', 'PC5', 'U5V', '-', 'PA12', 'PA11', 'PB12', pin18, 'GND', 'PB2', 'PB1', 'PB15', 'PB14', 'PB13', 'AGND', 'PC4', '-', '-'];
  const idOf: Record<string, string> = { '+3.3V': '3V3', '+5V': '5V', AVDD: 'AREF' };
  const pos = new Map<string, string[]>();
  const put = (cn: string, odd: string[], even: string[]) => {
    odd.forEach((n, i) => n !== '-' && pos.set(idOf[n] ?? n, [...(pos.get(idOf[n] ?? n) ?? []), `${cn}-${2 * i + 1}`]));
    even.forEach((n, i) => n !== '-' && pos.set(idOf[n] ?? n, [...(pos.get(idOf[n] ?? n) ?? []), `${cn}-${2 * i + 2}`]));
  };
  put('CN7', cn7Odd, cn7Even);
  put('CN10', cn10Odd, cn10Even);
  const port = (id: string) => ({ id, label: `${id} (${pos.get(id)!.join(', ')})`, type: 'gpio' as PinType, gpio: base[id[1]] + Number(id.slice(2)), stmPort: id[1], stmPin: Number(id.slice(2)) });
  const sp = (id: string, note: string) => ({ ...port(id), strappingNote: note });
  const swd = 'Shares SWD with the ST-LINK/V2-1 on the board; not recommended as an IO pin unless the ST-LINK part is cut (UM1724 morpho table note 3).';
  const pas = (id: string, label: string, note?: string) => ({ id, label: `${label} (${pos.get(id)!.join(', ')})`, type: 'passive' as PinType, ...(note ? { strappingNote: note } : {}) });
  const cn7Only = [port('PC10'), port('PC11'), port('PC12'), port('PD2'), pas('VDD', 'VDD'), pas('E5V', 'E5V'), pas('BOOT0', 'BOOT0', 'Default state LOW; HIGH with a jumper on CN7 pins 5-7 (UM1724 morpho table note 1).'),
    sp('PA13', swd), sp('PA14', swd), port('PA15'), port('PB7'), port('PC13'), port('PC14'), port('PC15'), port('PH0'), port('PH1'), pas('VBAT', 'VBAT'), port('PC2'), port('PC3')];
  const cn10Only = [port('PC9'), port('PC8'), port('PC6'), port('PC5'), pas('U5V', 'U5V'), port('PA12'), port('PA11'), port('PB12'), ...(pin18 === 'PB11' ? [port('PB11')] : []),
    port('PB2'), port('PB1'), port('PB15'), port('PB14'), port('PB13'), pas('AGND', 'AGND'), port('PC4')];
  const all = dualHeaderPins([...left, ...cn7Only], [...right, ...cn10Only], 44, 18);
  for (const q of all.pins) if (pos.has(q.id)) q.morphoPos = pos.get(q.id);
  return all;
};
const nucleoF446Layout = nucleo64Layout('-');
const nucleoL476Layout = nucleo64Layout('PB11');

const megaStacks = dualHeaderPins(
  [
    { id: 'IOREF', label: 'IOREF', type: 'vcc' },
    { id: 'RESET', label: 'RESET', type: 'passive' },
    { id: '3V3', label: '3.3V', type: 'vcc' },
    { id: '5V', label: '5V', type: 'vcc' },
    { id: 'GND', label: 'GND', type: 'gnd' },
    { id: 'GND2', label: 'GND', type: 'gnd' },
    { id: 'VIN', label: 'VIN', type: 'vcc' },
    { id: 'A0', label: 'A0', type: 'adc', gpio: 54, adc: 0, avrPort: 'F', avrBit: 0 },
    { id: 'A1', label: 'A1', type: 'adc', gpio: 55, adc: 1, avrPort: 'F', avrBit: 1 },
    { id: 'A2', label: 'A2', type: 'adc', gpio: 56, adc: 2, avrPort: 'F', avrBit: 2 },
    { id: 'A3', label: 'A3', type: 'adc', gpio: 57, adc: 3, avrPort: 'F', avrBit: 3 },
    { id: 'A4', label: 'A4', type: 'adc', gpio: 58, adc: 4, avrPort: 'F', avrBit: 4 },
    { id: 'A5', label: 'A5', type: 'adc', gpio: 59, adc: 5, avrPort: 'F', avrBit: 5 },
    { id: 'A6', label: 'A6', type: 'adc', gpio: 60, adc: 6, avrPort: 'F', avrBit: 6 },
    { id: 'A7', label: 'A7', type: 'adc', gpio: 61, adc: 7, avrPort: 'F', avrBit: 7 },
    { id: 'A8', label: 'A8', type: 'adc', gpio: 62, adc: 8, avrPort: 'K', avrBit: 0 },
    { id: 'A9', label: 'A9', type: 'adc', gpio: 63, adc: 9, avrPort: 'K', avrBit: 1 },
    { id: 'A10', label: 'A10', type: 'adc', gpio: 64, adc: 10, avrPort: 'K', avrBit: 2 },
    { id: 'A11', label: 'A11', type: 'adc', gpio: 65, adc: 11, avrPort: 'K', avrBit: 3 },
    { id: 'A12', label: 'A12', type: 'adc', gpio: 66, adc: 12, avrPort: 'K', avrBit: 4 },
    { id: 'A13', label: 'A13', type: 'adc', gpio: 67, adc: 13, avrPort: 'K', avrBit: 5 },
    { id: 'A14', label: 'A14', type: 'adc', gpio: 68, adc: 14, avrPort: 'K', avrBit: 6 },
    { id: 'A15', label: 'A15', type: 'adc', gpio: 69, adc: 15, avrPort: 'K', avrBit: 7 },
    { id: 'D20', label: 'D20/SDA', type: 'i2c_sda', gpio: 20, avrPort: 'D', avrBit: 1 },
    { id: 'D21', label: 'D21/SCL', type: 'i2c_scl', gpio: 21, avrPort: 'D', avrBit: 0 },
  ],
  [
    { id: 'AREF', label: 'AREF', type: 'passive' },
    { id: 'GND3', label: 'GND', type: 'gnd' },
    { id: 'D13', label: 'D13~', type: 'pwm', gpio: 13, avrPort: 'B', avrBit: 7 },
    { id: 'D12', label: 'D12~', type: 'pwm', gpio: 12, avrPort: 'B', avrBit: 6 },
    { id: 'D11', label: 'D11~', type: 'pwm', gpio: 11, avrPort: 'B', avrBit: 5 },
    { id: 'D10', label: 'D10~', type: 'pwm', gpio: 10, avrPort: 'B', avrBit: 4 },
    { id: 'D9', label: 'D9~', type: 'pwm', gpio: 9, avrPort: 'H', avrBit: 6 },
    { id: 'D8', label: 'D8~', type: 'pwm', gpio: 8, avrPort: 'H', avrBit: 5 },
    { id: 'D7', label: 'D7~', type: 'pwm', gpio: 7, avrPort: 'H', avrBit: 4 },
    { id: 'D6', label: 'D6~', type: 'pwm', gpio: 6, avrPort: 'H', avrBit: 3 },
    { id: 'D5', label: 'D5~', type: 'pwm', gpio: 5, avrPort: 'E', avrBit: 3 },
    { id: 'D4', label: 'D4~', type: 'pwm', gpio: 4, avrPort: 'G', avrBit: 5 },
    { id: 'D3', label: 'D3~', type: 'pwm', gpio: 3, avrPort: 'E', avrBit: 5 },
    { id: 'D2', label: 'D2~', type: 'pwm', gpio: 2, avrPort: 'E', avrBit: 4 },
    { id: 'D1', label: 'D1/TX0', type: 'uart_tx', gpio: 1, avrPort: 'E', avrBit: 1 },
    { id: 'D0', label: 'D0/RX0', type: 'uart_rx', gpio: 0, avrPort: 'E', avrBit: 0 },
    { id: 'D14', label: 'D14/TX3', type: 'uart_tx', gpio: 14, avrPort: 'J', avrBit: 1 },
    { id: 'D15', label: 'D15/RX3', type: 'uart_rx', gpio: 15, avrPort: 'J', avrBit: 0 },
    { id: 'D16', label: 'D16/TX2', type: 'uart_tx', gpio: 16, avrPort: 'H', avrBit: 1 },
    { id: 'D17', label: 'D17/RX2', type: 'uart_rx', gpio: 17, avrPort: 'H', avrBit: 0 },
    { id: 'D18', label: 'D18/TX1', type: 'uart_tx', gpio: 18, avrPort: 'D', avrBit: 3 },
    { id: 'D19', label: 'D19/RX1', type: 'uart_rx', gpio: 19, avrPort: 'D', avrBit: 2 },
  ],
  38,
  16
);

/**
 * The D22 to D53 header as the real 2x18 double row (A000067 full pinout drawing, "Digital pins D22-D53", USB at the top): D22/D23 in the top row
 * down to D52/D53, even numbers in the left column, odd in the right, then the header ground. The schematic draws the same header as (53,52) on top,
 * which is this block turned 180 degrees. Pins keep their ids; they carry absolute x/y. The side of a block pin only says which way its label points:
 * the left column says 'right' (label to its left), the right column says 'left' (label to its right), so the labels never overlap.
 * The +5V pair and the second GND of the header are the same nets as 5V and GND, so they are not separate pins.
 */
const MEGA_BLOCK_GAP = 56;
const megaBlockRaw = dualHeaderPins(
  [
    { id: 'D22', label: 'D22/PA0', type: 'gpio', gpio: 22, avrPort: 'A', avrBit: 0 },
    { id: 'D24', label: 'D24/PA2', type: 'gpio', gpio: 24, avrPort: 'A', avrBit: 2 },
    { id: 'D26', label: 'D26/PA4', type: 'gpio', gpio: 26, avrPort: 'A', avrBit: 4 },
    { id: 'D28', label: 'D28/PA6', type: 'gpio', gpio: 28, avrPort: 'A', avrBit: 6 },
    { id: 'D30', label: 'D30/PC7', type: 'gpio', gpio: 30, avrPort: 'C', avrBit: 7 },
    { id: 'D32', label: 'D32/PC5', type: 'gpio', gpio: 32, avrPort: 'C', avrBit: 5 },
    { id: 'D34', label: 'D34/PC3', type: 'gpio', gpio: 34, avrPort: 'C', avrBit: 3 },
    { id: 'D36', label: 'D36/PC1', type: 'gpio', gpio: 36, avrPort: 'C', avrBit: 1 },
    { id: 'D38', label: 'D38/PD7', type: 'gpio', gpio: 38, avrPort: 'D', avrBit: 7 },
    { id: 'D40', label: 'D40/PG1', type: 'gpio', gpio: 40, avrPort: 'G', avrBit: 1 },
    { id: 'D42', label: 'D42/PL7', type: 'gpio', gpio: 42, avrPort: 'L', avrBit: 7 },
    { id: 'D44', label: 'D44/PL5', type: 'pwm', gpio: 44, avrPort: 'L', avrBit: 5 },
    { id: 'D46', label: 'D46/PL3', type: 'pwm', gpio: 46, avrPort: 'L', avrBit: 3 },
    { id: 'D48', label: 'D48/PL1', type: 'gpio', gpio: 48, avrPort: 'L', avrBit: 1 },
    { id: 'D50', label: 'D50/MISO', type: 'spi_miso', gpio: 50, avrPort: 'B', avrBit: 3 },
    { id: 'D52', label: 'D52/SCK', type: 'spi_sck', gpio: 52, avrPort: 'B', avrBit: 1 },
    { id: 'GND4', label: 'GND', type: 'gnd' },
  ],
  [
    { id: 'D23', label: 'D23/PA1', type: 'gpio', gpio: 23, avrPort: 'A', avrBit: 1 },
    { id: 'D25', label: 'D25/PA3', type: 'gpio', gpio: 25, avrPort: 'A', avrBit: 3 },
    { id: 'D27', label: 'D27/PA5', type: 'gpio', gpio: 27, avrPort: 'A', avrBit: 5 },
    { id: 'D29', label: 'D29/PA7', type: 'gpio', gpio: 29, avrPort: 'A', avrBit: 7 },
    { id: 'D31', label: 'D31/PC6', type: 'gpio', gpio: 31, avrPort: 'C', avrBit: 6 },
    { id: 'D33', label: 'D33/PC4', type: 'gpio', gpio: 33, avrPort: 'C', avrBit: 4 },
    { id: 'D35', label: 'D35/PC2', type: 'gpio', gpio: 35, avrPort: 'C', avrBit: 2 },
    { id: 'D37', label: 'D37/PC0', type: 'gpio', gpio: 37, avrPort: 'C', avrBit: 0 },
    { id: 'D39', label: 'D39/PG2', type: 'gpio', gpio: 39, avrPort: 'G', avrBit: 2 },
    { id: 'D41', label: 'D41/PG0', type: 'gpio', gpio: 41, avrPort: 'G', avrBit: 0 },
    { id: 'D43', label: 'D43/PL6', type: 'gpio', gpio: 43, avrPort: 'L', avrBit: 6 },
    { id: 'D45', label: 'D45/PL4', type: 'pwm', gpio: 45, avrPort: 'L', avrBit: 4 },
    { id: 'D47', label: 'D47/PL2', type: 'gpio', gpio: 47, avrPort: 'L', avrBit: 2 },
    { id: 'D49', label: 'D49/PL0', type: 'gpio', gpio: 49, avrPort: 'L', avrBit: 0 },
    { id: 'D51', label: 'D51/MOSI', type: 'spi_mosi', gpio: 51, avrPort: 'B', avrBit: 2 },
    { id: 'D53', label: 'D53/SS', type: 'spi_cs', gpio: 53, avrPort: 'B', avrBit: 0 },
  ],
  megaStacks.height + 8,
  16
);
const megaBlockPins: PinDef[] = megaBlockRaw.pins.map((p) => ({
  ...p,
  side: p.side === 'left' ? 'right' : 'left',
  x: p.side === 'left' ? 124 - MEGA_BLOCK_GAP / 2 : 124 + MEGA_BLOCK_GAP / 2,
  y: p.offset,
}));
const megaLayout = { pins: [...megaStacks.pins, ...megaBlockPins], height: megaBlockRaw.height };

/**
 * Arduino Due (A000062): the 24-pin power and analog header on the left, the 26-pin digital header on the right, then the two 18-pin
 * D22-D53 headers. Order, pin numbers and roles are from the Arduino Due datasheet 6.2.1-6.2.5 and the Arduino Due full pinout; the
 * pins of both D22-D53 headers are the SAM3X8E's own GPIOs (variant.cpp). Three documentation errors are resolved against
 * ArduinoCore-sam variant.h/.cpp and the pinout's port lines, see docs/validation/boards/arduino-due.md:
 * the two pads at the top of the digital header are SCL1 and SDA1 (Arduino pins 71 and 70, PA18/PA17), not D20/D21 (PB13/PB12);
 * D0 is the Serial0 receiver, not a second transmitter; the DAC pads are DAC0 and DAC1 (pins 66 and 67).
 * The NC pad of the 24-pin header and the +5V pads of the D22-D53 headers are the same nets as nothing and 5V, so they are not pins.
 */
const dueLayout = dualHeaderPins(
  [
    { id: 'IOREF', label: 'IOREF', type: 'vcc' },
    { id: 'RESET', label: 'RESET', type: 'passive' },
    { id: '3V3', label: '3.3V', type: 'vcc' },
    { id: '5V', label: '5V', type: 'vcc' },
    { id: 'GND', label: 'GND', type: 'gnd' },
    { id: 'GND2', label: 'GND', type: 'gnd' },
    { id: 'VIN', label: 'VIN', type: 'vcc' },
    ...Array.from({ length: 12 }, (_, n) => ({ id: `A${n}`, label: `A${n}`, type: 'adc' as PinType, gpio: 54 + n, adc: n })),
    { id: 'DAC0', label: 'DAC0', type: 'gpio', gpio: 66 },
    { id: 'DAC1', label: 'DAC1', type: 'gpio', gpio: 67 },
    { id: 'CANRX', label: 'CANRX', type: 'gpio', gpio: 68 },
    { id: 'CANTX', label: 'CANTX', type: 'gpio', gpio: 69 },
    ...Array.from({ length: 16 }, (_, i) => ({ id: `D${22 + 2 * i}`, label: `D${22 + 2 * i}`, type: 'gpio' as PinType, gpio: 22 + 2 * i })),
    { id: 'GND4', label: 'GND', type: 'gnd' },
  ],
  [
    { id: 'SCL1', label: 'SCL1', type: 'i2c_scl', gpio: 71 },
    { id: 'SDA1', label: 'SDA1', type: 'i2c_sda', gpio: 70 },
    { id: 'AREF', label: 'AREF', type: 'passive' },
    { id: 'GND3', label: 'GND', type: 'gnd' },
    ...Array.from({ length: 12 }, (_, i) => ({ id: `D${13 - i}`, label: `D${13 - i}~`, type: 'pwm' as PinType, gpio: 13 - i })),
    { id: 'D1', label: 'D1/TX0', type: 'uart_tx', gpio: 1 },
    { id: 'D0', label: 'D0/RX0', type: 'uart_rx', gpio: 0 },
    { id: 'D14', label: 'D14/TX3', type: 'uart_tx', gpio: 14 },
    { id: 'D15', label: 'D15/RX3', type: 'uart_rx', gpio: 15 },
    { id: 'D16', label: 'D16/TX2', type: 'uart_tx', gpio: 16 },
    { id: 'D17', label: 'D17/RX2', type: 'uart_rx', gpio: 17 },
    { id: 'D18', label: 'D18/TX1', type: 'uart_tx', gpio: 18 },
    { id: 'D19', label: 'D19/RX1', type: 'uart_rx', gpio: 19 },
    { id: 'D20', label: 'D20/SDA', type: 'i2c_sda', gpio: 20 },
    { id: 'D21', label: 'D21/SCL', type: 'i2c_scl', gpio: 21 },
    ...Array.from({ length: 16 }, (_, i) => ({ id: `D${23 + 2 * i}`, label: `D${23 + 2 * i}`, type: 'gpio' as PinType, gpio: 23 + 2 * i })),
    { id: 'GND5', label: 'GND', type: 'gnd' },
  ],
  36,
  16
);

// What the Due card records, kept beside the layout so the board info panel shows the same caveats as docs/validation/boards/arduino-due.md.
const DUE_SOURCE = 'Arduino Due datasheet A000062 6.2.1-6.2.5 and the Arduino Due full pinout: 54 digital pins D0-D53 (12 PWM on D2-D13), 12 analog inputs A0-A11 on ADC channels 0-11, DAC0/DAC1 (pins 66/67), CANRX/CANTX (68/69), four UARTs (Serial D0/D1, Serial1 D18/D19, Serial2 D16/D17, Serial3 D14/D15) and two I2C buses (SDA/SCL on D20/D21, SDA1/SCL1 at the top of the digital header, pins 70/71). The board runs at 3.3V and no pin is 5V tolerant; VIN takes 7-12V (6-16V permissible) and each I/O pin sources 8mA. UNVERIFIED: the SPI header (CIPO/COPI/SCK on pins 74-76), the JTAG header, the two USB ports, the RX/TX LEDs and the NC pad of the 24-pin header are not modelled; the +5V and GND pads of the D22-D53 headers are the same nets as 5V and GND, so only the grounds are pins.';
/**
 * Arduino Zero (ABX00003): the 7-pin power header and A0-A5 on the left, the 18-pin digital header on the right.
 * Order, pin numbers and roles from the Arduino Zero full pinout (ABX00003, CC BY-SA 4.0) and ArduinoCore-samd variants/arduino_zero
 * (LGPL-2.1, idea-reference only): A0-A5 are Arduino pins 14-19 on ADC channels 0-5, A0 is also the DAC pad, SDA/SCL are D20/D21,
 * SPI is on D13/D12/D11/D10 (SCK/CIPO/COPI/SS) and the 10 PWM pads are D3-D6 and D8-D13. See docs/validation/boards/arduino-zero.md.
 */
const zeroLayout = dualHeaderPins(
  [
    { id: 'IOREF', label: 'IOREF', type: 'vcc' },
    { id: 'RESET', label: 'RESET', type: 'passive' },
    { id: '3V3', label: '3.3V', type: 'vcc' },
    { id: '5V', label: '5V', type: 'vcc' },
    { id: 'GND', label: 'GND', type: 'gnd' },
    { id: 'GND2', label: 'GND', type: 'gnd' },
    { id: 'VIN', label: 'VIN', type: 'vcc' },
    { id: 'A0', label: 'A0/DAC0', type: 'adc', gpio: 14, adc: 0 },
    { id: 'A1', label: 'A1', type: 'adc', gpio: 15, adc: 1 },
    { id: 'A2', label: 'A2', type: 'adc', gpio: 16, adc: 2 },
    { id: 'A3', label: 'A3', type: 'adc', gpio: 17, adc: 3 },
    { id: 'A4', label: 'A4', type: 'adc', gpio: 18, adc: 4 },
    { id: 'A5', label: 'A5', type: 'adc', gpio: 19, adc: 5 },
  ],
  [
    { id: 'D21', label: 'D21/SCL', type: 'i2c_scl', gpio: 21 },
    { id: 'D20', label: 'D20/SDA', type: 'i2c_sda', gpio: 20 },
    { id: 'AREF', label: 'AREF', type: 'passive' },
    { id: 'GND3', label: 'GND', type: 'gnd' },
    { id: 'D13', label: 'D13~/SCK', type: 'spi_sck', gpio: 13 },
    { id: 'D12', label: 'D12~/CIPO', type: 'spi_miso', gpio: 12 },
    { id: 'D11', label: 'D11~/COPI', type: 'spi_mosi', gpio: 11 },
    { id: 'D10', label: 'D10~/SS', type: 'spi_cs', gpio: 10 },
    { id: 'D9', label: 'D9~', type: 'pwm', gpio: 9 },
    { id: 'D8', label: 'D8~', type: 'pwm', gpio: 8 },
    { id: 'D7', label: 'D7', type: 'gpio', gpio: 7 },
    { id: 'D6', label: 'D6~', type: 'pwm', gpio: 6 },
    { id: 'D5', label: 'D5~', type: 'pwm', gpio: 5 },
    { id: 'D4', label: 'D4~', type: 'pwm', gpio: 4 },
    { id: 'D3', label: 'D3~', type: 'pwm', gpio: 3 },
    { id: 'D2', label: 'D2', type: 'gpio', gpio: 2 },
    { id: 'D1', label: 'D1/TX', type: 'uart_tx', gpio: 1 },
    { id: 'D0', label: 'D0/RX', type: 'uart_rx', gpio: 0 },
  ],
  36,
  16
);

// What the Zero card records, kept beside the layout so the board info panel shows the same caveats as docs/validation/boards/arduino-zero.md.
const ZERO_SOURCE = 'Arduino Zero pinout ABX00003 and ArduinoCore-samd variants/arduino_zero: 14 digital pins D0-D13 plus the I2C pads D20/D21, 6 analog inputs A0-A5 (Arduino pins 14-19, ADC channels 0-5) and 10 PWM pins (D3-D6, D8-D13). The A0 pad is also DAC0 (10-bit). SPI is on D13/D12/D11/D10 (SCK/CIPO/COPI/SS) as well as the ICSP header. The board runs at 3.3V and no pin is 5V tolerant; each pin takes 7mA, 46mA max source and 65mA max sink per pin group. UNVERIFIED: the ICSP header (chip pins 22/23/24), the EDBG debugger, the two USB ports, the TX/RX LEDs and the ATN pad are not modelled.';
const atmega328DipLayout = dualHeaderPins(
  [
    { id: 'PC6', label: '1 PC6/RST', type: 'passive', gpio: 22 },
    { id: 'PD0', label: '2 PD0/RXD', type: 'uart_rx', gpio: 0, avrPort: 'D', avrBit: 0 },
    { id: 'PD1', label: '3 PD1/TXD', type: 'uart_tx', gpio: 1, avrPort: 'D', avrBit: 1 },
    { id: 'PD2', label: '4 PD2/INT0', type: 'gpio', gpio: 2, avrPort: 'D', avrBit: 2 },
    { id: 'PD3', label: '5 PD3/PWM', type: 'pwm', gpio: 3, avrPort: 'D', avrBit: 3 },
    { id: 'PD4', label: '6 PD4', type: 'gpio', gpio: 4, avrPort: 'D', avrBit: 4 },
    { id: 'VCC', label: '7 VCC', type: 'vcc' },
    { id: 'GND', label: '8 GND', type: 'gnd' },
    { id: 'PB6', label: '9 PB6/XT1', type: 'gpio', gpio: 20, avrPort: 'B', avrBit: 6 },
    { id: 'PB7', label: '10 PB7/XT2', type: 'gpio', gpio: 21, avrPort: 'B', avrBit: 7 },
    { id: 'PD5', label: '11 PD5/PWM', type: 'pwm', gpio: 5, avrPort: 'D', avrBit: 5 },
    { id: 'PD6', label: '12 PD6/PWM', type: 'pwm', gpio: 6, avrPort: 'D', avrBit: 6 },
    { id: 'PD7', label: '13 PD7', type: 'gpio', gpio: 7, avrPort: 'D', avrBit: 7 },
    { id: 'PB0', label: '14 PB0', type: 'gpio', gpio: 8, avrPort: 'B', avrBit: 0 },
  ],
  [
    { id: 'PC5', label: '28 PC5/SCL', type: 'i2c_scl', gpio: 19, adc: 5, avrPort: 'C', avrBit: 5 },
    { id: 'PC4', label: '27 PC4/SDA', type: 'i2c_sda', gpio: 18, adc: 4, avrPort: 'C', avrBit: 4 },
    { id: 'PC3', label: '26 PC3/ADC3', type: 'adc', gpio: 17, adc: 3, avrPort: 'C', avrBit: 3 },
    { id: 'PC2', label: '25 PC2/ADC2', type: 'adc', gpio: 16, adc: 2, avrPort: 'C', avrBit: 2 },
    { id: 'PC1', label: '24 PC1/ADC1', type: 'adc', gpio: 15, adc: 1, avrPort: 'C', avrBit: 1 },
    { id: 'PC0', label: '23 PC0/ADC0', type: 'adc', gpio: 14, adc: 0, avrPort: 'C', avrBit: 0 },
    { id: 'GND2', label: '22 GND', type: 'gnd' },
    { id: 'AREF', label: '21 AREF', type: 'passive' },
    { id: 'AVCC', label: '20 AVCC', type: 'vcc' },
    { id: 'PB5', label: '19 PB5/SCK', type: 'spi_sck', gpio: 13, avrPort: 'B', avrBit: 5 },
    { id: 'PB4', label: '18 PB4/MISO', type: 'spi_miso', gpio: 12, avrPort: 'B', avrBit: 4 },
    { id: 'PB3', label: '17 PB3/MOSI', type: 'spi_mosi', gpio: 11, avrPort: 'B', avrBit: 3 },
    { id: 'PB2', label: '16 PB2/SS', type: 'spi_cs', gpio: 10, avrPort: 'B', avrBit: 2 },
    { id: 'PB1', label: '15 PB1/PWM', type: 'pwm', gpio: 9, avrPort: 'B', avrBit: 1 },
  ],
  34,
  16
);

const atmega32Dip40Layout = dualHeaderPins(
  [
    { id: 'PB0', label: '1 PB0', type: 'gpio', gpio: 0, avrPort: 'B', avrBit: 0 },
    { id: 'PB1', label: '2 PB1', type: 'gpio', gpio: 1, avrPort: 'B', avrBit: 1 },
    { id: 'PB2', label: '3 PB2', type: 'gpio', gpio: 2, avrPort: 'B', avrBit: 2 },
    { id: 'PB3', label: '4 PB3/PWM', type: 'pwm', gpio: 3, avrPort: 'B', avrBit: 3 },
    { id: 'PB4', label: '5 PB4/SS', type: 'spi_cs', gpio: 4, avrPort: 'B', avrBit: 4 },
    { id: 'PB5', label: '6 PB5/MOSI', type: 'spi_mosi', gpio: 5, avrPort: 'B', avrBit: 5 },
    { id: 'PB6', label: '7 PB6/MISO', type: 'spi_miso', gpio: 6, avrPort: 'B', avrBit: 6 },
    { id: 'PB7', label: '8 PB7/SCK', type: 'spi_sck', gpio: 7, avrPort: 'B', avrBit: 7 },
    { id: 'RESET', label: '9 RESET', type: 'passive' },
    { id: 'VCC', label: '10 VCC', type: 'vcc' },
    { id: 'GND', label: '11 GND', type: 'gnd' },
    { id: 'XTAL2', label: '12 XTAL2', type: 'passive' },
    { id: 'XTAL1', label: '13 XTAL1', type: 'passive' },
    { id: 'PD0', label: '14 PD0/RXD', type: 'uart_rx', gpio: 24, avrPort: 'D', avrBit: 0 },
    { id: 'PD1', label: '15 PD1/TXD', type: 'uart_tx', gpio: 25, avrPort: 'D', avrBit: 1 },
    { id: 'PD2', label: '16 PD2/INT0', type: 'gpio', gpio: 26, avrPort: 'D', avrBit: 2 },
    { id: 'PD3', label: '17 PD3/INT1', type: 'gpio', gpio: 27, avrPort: 'D', avrBit: 3 },
    { id: 'PD4', label: '18 PD4/OC1B', type: 'pwm', gpio: 28, avrPort: 'D', avrBit: 4 },
    { id: 'PD5', label: '19 PD5/OC1A', type: 'pwm', gpio: 29, avrPort: 'D', avrBit: 5 },
    { id: 'PD6', label: '20 PD6', type: 'gpio', gpio: 30, avrPort: 'D', avrBit: 6 },
  ],
  [
    { id: 'PA0', label: '40 PA0/ADC0', type: 'adc', gpio: 8, adc: 0, avrPort: 'A', avrBit: 0 },
    { id: 'PA1', label: '39 PA1/ADC1', type: 'adc', gpio: 9, adc: 1, avrPort: 'A', avrBit: 1 },
    { id: 'PA2', label: '38 PA2/ADC2', type: 'adc', gpio: 10, adc: 2, avrPort: 'A', avrBit: 2 },
    { id: 'PA3', label: '37 PA3/ADC3', type: 'adc', gpio: 11, adc: 3, avrPort: 'A', avrBit: 3 },
    { id: 'PA4', label: '36 PA4/ADC4', type: 'adc', gpio: 12, adc: 4, avrPort: 'A', avrBit: 4 },
    { id: 'PA5', label: '35 PA5/ADC5', type: 'adc', gpio: 13, adc: 5, avrPort: 'A', avrBit: 5 },
    { id: 'PA6', label: '34 PA6/ADC6', type: 'adc', gpio: 14, adc: 6, avrPort: 'A', avrBit: 6 },
    { id: 'PA7', label: '33 PA7/ADC7', type: 'adc', gpio: 15, adc: 7, avrPort: 'A', avrBit: 7 },
    { id: 'AREF', label: '32 AREF', type: 'passive' },
    { id: 'GND2', label: '31 GND', type: 'gnd' },
    { id: 'AVCC', label: '30 AVCC', type: 'vcc' },
    { id: 'PC7', label: '29 PC7', type: 'gpio', gpio: 23, avrPort: 'C', avrBit: 7 },
    { id: 'PC6', label: '28 PC6', type: 'gpio', gpio: 22, avrPort: 'C', avrBit: 6 },
    { id: 'PC5', label: '27 PC5', type: 'gpio', gpio: 21, avrPort: 'C', avrBit: 5 },
    { id: 'PC4', label: '26 PC4', type: 'gpio', gpio: 20, avrPort: 'C', avrBit: 4 },
    { id: 'PC3', label: '25 PC3', type: 'gpio', gpio: 19, avrPort: 'C', avrBit: 3 },
    { id: 'PC2', label: '24 PC2', type: 'gpio', gpio: 18, avrPort: 'C', avrBit: 2 },
    { id: 'PC1', label: '23 PC1/SDA', type: 'i2c_sda', gpio: 17, avrPort: 'C', avrBit: 1 },
    { id: 'PC0', label: '22 PC0/SCL', type: 'i2c_scl', gpio: 16, avrPort: 'C', avrBit: 0 },
    { id: 'PD7', label: '21 PD7/OC2', type: 'pwm', gpio: 31, avrPort: 'D', avrBit: 7 },
  ],
  34,
  15
);

const attiny85Layout = dualHeaderPins(
  [
    { id: 'PB5', label: '1 PB5/RST/A0', type: 'gpio', gpio: 5, adc: 0, avrPort: 'B', avrBit: 5 },
    { id: 'PB3', label: '2 PB3/A3', type: 'adc', gpio: 3, adc: 3, avrPort: 'B', avrBit: 3 },
    { id: 'PB4', label: '3 PB4/A2', type: 'adc', gpio: 4, adc: 2, avrPort: 'B', avrBit: 4 },
    { id: 'GND', label: '4 GND', type: 'gnd' },
  ],
  [
    { id: 'VCC', label: '8 VCC', type: 'vcc' },
    { id: 'PB2', label: '7 PB2/SCL', type: 'i2c_scl', gpio: 2, adc: 1, avrPort: 'B', avrBit: 2 },
    { id: 'PB1', label: '6 PB1/PWM', type: 'pwm', gpio: 1, avrPort: 'B', avrBit: 1 },
    { id: 'PB0', label: '5 PB0/SDA', type: 'i2c_sda', gpio: 0, avrPort: 'B', avrBit: 0 },
  ],
  34,
  20
);

const attiny84Layout = dualHeaderPins(
  [
    { id: 'VCC', label: '1 VCC', type: 'vcc' },
    { id: 'PB0', label: '2 PB0', type: 'gpio', gpio: 8, avrPort: 'B', avrBit: 0 },
    { id: 'PB1', label: '3 PB1', type: 'gpio', gpio: 9, avrPort: 'B', avrBit: 1 },
    { id: 'PB3', label: '4 PB3/RST', type: 'gpio', gpio: 11, avrPort: 'B', avrBit: 3 },
    { id: 'PB2', label: '5 PB2/PWM', type: 'pwm', gpio: 10, avrPort: 'B', avrBit: 2 },
    { id: 'PA7', label: '6 PA7/PWM', type: 'pwm', gpio: 7, adc: 7, avrPort: 'A', avrBit: 7 },
    { id: 'PA6', label: '7 PA6/SDA', type: 'i2c_sda', gpio: 6, adc: 6, avrPort: 'A', avrBit: 6 },
  ],
  [
    { id: 'GND', label: '14 GND', type: 'gnd' },
    { id: 'PA0', label: '13 PA0/A0', type: 'adc', gpio: 0, adc: 0, avrPort: 'A', avrBit: 0 },
    { id: 'PA1', label: '12 PA1/A1', type: 'adc', gpio: 1, adc: 1, avrPort: 'A', avrBit: 1 },
    { id: 'PA2', label: '11 PA2/A2', type: 'adc', gpio: 2, adc: 2, avrPort: 'A', avrBit: 2 },
    { id: 'PA3', label: '10 PA3/A3', type: 'adc', gpio: 3, adc: 3, avrPort: 'A', avrBit: 3 },
    { id: 'PA4', label: '9 PA4/SCL', type: 'i2c_scl', gpio: 4, adc: 4, avrPort: 'A', avrBit: 4 },
    { id: 'PA5', label: '8 PA5/MISO', type: 'spi_miso', gpio: 5, adc: 5, avrPort: 'A', avrBit: 5 },
  ],
  34,
  18
);

/** ATtiny2313A PDIP-20 (Microchip doc8246 Figure 1-1, opened 2026-11-26). No ADC. gpio numbers are the simulator's port-order convention (PA 0-, PB 8-, PD 16-), UNVERIFIED against an Arduino core. */
const attiny2313Layout = dualHeaderPins(
  [
    { id: 'PA2', label: '1 PA2/RESET', type: 'gpio', gpio: 2, avrPort: 'A', avrBit: 2 },
    { id: 'PD0', label: '2 PD0/RXD', type: 'uart_rx', gpio: 16, avrPort: 'D', avrBit: 0 },
    { id: 'PD1', label: '3 PD1/TXD', type: 'uart_tx', gpio: 17, avrPort: 'D', avrBit: 1 },
    { id: 'PA1', label: '4 PA1/XTAL2', type: 'gpio', gpio: 1, avrPort: 'A', avrBit: 1 },
    { id: 'PA0', label: '5 PA0/XTAL1', type: 'gpio', gpio: 0, avrPort: 'A', avrBit: 0 },
    { id: 'PD2', label: '6 PD2/INT0', type: 'gpio', gpio: 18, avrPort: 'D', avrBit: 2 },
    { id: 'PD3', label: '7 PD3/INT1', type: 'gpio', gpio: 19, avrPort: 'D', avrBit: 3 },
    { id: 'PD4', label: '8 PD4/T0', type: 'gpio', gpio: 20, avrPort: 'D', avrBit: 4 },
    { id: 'PD5', label: '9 PD5/OC0B', type: 'pwm', gpio: 21, avrPort: 'D', avrBit: 5 },
    { id: 'GND', label: '10 GND', type: 'gnd' },
  ],
  [
    { id: 'VCC', label: '20 VCC', type: 'vcc' },
    { id: 'PB7', label: '19 PB7/SCK/SCL', type: 'i2c_scl', gpio: 15, avrPort: 'B', avrBit: 7 },
    { id: 'PB6', label: '18 PB6/MISO', type: 'spi_miso', gpio: 14, avrPort: 'B', avrBit: 6 },
    { id: 'PB5', label: '17 PB5/MOSI/SDA', type: 'i2c_sda', gpio: 13, avrPort: 'B', avrBit: 5 },
    { id: 'PB4', label: '16 PB4/OC1B', type: 'pwm', gpio: 12, avrPort: 'B', avrBit: 4 },
    { id: 'PB3', label: '15 PB3/OC1A', type: 'pwm', gpio: 11, avrPort: 'B', avrBit: 3 },
    { id: 'PB2', label: '14 PB2/OC0A', type: 'pwm', gpio: 10, avrPort: 'B', avrBit: 2 },
    { id: 'PB1', label: '13 PB1/AIN1', type: 'gpio', gpio: 9, avrPort: 'B', avrBit: 1 },
    { id: 'PB0', label: '12 PB0/AIN0', type: 'gpio', gpio: 8, avrPort: 'B', avrBit: 0 },
    { id: 'PD6', label: '11 PD6/ICP', type: 'gpio', gpio: 22, avrPort: 'D', avrBit: 6 },
  ],
  34,
  18
);

// ---------- ARM Cortex-M & Cortex-A Boards ----------
/** Pimoroni Badger 2350: not a Pico header. Signals from pimoroni/badger2350 board/pins.csv (opened 2026-11-27); the board exposes only the Qw/ST connector (3V3, GND, SDA, SCL), so the rest are its on-board nets, listed so a sketch can use them. UNVERIFIED: the on-screen order (the real board has no pin rows) and the Qw/ST supply being 3V3. */
const badgerLayout = (() => {
  const g = (n: number, name: string, type: PinType = 'gpio', extra: { adc?: number } = {}) => ({ id: `GP${n}`, label: `GP${n} ${name}`, type, gpio: n, ...extra });
  return dualHeaderPins(
    [
      { id: '3V3', label: 'Qw/ST 3V3', type: 'vcc' as PinType }, { id: 'GND', label: 'Qw/ST GND', type: 'gnd' as PinType },
      g(4, 'I2C_SDA (Qw/ST)', 'i2c_sda'), g(5, 'I2C_SCL (Qw/ST)', 'i2c_scl'),
      g(0, 'CL0 case light'), g(1, 'CL1 case light'), g(2, 'CL2 case light'), g(3, 'CL3 case light'),
      g(7, 'BUTTON_A'), g(9, 'BUTTON_B'), g(10, 'BUTTON_C'), g(11, 'BUTTON_UP'), g(6, 'BUTTON_DOWN'), g(22, 'BUTTON_HOME'),
    ],
    [
      g(14, 'BUTTON_RESET'), g(15, 'BUTTON_INT'), g(12, 'VBUS_DETECT'), g(13, 'RTC_ALARM'),
      g(16, 'INKY_BUSY'), g(17, 'INKY_CS', 'spi_cs'), g(18, 'INKY_SCLK', 'spi_sck'), g(19, 'INKY_MOSI', 'spi_mosi'), g(20, 'INKY_DC'), g(21, 'INKY_RES'),
      g(26, 'VBAT_SENSE', 'adc', { adc: 0 }), g(27, 'POWER_EN'), g(28, 'SENSE_1V1', 'adc', { adc: 2 }),
    ],
  );
})();

const picoLayout = dualHeaderPins(
  [
    { id: 'GP0', label: 'GP0/TX0', type: 'uart_tx', gpio: 0 },
    { id: 'GP1', label: 'GP1/RX0', type: 'uart_rx', gpio: 1 },
    { id: 'GND', label: 'GND', type: 'gnd' },
    { id: 'GP2', label: 'GP2', type: 'gpio', gpio: 2 },
    { id: 'GP3', label: 'GP3', type: 'gpio', gpio: 3 },
    { id: 'GP4', label: 'GP4/SDA0', type: 'i2c_sda', gpio: 4 },
    { id: 'GP5', label: 'GP5/SCL0', type: 'i2c_scl', gpio: 5 },
    { id: 'GND2', label: 'GND', type: 'gnd' },
    { id: 'GP6', label: 'GP6', type: 'gpio', gpio: 6 },
    { id: 'GP7', label: 'GP7', type: 'gpio', gpio: 7 },
    { id: 'GP8', label: 'GP8', type: 'gpio', gpio: 8 },
    { id: 'GP9', label: 'GP9', type: 'gpio', gpio: 9 },
    { id: 'GND3', label: 'GND', type: 'gnd' },
    { id: 'GP10', label: 'GP10', type: 'gpio', gpio: 10 },
    { id: 'GP11', label: 'GP11', type: 'gpio', gpio: 11 },
    { id: 'GP12', label: 'GP12', type: 'gpio', gpio: 12 },
    { id: 'GP13', label: 'GP13', type: 'gpio', gpio: 13 },
    { id: 'GND4', label: 'GND', type: 'gnd' },
    { id: 'GP14', label: 'GP14', type: 'gpio', gpio: 14 },
    { id: 'GP15', label: 'GP15', type: 'gpio', gpio: 15 },
  ],
  [
    { id: 'VBUS', label: 'VBUS', type: 'vcc' },
    { id: 'VSYS', label: 'VSYS', type: 'vcc' },
    { id: 'GND5', label: 'GND', type: 'gnd' },
    { id: '3V3_EN', label: '3V3_EN', type: 'passive' },
    { id: '3V3', label: '3V3(OUT)', type: 'vcc' },
    { id: 'ADC_VREF', label: 'ADC_VREF', type: 'passive' },
    { id: 'GP28', label: 'GP28/A2', type: 'adc', gpio: 28, adc: 2 },
    { id: 'AGND', label: 'AGND', type: 'gnd' },
    { id: 'GP27', label: 'GP27/A1', type: 'adc', gpio: 27, adc: 1 },
    { id: 'GP26', label: 'GP26/A0', type: 'adc', gpio: 26, adc: 0 },
    { id: 'RUN', label: 'RUN', type: 'passive' },
    { id: 'GP22', label: 'GP22', type: 'gpio', gpio: 22 },
    { id: 'GND6', label: 'GND', type: 'gnd' },
    { id: 'GP21', label: 'GP21', type: 'gpio', gpio: 21 },
    { id: 'GP20', label: 'GP20', type: 'gpio', gpio: 20 },
    { id: 'GP19', label: 'GP19/MOSI', type: 'spi_mosi', gpio: 19 },
    { id: 'GP18', label: 'GP18/SCK', type: 'spi_sck', gpio: 18 },
    { id: 'GND7', label: 'GND', type: 'gnd' },
    { id: 'GP17', label: 'GP17/CS', type: 'spi_cs', gpio: 17 },
    { id: 'GP16', label: 'GP16/MISO', type: 'spi_miso', gpio: 16 },
  ],
  36,
  15
);

const stm32BluePillLayout = dualHeaderPins(
  [
    { id: 'VBAT', label: 'VBAT', type: 'vcc' },
    { id: 'PC13', label: 'PC13 (LED)', type: 'gpio', gpio: 45, stmPort: 'C', stmPin: 13 },
    { id: 'PC14', label: 'PC14', type: 'gpio', gpio: 46, stmPort: 'C', stmPin: 14 },
    { id: 'PC15', label: 'PC15', type: 'gpio', gpio: 47, stmPort: 'C', stmPin: 15 },
    { id: 'PA0', label: 'PA0/ADC0', type: 'adc', gpio: 0, adc: 0, stmPort: 'A', stmPin: 0 },
    { id: 'PA1', label: 'PA1/ADC1', type: 'adc', gpio: 1, adc: 1, stmPort: 'A', stmPin: 1 },
    { id: 'PA2', label: 'PA2/TX2', type: 'uart_tx', gpio: 2, adc: 2, stmPort: 'A', stmPin: 2 },
    { id: 'PA3', label: 'PA3/RX2', type: 'uart_rx', gpio: 3, adc: 3, stmPort: 'A', stmPin: 3 },
    { id: 'PA4', label: 'PA4/NSS', type: 'spi_cs', gpio: 4, adc: 4, stmPort: 'A', stmPin: 4 },
    { id: 'PA5', label: 'PA5/SCK1', type: 'spi_sck', gpio: 5, adc: 5, stmPort: 'A', stmPin: 5 },
    { id: 'PA6', label: 'PA6/MISO1', type: 'spi_miso', gpio: 6, adc: 6, stmPort: 'A', stmPin: 6 },
    { id: 'PA7', label: 'PA7/MOSI1', type: 'spi_mosi', gpio: 7, adc: 7, stmPort: 'A', stmPin: 7 },
    { id: 'PB0', label: 'PB0/PWM', type: 'pwm', gpio: 16, adc: 8, stmPort: 'B', stmPin: 0 },
    { id: 'PB1', label: 'PB1/PWM', type: 'pwm', gpio: 17, adc: 9, stmPort: 'B', stmPin: 1 },
    { id: 'PB10', label: 'PB10/TX3', type: 'uart_tx', gpio: 26, stmPort: 'B', stmPin: 10, fiveVoltTolerant: true },
    { id: 'PB11', label: 'PB11/RX3', type: 'uart_rx', gpio: 27, stmPort: 'B', stmPin: 11, fiveVoltTolerant: true },
    { id: 'RST', label: 'NRST', type: 'passive' },
    { id: '3V3', label: '3.3V', type: 'vcc' },
    { id: 'GND', label: 'GND', type: 'gnd' },
    { id: 'GND2', label: 'GND', type: 'gnd' },
  ],
  [
    { id: '3V3_2', label: '3.3V', type: 'vcc' },
    { id: 'GND3', label: 'GND', type: 'gnd' },
    { id: '5V', label: '5V', type: 'vcc' },
    { id: 'PB9', label: 'PB9/SDA1', type: 'i2c_sda', gpio: 25, stmPort: 'B', stmPin: 9, fiveVoltTolerant: true },
    { id: 'PB8', label: 'PB8/SCL1', type: 'i2c_scl', gpio: 24, stmPort: 'B', stmPin: 8, fiveVoltTolerant: true },
    { id: 'PB7', label: 'PB7/SDA1', type: 'i2c_sda', gpio: 23, stmPort: 'B', stmPin: 7, fiveVoltTolerant: true },
    { id: 'PB6', label: 'PB6/SCL1', type: 'i2c_scl', gpio: 22, stmPort: 'B', stmPin: 6, fiveVoltTolerant: true },
    { id: 'PB5', label: 'PB5', type: 'gpio', gpio: 21, stmPort: 'B', stmPin: 5 },
    { id: 'PB4', label: 'PB4', type: 'gpio', gpio: 20, stmPort: 'B', stmPin: 4, fiveVoltTolerant: true },
    { id: 'PB3', label: 'PB3', type: 'gpio', gpio: 19, stmPort: 'B', stmPin: 3, fiveVoltTolerant: true },
    { id: 'PA15', label: 'PA15', type: 'gpio', gpio: 15, stmPort: 'A', stmPin: 15, fiveVoltTolerant: true },
    { id: 'PA12', label: 'PA12/USB+', type: 'gpio', gpio: 12, stmPort: 'A', stmPin: 12, fiveVoltTolerant: true },
    { id: 'PA11', label: 'PA11/USB-', type: 'gpio', gpio: 11, stmPort: 'A', stmPin: 11, fiveVoltTolerant: true },
    { id: 'PA10', label: 'PA10/RX1', type: 'uart_rx', gpio: 10, stmPort: 'A', stmPin: 10, fiveVoltTolerant: true },
    { id: 'PA9', label: 'PA9/TX1', type: 'uart_tx', gpio: 9, stmPort: 'A', stmPin: 9, fiveVoltTolerant: true },
    { id: 'PA8', label: 'PA8/PWM', type: 'pwm', gpio: 8, stmPort: 'A', stmPin: 8, fiveVoltTolerant: true },
    { id: 'PB15', label: 'PB15/MOSI2', type: 'spi_mosi', gpio: 31, stmPort: 'B', stmPin: 15, fiveVoltTolerant: true },
    { id: 'PB14', label: 'PB14/MISO2', type: 'spi_miso', gpio: 30, stmPort: 'B', stmPin: 14, fiveVoltTolerant: true },
    { id: 'PB13', label: 'PB13/SCK2', type: 'spi_sck', gpio: 29, stmPort: 'B', stmPin: 13, fiveVoltTolerant: true },
    { id: 'PB12', label: 'PB12/NSS2', type: 'spi_cs', gpio: 28, stmPort: 'B', stmPin: 12, fiveVoltTolerant: true },
  ],
  36,
  15
);

const rpi40Layout = dualHeaderPins(
  [
    { id: '3V3', label: '1 3V3', type: 'vcc' },
    { id: 'GPIO2', label: '3 GPIO2/SDA1', type: 'i2c_sda', gpio: 2 },
    { id: 'GPIO3', label: '5 GPIO3/SCL1', type: 'i2c_scl', gpio: 3 },
    { id: 'GPIO4', label: '7 GPIO4', type: 'gpio', gpio: 4 },
    { id: 'GND', label: '9 GND', type: 'gnd' },
    { id: 'GPIO17', label: '11 GPIO17', type: 'gpio', gpio: 17 },
    { id: 'GPIO27', label: '13 GPIO27', type: 'gpio', gpio: 27 },
    { id: 'GPIO22', label: '15 GPIO22', type: 'gpio', gpio: 22 },
    { id: '3V3_2', label: '17 3V3', type: 'vcc' },
    { id: 'GPIO10', label: '19 GPIO10/MOSI', type: 'spi_mosi', gpio: 10 },
    { id: 'GPIO9', label: '21 GPIO9/MISO', type: 'spi_miso', gpio: 9 },
    { id: 'GPIO11', label: '23 GPIO11/SCK', type: 'spi_sck', gpio: 11 },
    { id: 'GND2', label: '25 GND', type: 'gnd' },
    { id: 'GPIO0', label: '27 GPIO0/ID_SD', type: 'gpio', gpio: 0 },
    { id: 'GPIO5', label: '29 GPIO5', type: 'gpio', gpio: 5 },
    { id: 'GPIO6', label: '31 GPIO6', type: 'gpio', gpio: 6 },
    { id: 'GPIO13', label: '33 GPIO13/PWM1', type: 'pwm', gpio: 13 },
    { id: 'GPIO19', label: '35 GPIO19', type: 'gpio', gpio: 19 },
    { id: 'GPIO26', label: '37 GPIO26', type: 'gpio', gpio: 26 },
    { id: 'GND3', label: '39 GND', type: 'gnd' },
  ],
  [
    { id: '5V', label: '2 5V', type: 'vcc' },
    { id: '5V_2', label: '4 5V', type: 'vcc' },
    { id: 'GND4', label: '6 GND', type: 'gnd' },
    { id: 'GPIO14', label: '8 GPIO14/TX', type: 'uart_tx', gpio: 14 },
    { id: 'GPIO15', label: '10 GPIO15/RX', type: 'uart_rx', gpio: 15 },
    { id: 'GPIO18', label: '12 GPIO18/PWM0', type: 'pwm', gpio: 18 },
    { id: 'GND5', label: '14 GND', type: 'gnd' },
    { id: 'GPIO23', label: '16 GPIO23', type: 'gpio', gpio: 23 },
    { id: 'GPIO24', label: '18 GPIO24', type: 'gpio', gpio: 24 },
    { id: 'GND6', label: '20 GND', type: 'gnd' },
    { id: 'GPIO25', label: '22 GPIO25', type: 'gpio', gpio: 25 },
    { id: 'GPIO8', label: '24 GPIO8/CE0', type: 'spi_cs', gpio: 8 },
    { id: 'GPIO7', label: '26 GPIO7/CE1', type: 'spi_cs', gpio: 7 },
    { id: 'GPIO1', label: '28 GPIO1/ID_SC', type: 'gpio', gpio: 1 },
    { id: 'GND7', label: '30 GND', type: 'gnd' },
    { id: 'GPIO12', label: '32 GPIO12/PWM0', type: 'pwm', gpio: 12 },
    { id: 'GND8', label: '34 GND', type: 'gnd' },
    { id: 'GPIO16', label: '36 GPIO16', type: 'gpio', gpio: 16 },
    { id: 'GPIO20', label: '38 GPIO20', type: 'gpio', gpio: 20 },
    { id: 'GPIO21', label: '40 GPIO21', type: 'gpio', gpio: 21 },
  ],
  36,
  16
);

// ---------- ESP32 / ESP8266 Layouts ----------
const esp32ClassicLayout = dualHeaderPins(
  [
    { id: 'EN', label: 'EN', type: 'passive' },
    { id: 'VP', label: 'VP/GPIO36', type: 'adc', gpio: 36, adc: 0, inputOnly: true },
    { id: 'VN', label: 'VN/GPIO39', type: 'adc', gpio: 39, adc: 3, inputOnly: true },
    { id: 'GPIO34', label: 'G34 (In)', type: 'adc', gpio: 34, adc: 6, inputOnly: true },
    { id: 'GPIO35', label: 'G35 (In)', type: 'adc', gpio: 35, adc: 7, inputOnly: true },
    { id: 'GPIO32', label: 'G32/ADC4', type: 'adc', gpio: 32, adc: 4 },
    { id: 'GPIO33', label: 'G33/ADC5', type: 'adc', gpio: 33, adc: 5 },
    { id: 'GPIO25', label: 'G25/DAC1', type: 'gpio', gpio: 25, adc: 18 },
    { id: 'GPIO26', label: 'G26/DAC2', type: 'gpio', gpio: 26, adc: 19 },
    { id: 'GPIO27', label: 'G27', type: 'gpio', gpio: 27, adc: 17 },
    { id: 'GPIO14', label: 'G14', type: 'gpio', gpio: 14, adc: 16 },
    { id: 'GPIO12', label: 'G12 (Boot)', type: 'gpio', gpio: 12, adc: 15, strappingNote: 'MTDI strapping pin: avoid pull-up at boot' },
    { id: 'GPIO13', label: 'G13', type: 'gpio', gpio: 13, adc: 14 },
    { id: 'GND', label: 'GND', type: 'gnd' },
    { id: 'VIN', label: 'VIN/5V', type: 'vcc' },
  ],
  [
    { id: 'GPIO23', label: 'G23/MOSI', type: 'spi_mosi', gpio: 23 },
    { id: 'GPIO22', label: 'G22/SCL', type: 'i2c_scl', gpio: 22 },
    { id: 'GPIO1', label: 'TX0/G1', type: 'uart_tx', gpio: 1 },
    { id: 'GPIO3', label: 'RX0/G3', type: 'uart_rx', gpio: 3 },
    { id: 'GPIO21', label: 'G21/SDA', type: 'i2c_sda', gpio: 21 },
    { id: 'GPIO19', label: 'G19/MISO', type: 'spi_miso', gpio: 19 },
    { id: 'GPIO18', label: 'G18/SCK', type: 'spi_sck', gpio: 18 },
    { id: 'GPIO5', label: 'G5/CS', type: 'spi_cs', gpio: 5, strappingNote: 'Strapping pin (SDIO timing)' },
    { id: 'GPIO17', label: 'G17/TX2', type: 'uart_tx', gpio: 17 },
    { id: 'GPIO16', label: 'G16/RX2', type: 'uart_rx', gpio: 16 },
    { id: 'GPIO4', label: 'G4', type: 'gpio', gpio: 4, adc: 10 },
    { id: 'GPIO2', label: 'G2 (LED)', type: 'gpio', gpio: 2, adc: 12, strappingNote: 'Strapping pin: LOW for UART download' },
    { id: 'GPIO15', label: 'G15', type: 'gpio', gpio: 15, adc: 13, strappingNote: 'Strapping pin: controls boot ROM log' },
    { id: 'GND2', label: 'GND', type: 'gnd' },
    { id: '3V3', label: '3V3', type: 'vcc' },
  ],
  36,
  17
);


/** AI-Thinker ESP32-CAM: two 8-pin rows (most camera / SD lines are internal and not on the header). */
const esp32CamLayout = dualHeaderPins(
  [
    { id: '5V', label: '5V', type: 'vcc' },
    { id: 'GND', label: 'GND', type: 'gnd' },
    { id: 'GPIO12', label: 'IO12', type: 'gpio', gpio: 12, adc: 15, strappingNote: 'MTDI strapping pin; also SD HS2_DATA2' },
    { id: 'GPIO13', label: 'IO13', type: 'gpio', gpio: 13, adc: 14, strappingNote: 'SD HS2_DATA3' },
    { id: 'GPIO15', label: 'IO15', type: 'gpio', gpio: 15, adc: 13, strappingNote: 'Strapping pin; SD HS2_CMD' },
    { id: 'GPIO14', label: 'IO14', type: 'gpio', gpio: 14, adc: 16, strappingNote: 'SD HS2_CLK' },
    { id: 'GPIO2', label: 'IO2', type: 'gpio', gpio: 2, adc: 12, strappingNote: 'Strapping pin (must be LOW/floating to flash); SD HS2_DATA0' },
    { id: 'GPIO4', label: 'IO4 (Flash LED)', type: 'gpio', gpio: 4, adc: 10, strappingNote: 'Drives the white flash LED; SD HS2_DATA1' },
  ],
  [
    { id: '3V3', label: '3V3', type: 'vcc' },
    { id: 'GPIO16', label: 'IO16', type: 'gpio', gpio: 16, strappingNote: 'Wired to the PSRAM chip-select on boards with PSRAM' },
    { id: 'GPIO0', label: 'IO0 (flash)', type: 'gpio', gpio: 0, adc: 11, strappingNote: 'Tie to GND while resetting to enter flash mode; camera XCLK when running' },
    { id: 'GND2', label: 'GND', type: 'gnd' },
    { id: '5V2', label: 'VCC (5V)', type: 'vcc' },
    { id: 'GPIO3', label: 'U0R / IO3', type: 'uart_rx', gpio: 3 },
    { id: 'GPIO1', label: 'U0T / IO1', type: 'uart_tx', gpio: 1 },
    { id: 'GND3', label: 'GND', type: 'gnd' },
  ],
  36,
  17
);

/** Seeed XIAO family: 7 castellated pads per side, D0–D6 left, then 5V GND 3V3 D10 D9 D8 D7 right (USB at the top). Each pad takes the ADC channel and the strapping note its vendor pinout sheet and chip datasheet give (docs/validation/boards/xiao-*.md). */
function xiaoLayout(
  d: Array<[gpio: number, type: PinType, adc?: number, note?: string]>,
  right: Array<[gpio: number, type: PinType, label: string, adc?: number, note?: string]>
) {
  const names = ['D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6'];
  return dualHeaderPins(
    d.map(([gpio, type, adc, note], i) => ({ id: `GPIO${gpio}`, label: `${names[i]}/G${gpio}`, type, gpio, adc, strappingNote: note })),
    [
      { id: '5V', label: '5V', type: 'vcc' as PinType },
      { id: 'GND', label: 'GND', type: 'gnd' as PinType },
      { id: '3V3', label: '3V3', type: 'vcc' as PinType },
      ...right.map(([gpio, type, label, adc, note]) => ({ id: `GPIO${gpio}`, label: `${label}/G${gpio}`, type, gpio, adc, strappingNote: note })),
    ],
    36,
    17
  );
}
// Seeed XIAO ESP32-S3 pinout sheet: D0-D5 and D8-D10 are all analog (ADC1 channel 0-8 on GPIO1-9); D6/D7 are UART0; user LED GPIO21.
/**
 * Adafruit Metro ESP32-S3 (the pinout PDF silkscreen reads N16R8: 16 MB flash, 8 MB PSRAM), the Uno-shaped board. Pad order and the GPIO behind each pad are from the official Adafruit pinout PDF
 * (Adafruit Metro ESP32-S3 Pinout.pdf, rendered and read; left header IOREF(3.3V) RST 3.3 VHIGH GND GND VIN, analog A0-A5; right header SCL SDA AREF(3.3V) GND D13-D8, D7-D2, RX/D0, TX/D1;
 * ICSP MISO SCK MOSI; microSD SD_CS), and the Arduino numbers are the arduino-esp32 variants/adafruit_metro_esp32s3 pins_arduino.h (opened 2026-11-28): the sketch number of every pad is its GPIO.
 * Catalog ADC convention for the S3: adc is gpio - 1 (GPIO1 to GPIO10 are ADC1 channels 0 to 9, GPIO11 to GPIO20 are ADC2 channels 0 to 9). The NeoPixel (GPIO46), the BOOT button (GPIO0),
 * the VBAT pad and the 6-pin JTAG header are not modelled. See docs/validation/boards/metro-esp32-s3.md.
 */
const metroS3Layout = dualHeaderPins(
  [
    { id: 'IOREF', label: 'IOREF', type: 'vcc' },
    { id: 'RESET', label: 'RST', type: 'passive' },
    { id: '3V3', label: '3.3V', type: 'vcc' },
    { id: 'VHIGH', label: 'VHIGH', type: 'vcc' },
    { id: 'GND', label: 'GND', type: 'gnd' },
    { id: 'GND2', label: 'GND', type: 'gnd' },
    { id: 'VIN', label: 'VIN', type: 'vcc' },
    { id: 'A0', label: 'A0/GPIO14', type: 'adc', gpio: 14, adc: 13 },
    { id: 'A1', label: 'A1/GPIO15', type: 'adc', gpio: 15, adc: 14 },
    { id: 'A2', label: 'A2/GPIO16', type: 'adc', gpio: 16, adc: 15 },
    { id: 'A3', label: 'A3/GPIO17', type: 'adc', gpio: 17, adc: 16 },
    { id: 'A4', label: 'A4/GPIO18', type: 'adc', gpio: 18, adc: 17 },
    { id: 'A5', label: 'A5/GPIO1', type: 'adc', gpio: 1, adc: 0 },
    { id: 'MISO', label: 'MISO/GPIO21', type: 'spi_miso', gpio: 21 },
    { id: 'SCK', label: 'SCK/GPIO39', type: 'spi_sck', gpio: 39 },
    { id: 'MOSI', label: 'MOSI/GPIO42', type: 'spi_mosi', gpio: 42 },
    { id: 'SD_CS', label: 'SD_CS/GPIO45', type: 'spi_cs', gpio: 45 },
  ],
  [
    { id: 'SCL', label: 'SCL/GPIO48', type: 'i2c_scl', gpio: 48 },
    { id: 'SDA', label: 'SDA/GPIO47', type: 'i2c_sda', gpio: 47 },
    { id: 'AREF', label: 'AREF/3.3V', type: 'vcc' },
    { id: 'GND3', label: 'GND', type: 'gnd' },
    { id: 'D13', label: 'D13/GPIO13', type: 'adc', gpio: 13, adc: 12 },
    { id: 'D12', label: 'D12/GPIO12', type: 'adc', gpio: 12, adc: 11 },
    { id: 'D11', label: 'D11/GPIO11', type: 'adc', gpio: 11, adc: 10 },
    { id: 'D10', label: 'D10/GPIO10', type: 'adc', gpio: 10, adc: 9 },
    { id: 'D9', label: 'D9/GPIO9', type: 'adc', gpio: 9, adc: 8 },
    { id: 'D8', label: 'D8/GPIO8', type: 'adc', gpio: 8, adc: 7 },
    { id: 'D7', label: 'D7/GPIO7', type: 'adc', gpio: 7, adc: 6 },
    { id: 'D6', label: 'D6/GPIO6', type: 'adc', gpio: 6, adc: 5 },
    { id: 'D5', label: 'D5/GPIO5', type: 'adc', gpio: 5, adc: 4 },
    { id: 'D4', label: 'D4/GPIO4', type: 'adc', gpio: 4, adc: 3 },
    { id: 'D3', label: 'D3/GPIO3', type: 'adc', gpio: 3, adc: 2 },
    { id: 'D2', label: 'D2/GPIO2', type: 'adc', gpio: 2, adc: 1 },
    { id: 'D0', label: 'RX/D0/GPIO41', type: 'uart_rx', gpio: 41 },
    { id: 'D1', label: 'TX/D1/GPIO40', type: 'uart_tx', gpio: 40 },
  ],
  36,
  16
);
const METRO_S3_SOURCE = 'Adafruit pinout PDF (Adafruit Metro ESP32-S3 Pinout.pdf, CC BY-SA 3.0, rendered and read) for the pad order and the GPIO of each pad; arduino-esp32 variants/adafruit_metro_esp32s3 pins_arduino.h for the Arduino numbers (every pad is its GPIO number; LED_BUILTIN 13, SDA 47, SCL 48, SS 45, MOSI 42, MISO 21, SCK 39, TX 40, RX 41, A0-A4 = 14-18, A5 = 1, A6/A7 = 40/41, A8-A19 = 2-13).';
const METRO_S3_ALIASES: Record<string, string> = {
  SDA: 'SDA', SCL: 'SCL', MOSI: 'MOSI', MISO: 'MISO', SCK: 'SCK', SS: 'SD_CS', TX: 'D1', RX: 'D0',
  A6: 'D1', A7: 'D0', A8: 'D2', A9: 'D3', A10: 'D4', A11: 'D5', A12: 'D6', A13: 'D7', A14: 'D8', A15: 'D9', A16: 'D10', A17: 'D11', A18: 'D12', A19: 'D13',
};

const xiaoS3Layout = xiaoLayout(
  [[1, 'adc', 0], [2, 'adc', 1], [3, 'adc', 2], [4, 'adc', 3], [5, 'i2c_sda', 4], [6, 'i2c_scl', 5], [43, 'uart_tx']],
  [[9, 'spi_mosi', 'D10', 8], [8, 'spi_miso', 'D9', 7], [7, 'spi_sck', 'D8', 6], [44, 'uart_rx', 'D7']]
);
// Seeed XIAO ESP32-C3 pinout sheet: D0-D2 are ADC1 channels 2-4, D3 is ADC2 channel 0. GPIO2, GPIO8 and GPIO9 are the ESP32-C3 strapping pins,
// but only GPIO9 picks the boot mode (LOW at reset = download) and GPIO8 must be HIGH for download and also selects the ROM messages; GPIO2 does
// not pick the boot mode at all, it only wants a pull-up against glitches (datasheet v2.5 Table 3-3 and note 2). GPIO9 is the BOOT pad.
// The board has no user LED (wiki: no LED_BUILTIN; the pinout sheet shows only CHARGE_LED).
const xiaoC3Layout = xiaoLayout(
  [[2, 'adc', 2, 'Strapping pin: does not pick the boot mode, but pull it up (datasheet Table 3-3 note 2)'], [3, 'adc', 3], [4, 'adc', 4], [5, 'adc', 10], [6, 'i2c_sda'], [7, 'i2c_scl'], [21, 'uart_tx']],
  [[10, 'spi_mosi', 'D10'], [9, 'spi_miso', 'D9', undefined, 'Boot strapping pin: LOW at reset enters download mode'], [8, 'spi_sck', 'D8', undefined, 'Strapping pin: must be HIGH to enter download mode; also controls ROM messages'], [20, 'uart_rx', 'D7']]
);
const xiaoC6Layout = xiaoLayout(
  [[0, 'adc', 0], [1, 'adc', 1], [2, 'adc', 2], [21, 'gpio'], [22, 'i2c_sda'], [23, 'i2c_scl'], [16, 'uart_tx']],
  [[18, 'spi_mosi', 'D10'], [20, 'spi_miso', 'D9'], [19, 'spi_sck', 'D8'], [17, 'uart_rx', 'D7']]
);
// What each XIAO card records, kept beside the layouts so the board info panel shows the same caveats as docs/validation/boards/xiao-*.md.
const XIAO_C3_SOURCE = 'Seeed XIAO ESP32-C3 pinout sheet and wiki pin table: D0-D6 = GPIO2 3 4 5 6 7 21, right side D10 D9 D8 D7 = GPIO10 9 8 20; D4/D5 are I2C SDA/SCL and D6/D7 UART0 TX/RX; D0-D2 are ADC1 channels 2-4 and D3 (GPIO5) is ADC2 channel 0, which the wiki says may become inoperative (use A0-A2 for reliable analog reads). No user LED: the wiki says there is no LED_BUILTIN and the pinout sheet shows only CHARGE_LED, which is not a GPIO. GPIO9 is a strapping pin: LOW at reset enters download mode. GPIO8 is a strapping pin too: HIGH is needed for download mode and it also selects the ROM messages. GPIO2 is listed as a strapping pin but does not pick the boot mode, it only wants a pull-up against glitches (datasheet v2.5 Table 3-3 and note 2). UNVERIFIED: the back-side JTAG pads (GPIO4-7 as MTMS/MTDI/MTCK/MTDO) and the antenna switch are not on the header and not modelled.';
const XIAO_S3_SOURCE = 'Seeed XIAO ESP32-S3 pinout sheet and wiki pin table: D0-D5 = GPIO1-6, D6/D7 = GPIO43/44, D8 D9 D10 = GPIO7 8 9; D0-D5 and D8-D10 are ADC1 channels 0-8. User LED GPIO21. The Sense adds D11/D12 (GPIO42/41) and the camera and microSD pins on a B2B connector that is not on the header. UNVERIFIED: the B2B connector, the camera and microSD wiring are not modelled; on the Sense GPIO21 is shared by the user LED and the microSD chip select.';
const XIAO_C6_SOURCE = 'Seeed XIAO ESP32-C6 pinout sheet and wiki pin table: D0-D2 = GPIO0-2 (ADC1 channels 0-2), D3 = GPIO21 (digital), D4/D5 = GPIO22/23 (I2C), D6/D7 = GPIO16/17 (UART0), D8 D9 D10 = GPIO19 20 18 (SPI). User LED GPIO15. D3-D5 are SDIO_DATA1-3 on the chip; the RF switch is GPIO14 (level picks the internal or external antenna) with GPIO3 as its enable, neither on the header. UNVERIFIED: the antenna switch and the SDIO interface are not modelled.';
const XIAO_RP2040_SOURCE = 'Seeed XIAO RP2040 pinout sheet and wiki pin table: D0-D3 = GPIO26-29 (ADC channels 0-3), D4/D5 = GPIO6/7 (I2C0), D6/D7 = GPIO0/1 (UART0), D8 D9 D10 = GPIO2 4 3 (SPI0). LED_BUILTIN is GPIO25, the blue channel of the three-pin RGB LED (RGB-R GPIO17, RGB-G GPIO16, RGB-B GPIO25); the addressable RGB LED data pin is GPIO12 and is not on the header. UNVERIFIED: the RGB LED, RUN and BOOT pads are not on the header and not modelled.';
const xiaoRp2040Layout = xiaoLayout(
  [[26, 'adc', 0], [27, 'adc', 1], [28, 'adc', 2], [29, 'adc', 3], [6, 'i2c_sda'], [7, 'i2c_scl'], [0, 'uart_tx']],
  [[3, 'spi_mosi', 'D10'], [4, 'spi_miso', 'D9'], [2, 'spi_sck', 'D8'], [1, 'uart_rx', 'D7']]
);

/** Seeed Studio XIAO SAMD21 (the first XIAO, ATSAMD21G18A): the 14-pad XIAO form, 7 pads a side with the USB socket at the top. Pin numbers are the Seeed core's
 * Arduino pins (variants/XIAO_m0: D0-D10 = 0-10, so A0-A10 are the same numbers, unlike the Zero) and the ADC channels come from its g_APinDescription
 * (D0 ch0, D1 ch4, D2 ch18, D3 ch19, D4 ch16, D5 ch17, D6 ch2, D7 ch3, D8 ch7, D9 ch5, D10 ch6). D0 is the DAC pad and has no PWM channel; D1-D10 are the
 * 10 PWM pads the wiki counts. See docs/validation/boards/xiao-samd21.md. */
const xiaoSamd21Layout = dualHeaderPins(
  [
    { id: 'D0', label: 'D0/A0/DAC', type: 'adc', gpio: 0, adc: 0 },
    { id: 'D1', label: '~D1/A1', type: 'adc', gpio: 1, adc: 4 },
    { id: 'D2', label: '~D2/A2', type: 'adc', gpio: 2, adc: 18 },
    { id: 'D3', label: '~D3/A3', type: 'adc', gpio: 3, adc: 19 },
    { id: 'D4', label: '~D4/SDA', type: 'i2c_sda', gpio: 4, adc: 16 },
    { id: 'D5', label: '~D5/SCL', type: 'i2c_scl', gpio: 5, adc: 17 },
    { id: 'D6', label: '~D6/TX', type: 'uart_tx', gpio: 6, adc: 2 },
  ],
  [
    { id: '5V', label: '5V', type: 'vcc' },
    { id: 'GND', label: 'GND', type: 'gnd' },
    { id: '3V3', label: '3V3', type: 'vcc' },
    { id: 'D10', label: '~D10/MOSI', type: 'spi_mosi', gpio: 10, adc: 6 },
    { id: 'D9', label: '~D9/MISO', type: 'spi_miso', gpio: 9, adc: 5 },
    { id: 'D8', label: '~D8/SCK', type: 'spi_sck', gpio: 8, adc: 7 },
    { id: 'D7', label: '~D7/RX', type: 'uart_rx', gpio: 7, adc: 3 },
  ],
  36,
  17
);

// What the XIAO SAMD21 card records, kept beside the layout so the board info panel and docs/validation/boards/xiao-samd21.md say the same thing.
const XIAO_SAMD21_SOURCE = 'Seeed XIAO SAMD21 wiki pin map and the Seeed-Studio ArduinoCore-samd variant XIAO_m0: 14 pads (7 a side), D0-D10 = Arduino pins 0-10 with A0-A10 on the same numbers, D0 is ADC channel 0 and the DAC pad, D1-D10 are the 10 PWM pads. ADC channels D0 0, D1 4, D2 18, D3 19, D4 16, D5 17, D6 2, D7 3, D8 7, D9 5, D10 6. D4/D5 are the only I2C pads (SERCOM2), D6/D7 the UART (SERCOM4), D8/D9/D10 SPI (SERCOM0). The 5V pad is VBUS, not a regulator input. USER_LED is PA17 (Arduino pin 13) and TX/RX LEDs PA19/PA18 (pins 11/12), all active low and none on a header pad. The board runs at 3.3V and no pin is 5V tolerant. UNVERIFIED: the SWD pads (PA30/PA31), the battery pads and the Type-C only power path are not modelled.';
/** Adafruit Feather RP2040 (product 4884). Pad order from the Adafruit Feather RP2040 pinout diagram in the board's PCB repo (opened 2026-11-27): left column
 * RESET, 3.3V, 3.3V, GND, A0-A3, D24, D25, SCK, MOSI, MISO, RX, TX, D4; right column VBAT, EN, VBUS, D13, D12, D11, D10, D9, D6, D5, SCL, SDA.
 * The GPIO behind each pad is from the same diagram and from the arduino-pico variant adafruit_feather (PIN_LED 13, PIN_NEOPIXEL 16, Serial1 0/1,
 * SPI0 18/19/20, Wire0 2/3, __PIN_D4/D5/D6 6/7/8). A pad keeps the name printed on the board, so D4 is GPIO6 and D6 is GPIO8.
 * See docs/validation/boards/feather-rp2040.md. */
const featherRp2040Layout = dualHeaderPins(
  [
    { id: 'RESET', label: 'RESET', type: 'passive' },
    { id: '3V3', label: '3.3V', type: 'vcc' },
    { id: '3V3_2', label: '3.3V', type: 'vcc' },
    { id: 'GND', label: 'GND', type: 'gnd' },
    { id: 'A0', label: 'A0/GP26', type: 'adc', gpio: 26, adc: 0 },
    { id: 'A1', label: 'A1/GP27', type: 'adc', gpio: 27, adc: 1 },
    { id: 'A2', label: 'A2/GP28', type: 'adc', gpio: 28, adc: 2 },
    { id: 'A3', label: 'A3/GP29', type: 'adc', gpio: 29, adc: 3 },
    { id: 'D24', label: 'D24/GP24', type: 'gpio', gpio: 24 },
    { id: 'D25', label: 'D25/GP25', type: 'gpio', gpio: 25 },
    { id: 'SCK', label: 'SCK/GP18', type: 'spi_sck', gpio: 18 },
    { id: 'MOSI', label: 'MO/GP19', type: 'spi_mosi', gpio: 19 },
    { id: 'MISO', label: 'MI/GP20', type: 'spi_miso', gpio: 20 },
    { id: 'RX', label: 'RX/GP01', type: 'uart_rx', gpio: 1 },
    { id: 'TX', label: 'TX/GP00', type: 'uart_tx', gpio: 0 },
    { id: 'D4', label: 'D4/GP06', type: 'gpio', gpio: 6 },
  ],
  [
    { id: 'VBAT', label: 'VBAT', type: 'vcc' },
    { id: 'EN', label: 'EN', type: 'passive' },
    { id: 'VBUS', label: 'VBUS', type: 'vcc' },
    { id: 'D13', label: 'D13/GP13 (LED)', type: 'gpio', gpio: 13 },
    { id: 'D12', label: 'D12/GP12', type: 'gpio', gpio: 12 },
    { id: 'D11', label: 'D11/GP11', type: 'gpio', gpio: 11 },
    { id: 'D10', label: 'D10/GP10', type: 'gpio', gpio: 10 },
    { id: 'D9', label: 'D9/GP09', type: 'gpio', gpio: 9 },
    { id: 'D6', label: 'D6/GP08', type: 'gpio', gpio: 8 },
    { id: 'D5', label: 'D5/GP07', type: 'gpio', gpio: 7 },
    { id: 'SCL', label: 'SCL/GP03', type: 'i2c_scl', gpio: 3 },
    { id: 'SDA', label: 'SDA/GP02', type: 'i2c_sda', gpio: 2 },
  ],
  36,
  16,
  100 // the right header starts four rows (4 x 16) below the left top: the GND and VBAT marks above it belong to the JST battery connector
);

/**
 * SparkFun Thing Plus RP2040 (SPX-17745), the Feather-form board: a 16-pad left header (J7) and a 12-pad right header (J8) four rows lower, from the official Eagle files
 * (RP2040_Thing_Plus.sch and .brd, opened 2026-11-28: the board file puts J8 pad 1 at y 24.13 mm and J7 pad 1 at y 13.97 mm, 10.16 mm = 4 rows lower, both ending on the same row).
 * Left J7 pads 1 to 16: RESET, 3.3V, AVDD, GND, ADC0 to ADC3 (GPIO26 to GPIO29), two pads with no net in the schematic or the board file (9 and 10, drawn as NC1 and NC2),
 * SPI0 SCK GPIO2, COPI GPIO3, CIPO GPIO4, UART0 RX GPIO1, TX GPIO0, WS2812_DO. Right J8 pads 1 to 12: V_BATT, EN, V_USB, GPIO16 to GPIO22, I2C1_SCL (GPIO7; the net is
 * also tied to GPIO23), I2C1_SDA (GPIO6). The Arduino numbers are the arduino-pico variants/sparkfun_thingplusrp2040/pins_arduino.h: every pad is its GPIO number, and the core's
 * Wire (SDA 16, SCL 17) is I2C0 on the header pads GPIO16 and GPIO17, not the Qwiic pair GPIO6 and GPIO7 (Wire1). See docs/validation/boards/thing-plus-rp2040.md.
 */
const thingPlusRp2040Layout = dualHeaderPins(
  [
    { id: 'RESET', label: 'RESET', type: 'passive' },
    { id: '3V3', label: '3.3V', type: 'vcc' },
    { id: 'AVDD', label: 'AVDD', type: 'passive' },
    { id: 'GND', label: 'GND', type: 'gnd' },
    { id: 'A0', label: 'A0/GP26', type: 'adc', gpio: 26, adc: 0 },
    { id: 'A1', label: 'A1/GP27', type: 'adc', gpio: 27, adc: 1 },
    { id: 'A2', label: 'A2/GP28', type: 'adc', gpio: 28, adc: 2 },
    { id: 'A3', label: 'A3/GP29', type: 'adc', gpio: 29, adc: 3 },
    { id: 'NC1', label: 'NC', type: 'passive' },
    { id: 'NC2', label: 'NC', type: 'passive' },
    { id: 'SCK', label: 'SCK/GP02', type: 'spi_sck', gpio: 2 },
    { id: 'MOSI', label: 'COPI/GP03', type: 'spi_mosi', gpio: 3 },
    { id: 'MISO', label: 'CIPO/GP04', type: 'spi_miso', gpio: 4 },
    { id: 'RX', label: 'RX/GP01', type: 'uart_rx', gpio: 1 },
    { id: 'TX', label: 'TX/GP00', type: 'uart_tx', gpio: 0 },
    { id: 'WS2812_DO', label: 'WS2812_DO', type: 'passive' },
  ],
  [
    { id: 'VBAT', label: 'VBAT', type: 'vcc' },
    { id: 'EN', label: 'EN', type: 'passive' },
    { id: 'VBUS', label: 'VBUS', type: 'vcc' },
    { id: 'D16', label: 'D16/GP16 (SDA)', type: 'i2c_sda', gpio: 16 },
    { id: 'D17', label: 'D17/GP17 (SCL)', type: 'i2c_scl', gpio: 17 },
    { id: 'D18', label: 'D18/GP18', type: 'gpio', gpio: 18 },
    { id: 'D19', label: 'D19/GP19', type: 'gpio', gpio: 19 },
    { id: 'D20', label: 'D20/GP20', type: 'gpio', gpio: 20 },
    { id: 'D21', label: 'D21/GP21', type: 'gpio', gpio: 21 },
    { id: 'D22', label: 'D22/GP22', type: 'gpio', gpio: 22 },
    { id: 'SCL1', label: 'SCL1/GP07', type: 'gpio', gpio: 7 },
    { id: 'SDA1', label: 'SDA1/GP06', type: 'gpio', gpio: 6 },
  ],
  36,
  16,
  100
);
const THING_PLUS_RP2040_SOURCE = 'SparkFun Thing Plus RP2040 Eagle schematic and board files (RP2040_Thing_Plus.sch and .brd, CC BY-SA 4.0 per the repository LICENSE.md) for the pad order and the GPIO behind each pad (left J7: RESET, 3.3V, AVDD, GND, A0-A3 = GPIO26-29, two unconnected pads, SCK GPIO2, COPI GPIO3, CIPO GPIO4, RX GPIO1, TX GPIO0, WS2812_DO; right J8: V_BATT, EN, V_USB, GPIO16-GPIO22, I2C1_SCL GPIO7, I2C1_SDA GPIO6, four rows lower); arduino-pico variants/sparkfun_thingplusrp2040 pins_arduino.h for the Arduino numbers (every pad is its GPIO; LED 25, SDA 16, SCL 17, SS 31, MOSI 3, MISO 4, SCK 2).';

/**
 * SparkFun Thing Plus ESP32-C6 (WRL-22924), the Feather-form board: a 16-pad left header and a 12-pad right header four rows lower, from the official Eagle files
 * (Thing_Plus_ESP32_C6.sch and .brd, opened 2026-11-28: the board file puts the 16-pad header from y 13.97 to 52.07 mm and the 12-pad header from y 24.13 to 52.07 mm, so both end on the same row).
 * Left, top to bottom: RESET (ESP_EN), 3.3V, LED_DO (the pad the library calls AREF/NC; its net is the RGB LED data out), GND, A0 to A5 (GPIO0 to GPIO5), SCK GPIO19, PICO GPIO20, POCI GPIO21,
 * RX GPIO17, TX GPIO16, FREEBIE (GPIO9, the BOOT net). Right: V_BATT, EN (the regulator enable), V_USB, then the pads the board calls GPIO0 to GPIO6 on chip pins IO18, IO22, IO11, IO10, IO8, IO23 and IO15,
 * then SCL GPIO7 and SDA GPIO6. The Arduino numbers are the arduino-esp32 variants/sparkfun_esp32c6_thing_plus/pins_arduino.h: ESP32-style, every pad is its chip GPIO number.
 * See docs/validation/boards/thing-plus-esp32-c6.md.
 */
const thingPlusC6Layout = dualHeaderPins(
  [
    { id: 'RESET', label: 'RESET', type: 'passive' },
    { id: '3V3', label: '3.3V', type: 'vcc' },
    { id: 'LED_DO', label: 'LED_DO', type: 'passive' },
    { id: 'GND', label: 'GND', type: 'gnd' },
    { id: 'A0', label: 'A0/IO0', type: 'adc', gpio: 0, adc: 0 },
    { id: 'A1', label: 'A1/IO1', type: 'adc', gpio: 1, adc: 1 },
    { id: 'A2', label: 'A2/IO2', type: 'adc', gpio: 2, adc: 2 },
    { id: 'A3', label: 'A3/IO3', type: 'adc', gpio: 3, adc: 3 },
    { id: 'A4', label: 'A4/IO4', type: 'adc', gpio: 4, adc: 4 },
    { id: 'A5', label: 'A5/IO5', type: 'adc', gpio: 5, adc: 5 },
    { id: 'SCK', label: 'SCK/IO19', type: 'spi_sck', gpio: 19 },
    { id: 'MOSI', label: 'PICO/IO20', type: 'spi_mosi', gpio: 20 },
    { id: 'MISO', label: 'POCI/IO21', type: 'spi_miso', gpio: 21 },
    { id: 'RX', label: 'RX/IO17', type: 'uart_rx', gpio: 17 },
    { id: 'TX', label: 'TX/IO16', type: 'uart_tx', gpio: 16 },
    { id: 'IO9', label: 'FREEBIE/IO9 (BOOT)', type: 'gpio', gpio: 9 },
  ],
  [
    { id: 'VBAT', label: 'VBAT', type: 'vcc' },
    { id: 'EN', label: 'EN', type: 'passive' },
    { id: 'VBUS', label: 'VBUS', type: 'vcc' },
    { id: 'IO18', label: 'GPIO0/IO18 (SD CS)', type: 'gpio', gpio: 18 },
    { id: 'IO22', label: 'GPIO1/IO22', type: 'gpio', gpio: 22 },
    { id: 'IO11', label: 'GPIO2/IO11', type: 'gpio', gpio: 11 },
    { id: 'IO10', label: 'GPIO3/IO10', type: 'gpio', gpio: 10 },
    { id: 'IO8', label: 'GPIO4/IO8', type: 'gpio', gpio: 8 },
    { id: 'IO23', label: 'GPIO5/IO23', type: 'gpio', gpio: 23 },
    { id: 'IO15', label: 'GPIO6/IO15', type: 'gpio', gpio: 15 },
    { id: 'SCL', label: 'SCL/IO7', type: 'i2c_scl', gpio: 7 },
    { id: 'SDA', label: 'SDA/IO6', type: 'i2c_sda', gpio: 6 },
  ],
  36,
  16,
  100
);
const THING_PLUS_C6_SOURCE = 'SparkFun Thing Plus ESP32-C6 Eagle schematic and board files (Thing_Plus_ESP32_C6.sch and .brd, CC BY-SA 4.0 per the notice inside the schematic) for the pad order and the chip pin behind each pad (left: RESET, 3.3V, LED_DO, GND, A0-A5 = IO0-IO5, SCK IO19, PICO IO20, POCI IO21, RX IO17, TX IO16, FREEBIE IO9 (BOOT); right, four rows lower: V_BATT, EN, V_USB, GPIO0-GPIO6 = IO18 IO22 IO11 IO10 IO8 IO23 IO15, SCL IO7, SDA IO6); arduino-esp32 variants/sparkfun_esp32c6_thing_plus pins_arduino.h for the Arduino numbers (SS 5, MOSI 20, MISO 21, SCK 19, SDA 6, SCL 7, TX 16, RX 17, A0-A6 = 0-6, LED_BUILTIN = 31 + 23 = 54, the RGB LED).';

// What the Feather RP2040 card records, kept beside the layout so the board info panel and docs/validation/boards/feather-rp2040.md say the same thing.
const FEATHER_RP2040_SOURCE = 'Adafruit Feather RP2040 (product 4884) pinout diagram and pinouts guide, and the arduino-pico variant adafruit_feather: 28 pads. Left: RESET, 3.3V, 3.3V, GND, A0 GP26 (ADC0), A1 GP27 (ADC1), A2 GP28 (ADC2), A3 GP29 (ADC3), D24 GP24, D25 GP25, SCK GP18, MO GP19, MI GP20, RX GP1, TX GP0, D4 GP6. Right (the header starts four rows below the left top): VBAT, EN, VBUS, D13 GP13 (red LED), D12 GP12, D11 GP11, D10 GP10, D9 GP9, D6 GP8, D5 GP7, SCL GP3, SDA GP2. I2C is the STEMMA QT pair SDA GP2 / SCL GP3 (Wire0), the only pair typed I2C in the catalog; the variant also defines Wire1 on D24 GP24 / D25 GP25 (PIN_WIRE1_SDA 24 / SCL 25) with WIRE_HOWMANY 1; SPI0 is SCK GP18 / MOSI GP19 / MISO GP20, with SS GP17 not on a pad; UART0 is TX GP0 / RX GP1. The RGB NeoPixel is GP16 and BOOTSEL is GP4, neither on a pad. RP2040 dual Cortex-M0+ at 133 MHz, 264 KB SRAM, 8 MB QSPI flash on the board. The board is 3.3 V logic and its pins are not 5 V tolerant. UNVERIFIED: the JST battery charger, the STEMMA QT connector as a separate part, the NeoPixel and the BOOTSEL button are not modelled.';

const esp32S3Layout = dualHeaderPins(
  [
    { id: '3V3', label: '3V3', type: 'vcc' },
    { id: '3V3_2', label: '3V3', type: 'vcc' },
    { id: 'RST', label: 'RST', type: 'passive' },
    { id: 'GPIO4', label: 'GPIO4/A3', type: 'adc', gpio: 4, adc: 3 },
    { id: 'GPIO5', label: 'GPIO5/A4', type: 'adc', gpio: 5, adc: 4 },
    { id: 'GPIO6', label: 'GPIO6/A5', type: 'adc', gpio: 6, adc: 5 },
    { id: 'GPIO7', label: 'GPIO7/A6', type: 'adc', gpio: 7, adc: 6 },
    { id: 'GPIO15', label: 'GPIO15', type: 'adc', gpio: 15, adc: 14 },
    { id: 'GPIO16', label: 'GPIO16', type: 'adc', gpio: 16, adc: 15 },
    { id: 'GPIO17', label: 'GPIO17', type: 'adc', gpio: 17, adc: 16 },
    { id: 'GPIO18', label: 'GPIO18', type: 'adc', gpio: 18, adc: 17 },
    { id: 'GPIO8', label: 'GPIO8/SDA', type: 'i2c_sda', gpio: 8, adc: 7 },
    { id: 'GPIO3', label: 'GPIO3', type: 'adc', gpio: 3, adc: 2, strappingNote: 'JTAG strapping pin' },
    { id: 'GPIO46', label: 'GPIO46', type: 'gpio', gpio: 46, strappingNote: 'Boot strapping pin' },
    { id: 'GPIO9', label: 'GPIO9/SCL', type: 'i2c_scl', gpio: 9, adc: 8 },
    { id: 'GPIO10', label: 'GPIO10/CS', type: 'spi_cs', gpio: 10, adc: 9 },
    { id: 'GPIO11', label: 'GPIO11/MOSI', type: 'spi_mosi', gpio: 11, adc: 10 },
    { id: 'GPIO12', label: 'GPIO12/SCK', type: 'spi_sck', gpio: 12, adc: 11 },
    { id: 'GPIO13', label: 'GPIO13/MISO', type: 'spi_miso', gpio: 13, adc: 12 },
    { id: 'GPIO14', label: 'GPIO14', type: 'adc', gpio: 14, adc: 13 },
    { id: '5V', label: '5V/VIN', type: 'vcc' },
    { id: 'GND', label: 'GND', type: 'gnd' },
  ],
  [
    { id: 'GND2', label: 'GND', type: 'gnd' },
    { id: 'TX', label: 'TX/G43', type: 'uart_tx', gpio: 43 },
    { id: 'RX', label: 'RX/G44', type: 'uart_rx', gpio: 44 },
    { id: 'GPIO1', label: 'GPIO1/A0', type: 'adc', gpio: 1, adc: 0 },
    { id: 'GPIO2', label: 'GPIO2/A1', type: 'adc', gpio: 2, adc: 1 },
    { id: 'GPIO42', label: 'GPIO42', type: 'gpio', gpio: 42 },
    { id: 'GPIO41', label: 'GPIO41', type: 'gpio', gpio: 41 },
    { id: 'GPIO40', label: 'GPIO40', type: 'gpio', gpio: 40 },
    { id: 'GPIO39', label: 'GPIO39', type: 'gpio', gpio: 39 },
    { id: 'GPIO38', label: 'GPIO38/RGB', type: 'gpio', gpio: 38, strappingNote: 'On-board WS2812 RGB LED (DevKitC-1 v1.1; the initial version had it on GPIO48)' },
    { id: 'GPIO37', label: 'GPIO37', type: 'gpio', gpio: 37 },
    { id: 'GPIO36', label: 'GPIO36', type: 'gpio', gpio: 36 },
    { id: 'GPIO35', label: 'GPIO35', type: 'gpio', gpio: 35 },
    { id: 'GPIO0', label: 'GPIO0/BOOT', type: 'gpio', gpio: 0, strappingNote: 'Boot button strapping pin' },
    { id: 'GPIO45', label: 'GPIO45', type: 'gpio', gpio: 45, strappingNote: 'VDD_SPI voltage strapping pin' },
    { id: 'GPIO48', label: 'GPIO48', type: 'gpio', gpio: 48 },
    { id: 'GPIO47', label: 'GPIO47', type: 'gpio', gpio: 47 },
    { id: 'GPIO21', label: 'GPIO21', type: 'gpio', gpio: 21 },
    { id: 'GPIO20', label: 'GPIO20/D+', type: 'gpio', gpio: 20, adc: 19 },
    { id: 'GPIO19', label: 'GPIO19/D-', type: 'gpio', gpio: 19, adc: 18 },
    { id: 'GND3', label: 'GND', type: 'gnd' },
    { id: 'GND4', label: 'GND', type: 'gnd' },
  ],
  36,
  15
);

// The Nano ESP32 card, kept beside the layout so the board info panel and docs/validation/boards/arduino-nano-esp32.md say the same thing.
const NANO_ESP32_SOURCE = 'Arduino datasheet ABX00083 tables 12.1/12.2 (header order) and the arduino-esp32 arduino_nano_nora variant (GPIO behind D0-D13, A0-A7; D0 = RX, D1 = TX, which the datasheet description column swaps). No 5 V pin: 5 V only on VBUS (datasheet 11.4). 16 MB external flash GD25B128EWIGR (section 9) and 8 MB octal PSRAM (section 6.4). The RGB LED (GPIO46 red, GPIO0 green, GPIO45 blue) is not on a header and not modelled; the green channel is on GPIO0, the ESP32-S3 boot strapping pin. UNVERIFIED: what BOOT0/BOOT1 connect to';

/** Arduino Nano ESP32 (ABX00083): header order from the Arduino datasheet pinout tables 12.1/12.2, GPIO behind each Arduino name from the arduino-esp32 variant arduino_nano_nora (both opened 2026-11-26). BOOT0/BOOT1 are unconnected labels (UNVERIFIED what they connect to). */
const nanoEsp32Layout = dualHeaderPins(
  [
    { id: 'GPIO48', label: 'D13/SCK', type: 'spi_sck', gpio: 48, arduinoName: 'D13' },
    { id: '3V3', label: '3V3', type: 'vcc' },
    { id: 'BOOT0', label: 'BOOT0', type: 'passive' },
    { id: 'GPIO1', label: 'A0', type: 'adc', gpio: 1, adc: 0, arduinoName: 'A0' },
    { id: 'GPIO2', label: 'A1', type: 'adc', gpio: 2, adc: 1, arduinoName: 'A1' },
    { id: 'GPIO3', label: 'A2', type: 'adc', gpio: 3, adc: 2, arduinoName: 'A2' },
    { id: 'GPIO4', label: 'A3', type: 'adc', gpio: 4, adc: 3, arduinoName: 'A3' },
    { id: 'GPIO11', label: 'A4/SDA', type: 'i2c_sda', gpio: 11, adc: 10, arduinoName: 'A4' },
    { id: 'GPIO12', label: 'A5/SCL', type: 'i2c_scl', gpio: 12, adc: 11, arduinoName: 'A5' },
    { id: 'GPIO13', label: 'A6', type: 'adc', gpio: 13, adc: 12, arduinoName: 'A6' },
    { id: 'GPIO14', label: 'A7', type: 'adc', gpio: 14, adc: 13, arduinoName: 'A7' },
    { id: 'VBUS', label: 'VBUS', type: 'vcc' },
    { id: 'BOOT1', label: 'BOOT1', type: 'passive' },
    { id: 'GND', label: 'GND', type: 'gnd' },
    { id: 'VIN', label: 'VIN', type: 'vcc' },
  ],
  [
    { id: 'GPIO47', label: 'D12/CIPO', type: 'spi_miso', gpio: 47, arduinoName: 'D12' },
    { id: 'GPIO38', label: 'D11/COPI', type: 'spi_mosi', gpio: 38, arduinoName: 'D11' },
    { id: 'GPIO21', label: 'D10/CS', type: 'spi_cs', gpio: 21, arduinoName: 'D10' },
    { id: 'GPIO18', label: 'D9', type: 'gpio', gpio: 18, arduinoName: 'D9' },
    { id: 'GPIO17', label: 'D8', type: 'gpio', gpio: 17, arduinoName: 'D8' },
    { id: 'GPIO10', label: 'D7', type: 'gpio', gpio: 10, arduinoName: 'D7' },
    { id: 'GPIO9', label: 'D6', type: 'gpio', gpio: 9, arduinoName: 'D6' },
    { id: 'GPIO8', label: 'D5', type: 'gpio', gpio: 8, arduinoName: 'D5' },
    { id: 'GPIO7', label: 'D4', type: 'gpio', gpio: 7, arduinoName: 'D4' },
    { id: 'GPIO6', label: 'D3', type: 'gpio', gpio: 6, arduinoName: 'D3' },
    { id: 'GPIO5', label: 'D2', type: 'gpio', gpio: 5, arduinoName: 'D2' },
    { id: 'GND2', label: 'GND', type: 'gnd' },
    { id: 'RST', label: 'RST', type: 'passive' },
    { id: 'GPIO44', label: 'D0/RX', type: 'uart_rx', gpio: 44, arduinoName: 'D0' },
    { id: 'GPIO43', label: 'D1/TX', type: 'uart_tx', gpio: 43, arduinoName: 'D1' },
  ],
  36,
  18
);

/** WCH CH32V003F4P6 TSSOP20 (CH32V003DS0 V1.8 section 2.1/2.2, opened 2026-11-27). The number in gpio is the openwch arduino_core_ch32 digitalPin[] index (D0 PA1, D1 PA2, D2-D5 PC0-PC3, D6 PC4, D7-D9 PC5-PC7, D10 PD0, D11 PD1, D12 PD2, D13 PD3, D14 PD4, D15 PD5, D16 PD6, D17 PD7). FT (5 V tolerant) pins: PC1, PC2, PC5, PC6. */
const ch32v003Layout = dualHeaderPins(
  [
    { id: 'PD4', label: '1 PD4/A7', type: 'adc', gpio: 14, adc: 7, arduinoName: 'A7' },
    { id: 'PD5', label: '2 PD5/UTX/A5', type: 'uart_tx', gpio: 15, adc: 5, arduinoName: 'A5' },
    { id: 'PD6', label: '3 PD6/URX/A6', type: 'uart_rx', gpio: 16, adc: 6, arduinoName: 'A6' },
    { id: 'PD7', label: '4 PD7/NRST', type: 'gpio', gpio: 17, strappingNote: 'NRST after reset; a GPIO only when reconfigured' },
    { id: 'PA1', label: '5 PA1/A1', type: 'adc', gpio: 0, adc: 1, arduinoName: 'A1' },
    { id: 'PA2', label: '6 PA2/A0', type: 'adc', gpio: 1, adc: 0, arduinoName: 'A0' },
    { id: 'VSS', label: '7 VSS', type: 'gnd' },
    { id: 'PD0', label: '8 PD0/T1CH1N', type: 'gpio', gpio: 10 },
    { id: 'VDD', label: '9 VDD', type: 'vcc' },
    { id: 'PC0', label: '10 PC0/T2CH3', type: 'gpio', gpio: 2 },
  ],
  [
    { id: 'PD3', label: '20 PD3/A4', type: 'adc', gpio: 13, adc: 4, arduinoName: 'A4' },
    { id: 'PD2', label: '19 PD2/A3', type: 'adc', gpio: 12, adc: 3, arduinoName: 'A3' },
    { id: 'PD1', label: '18 PD1/SWIO', type: 'gpio', gpio: 11 },
    { id: 'PC7', label: '17 PC7/MISO', type: 'spi_miso', gpio: 9 },
    { id: 'PC6', label: '16 PC6/MOSI', type: 'spi_mosi', gpio: 8, fiveVoltTolerant: true },
    { id: 'PC5', label: '15 PC5/SCK', type: 'spi_sck', gpio: 7, fiveVoltTolerant: true },
    { id: 'PC4', label: '14 PC4/A2', type: 'adc', gpio: 6, adc: 2, arduinoName: 'A2' },
    { id: 'PC3', label: '13 PC3/T1CH3', type: 'pwm', gpio: 5 },
    { id: 'PC2', label: '12 PC2/SCL', type: 'i2c_scl', gpio: 4, fiveVoltTolerant: true },
    { id: 'PC1', label: '11 PC1/SDA', type: 'i2c_sda', gpio: 3, fiveVoltTolerant: true },
  ],
  36,
  18
);

/**
 * NodeMCU DevKit v1.0: headers J1 and J2, 15 pins each in schematic order (page 5, nodemcu/nodemcu-devkit-v1.0 NODEMCU_DEVKIT_V1.0.PDF).
 * The SD_D1, SD_CMD, SD_D0, SD_CLK flash pins have no GPIO numbers on the schematic, so they are passive.
 */
const esp8266Layout = dualHeaderPins(
  [
    { id: 'A0', label: 'A0/ADC0', type: 'adc', gpio: 17, adc: 0 },
    { id: 'ADC', label: 'ADC', type: 'passive' },
    { id: 'RSV', label: 'RSV', type: 'passive' },
    { id: 'GPIO10', label: 'D12/SD3/G10', type: 'gpio', gpio: 10, strappingNote: 'SDIO_DATA_3 / SPIWP (ESP8266EX datasheet Tables 4-1 and 4-2): GPIO6 to GPIO11 are the SDIO/SPI lines. The flash chip sits on these lines (UNVERIFIED in this repo), so driving GPIO10 can crash the module. Do not use it as plain I/O.' },
    { id: 'GPIO9', label: 'D11/SD2/G9', type: 'gpio', gpio: 9, strappingNote: 'SDIO_DATA_2 / SPIHD (ESP8266EX datasheet Tables 4-1 and 4-2): GPIO6 to GPIO11 are the SDIO/SPI lines. The flash chip sits on these lines (UNVERIFIED in this repo), so driving GPIO9 can crash the module. Do not use it as plain I/O.' },
    { id: 'SD1', label: 'SD1', type: 'passive' },
    { id: 'CMD', label: 'CMD', type: 'passive' },
    { id: 'SD0', label: 'SD0', type: 'passive' },
    { id: 'CLK', label: 'CLK', type: 'passive' },
    { id: 'GND', label: 'GND', type: 'gnd' },
    { id: '3V3', label: '3V3', type: 'vcc' },
    { id: 'EN', label: 'EN', type: 'passive' },
    { id: 'RST', label: 'RST', type: 'passive' },
    { id: 'GND2', label: 'GND', type: 'gnd' },
    { id: 'VIN', label: 'VIN/5V', type: 'vcc' },
  ],
  [
    { id: 'GPIO16', label: 'D0/G16', type: 'gpio', gpio: 16, strappingNote: 'Shares pin 8 (XPD_DCDC) with deep-sleep wake-up: connect GPIO16 to RST for timed wake (datasheet Table 2-1). The ESP8266 Arduino core reference says pin interrupts work on any GPIO except GPIO16 (software PWM works on pins 0 to 16, so PWM is not a limit); that is not modelled or checked in this repo.' },
    { id: 'GPIO5', label: 'D1/G5 SCL', type: 'i2c_scl', gpio: 5 },
    { id: 'GPIO4', label: 'D2/G4 SDA', type: 'i2c_sda', gpio: 4 },
    { id: 'GPIO0', label: 'D3/G0', type: 'gpio', gpio: 0, strappingNote: 'Boot strapping pin' },
    { id: 'GPIO2', label: 'D4/G2 LED', type: 'gpio', gpio: 2, strappingNote: 'Boot strapping pin' },
    { id: '3V3_2', label: '3V3', type: 'vcc' },
    { id: 'GND3', label: 'GND', type: 'gnd' },
    { id: 'GPIO14', label: 'D5/G14 SCK', type: 'spi_sck', gpio: 14 },
    { id: 'GPIO12', label: 'D6/G12 MISO', type: 'spi_miso', gpio: 12 },
    { id: 'GPIO13', label: 'D7/G13 MOSI', type: 'spi_mosi', gpio: 13 },
    { id: 'GPIO15', label: 'D8/G15 CS', type: 'spi_cs', gpio: 15, strappingNote: 'Boot strapping pin: must stay LOW on every boot, reset and wakeup' },
    { id: 'GPIO3', label: 'D9/RX/G3', type: 'uart_rx', gpio: 3 },
    { id: 'GPIO1', label: 'D10/TX/G1', type: 'uart_tx', gpio: 1 },
    { id: 'GND4', label: 'GND', type: 'gnd' },
    { id: '3V3_3', label: '3V3', type: 'vcc' },
  ],
  36,
  18
);

/** WEMOS D1 mini: 2 x 8 header, schematic V3.0.0 P1 (RST A0 D0 D5 D6 D7 D8 3V3 / TX RX D1 D2 D3 D4 GND 5V). The 5V pin keeps the id VIN so saved wires stay connected. */
const d1MiniLayout = dualHeaderPins(
  [
    { id: 'RST', label: 'RST', type: 'passive' },
    { id: 'A0', label: 'A0/ADC0', type: 'adc', gpio: 17, adc: 0 },
    { id: 'GPIO16', label: 'D0/G16', type: 'gpio', gpio: 16 },
    { id: 'GPIO14', label: 'D5/G14 SCK', type: 'spi_sck', gpio: 14 },
    { id: 'GPIO12', label: 'D6/G12 MISO', type: 'spi_miso', gpio: 12 },
    { id: 'GPIO13', label: 'D7/G13 MOSI', type: 'spi_mosi', gpio: 13 },
    { id: 'GPIO15', label: 'D8/G15 CS', type: 'spi_cs', gpio: 15 },
    { id: '3V3', label: '3V3', type: 'vcc' },
  ],
  [
    { id: 'GPIO1', label: 'TX/G1', type: 'uart_tx', gpio: 1 },
    { id: 'GPIO3', label: 'RX/G3', type: 'uart_rx', gpio: 3 },
    { id: 'GPIO5', label: 'D1/G5 SCL', type: 'i2c_scl', gpio: 5 },
    { id: 'GPIO4', label: 'D2/G4 SDA', type: 'i2c_sda', gpio: 4 },
    { id: 'GPIO0', label: 'D3/G0', type: 'gpio', gpio: 0, strappingNote: 'Boot strapping pin' },
    { id: 'GPIO2', label: 'D4/G2 LED', type: 'gpio', gpio: 2, strappingNote: 'Boot strapping pin' },
    { id: 'GND', label: 'GND', type: 'gnd' },
    { id: 'VIN', label: '5V', type: 'vcc' },
  ],
  36,
  18
);

/** LOLIN32 v1.0.0, schematic headers P2 (16) and P3 (20). Ids follow the generic ESP32 ids (GPIOn, VP, VN, EN, VIN for the 5V pin); repeated supply pins get _2/_3 or a number. */
const lolin32Layout = dualHeaderPins(
  [
    { id: '3V3', label: '3V3', type: 'vcc' },
    { id: 'EN', label: 'EN', type: 'passive' },
    { id: 'VP', label: 'VP/GPIO36', type: 'adc', gpio: 36, adc: 0, inputOnly: true },
    { id: 'VN', label: 'VN/GPIO39', type: 'adc', gpio: 39, adc: 3, inputOnly: true },
    { id: 'GPIO32', label: 'G32/ADC4', type: 'adc', gpio: 32, adc: 4 },
    { id: 'GPIO33', label: 'G33/ADC5', type: 'adc', gpio: 33, adc: 5 },
    { id: 'GPIO34', label: 'G34 (In)', type: 'adc', gpio: 34, adc: 6, inputOnly: true },
    { id: 'GPIO35', label: 'G35 (In)', type: 'adc', gpio: 35, adc: 7, inputOnly: true },
    { id: 'GPIO25', label: 'G25/DAC1', type: 'gpio', gpio: 25, adc: 18 },
    { id: 'GPIO26', label: 'G26/DAC2', type: 'gpio', gpio: 26, adc: 19 },
    { id: 'GPIO27', label: 'G27', type: 'gpio', gpio: 27, adc: 17 },
    { id: 'GPIO14', label: 'G14', type: 'gpio', gpio: 14, adc: 16 },
    { id: 'GPIO12', label: 'G12 (Boot)', type: 'gpio', gpio: 12, adc: 15, strappingNote: 'MTDI strapping pin: avoid pull-up at boot' },
    { id: 'GPIO13', label: 'G13', type: 'gpio', gpio: 13, adc: 14 },
    { id: 'VIN', label: '5V', type: 'vcc' },
    { id: 'GND', label: 'GND', type: 'gnd' },
  ],
  [
    { id: 'GND2', label: 'GND', type: 'gnd' },
    { id: 'GPIO1', label: 'TX0/G1', type: 'uart_tx', gpio: 1 },
    { id: 'GPIO3', label: 'RX0/G3', type: 'uart_rx', gpio: 3 },
    { id: '3V3_2', label: '3V3', type: 'vcc' },
    { id: 'GPIO22', label: 'G22/SCL', type: 'i2c_scl', gpio: 22 },
    { id: 'GPIO21', label: 'G21/SDA', type: 'i2c_sda', gpio: 21 },
    { id: 'GND3', label: 'GND', type: 'gnd' },
    { id: 'GND4', label: 'GND', type: 'gnd' },
    { id: 'GPIO19', label: 'G19/MISO', type: 'spi_miso', gpio: 19 },
    { id: 'GPIO23', label: 'G23/MOSI', type: 'spi_mosi', gpio: 23 },
    { id: 'GPIO18', label: 'G18/SCK', type: 'spi_sck', gpio: 18 },
    { id: 'GPIO5', label: 'G5/CS (LED)', type: 'spi_cs', gpio: 5, strappingNote: 'Strapping pin (SDIO timing); the on-board LED is on this pin (lights when LOW)' },
    { id: '3V3_3', label: '3V3', type: 'vcc' },
    { id: 'GPIO17', label: 'G17/TX2', type: 'uart_tx', gpio: 17 },
    { id: 'GPIO16', label: 'G16/RX2', type: 'uart_rx', gpio: 16 },
    { id: 'GPIO4', label: 'G4', type: 'gpio', gpio: 4, adc: 10 },
    { id: 'GPIO0', label: 'G0 (Boot)', type: 'gpio', gpio: 0, adc: 11, strappingNote: 'Strapping pin: LOW at reset selects UART download' },
    { id: 'GND5', label: 'GND', type: 'gnd' },
    { id: 'GPIO2', label: 'G2', type: 'gpio', gpio: 2, adc: 12, strappingNote: 'Strapping pin: LOW for UART download' },
    { id: 'GPIO15', label: 'G15', type: 'gpio', gpio: 15, adc: 13, strappingNote: 'Strapping pin: controls boot ROM log' },
  ],
  36,
  17
);

/** LOLIN32 Lite. UNVERIFIED: the pin set (third-party espboards.dev list) and the order (no vendor schematic found). Bus pins follow the arduino-esp32 variant (SDA 19, SCL 23, SS 5, MOSI 23, MISO 19, SCK 18, LED 22). */
const lolin32LiteLayout = dualHeaderPins(
  [
    { id: 'GND', label: 'GND', type: 'gnd' },
    { id: '3V3', label: '3V3', type: 'vcc' },
    { id: 'GPIO0', label: 'G0 (Boot)', type: 'gpio', gpio: 0, adc: 11, strappingNote: 'Strapping pin: LOW at reset selects UART download' },
    { id: 'GPIO2', label: 'G2', type: 'gpio', gpio: 2, adc: 12, strappingNote: 'Strapping pin: LOW for UART download' },
    { id: 'GPIO4', label: 'G4', type: 'gpio', gpio: 4, adc: 10 },
    { id: 'GPIO5', label: 'G5/SS', type: 'spi_cs', gpio: 5, strappingNote: 'Strapping pin (SDIO timing)' },
    { id: 'GPIO12', label: 'G12 (Boot)', type: 'gpio', gpio: 12, adc: 15, strappingNote: 'MTDI strapping pin: avoid pull-up at boot' },
    { id: 'GPIO13', label: 'G13', type: 'gpio', gpio: 13, adc: 14 },
    { id: 'GPIO14', label: 'G14', type: 'gpio', gpio: 14, adc: 16 },
    { id: 'GPIO15', label: 'G15', type: 'gpio', gpio: 15, adc: 13, strappingNote: 'Strapping pin: controls boot ROM log' },
    { id: 'GPIO16', label: 'G16', type: 'gpio', gpio: 16 },
    { id: 'GPIO17', label: 'G17', type: 'gpio', gpio: 17 },
    { id: 'GPIO18', label: 'G18/SCK', type: 'spi_sck', gpio: 18 },
  ],
  [
    { id: 'GPIO19', label: 'G19/SDA/MISO', type: 'i2c_sda', gpio: 19 },
    { id: 'GPIO22', label: 'G22 (LED)', type: 'gpio', gpio: 22 },
    { id: 'GPIO23', label: 'G23/SCL/MOSI', type: 'i2c_scl', gpio: 23 },
    { id: 'GPIO25', label: 'G25/DAC1', type: 'gpio', gpio: 25, adc: 18 },
    { id: 'GPIO26', label: 'G26/DAC2', type: 'gpio', gpio: 26, adc: 19 },
    { id: 'GPIO27', label: 'G27', type: 'gpio', gpio: 27, adc: 17 },
    { id: 'GPIO32', label: 'G32/ADC4', type: 'adc', gpio: 32, adc: 4 },
    { id: 'GPIO33', label: 'G33/ADC5', type: 'adc', gpio: 33, adc: 5 },
    { id: 'EN', label: 'EN', type: 'passive' },
    { id: 'GPIO34', label: 'G34 (In)', type: 'adc', gpio: 34, adc: 6, inputOnly: true },
    { id: 'GPIO35', label: 'G35 (In)', type: 'adc', gpio: 35, adc: 7, inputOnly: true },
    { id: 'VP', label: 'VP/GPIO36', type: 'adc', gpio: 36, adc: 0, inputOnly: true },
    { id: 'VN', label: 'VN/GPIO39', type: 'adc', gpio: 39, adc: 3, inputOnly: true },
  ],
  36,
  17
);

/** ESP32-C3-DevKitM-1: header tables J1 (left) and J3 (right). Bus pins follow the arduino-esp32 esp32c3 variant. */
const esp32C3DevKitLayout = dualHeaderPins(
  [
    { id: 'GND', label: 'GND', type: 'gnd' },
    { id: '3V3', label: '3V3', type: 'vcc' },
    { id: '3V3_2', label: '3V3', type: 'vcc' },
    { id: 'GPIO2', label: 'GPIO2/A2', type: 'gpio', gpio: 2, adc: 2, strappingNote: 'Boot mode strapping pin' },
    { id: 'GPIO3', label: 'GPIO3/A3', type: 'adc', gpio: 3, adc: 3 },
    { id: 'GND2', label: 'GND', type: 'gnd' },
    { id: 'EN', label: 'RST/EN', type: 'passive' },
    { id: 'GND3', label: 'GND', type: 'gnd' },
    { id: 'GPIO0', label: 'GPIO0/A0', type: 'adc', gpio: 0, adc: 0 },
    { id: 'GPIO1', label: 'GPIO1/A1', type: 'adc', gpio: 1, adc: 1 },
    { id: 'GPIO10', label: 'GPIO10', type: 'gpio', gpio: 10 },
    { id: 'GND4', label: 'GND', type: 'gnd' },
    { id: '5V', label: '5V', type: 'vcc' },
    { id: '5V_2', label: '5V', type: 'vcc' },
    { id: 'GND5', label: 'GND', type: 'gnd' },
  ],
  [
    { id: 'GND6', label: 'GND', type: 'gnd' },
    { id: 'GPIO21', label: 'TX/G21', type: 'uart_tx', gpio: 21 },
    { id: 'GPIO20', label: 'RX/G20', type: 'uart_rx', gpio: 20 },
    { id: 'GND7', label: 'GND', type: 'gnd' },
    { id: 'GPIO9', label: 'GPIO9/BOOT/SCL', type: 'i2c_scl', gpio: 9, strappingNote: 'LOW enters download mode' },
    { id: 'GPIO8', label: 'GPIO8/SDA/LED', type: 'i2c_sda', gpio: 8, strappingNote: 'Must not be pulled LOW at boot' },
    { id: 'GND8', label: 'GND', type: 'gnd' },
    { id: 'GPIO7', label: 'GPIO7/CS', type: 'spi_cs', gpio: 7 },
    { id: 'GPIO6', label: 'GPIO6/MOSI', type: 'spi_mosi', gpio: 6 },
    { id: 'GPIO5', label: 'GPIO5/MISO', type: 'spi_miso', gpio: 5, adc: 10 },
    { id: 'GPIO4', label: 'GPIO4/SCK', type: 'spi_sck', gpio: 4, adc: 4 },
    { id: 'GND9', label: 'GND', type: 'gnd' },
    { id: 'GPIO18', label: 'GPIO18/D-', type: 'gpio', gpio: 18 },
    { id: 'GPIO19', label: 'GPIO19/D+', type: 'gpio', gpio: 19 },
    { id: 'GND10', label: 'GND', type: 'gnd' },
  ],
  36,
  17
);

/** ESP32-C3 SuperMini (V1601 silkscreen, NuttX page): row "5V G 3.3 4 3 2 1 0" and row "5 6 7 8 9 10 20 21". Not an Espressif board. Bus pins follow the arduino-esp32 nologo_esp32c3_super_mini variant. */
const esp32C3SuperMiniLayout = dualHeaderPins(
  [
    { id: '5V', label: '5V', type: 'vcc' },
    { id: 'GND', label: 'GND', type: 'gnd' },
    { id: '3V3', label: '3V3', type: 'vcc' },
    { id: 'GPIO4', label: 'GPIO4/SCK', type: 'spi_sck', gpio: 4, adc: 4 },
    { id: 'GPIO3', label: 'GPIO3/A3', type: 'adc', gpio: 3, adc: 3 },
    { id: 'GPIO2', label: 'GPIO2/A2', type: 'gpio', gpio: 2, adc: 2, strappingNote: 'Boot mode strapping pin' },
    { id: 'GPIO1', label: 'GPIO1/A1', type: 'adc', gpio: 1, adc: 1 },
    { id: 'GPIO0', label: 'GPIO0/A0', type: 'adc', gpio: 0, adc: 0 },
  ],
  [
    { id: 'GPIO5', label: 'GPIO5/MISO', type: 'spi_miso', gpio: 5, adc: 10 },
    { id: 'GPIO6', label: 'GPIO6/MOSI', type: 'spi_mosi', gpio: 6 },
    { id: 'GPIO7', label: 'GPIO7/CS', type: 'spi_cs', gpio: 7 },
    { id: 'GPIO8', label: 'GPIO8/SDA/LED', type: 'i2c_sda', gpio: 8, strappingNote: 'Must not be pulled LOW at boot' },
    { id: 'GPIO9', label: 'GPIO9/BOOT/SCL', type: 'i2c_scl', gpio: 9, strappingNote: 'LOW enters download mode' },
    { id: 'GPIO10', label: 'GPIO10', type: 'gpio', gpio: 10 },
    { id: 'GPIO20', label: 'RX/G20', type: 'uart_rx', gpio: 20 },
    { id: 'GPIO21', label: 'TX/G21', type: 'uart_tx', gpio: 21 },
  ],
  36,
  18
);

/** ESP32-C6-DevKitC-1 (v1.1 and v1.2 share the header): J1 (left) and J3 (right), the NC row 16 of each is omitted. Bus pins follow the arduino-esp32 esp32c6 variant. */
const esp32C6DevKitLayout = dualHeaderPins(
  [
    { id: '3V3', label: '3V3', type: 'vcc' },
    { id: 'EN', label: 'RST/EN', type: 'passive' },
    { id: 'GPIO4', label: 'GPIO4', type: 'adc', gpio: 4, adc: 4, strappingNote: 'Strapping pin (MTMS)' },
    { id: 'GPIO5', label: 'GPIO5', type: 'adc', gpio: 5, adc: 5, strappingNote: 'Strapping pin (MTDI)' },
    { id: 'GPIO6', label: 'GPIO6', type: 'adc', gpio: 6, adc: 6 },
    { id: 'GPIO7', label: 'GPIO7', type: 'gpio', gpio: 7 },
    { id: 'GPIO0', label: 'GPIO0/A0', type: 'adc', gpio: 0, adc: 0 },
    { id: 'GPIO1', label: 'GPIO1/A1', type: 'adc', gpio: 1, adc: 1 },
    { id: 'GPIO8', label: 'GPIO8/LED', type: 'gpio', gpio: 8, strappingNote: 'Strapping pin (also drives the RGB LED)' },
    { id: 'GPIO10', label: 'GPIO10', type: 'gpio', gpio: 10 },
    { id: 'GPIO11', label: 'GPIO11', type: 'gpio', gpio: 11 },
    { id: 'GPIO2', label: 'GPIO2/A2', type: 'adc', gpio: 2, adc: 2 },
    { id: 'GPIO3', label: 'GPIO3/A3', type: 'adc', gpio: 3, adc: 3 },
    { id: '5V', label: '5V', type: 'vcc' },
    { id: 'GND', label: 'GND', type: 'gnd' },
  ],
  [
    { id: 'GND2', label: 'GND', type: 'gnd' },
    { id: 'GPIO16', label: 'TX/G16', type: 'uart_tx', gpio: 16 },
    { id: 'GPIO17', label: 'RX/G17', type: 'uart_rx', gpio: 17 },
    { id: 'GPIO15', label: 'GPIO15', type: 'gpio', gpio: 15, strappingNote: 'Strapping pin' },
    { id: 'GPIO23', label: 'GPIO23/SDA', type: 'i2c_sda', gpio: 23 },
    { id: 'GPIO22', label: 'GPIO22/SCL', type: 'i2c_scl', gpio: 22 },
    { id: 'GPIO21', label: 'GPIO21/SCK', type: 'spi_sck', gpio: 21 },
    { id: 'GPIO20', label: 'GPIO20/MISO', type: 'spi_miso', gpio: 20 },
    { id: 'GPIO19', label: 'GPIO19/MOSI', type: 'spi_mosi', gpio: 19 },
    { id: 'GPIO18', label: 'GPIO18/CS', type: 'spi_cs', gpio: 18 },
    { id: 'GPIO9', label: 'GPIO9/BOOT', type: 'gpio', gpio: 9, strappingNote: 'Strapping pin: LOW enters download mode' },
    { id: 'GND3', label: 'GND', type: 'gnd' },
    { id: 'GPIO13', label: 'GPIO13/D+', type: 'gpio', gpio: 13 },
    { id: 'GPIO12', label: 'GPIO12/D-', type: 'gpio', gpio: 12 },
    { id: 'GND4', label: 'GND', type: 'gnd' },
  ],
  36,
  17
);

/** ESP32-H2-DevKitM-1: J1 (left, the NC row 11 is omitted) and J3 (right). Bus pins follow the arduino-esp32 esp32h2 variant. SPI CS GPIO0 is a plain pin here (a pin has one type). */
const esp32H2DevKitLayout = dualHeaderPins(
  [
    { id: '3V3', label: '3V3', type: 'vcc' },
    { id: 'EN', label: 'RST/EN', type: 'passive' },
    { id: 'GPIO0', label: 'GPIO0', type: 'gpio', gpio: 0 },
    { id: 'GPIO1', label: 'GPIO1/A0', type: 'adc', gpio: 1, adc: 0 },
    { id: 'GPIO2', label: 'GPIO2/A1', type: 'adc', gpio: 2, adc: 1 },
    { id: 'GPIO3', label: 'GPIO3/A2', type: 'adc', gpio: 3, adc: 2 },
    { id: 'GPIO13', label: 'GPIO13/32K_P', type: 'gpio', gpio: 13 },
    { id: 'GPIO14', label: 'GPIO14/32K_N', type: 'gpio', gpio: 14 },
    { id: 'GPIO4', label: 'GPIO4/A3', type: 'adc', gpio: 4, adc: 3 },
    { id: 'GPIO5', label: 'GPIO5/A4', type: 'adc', gpio: 5, adc: 4 },
    { id: 'VBAT', label: 'VBAT', type: 'passive' },
    { id: 'GND', label: 'GND', type: 'gnd' },
    { id: '5V', label: '5V', type: 'vcc' },
    { id: 'GND2', label: 'GND', type: 'gnd' },
  ],
  [
    { id: 'GND3', label: 'GND', type: 'gnd' },
    { id: 'GPIO24', label: 'TX/G24', type: 'uart_tx', gpio: 24 },
    { id: 'GPIO23', label: 'RX/G23', type: 'uart_rx', gpio: 23 },
    { id: 'GPIO10', label: 'GPIO10/SCK', type: 'spi_sck', gpio: 10 },
    { id: 'GPIO11', label: 'GPIO11/MISO', type: 'spi_miso', gpio: 11 },
    { id: 'GPIO25', label: 'GPIO25/MOSI', type: 'spi_mosi', gpio: 25, strappingNote: 'Strapping pin (JTAG source select at reset; floating by default)' },
    { id: 'GPIO12', label: 'GPIO12/SDA', type: 'i2c_sda', gpio: 12 },
    { id: 'GPIO8', label: 'GPIO8/LED', type: 'gpio', gpio: 8, strappingNote: 'Strapping pin (also drives the RGB LED)' },
    { id: 'GPIO22', label: 'GPIO22/SCL', type: 'i2c_scl', gpio: 22 },
    { id: 'GND4', label: 'GND', type: 'gnd' },
    { id: 'GPIO9', label: 'GPIO9/BOOT', type: 'gpio', gpio: 9, strappingNote: 'Strapping pin: LOW enters download mode' },
    { id: 'GND5', label: 'GND', type: 'gnd' },
    { id: 'GPIO27', label: 'GPIO27/D+', type: 'gpio', gpio: 27 },
    { id: 'GPIO26', label: 'GPIO26/D-', type: 'gpio', gpio: 26 },
    { id: 'GND6', label: 'GND', type: 'gnd' },
  ],
  36,
  17
);

/** M5Stack Core (Basic) M-Bus, docs table: left column = odd pins 1..29, right column = even pins 2..30. The 5V pin keeps the id VIN, G36 keeps the id VP. LCD, TF card and button GPIOs are not on the bus. */
const m5coreLayout = dualHeaderPins(
  [
    { id: 'GND', label: 'GND', type: 'gnd' },
    { id: 'GND2', label: 'GND', type: 'gnd' },
    { id: 'GND3', label: 'GND', type: 'gnd' },
    { id: 'GPIO23', label: 'G23/MOSI', type: 'spi_mosi', gpio: 23 },
    { id: 'GPIO19', label: 'G19/MISO', type: 'spi_miso', gpio: 19 },
    { id: 'GPIO18', label: 'G18/SCK', type: 'spi_sck', gpio: 18 },
    { id: 'GPIO3', label: 'RX0/G3', type: 'uart_rx', gpio: 3 },
    { id: 'GPIO16', label: 'G16/RX2', type: 'uart_rx', gpio: 16 },
    { id: 'GPIO21', label: 'G21/SDA', type: 'i2c_sda', gpio: 21 },
    { id: 'GPIO2', label: 'G2', type: 'gpio', gpio: 2, strappingNote: 'Strapping pin: LOW for UART download' },
    { id: 'GPIO12', label: 'G12/I2S_SK (Boot)', type: 'gpio', gpio: 12, strappingNote: 'MTDI strapping pin: avoid pull-up at boot' },
    { id: 'GPIO15', label: 'G15/I2S_OUT', type: 'gpio', gpio: 15, strappingNote: 'Strapping pin: controls boot ROM log' },
    { id: 'HPWR', label: 'HPWR', type: 'passive' },
    { id: 'HPWR2', label: 'HPWR', type: 'passive' },
    { id: 'HPWR3', label: 'HPWR', type: 'passive' },
  ],
  [
    { id: 'GPIO35', label: 'G35 (ADC)', type: 'adc', gpio: 35, adc: 7, inputOnly: true },
    { id: 'VP', label: 'G36 (ADC)', type: 'adc', gpio: 36, adc: 0, inputOnly: true },
    { id: 'EN', label: 'EN/RST', type: 'passive' },
    { id: 'GPIO25', label: 'G25/DAC1', type: 'gpio', gpio: 25 },
    { id: 'GPIO26', label: 'G26/DAC2', type: 'gpio', gpio: 26 },
    { id: '3V3', label: '3V3', type: 'vcc' },
    { id: 'GPIO1', label: 'TX0/G1', type: 'uart_tx', gpio: 1 },
    { id: 'GPIO17', label: 'G17/TX2', type: 'uart_tx', gpio: 17 },
    { id: 'GPIO22', label: 'G22/SCL', type: 'i2c_scl', gpio: 22 },
    { id: 'GPIO5', label: 'G5', type: 'gpio', gpio: 5, strappingNote: 'Strapping pin (SDIO timing)' },
    { id: 'GPIO13', label: 'G13/I2S_WS', type: 'gpio', gpio: 13 },
    { id: 'GPIO0', label: 'G0/I2S_MK (Boot)', type: 'gpio', gpio: 0, strappingNote: 'Strapping pin: LOW at reset selects UART download' },
    { id: 'GPIO34', label: 'G34/I2S_IN (In)', type: 'adc', gpio: 34, adc: 6, inputOnly: true },
    { id: 'VIN', label: '5V', type: 'vcc' },
    { id: 'BAT', label: 'BAT', type: 'passive' },
  ],
  36,
  17
);

/** ESP32-S2-Saola-1 (first and only documented revision): tables J2 (left, 21) and J3 (right, 21). Bus pins follow the arduino-esp32 esp32s2 variant (SDA 8, SCL 9, SS 34, MOSI 35, MISO 37, SCK 36). GPIO1..10 are ADC1 channels 0..9, GPIO11..20 are ADC2 channels 0..9. */
const esp32S2SaolaLayout = dualHeaderPins(
  [
    { id: '3V3', label: '3V3', type: 'vcc' },
    { id: 'GPIO0', label: 'GPIO0/BOOT', type: 'gpio', gpio: 0, strappingNote: 'Boot button strapping pin' },
    { id: 'GPIO1', label: 'GPIO1', type: 'adc', gpio: 1, adc: 0 },
    { id: 'GPIO2', label: 'GPIO2', type: 'adc', gpio: 2, adc: 1 },
    { id: 'GPIO3', label: 'GPIO3', type: 'adc', gpio: 3, adc: 2 },
    { id: 'GPIO4', label: 'GPIO4', type: 'adc', gpio: 4, adc: 3 },
    { id: 'GPIO5', label: 'GPIO5', type: 'adc', gpio: 5, adc: 4 },
    { id: 'GPIO6', label: 'GPIO6', type: 'adc', gpio: 6, adc: 5 },
    { id: 'GPIO7', label: 'GPIO7', type: 'adc', gpio: 7, adc: 6 },
    { id: 'GPIO8', label: 'GPIO8/SDA', type: 'i2c_sda', gpio: 8, adc: 7 },
    { id: 'GPIO9', label: 'GPIO9/SCL', type: 'i2c_scl', gpio: 9, adc: 8 },
    { id: 'GPIO10', label: 'GPIO10', type: 'adc', gpio: 10, adc: 9 },
    { id: 'GPIO11', label: 'GPIO11', type: 'adc', gpio: 11, adc: 10 },
    { id: 'GPIO12', label: 'GPIO12', type: 'adc', gpio: 12, adc: 11 },
    { id: 'GPIO13', label: 'GPIO13', type: 'adc', gpio: 13, adc: 12 },
    { id: 'GPIO14', label: 'GPIO14', type: 'adc', gpio: 14, adc: 13 },
    { id: 'GPIO15', label: 'GPIO15', type: 'adc', gpio: 15, adc: 14 },
    { id: 'GPIO16', label: 'GPIO16', type: 'adc', gpio: 16, adc: 15 },
    { id: 'GPIO17', label: 'GPIO17', type: 'adc', gpio: 17, adc: 16 },
    { id: '5V', label: '5V', type: 'vcc' },
    { id: 'GND', label: 'GND', type: 'gnd' },
  ],
  [
    { id: 'GND2', label: 'GND', type: 'gnd' },
    { id: 'RST', label: 'RST', type: 'passive' },
    { id: 'GPIO46', label: 'GPIO46', type: 'gpio', gpio: 46, inputOnly: true, strappingNote: 'Strapping pin (input only)' },
    { id: 'GPIO45', label: 'GPIO45', type: 'gpio', gpio: 45, strappingNote: 'VDD_SPI voltage strapping pin' },
    { id: 'RX', label: 'RX/G44', type: 'uart_rx', gpio: 44 },
    { id: 'TX', label: 'TX/G43', type: 'uart_tx', gpio: 43 },
    { id: 'GPIO42', label: 'GPIO42/MTMS', type: 'gpio', gpio: 42 },
    { id: 'GPIO41', label: 'GPIO41/MTDI', type: 'gpio', gpio: 41 },
    { id: 'GPIO40', label: 'GPIO40/MTDO', type: 'gpio', gpio: 40 },
    { id: 'GPIO39', label: 'GPIO39/MTCK', type: 'gpio', gpio: 39 },
    { id: 'GPIO38', label: 'GPIO38', type: 'gpio', gpio: 38 },
    { id: 'GPIO37', label: 'GPIO37/MISO', type: 'spi_miso', gpio: 37 },
    { id: 'GPIO36', label: 'GPIO36/SCK', type: 'spi_sck', gpio: 36 },
    { id: 'GPIO35', label: 'GPIO35/MOSI', type: 'spi_mosi', gpio: 35 },
    { id: 'GPIO34', label: 'GPIO34/CS', type: 'spi_cs', gpio: 34 },
    { id: 'GPIO33', label: 'GPIO33', type: 'gpio', gpio: 33 },
    { id: 'GPIO26', label: 'GPIO26', type: 'gpio', gpio: 26 },
    { id: 'GPIO21', label: 'GPIO21', type: 'gpio', gpio: 21 },
    { id: 'GPIO20', label: 'GPIO20/D+', type: 'adc', gpio: 20, adc: 19 },
    { id: 'GPIO19', label: 'GPIO19/D-', type: 'adc', gpio: 19, adc: 18 },
    { id: 'GPIO18', label: 'GPIO18/RGB', type: 'adc', gpio: 18, adc: 17, strappingNote: 'On-board WS2812 RGB LED' },
  ],
  36,
  21
);

/** M5Stack Cardputer-Adv: EXT 2.54-14P (left = odd pins 1..13, right = even pins 2..14) plus the HY2.0-4P port signals G1 and G2 as the last row. The LCD, audio, IR, battery, keyboard and microSD signals are on-board and not header pins. */
const m5CardputerLayout = dualHeaderPins(
  [
    { id: 'GPIO3', label: 'G3/RESET', type: 'adc', gpio: 3, adc: 2 },
    { id: 'GPIO4', label: 'G4/INT', type: 'adc', gpio: 4, adc: 3 },
    { id: 'GPIO6', label: 'G6/BUSY', type: 'adc', gpio: 6, adc: 5 },
    { id: 'GPIO40', label: 'G40/SCK', type: 'spi_sck', gpio: 40 },
    { id: 'GPIO14', label: 'G14/MOSI', type: 'spi_mosi', gpio: 14 },
    { id: 'GPIO39', label: 'G39/MISO', type: 'spi_miso', gpio: 39 },
    { id: 'GPIO5', label: 'G5/CS', type: 'spi_cs', gpio: 5, adc: 4 },
    { id: 'GPIO1', label: 'G1/PORT', type: 'adc', gpio: 1, adc: 0 },
  ],
  [
    { id: '5V', label: '5VIN', type: 'vcc' },
    { id: 'GND', label: 'GND', type: 'gnd' },
    { id: '5VOUT', label: '5VOUT', type: 'vcc' },
    { id: 'GPIO8', label: 'G8/SDA', type: 'i2c_sda', gpio: 8 },
    { id: 'GPIO9', label: 'G9/SCL', type: 'i2c_scl', gpio: 9 },
    { id: 'GPIO13', label: 'G13/TX', type: 'uart_tx', gpio: 13 },
    { id: 'GPIO15', label: 'G15/RX', type: 'uart_rx', gpio: 15 },
    { id: 'GPIO2', label: 'G2/PORT', type: 'adc', gpio: 2, adc: 1 },
  ],
  36,
  13
);

/** ESP32-S3 N16R8 modules: 16 MB quad flash + 8 MB octal PSRAM. GPIO35/36/37 are wired to the octal PSRAM and are not usable. */
const S3_OCTAL_PSRAM_GPIOS = new Set([35, 36, 37]);
function esp32S3N16R8Pins(labels: Record<number, string> = {}, notes: Record<number, string> = {}): PinDef[] {
  return esp32S3Layout.pins.map((p) => {
    const g = p.gpioNumber;
    if (g === undefined) return p;
    const reserved = S3_OCTAL_PSRAM_GPIOS.has(g);
    return {
      ...p,
      label: labels[g] ?? p.label,
      strappingNote: reserved ? 'Reserved: octal PSRAM (N16R8) - do not use' : (notes[g] ?? p.strappingNote),
    };
  });
}

// ESP32-S3-CAM (Freenove ESP32-S3-WROOM, FNK0085): the board has its OWN 20-pin-per-side
// header - one 3V3, 5V at bottom left, single GND bottom right - NOT the 22-pin DevKitC-1
// arrangement. Camera DVP (CAMERA_MODEL_ESP32S3_EYE map), on-board microSD slot and LEDs
// are annotated on their pins. Sources: Freenove ESP32S3_Pinout.png (maker repo),
// tinkered.ai/components/esp32-s3-wroom-freenove (pin table), aloseed.com DevKitC-1 comparison.
const camNote = (fn: string) => `Wired on-board to camera ${fn} (usable as GPIO when the camera is off)`;
/**
 * ESP32-P4-Function-EV-Board header J1, 40 pins numbered 1..40 as in the user guides (v1.5.2 and v1.4 Header Block tables).
 * Odd numbers on the left and even on the right is the usual 2x20 header placement; the guides give only the numbering, so the
 * left/right placement is UNVERIFIED. v1.5.2 has pins 27 and 28 as NC; v1.4 has GPIO24 and GPIO25 there.
 */
function p4HeaderPins(pin27: number | null, pin28: number | null) {
  const nc = (n: number) => ({ id: `NC${n}`, label: 'NC', type: 'passive' as PinType });
  const g = (n: number, extra: { type?: PinType; strappingNote?: string } = {}) => ({ id: `GPIO${n}`, label: `GPIO${n}`, type: (extra.type ?? 'gpio') as PinType, gpio: n, strappingNote: extra.strappingNote });
  const xtal32 = 'No connection by default: needs R61 and R59 moved to R199 and R197 (disables XTAL_32K)';
  const sdpwr = 'No connection by default: needs R231 moved to R100 (disables SD_PWRn)';
  const counts: Record<string, number> = {};
  const named = (base: string, type: PinType) => { counts[base] = (counts[base] ?? 0) + 1; return { id: counts[base] === 1 ? base : `${base}${counts[base]}`, label: base, type }; };
  const header = [
    named('3V3', 'vcc'), named('5V', 'vcc'), g(7), named('5V', 'vcc'), g(8), named('GND', 'gnd'), g(23), g(37, { type: 'uart_tx' }), named('GND', 'gnd'), g(38, { type: 'uart_rx' }),
    g(21), g(22), g(20), named('GND', 'gnd'), g(6), g(5), named('3V3', 'vcc'), g(4), g(3), named('GND', 'gnd'),
    g(2), g(1, { strappingNote: xtal32 }), g(0, { strappingNote: xtal32 }), g(36), named('GND', 'gnd'), g(32), pin27 === null ? nc(27) : g(pin27), pin28 === null ? nc(28) : g(pin28), g(33), named('GND', 'gnd'),
    g(26), g(54), g(48), named('GND', 'gnd'), g(53), g(46), g(47), g(27), named('GND', 'gnd'), g(45, { strappingNote: sdpwr }),
  ];
  return dualHeaderPins(header.filter((_, i) => i % 2 === 0), header.filter((_, i) => i % 2 === 1));
}
const p4Layout = p4HeaderPins(null, null);
const p4LayoutV14 = p4HeaderPins(24, 25);
const P4_REVISIONS: BoardRevision[] = [
  { id: 'v1.5.2', label: 'v1.5.2 (current; GPIO24 and GPIO25 not on the header)', labelAr: 'النسخة v1.5.2 (الحالية؛ GPIO24 و GPIO25 غير موجودين في الهيدر)' },
  { id: 'v1.4', label: 'v1.4 (GPIO24 and GPIO25 on the header)', labelAr: 'النسخة v1.4 (GPIO24 و GPIO25 موجودان في الهيدر)', pins: p4LayoutV14.pins },
];

/** DevKitC-1 user guide, Hardware Revision Details: the initial version has the RGB LED on GPIO48, v1.1 on GPIO38. */
const DEVKITC1_REVISIONS: BoardRevision[] = [
  { id: 'initial', label: 'Initial version (RGB LED on GPIO48)', labelAr: 'النسخة الأولى (الـ LED الملوّن على GPIO48)', builtInLedGpio: 48 },
  { id: 'v1.1', label: 'v1.1 (RGB LED on GPIO38)', labelAr: 'النسخة v1.1 (الـ LED الملوّن على GPIO38)', builtInLedGpio: 38 },
];

/** Text of the revision selector in Board options. */
export const REVISION_TEXT = {
  EN: { title: 'Board revision (vendor hardware versions)', note: 'Takes effect the next time the simulation starts.', dflt: 'default' },
  AR: { title: 'نسخة اللوحة (إصدارات العتاد من الشركة المصنّعة)', note: 'يسري التغيير عند بدء المحاكاة في المرة القادمة.', dflt: 'الافتراضي' },
  MSA: { title: 'إصدار اللوحة (إصدارات العتاد من الشركة المصنّعة)', note: 'يسري التغيير عند بدء المحاكاة في المرة التالية.', dflt: 'الافتراضي' },
} as const;

/**
 * micro:bit edge connector, from the micro:bit "Edge connector and pinout" page (table 1 = V2, nRF52833; table 2 = V1, nRF51822).
 * Pins are named by their micro:bit number (P0..P16, P19, P20); the strip order is NOT the physical edge order (UNVERIFIED), the
 * list is drawn in pin-number order.
 */
function microbitLayout(v: 'v1' | 'v2') {
  const mcu: Record<number, string> = v === 'v2'
    ? { 0: 'P0.02', 1: 'P0.03', 2: 'P0.04', 3: 'P0.31', 4: 'P0.28', 5: 'P0.14', 6: 'P1.05', 7: 'P0.11', 8: 'P0.10', 9: 'P0.09', 10: 'P0.30', 11: 'P0.23', 12: 'P0.12', 13: 'P0.17', 14: 'P0.01', 15: 'P0.13', 16: 'P1.02', 19: 'P0.26', 20: 'P1.00' }
    : { 0: 'P0.03', 1: 'P0.02', 2: 'P0.01', 3: 'P0.04', 4: 'P0.05', 5: 'P0.17', 6: 'P0.12', 7: 'P0.11', 8: 'P0.18', 9: 'P0.10', 10: 'P0.06', 11: 'P0.26', 12: 'P0.20', 13: 'P0.23', 14: 'P0.22', 15: 'P0.21', 16: 'P0.16', 19: 'P0.00', 20: 'P0.30' };
  const led: Record<number, number> = v === 'v2' ? { 3: 3, 4: 1, 6: 4, 7: 2, 10: 5 } : { 3: 1, 4: 2, 6: 9, 7: 8, 9: 7, 10: 3 };
  const typeOf = (n: number): PinType => (n === 13 ? 'spi_sck' : n === 14 ? 'spi_miso' : n === 15 ? 'spi_mosi' : n === 19 ? 'i2c_scl' : n === 20 ? 'i2c_sda' : [0, 1, 2, 3, 4, 10].includes(n) ? 'adc' : 'gpio');
  const specs: Array<{ id: string; label: string; type: PinType; gpio?: number; adc?: number; strappingNote?: string }> = Object.keys(mcu).map(Number).map((n) => {
    const notes = [`nRF pin ${mcu[n]}`];
    if (led[n]) notes.push(`shared with the LED display column ${led[n]}: use with caution`);
    if (n === 5) notes.push('Button A');
    if (n === 11) notes.push('Button B');
    if (n === 12) notes.push('accessibility mode pin: use with caution');
    if (v === 'v2' && n === 8) notes.push('can be configured as NFC2 (off by default)');
    if (v === 'v2' && n === 9) notes.push('can be configured as NFC1 (off by default); V2 no longer shares it with the matrix');
    return { id: `P${n}`, label: `P${n}`, type: typeOf(n), gpio: n, adc: [0, 1, 2, 3, 4, 10].includes(n) ? n : undefined, strappingNote: notes.join('. ') };
  });
  specs.push({ id: '3V', label: '3V', type: 'vcc' }, { id: 'GND', label: 'GND', type: 'gnd' });
  const half = Math.ceil(specs.length / 2);
  return dualHeaderPins(specs.slice(0, half), specs.slice(half));
}
const microbitV2Layout = microbitLayout('v2');
const microbitV1Layout = microbitLayout('v1');

/** UNIHIKER M10 edge connector (micro:bit-compatible numbering): P0..P16, P19, P20, 3V3, GND. Pin functions from the M10 schematic and the PinPong docs, see src/__tests__/unihikerBoard.test.ts. */
function unihikerLayout() {
  const pwm = [0, 2, 3, 8, 9, 10, 16];
  const typeOf = (n: number): PinType => (n === 13 ? 'spi_sck' : n === 14 ? 'spi_miso' : n === 15 ? 'spi_mosi' : n === 19 ? 'i2c_scl' : n === 20 ? 'i2c_sda' : [0, 1, 2, 3, 4, 10].includes(n) ? 'adc' : 'gpio');
  const edge = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 19, 20];
  const specs: Array<{ id: string; label: string; type: PinType; gpio?: number; adc?: number; strappingNote?: string }> = edge.map((n) => {
    const notes: string[] = [];
    if ([0, 1, 2, 3, 4, 10].includes(n)) notes.push('12-bit ADC');
    if (pwm.includes(n)) notes.push('10-bit PWM');
    if (n === 8 || n === 9) notes.push('PWM channel shared in the P8/P9 group: not usable together with the P2/P10 group');
    if (n === 2 || n === 10) notes.push('PWM channel shared in the P2/P10 group: not usable together with the P8/P9 group');
    if (n === 0) notes.push('UART RX');
    if (n === 3) notes.push('UART TX');
    if (n === 1) notes.push('SPI0 SCK');
    if (n === 10) notes.push('SPI0 MISO');
    if (n === 2) notes.push('SPI0 MOSI');
    if (n === 13) notes.push('SPI1 SCK');
    if (n === 14) notes.push('SPI1 MISO');
    if (n === 15) notes.push('SPI1 MOSI');
    if (n === 19) notes.push('I2C SCL');
    if (n === 20) notes.push('I2C SDA');
    if (n === 5) notes.push('Button A');
    if (n === 11) notes.push('Button B');
    return { id: `P${n}`, label: `P${n}`, type: typeOf(n), gpio: n, adc: [0, 1, 2, 3, 4, 10].includes(n) ? n : undefined, strappingNote: notes.join('. ') || undefined };
  });
  specs.push({ id: '3V3', label: '3V3', type: 'vcc' }, { id: 'GND', label: 'GND', type: 'gnd' });
  const half = Math.ceil(specs.length / 2);
  return dualHeaderPins(specs.slice(0, half), specs.slice(half));
}
const unihikerLayoutDef = unihikerLayout();

const esp32S3CamLayout = dualHeaderPins(
  [
    { id: '3V3', label: '3V3', type: 'vcc' },
    { id: 'RST', label: 'RST', type: 'passive' },
    { id: 'GPIO4', label: 'GPIO4/A3', type: 'adc', gpio: 4, adc: 3, strappingNote: camNote('SIOD (SCCB SDA)') },
    { id: 'GPIO5', label: 'GPIO5/A4', type: 'adc', gpio: 5, adc: 4, strappingNote: camNote('SIOC (SCCB SCL)') },
    { id: 'GPIO6', label: 'GPIO6/A5', type: 'adc', gpio: 6, adc: 5, strappingNote: camNote('VSYNC') },
    { id: 'GPIO7', label: 'GPIO7/A6', type: 'adc', gpio: 7, adc: 6, strappingNote: camNote('HREF') },
    { id: 'GPIO15', label: 'GPIO15', type: 'adc', gpio: 15, adc: 14, strappingNote: camNote('XCLK') },
    { id: 'GPIO16', label: 'GPIO16', type: 'adc', gpio: 16, adc: 15, strappingNote: camNote('Y9') },
    { id: 'GPIO17', label: 'GPIO17', type: 'adc', gpio: 17, adc: 16, strappingNote: camNote('Y8') },
    { id: 'GPIO18', label: 'GPIO18', type: 'adc', gpio: 18, adc: 17, strappingNote: camNote('Y7') },
    { id: 'GPIO8', label: 'GPIO8/SDA', type: 'i2c_sda', gpio: 8, adc: 7, strappingNote: `Default I2C SDA. ${camNote('Y4')}` },
    { id: 'GPIO3', label: 'GPIO3', type: 'adc', gpio: 3, adc: 2, strappingNote: 'JTAG strapping pin' },
    { id: 'GPIO46', label: 'GPIO46', type: 'gpio', gpio: 46, strappingNote: 'Boot strapping pin' },
    { id: 'GPIO9', label: 'GPIO9/SCL', type: 'i2c_scl', gpio: 9, adc: 8, strappingNote: `Default I2C SCL. ${camNote('Y3')}` },
    { id: 'GPIO10', label: 'GPIO10/CS', type: 'spi_cs', gpio: 10, adc: 9, strappingNote: camNote('Y5') },
    { id: 'GPIO11', label: 'GPIO11/MOSI', type: 'spi_mosi', gpio: 11, adc: 10, strappingNote: camNote('Y2') },
    { id: 'GPIO12', label: 'GPIO12/SCK', type: 'spi_sck', gpio: 12, adc: 11, strappingNote: camNote('Y6') },
    { id: 'GPIO13', label: 'GPIO13/MISO', type: 'spi_miso', gpio: 13, adc: 12, strappingNote: camNote('PCLK') },
    { id: 'GPIO14', label: 'GPIO14', type: 'adc', gpio: 14, adc: 13 },
    { id: '5V', label: '5V/VIN', type: 'vcc' },
  ],
  [
    { id: 'TX', label: 'TX/G43', type: 'uart_tx', gpio: 43 },
    { id: 'RX', label: 'RX/G44', type: 'uart_rx', gpio: 44 },
    { id: 'GPIO1', label: 'GPIO1/A0', type: 'adc', gpio: 1, adc: 0 },
    { id: 'GPIO2', label: 'GPIO2/A1', type: 'adc', gpio: 2, adc: 1, strappingNote: 'On-board user LED' },
    { id: 'GPIO42', label: 'GPIO42', type: 'gpio', gpio: 42 },
    { id: 'GPIO41', label: 'GPIO41', type: 'gpio', gpio: 41 },
    { id: 'GPIO40', label: 'GPIO40/SD_D0', type: 'gpio', gpio: 40, strappingNote: 'On-board microSD slot (SD_MMC D0)' },
    { id: 'GPIO39', label: 'GPIO39/SD_CLK', type: 'gpio', gpio: 39, strappingNote: 'On-board microSD slot (SD_CLK)' },
    { id: 'GPIO38', label: 'GPIO38/SD_CMD', type: 'gpio', gpio: 38, strappingNote: 'On-board microSD slot (SD_CMD)' },
    { id: 'GPIO37', label: 'GPIO37', type: 'gpio', gpio: 37, strappingNote: 'Reserved: octal PSRAM (N16R8) - do not use' },
    { id: 'GPIO36', label: 'GPIO36', type: 'gpio', gpio: 36, strappingNote: 'Reserved: octal PSRAM (N16R8) - do not use' },
    { id: 'GPIO35', label: 'GPIO35', type: 'gpio', gpio: 35, strappingNote: 'Reserved: octal PSRAM (N16R8) - do not use' },
    { id: 'GPIO0', label: 'GPIO0/BOOT', type: 'gpio', gpio: 0, strappingNote: 'Boot button strapping pin' },
    { id: 'GPIO45', label: 'GPIO45', type: 'gpio', gpio: 45, strappingNote: 'VDD_SPI voltage strapping pin' },
    { id: 'GPIO48', label: 'GPIO48/RGB', type: 'gpio', gpio: 48, strappingNote: 'On-board WS2812 flash LED' },
    { id: 'GPIO47', label: 'GPIO47', type: 'gpio', gpio: 47 },
    { id: 'GPIO21', label: 'GPIO21', type: 'gpio', gpio: 21 },
    { id: 'GPIO20', label: 'GPIO20/D+', type: 'gpio', gpio: 20, adc: 19, strappingNote: 'Native USB D+' },
    { id: 'GPIO19', label: 'GPIO19/D-', type: 'gpio', gpio: 19, adc: 18, strappingNote: 'Native USB D-' },
    { id: 'GND', label: 'GND', type: 'gnd' },
  ],
  36,
  15
);
/** AI-Thinker ESP32-CAM (OV2640). No psramKb: this module has none, so the driver's default PSRAM frame buffer cannot be
 *  allocated here and the sketch has to ask for CAMERA_FB_IN_DRAM. */
const AI_THINKER_CAMERA: CameraSpec = {
  sensor: 'OV2640', pid: 0x26, ver: 0x42, flashLedGpio: 4,
  pins: { pwdn: 32, reset: -1, xclk: 0, siod: 26, sioc: 27, d0: 5, d1: 18, d2: 19, d3: 21, d4: 36, d5: 39, d6: 34, d7: 35, vsync: 25, href: 23, pclk: 22 },
};
/** ESP32-S3-CAM N16R8, Freenove / Keyestudio mapping (OV2640). */
const S3_CAM_CAMERA: CameraSpec = {
  sensor: 'OV2640', pid: 0x26, ver: 0x42, psramKb: 8192, // the N16R8 module's 8 MB, the same card line the board's psramKb cites
  pins: { pwdn: -1, reset: -1, xclk: 15, siod: 4, sioc: 5, d0: 11, d1: 9, d2: 8, d3: 10, d4: 12, d5: 18, d6: 17, d7: 16, vsync: 6, href: 7, pclk: 13 },
};

/** Uno-form-factor boards with a non-AVR chip (the Uno R4's RA4M1) share the Uno header, but ATmega port names (PORTD...) do not exist on them: drop avrPort and avrBit. */
function withoutAvrPorts(b: BoardDefinition): BoardDefinition {
  return { ...b, pins: b.pins.map(({ avrPort: _p, avrBit: _b, ...rest }) => rest) };
}

export const MCU_CATALOG: BoardDefinition[] = [
  // ---- AVR FAMILY (12) ----
  uno,
  {
    kind: 'arduino-nano',
    name: 'Arduino Nano V3',
    shortName: 'Nano V3',
    family: 'avr8',
    familyLabel: 'AVR8 (ATmega)',
    cpu: 'ATmega328P (8-bit AVR)',
    clockMhz: 16,
    flashKb: 32,
    ramKb: 2,
    operatingVoltage: 5.0,
    fiveVoltTolerantDefault: true,
    width: 176,
    height: nanoLayout.height,
    bodyColor: '#0e4c66',
    accentColor: '#38bdf8',
    supportedLanguages: ['arduino', 'avrc', 'hex'],
    defaultLanguage: 'arduino',
    datasheetUrl: uno.datasheetUrl,
    specs: { CPU: 'ATmega328P', Clock: '16 MHz', Flash: '32 KB', SRAM: '2 KB', Logic: '5.0V' },
    pins: nanoLayout.pins,
    hasUsb: true,
    builtInLedGpio: 13,
  },
  {
    kind: 'arduino-mega',
    name: 'Arduino Mega 2560 R3',
    shortName: 'Mega 2560',
    family: 'avr8',
    familyLabel: 'AVR8 (ATmega)',
    cpu: 'ATmega2560 (8-bit AVR)',
    clockMhz: 16,
    flashKb: 256,
    ramKb: 8,
    operatingVoltage: 5.0,
    fiveVoltTolerantDefault: true,
    width: 248,
    height: megaLayout.height,
    bodyColor: '#0f5c6e',
    accentColor: '#2dd4bf',
    supportedLanguages: ['arduino', 'avrc', 'hex'],
    defaultLanguage: 'arduino',
    datasheetUrl: 'https://ww1.microchip.com/downloads/en/devicedoc/atmel-2549-8-bit-avr-microcontroller-atmega640-1280-1281-2560-2561_datasheet.pdf',
    specs: { CPU: 'ATmega2560', Clock: '16 MHz', Flash: '256 KB', SRAM: '8 KB', UARTs: '4x Hardware' },
    pins: megaLayout.pins,
    hasUsb: true,
    builtInLedGpio: 13,
  },
  { ...makeUnoBoard(
    'arduino-leonardo',
    'Arduino Leonardo (ATmega32U4)',
    'Leonardo',
    'avr8',
    'AVR8 (ATmega)',
    'ATmega32U4 (Native USB)',
    16,
    32,
    2.5,
    5.0,
    '#164e63',
    '#22d3ee',
    ['arduino', 'avrc', 'hex'],
    'https://ww1.microchip.com/downloads/en/DeviceDoc/Atmel-7766-8-bit-AVR-ATmega16U4-32U4_Datasheet.pdf'
  ), pins: leonardoLayout.pins, height: leonardoLayout.height },
  {
    kind: 'sparkfun-pro-micro-5v',
    name: 'SparkFun Pro Micro (5V / 16MHz)',
    shortName: 'Pro Micro 5V',
    family: 'avr8',
    familyLabel: 'AVR8 (ATmega)',
    cpu: 'ATmega32U4 (Native USB)',
    clockMhz: 16,
    flashKb: 32,
    ramKb: 2.5,
    operatingVoltage: 5.0,
    fiveVoltTolerantDefault: true,
    width: 170,
    height: proMicroLayout5v.height,
    bodyColor: '#7f1d1d',
    accentColor: '#f87171',
    supportedLanguages: ['arduino', 'avrc', 'hex'],
    defaultLanguage: 'arduino',
    datasheetUrl: 'https://ww1.microchip.com/downloads/en/DeviceDoc/Atmel-7766-8-bit-AVR-ATmega16U4-32U4_Datasheet.pdf',
    specs: { CPU: 'ATmega32U4', Clock: '16 MHz', Flash: '32 KB', SRAM: '2.5 KB', EEPROM: '1 KB', Logic: '5.0V', 'Pinout source': 'SparkFun DEV-12640 datasheet ProMicro16MHzv2.pdf (CC BY-SA, read as rendered): 12 left pads TXO RXI GND GND 2-9 and 12 right pads RAW GND RST VCC A3 A2 A1 A0 15 14 16 10 with the port pin of each; Arduino numbers from SparkFun Arduino_Boards variants/promicro' },
    pins: proMicroLayout5v.pins,
    hasUsb: true,
    sketchAliases: PRO_MICRO_ALIASES,
  },
  {
    kind: 'sparkfun-pro-micro-3v3',
    name: 'SparkFun Pro Micro (3.3V / 8MHz)',
    shortName: 'Pro Micro 3.3V',
    family: 'avr8',
    familyLabel: 'AVR8 (ATmega)',
    cpu: 'ATmega32U4 (Native USB)',
    clockMhz: 8,
    flashKb: 32,
    ramKb: 2.5,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 170,
    height: proMicroLayout3v3.height,
    bodyColor: '#7f1d1d',
    accentColor: '#fca5a5',
    supportedLanguages: ['arduino', 'avrc', 'hex'],
    defaultLanguage: 'arduino',
    datasheetUrl: 'https://ww1.microchip.com/downloads/en/DeviceDoc/Atmel-7766-8-bit-AVR-ATmega16U4-32U4_Datasheet.pdf',
    specs: { CPU: 'ATmega32U4', Clock: '8 MHz', Flash: '32 KB', SRAM: '2.5 KB', EEPROM: '1 KB', Logic: '3.3V', 'Pinout source': 'SparkFun DEV-12587 datasheet ProMicro8MHzv2.pdf (CC BY-SA, read as rendered): the same pin table as the 5V board; Arduino numbers from SparkFun Arduino_Boards variants/promicro' },
    pins: proMicroLayout3v3.pins,
    hasUsb: true,
    sketchAliases: PRO_MICRO_ALIASES,
  },
  {
    kind: 'arduino-pro-mini-5v',
    name: 'Arduino Pro Mini (5V / 16MHz)',
    shortName: 'Pro Mini 5V',
    family: 'avr8',
    familyLabel: 'AVR8 (ATmega)',
    cpu: 'ATmega328P',
    clockMhz: 16,
    flashKb: 32,
    ramKb: 2,
    operatingVoltage: 5.0,
    fiveVoltTolerantDefault: true,
    width: 170,
    height: proMiniLayout.height,
    bodyColor: '#1e3a8a',
    accentColor: '#60a5fa',
    supportedLanguages: ['arduino', 'avrc', 'hex'],
    defaultLanguage: 'arduino',
    datasheetUrl: uno.datasheetUrl,
    specs: { CPU: 'ATmega328P', Clock: '16 MHz', Flash: '32 KB', Logic: '5.0V' },
    pins: proMiniLayout.pins,
    builtInLedGpio: 13,
  },
  {
    kind: 'arduino-pro-mini-3v3',
    name: 'Arduino Pro Mini (3.3V / 8MHz)',
    shortName: 'Pro Mini 3.3V',
    family: 'avr8',
    familyLabel: 'AVR8 (ATmega)',
    cpu: 'ATmega328P',
    clockMhz: 8,
    flashKb: 32,
    ramKb: 2,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 170,
    height: proMiniLayout.height,
    bodyColor: '#1e3a8a',
    accentColor: '#93c5fd',
    supportedLanguages: ['arduino', 'avrc', 'hex'],
    defaultLanguage: 'arduino',
    datasheetUrl: uno.datasheetUrl,
    specs: { CPU: 'ATmega328P', Clock: '8 MHz', Flash: '32 KB', Logic: '3.3V' , 'Pinout source': 'SparkFun DEV-11114 3.3V/8MHz datasheet (its pin table is identical to the 5V/16MHz sheet), opened 2026-11-27'},
    pins: proMiniLayout.pins,
    builtInLedGpio: 13,
  },
  {
    kind: 'atmega328p-dip28',
    name: 'ATmega328P Bare MCU (DIP-28)',
    shortName: 'ATmega328P',
    family: 'avr8',
    familyLabel: 'AVR8 Bare MCU',
    cpu: 'ATmega328P DIP-28',
    clockMhz: 16,
    flashKb: 32,
    ramKb: 2,
    operatingVoltage: 5.0,
    fiveVoltTolerantDefault: true,
    width: 172,
    height: atmega328DipLayout.height,
    bodyColor: '#1e293b',
    accentColor: '#94a3b8',
    supportedLanguages: ['avrc', 'arduino', 'hex'],
    defaultLanguage: 'avrc',
    datasheetUrl: uno.datasheetUrl,
    specs: { Package: 'PDIP-28', Flash: '32 KB', EEPROM: '1 KB', Logic: '1.8V–5.5V' },
    pins: atmega328DipLayout.pins,
    isBareMcu: true,
  },
  {
    kind: 'atmega32a-dip40',
    name: 'ATmega32A Bare MCU (DIP-40)',
    shortName: 'ATmega32A',
    family: 'avr8',
    familyLabel: 'AVR8 Bare MCU',
    cpu: 'ATmega32A DIP-40',
    clockMhz: 16,
    flashKb: 32,
    ramKb: 2,
    operatingVoltage: 5.0,
    fiveVoltTolerantDefault: true,
    width: 186,
    height: atmega32Dip40Layout.height,
    bodyColor: '#1e293b',
    accentColor: '#cbd5e1',
    supportedLanguages: ['avrc', 'arduino', 'hex'],
    defaultLanguage: 'avrc',
    datasheetUrl: 'https://ww1.microchip.com/downloads/en/DeviceDoc/ATmega32A-DataSheet-Complete-DS40002072A.pdf',
    specs: { Package: 'PDIP-40', Ports: 'PORTA/B/C/D', Flash: '32 KB', Logic: '5.0V' },
    pins: atmega32Dip40Layout.pins,
    isBareMcu: true,
  },
  {
    kind: 'atmega16a-dip40',
    name: 'ATmega16A Bare MCU (DIP-40)',
    shortName: 'ATmega16A',
    family: 'avr8',
    familyLabel: 'AVR8 Bare MCU',
    cpu: 'ATmega16A DIP-40',
    clockMhz: 16,
    flashKb: 16,
    ramKb: 1,
    operatingVoltage: 5.0,
    fiveVoltTolerantDefault: true,
    width: 186,
    height: atmega32Dip40Layout.height,
    bodyColor: '#1e293b',
    accentColor: '#94a3b8',
    supportedLanguages: ['avrc', 'arduino', 'hex'],
    defaultLanguage: 'avrc',
    datasheetUrl: 'https://ww1.microchip.com/downloads/en/DeviceDoc/Atmel-8154-8-bit-AVR-ATmega16A_Datasheet.pdf',
    specs: { Package: 'PDIP-40', Flash: '16 KB', SRAM: '1 KB', Logic: '5.0V' },
    pins: atmega32Dip40Layout.pins,
    isBareMcu: true,
  },
  {
    kind: 'attiny85-dip8',
    name: 'ATtiny85 Bare MCU (DIP-8)',
    shortName: 'ATtiny85',
    family: 'avr8',
    familyLabel: 'AVR8 Bare MCU',
    cpu: 'ATtiny85 8-bit AVR',
    clockMhz: 8,
    flashKb: 8,
    ramKb: 0.5,
    operatingVoltage: 5.0,
    fiveVoltTolerantDefault: true,
    width: 146,
    height: attiny85Layout.height,
    bodyColor: '#1f2937',
    accentColor: '#fbbf24',
    supportedLanguages: ['arduino', 'avrc', 'hex'],
    defaultLanguage: 'arduino',
    datasheetUrl: 'https://ww1.microchip.com/downloads/en/DeviceDoc/Atmel-2586-AVR-8-bit-Microcontroller-ATtiny25-ATtiny45-ATtiny85_Datasheet.pdf',
    specs: { Package: 'PDIP-8', Flash: '8 KB', SRAM: '512 B', Logic: '2.7V–5.5V' },
    pins: attiny85Layout.pins,
    isBareMcu: true,
    builtInLedGpio: 0,
  },
  {
    kind: 'attiny84-dip14',
    name: 'ATtiny84 Bare MCU (DIP-14)',
    shortName: 'ATtiny84',
    family: 'avr8',
    familyLabel: 'AVR8 Bare MCU',
    cpu: 'ATtiny84 8-bit AVR',
    clockMhz: 8,
    flashKb: 8,
    ramKb: 0.5,
    operatingVoltage: 5.0,
    fiveVoltTolerantDefault: true,
    width: 158,
    height: attiny84Layout.height,
    bodyColor: '#1f2937',
    accentColor: '#f59e0b',
    supportedLanguages: ['arduino', 'avrc', 'hex'],
    defaultLanguage: 'arduino',
    datasheetUrl: 'https://ww1.microchip.com/downloads/en/DeviceDoc/doc8006.pdf',
    specs: { Package: 'PDIP-14', Flash: '8 KB', SRAM: '512 B', Logic: '2.7V–5.5V' },
    pins: attiny84Layout.pins,
    isBareMcu: true,
  },
  {
    kind: 'attiny2313-dip20',
    name: 'ATtiny2313A Bare MCU (DIP-20)',
    shortName: 'ATtiny2313A',
    family: 'avr8',
    familyLabel: 'AVR8 Bare MCU',
    cpu: 'ATtiny2313A AVR',
    clockMhz: 20,
    flashKb: 2,
    ramKb: 0.125,
    operatingVoltage: 5.0,
    fiveVoltTolerantDefault: true,
    width: 162,
    height: attiny2313Layout.height,
    bodyColor: '#1f2937',
    accentColor: '#d97706',
    supportedLanguages: ['avrc', 'hex'],
    defaultLanguage: 'avrc',
    datasheetUrl: 'https://ww1.microchip.com/downloads/en/DeviceDoc/doc8246.pdf',
    specs: { Package: 'PDIP-20', Flash: '2 KB', SRAM: '128 B', Logic: '5.0V', 'On-board LED': 'none (bare chip). A sketch that uses LED_BUILTIN gets a no-on-board-LED notice and nothing is driven. digitalWrite on any number that is not a pin of this chip is silent', 'Pinout source': 'Microchip doc8246 Figure 1-1. No ADC. UNVERIFIED: the simulator pin numbers (PA0-2 = 0-2, PB = 8-15, PD = 16-22) are a port-order convention, not an Arduino core numbering' },
    pins: attiny2313Layout.pins,
    isBareMcu: true,
  },

  // ---- ARM FAMILY (17) ----
  {
    kind: 'rp2040-pico',
    name: 'Raspberry Pi Pico (RP2040)',
    shortName: 'Pi Pico',
    family: 'arm-cortex-m',
    familyLabel: 'ARM Cortex-M0+',
    cpu: 'RP2040 Dual Cortex-M0+',
    clockMhz: 133,
    flashKb: 2048,
    ramKb: 264,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 196,
    height: picoLayout.height,
    bodyColor: '#14532d',
    accentColor: '#4ade80',
    supportedLanguages: ['arduino', 'micropython', 'hex'],
    defaultLanguage: 'arduino',
    datasheetUrl: 'https://datasheets.raspberrypi.com/rp2040/rp2040-datasheet.pdf',
    specs: { CPU: 'Dual Cortex-M0+', Clock: '133 MHz', Flash: '2 MB', SRAM: '264 KB', Logic: '3.3V' },
    pins: picoLayout.pins,
    hasUsb: true,
    builtInLedGpio: 25,
    internalLed: { gpio: 25, name: 'GPIO25', label: 'On-board LED (GPIO25, not on the header)', labelAr: 'الـ LED المدمج (GPIO25، غير موجود في الهيدر)', aliases: ['LED', 'GPIO25', 'GP25'] },
  },
  {
    kind: 'rp2040-pico-w',
    name: 'Raspberry Pi Pico W (Wi-Fi + BLE)',
    shortName: 'Pi Pico W',
    family: 'arm-cortex-m',
    familyLabel: 'ARM Cortex-M0+',
    cpu: 'RP2040 + CYW43439 Wi-Fi',
    clockMhz: 133,
    flashKb: 2048,
    ramKb: 264,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 196,
    height: picoLayout.height,
    bodyColor: '#166534',
    accentColor: '#86efac',
    supportedLanguages: ['arduino', 'micropython', 'hex'],
    defaultLanguage: 'micropython',
    datasheetUrl: 'https://datasheets.raspberrypi.com/picow/pico-w-datasheet.pdf',
    specs: { CPU: 'Dual Cortex-M0+', Wireless: 'Wi-Fi 4 + BLE 5.2', Flash: '2 MB', Logic: '3.3V', LED: 'On the Wi-Fi chip (WL_GPIO0), not on an RP2040 pin', 'LED_BUILTIN value': 'Simulator-internal (100), UNVERIFIED against the real arduino-pico core' },
    pins: picoLayout.pins,
    hasWifi: true,
    hasBle: true,
    hasUsb: true,
    // The plan's own string (docs/PLAN-RASPBERRY-PI.md, "What the UI will say, per model"), until Phase 10 builds the radio.
    simNote: 'Wi-Fi not available yet.',
    // The user LED is WL_GPIO0 on the wireless chip (Pico W datasheet); GPIO25 there is the wireless SPI chip select. 100 is the simulator's own number for it.
    internalLed: { gpio: 100, name: 'WL_GPIO0', label: 'Wireless-chip LED (WL_GPIO0)', labelAr: 'الـ LED الموصول بشريحة الواي فاي (WL_GPIO0)', aliases: ['LED', 'WL_GPIO0'] },
  },
  {
    kind: 'rp2350-pico2',
    name: 'Raspberry Pi Pico 2 (RP2350)',
    shortName: 'Pi Pico 2',
    family: 'arm-cortex-m',
    familyLabel: 'ARM Cortex-M33',
    cpu: 'RP2350 Dual Cortex-M33 / Hazard3',
    clockMhz: 150,
    flashKb: 4096,
    ramKb: 520,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 196,
    height: picoLayout.height,
    bodyColor: '#064e3b',
    accentColor: '#34d399',
    supportedLanguages: ['arduino', 'micropython', 'hex'],
    defaultLanguage: 'arduino',
    datasheetUrl: 'https://datasheets.raspberrypi.com/rp2350/rp2350-datasheet.pdf',
    specs: { CPU: 'Dual Cortex-M33', Clock: '150 MHz', Flash: '4 MB', SRAM: '520 KB', Logic: '3.3V' },
    pins: picoLayout.pins,
    hasUsb: true,
    builtInLedGpio: 25,
  },
  {
    kind: 'stm32f103-bluepill',
    name: 'STM32F103C8T6 Blue Pill',
    shortName: 'STM32 BluePill',
    family: 'arm-cortex-m',
    familyLabel: 'ARM Cortex-M3 (STM32)',
    cpu: 'STM32F103C8T6 Cortex-M3',
    clockMhz: 72,
    flashKb: 64,
    ramKb: 20,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 204,
    height: stm32BluePillLayout.height,
    bodyColor: '#1d4ed8',
    accentColor: '#93c5fd',
    supportedLanguages: ['stm32hal', 'arduino', 'micropython', 'hex'],
    defaultLanguage: 'stm32hal',
    datasheetUrl: 'https://www.st.com/resource/en/datasheet/stm32f103c8.pdf',
    specs: { CPU: 'ARM Cortex-M3', Clock: '72 MHz', Flash: '64 KB', SRAM: '20 KB', Logic: '3.3V (FT pins)' },
    pins: stm32BluePillLayout.pins,
    hasUsb: true,
    builtInLedGpio: 45,
    builtInLedActiveLow: true,
  },
  {
    kind: 'stm32f401-blackpill',
    name: 'STM32F401CCU6 Black Pill',
    shortName: 'F401 BlackPill',
    family: 'arm-cortex-m',
    familyLabel: 'ARM Cortex-M4F (STM32)',
    cpu: 'STM32F401CC Cortex-M4F',
    clockMhz: 84,
    flashKb: 256,
    ramKb: 64,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 204,
    height: blackPillLayout.height,
    bodyColor: '#111827',
    accentColor: '#38bdf8',
    supportedLanguages: ['stm32hal', 'arduino', 'micropython', 'hex'],
    defaultLanguage: 'stm32hal',
    datasheetUrl: 'https://www.st.com/resource/en/datasheet/stm32f401cc.pdf',
    specs: { CPU: 'ARM Cortex-M4F', Clock: '84 MHz', Flash: '256 KB', SRAM: '64 KB', 'Pinout source': 'STM32-base WeAct Black Pill page (header order, PC13 LED, sink); pin types from STM32duino PeripheralPins tables; 5V tolerance not set (ST datasheet AF table not opened)' },
    pins: blackPillLayout.pins,
    hasUsb: true,
    builtInLedGpio: 45,
    builtInLedActiveLow: true,
  },
  {
    kind: 'stm32f411-blackpill',
    name: 'STM32F411CEU6 Black Pill',
    shortName: 'F411 BlackPill',
    family: 'arm-cortex-m',
    familyLabel: 'ARM Cortex-M4F (STM32)',
    cpu: 'STM32F411CE Cortex-M4F',
    clockMhz: 100,
    flashKb: 512,
    ramKb: 128,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 204,
    height: blackPillLayout.height,
    bodyColor: '#0f172a',
    accentColor: '#818cf8',
    supportedLanguages: ['stm32hal', 'arduino', 'micropython', 'hex'],
    defaultLanguage: 'stm32hal',
    datasheetUrl: 'https://www.st.com/resource/en/datasheet/stm32f411ce.pdf',
    specs: { CPU: 'ARM Cortex-M4F', Clock: '100 MHz', Flash: '512 KB', SRAM: '128 KB', 'Pinout source': 'STM32-base WeAct Black Pill page (header order, PC13 LED, sink); pin types from STM32duino PeripheralPins tables; 5V tolerance not set (ST datasheet AF table not opened)' },
    pins: blackPillLayout.pins,
    hasUsb: true,
    builtInLedGpio: 45,
    builtInLedActiveLow: true,
  },
  {
    kind: 'stm32f407-discovery',
    name: 'STM32F407G-DISC1 Discovery',
    shortName: 'F407 Discovery',
    family: 'arm-cortex-m',
    familyLabel: 'ARM Cortex-M4F (STM32)',
    cpu: 'STM32F407VGT6 Cortex-M4F',
    clockMhz: 168,
    flashKb: 1024,
    ramKb: 192,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 214,
    height: f407DiscoveryLayout.height,
    bodyColor: '#0369a1',
    accentColor: '#facc15',
    supportedLanguages: ['stm32hal', 'arduino', 'hex'],
    defaultLanguage: 'stm32hal',
    datasheetUrl: 'https://www.st.com/resource/en/datasheet/stm32f407vg.pdf',
    specs: { CPU: 'ARM Cortex-M4F', Clock: '168 MHz', Flash: '1 MB', SRAM: '192 KB' },
    pins: f407DiscoveryLayout.pins,
    hasUsb: true,
    builtInLedGpio: 60, // LD4 green on PD12 (UM1472 7.5; STM32duino LED_BUILTIN = LED_GREEN = PD12); LD3 PD13 orange, LD5 PD14 red, LD6 PD15 blue are plain pins here
  },
  {
    kind: 'nucleo-f446re',
    name: 'STM32 Nucleo-64 F446RE',
    shortName: 'Nucleo F446RE',
    family: 'arm-cortex-m',
    familyLabel: 'ARM Cortex-M4F (STM32)',
    cpu: 'STM32F446RET6 Cortex-M4F',
    clockMhz: 180,
    flashKb: 512,
    ramKb: 128,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 224,
    height: nucleoF446Layout.height,
    bodyColor: '#f8fafc',
    accentColor: '#0284c7',
    supportedLanguages: ['stm32hal', 'arduino', 'hex'],
    defaultLanguage: 'stm32hal',
    datasheetUrl: 'https://www.st.com/resource/en/datasheet/stm32f446re.pdf',
    specs: { CPU: 'ARM Cortex-M4F', Clock: '180 MHz', Flash: '512 KB', Logic: '3.3V' },
    pins: nucleoF446Layout.pins,
    hasUsb: true,
    builtInLedGpio: 5,
  },
  {
    kind: 'nucleo-l476rg',
    name: 'STM32 Nucleo-64 L476RG',
    shortName: 'Nucleo L476RG',
    family: 'arm-cortex-m',
    familyLabel: 'ARM Cortex-M4F Ultra-Low-Power',
    cpu: 'STM32L476RGT6 Cortex-M4F',
    clockMhz: 80,
    flashKb: 1024,
    ramKb: 128,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 224,
    height: nucleoL476Layout.height,
    bodyColor: '#e2e8f0',
    accentColor: '#0369a1',
    supportedLanguages: ['stm32hal', 'arduino', 'hex'],
    defaultLanguage: 'stm32hal',
    datasheetUrl: 'https://www.st.com/resource/en/datasheet/stm32l476rg.pdf',
    specs: { CPU: 'ARM Cortex-M4F', Clock: '80 MHz', Flash: '1 MB', Logic: '3.3V' },
    pins: nucleoL476Layout.pins,
    hasUsb: true,
    builtInLedGpio: 5,
  },
  // ESP32-S3 on the board provides Wi-Fi and Bluetooth: https://docs.arduino.cc/hardware/uno-r4-wifi/
  withoutAvrPorts({ ...makeUnoBoard(
    'arduino-uno-r4-wifi',
    'Arduino Uno R4 WiFi (RA4M1 + ESP32-S3)',
    'Uno R4 WiFi',
    'arm-cortex-m',
    'ARM Cortex-M4',
    'Renesas RA4M1 + ESP32-S3',
    48,
    256,
    32,
    5.0,
    '#0e7490',
    '#38bdf8',
    ['arduino', 'hex'],
    'https://docs.arduino.cc/resources/datasheets/ABX00087-datasheet.pdf',
    true // ABX00087 section 12.2: JDIGITAL pin 4 is GND
  ), hasWifi: true, hasBle: true }),
  {
    kind: 'arduino-due',
    name: 'Arduino Due (SAM3X8E Cortex-M3)',
    shortName: 'Due',
    family: 'arm-cortex-m',
    familyLabel: 'ARM Cortex-M3',
    cpu: 'ATSAM3X8E Cortex-M3',
    clockMhz: 84,
    flashKb: 512,
    ramKb: 96,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 224,
    height: dueLayout.height,
    bodyColor: '#155e75',
    accentColor: '#22d3ee',
    supportedLanguages: ['arduino', 'hex'],
    defaultLanguage: 'arduino',
    datasheetUrl: 'https://docs.arduino.cc/resources/datasheets/A000062-datasheet.pdf',
    specs: {
      CPU: 'ARM Cortex-M3',
      Clock: '84 MHz',
      Flash: '512 KB',
      SRAM: '96 KB',
      Logic: '3.3V (not 5V tolerant)',
      ADC: '12-bit, 12 inputs (10-bit reads by default in the Arduino API)',
      DAC: '2 channels, 12-bit',
      PWM: '12 pins (D2-D13), 8-bit analogWrite by default',
      'Pinout source': DUE_SOURCE,
    },
    pins: dueLayout.pins,
    hasUsb: true,
    builtInLedGpio: 13,
    digitalReadOfOutput: 'latch', // ArduinoCore-sam wiring_digital.c digitalRead returns the stored written level for a digital output
  },
  {
    kind: 'arduino-zero',
    name: 'Arduino Zero (SAMD21G18)',
    shortName: 'Zero',
    family: 'arm-cortex-m',
    familyLabel: 'ARM Cortex-M0+',
    cpu: 'ATSAMD21G18 Cortex-M0+',
    clockMhz: 48,
    flashKb: 256,
    ramKb: 32,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 224,
    height: zeroLayout.height,
    bodyColor: '#0f766e',
    accentColor: '#5eead4',
    supportedLanguages: ['arduino', 'micropython', 'hex'],
    defaultLanguage: 'arduino',
    datasheetUrl: 'https://ww1.microchip.com/downloads/aemDocuments/documents/MCU32/ProductDocuments/DataSheets/SAM-D21-DA1-Family-Data-Sheet-DS40001882H.pdf',
    specs: {
      CPU: 'ARM Cortex-M0+',
      Clock: '48 MHz',
      Flash: '256 KB',
      SRAM: '32 KB',
      Logic: '3.3V (not 5V tolerant)',
      ADC: '12-bit, 6 inputs (10-bit reads by default in the Arduino API)',
      DAC: '1 channel, 10-bit, on the A0 pad',
      PWM: '10 pins (D3-D6, D8-D13)',
      'Pinout source': ZERO_SOURCE,
    },
    pins: zeroLayout.pins,
    hasUsb: true,
    builtInLedGpio: 13,
  },
  {
    kind: 'teensy-40',
    name: 'Teensy 4.0 (i.MX RT1062)',
    shortName: 'Teensy 4.0',
    family: 'arm-cortex-m',
    familyLabel: 'ARM Cortex-M7',
    cpu: 'NXP i.MX RT1062 Cortex-M7',
    clockMhz: 600,
    flashKb: 2048,
    ramKb: 1024,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 176,
    height: teensy40Layout.height,
    bodyColor: '#065f46',
    accentColor: '#10b981',
    supportedLanguages: ['arduino', 'hex'],
    defaultLanguage: 'arduino',
    datasheetUrl: 'https://www.pjrc.com/teensy/IMXRT1060CEC_rev0_1.pdf',
    specs: { CPU: 'ARM Cortex-M7', Clock: '600 MHz', Flash: '2 MB', RAM: '1024 KB', Logic: '3.3V (not 5V tolerant)', 'Pinout source': 'pins_arduino.h gives A0..A13 = 14..27 and LED 13. The edge order, Wire 18/19, SPI 10-13, Serial1 0/1 and the PWM pins are from the official PJRC front card (card10a_rev2_web.pdf) and back card (card10b_rev2_web.pdf), opened 2026-11-27. UNVERIFIED: the on-screen order of the bottom pads 24-39 (listed after the edge pins); Serial1 is not modelled (labels only)' },
    pins: teensy40Layout.pins,
    hasUsb: true,
    builtInLedGpio: 13,
  },
  {
    kind: 'nrf52840-feather',
    name: 'Adafruit Feather nRF52840 Express',
    shortName: 'nRF52840',
    family: 'arm-cortex-m',
    familyLabel: 'ARM Cortex-M4F (BLE)',
    cpu: 'Nordic nRF52840 Cortex-M4F',
    clockMhz: 64,
    flashKb: 1024,
    ramKb: 256,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 196,
    height: nrfFeatherLayout.height,
    builtInLedGpio: 3,
    bodyColor: '#1e293b',
    accentColor: '#38bdf8',
    supportedLanguages: ['arduino', 'micropython', 'hex'],
    defaultLanguage: 'arduino',
    datasheetUrl: 'https://infocenter.nordicsemi.com/pdf/nRF52840_PS_v1.7.pdf',
    specs: { CPU: 'ARM Cortex-M4F', Radio: 'BLE 5 / Thread / Zigbee', Flash: '1 MB', 'Pinout source': 'Adafruit core variant.h/variant.cpp: Arduino pin numbers, nRF port pins, A0-A5 = 14-19, I2C 22/23, SPI 24-26, Serial1 0/1, LED_BUILTIN 3 (red LED, P1.15, not on a header). Header edge order and the 16 + 12 header pins from the official Adafruit pinout PDF (Adafruit nRF52840 Feather pinout.pdf in the Adafruit PCB repo, opened 2026-11-27); D2 (P0.10, NFC2) is the last left pin. UNVERIFIED: the NFC use of D2 (the board ships it as GPIO). Not on a header and not modelled: D4 blue LED, D7 button, D8 NeoPixel, QSPI flash' },
    pins: nrfFeatherLayout.pins,
    hasBle: true,
    hasUsb: true,
    digitalReadOfOutput: 'latch', // Adafruit_nRF52_Arduino wiring_digital.c digitalRead returns OUT while DIR is output
  },
  {
    kind: 'feather-m0',
    name: 'Adafruit Feather M0 Express (SAMD21)',
    shortName: 'Feather M0',
    family: 'arm-cortex-m',
    familyLabel: 'ARM Cortex-M0+',
    cpu: 'ATSAMD21G18A Cortex-M0+',
    clockMhz: 48,
    flashKb: 256,
    ramKb: 32,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 196,
    height: featherM0Layout.height,
    builtInLedGpio: 13,
    bodyColor: '#1e293b',
    accentColor: '#22d3ee',
    supportedLanguages: ['arduino', 'micropython', 'hex'],
    defaultLanguage: 'arduino',
    datasheetUrl: 'https://ww1.microchip.com/downloads/aemDocuments/documents/MCU32/ProductDocuments/DataSheets/SAM-D21-DA1-Family-Data-Sheet-DS40001882H.pdf',
    specs: {
      CPU: 'ARM Cortex-M0+',
      Clock: '48 MHz',
      Flash: '256 KB',
      SRAM: '32 KB',
      Logic: '3.3V (not 5V tolerant)',
      ADC: '12-bit; A0-A5 on the header, plus A7 on the D9 pad (10-bit reads by default in the Arduino API)',
      DAC: '1 channel, 10-bit, on A0',
      'Pinout source': FEATHER_M0_SOURCE,
    },
    pins: featherM0Layout.pins,
    hasUsb: true,
  },
  {
    kind: 'feather-m4',
    name: 'Adafruit Feather M4 Express (SAMD51)',
    shortName: 'Feather M4',
    family: 'arm-cortex-m',
    familyLabel: 'ARM Cortex-M4F',
    cpu: 'ATSAMD51J19 Cortex-M4F',
    clockMhz: 120,
    flashKb: 512,
    ramKb: 192,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 196,
    height: featherM4Layout.height,
    builtInLedGpio: 13,
    bodyColor: '#1e293b',
    accentColor: '#a78bfa',
    supportedLanguages: ['arduino', 'micropython', 'hex'],
    defaultLanguage: 'arduino',
    datasheetUrl: 'https://ww1.microchip.com/downloads/aemDocuments/documents/MCU32/ProductDocuments/DataSheets/SAM-D5x-E5x-Family-Data-Sheet-DS60001507.pdf',
    specs: {
      CPU: 'ARM Cortex-M4F',
      Clock: '120 MHz',
      Flash: '512 KB',
      SRAM: '192 KB',
      Logic: '3.3V (not 5V tolerant)',
      ADC: '12-bit; A0-A5 on the header (10-bit reads by default in the Arduino API)',
      DAC: '2 channels, 12-bit: A0 (DAC0) and A1 (DAC1)',
      'Pinout source': FEATHER_M4_SOURCE,
    },
    pins: featherM4Layout.pins,
    hasUsb: true,
  },
  {
    kind: 'metro-m4',
    name: 'Adafruit Metro M4 Express (SAMD51)',
    shortName: 'Metro M4',
    family: 'arm-cortex-m',
    familyLabel: 'ARM Cortex-M4F',
    cpu: 'ATSAMD51J19 Cortex-M4F',
    clockMhz: 120,
    flashKb: 512,
    ramKb: 192,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 196,
    height: metroM4Layout.height,
    builtInLedGpio: 13,
    bodyColor: '#1e293b',
    accentColor: '#c084fc',
    supportedLanguages: ['arduino', 'micropython', 'hex'],
    defaultLanguage: 'arduino',
    datasheetUrl: 'https://ww1.microchip.com/downloads/aemDocuments/documents/MCU32/ProductDocuments/DataSheets/SAM-D5x-E5x-Family-Data-Sheet-DS60001507.pdf',
    specs: {
      CPU: 'ARM Cortex-M4F',
      Clock: '120 MHz',
      Flash: '512 KB',
      SRAM: '192 KB',
      Logic: '3.3V (not 5V tolerant)',
      ADC: '12-bit; A0-A5 and the SDA and SCL pads (A6, A7) on the headers (10-bit reads by default in the Arduino API)',
      DAC: '2 channels, 12-bit: A0 (DAC0) and A1 (DAC1)',
      'Pinout source': METRO_M4_SOURCE,
    },
    pins: metroM4Layout.pins,
    sketchAliases: METRO_M4_ALIASES,
    hasUsb: true,
  },
  {
    kind: 'microbit-v2',
    name: 'BBC micro:bit v2 (nRF52833)',
    shortName: 'micro:bit v2',
    family: 'arm-cortex-m',
    familyLabel: 'ARM Cortex-M4F',
    cpu: 'Nordic nRF52833 Cortex-M4F',
    clockMhz: 64,
    flashKb: 512,
    ramKb: 128,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 210,
    height: microbitV2Layout.height,
    bodyColor: '#18181b',
    accentColor: '#f43f5e',
    supportedLanguages: ['micropython', 'arduino', 'hex'],
    defaultLanguage: 'micropython',
    datasheetUrl: 'https://tech.microbit.org/hardware/',
    specs: { CPU: 'nRF52833', Display: '5x5 LED Matrix', Sensors: 'Accel/Mag/Mic' },
    pins: microbitV2Layout.pins,
    hasBle: true,
    hasUsb: true,
  },
  {
    kind: 'microbit-v1',
    name: 'BBC micro:bit V1 (nRF51822)',
    shortName: 'micro:bit V1',
    family: 'arm-cortex-m',
    familyLabel: 'ARM Cortex-M0',
    cpu: 'Nordic nRF51822 Cortex-M0',
    clockMhz: 16,
    flashKb: 256,
    ramKb: 16,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 210,
    height: microbitV1Layout.height,
    bodyColor: '#18181b',
    accentColor: '#f43f5e',
    supportedLanguages: ['micropython', 'arduino', 'hex'],
    defaultLanguage: 'micropython',
    datasheetUrl: 'https://tech.microbit.org/hardware/1-5-revision/',
    specs: { CPU: 'nRF51822', Display: '5x5 LED Matrix', Sensors: 'Accel/Mag' },
    pins: microbitV1Layout.pins,
    hasBle: true,
    hasUsb: true,
  },
  {
    kind: 'tiva-c-tm4c123',
    name: 'TI Tiva-C LaunchPad (TM4C123GXL)',
    shortName: 'Tiva-C M4',
    family: 'arm-cortex-m',
    familyLabel: 'ARM Cortex-M4F',
    cpu: 'TM4C123GH6PM Cortex-M4F',
    clockMhz: 80,
    flashKb: 256,
    ramKb: 32,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 204,
    height: tivaLayout.height,
    bodyColor: '#991b1b',
    accentColor: '#f87171',
    supportedLanguages: ['arduino', 'stm32hal', 'hex'],
    defaultLanguage: 'arduino',
    datasheetUrl: 'https://www.ti.com/lit/ds/symlink/tm4c123gh6pm.pdf',
    specs: { CPU: 'ARM Cortex-M4F', Clock: '80 MHz', Flash: '256 KB', Logic: '3.3V (5V tolerant inputs except PB0 and PB1)', 'RGB LED': 'PF1 red, PF2 blue, PF3 green', Switches: 'PF4 = SW1, PF0 = SW2', 'R9/R10': '0 ohm links as shipped (SPMU296 BOM and schematic): PB6 is tied to PD0 and PB7 to PD1. The simulator cannot yet model removing R9/R10 (no way to open a link); the electrical solver only joins them, SPI/I2C/camera routing does not follow the links', PWM: 'The PWM-capable pins (PF1-PF3 and others) are not typed as PWM yet: the catalog lists them as plain gpio pins', 'Pinout source': 'SPMU296 tables 2-2 to 2-6 (all header pins and AIN numbers confirmed 2026-11-27); 5 V tolerance from the TM4C123GH6PM datasheet sections 10.1 and 24.13.1: all GPIO 5 V tolerant as inputs except PD4, PD5, PB0, PB1 (limited to 3.6 V); the AIN analog mode is not 5 V tolerant (UNVERIFIED how the simulator should treat a pin used in analog mode)' },
    pins: tivaLayout.pins,
    internalLinks: [['PB6', 'PD0'], ['PB7', 'PD1']],
    sketchAliases: TIVA_SKETCH_ALIASES,
    hasUsb: true,
  },
  {
    kind: 'rpi-4b',
    name: 'Raspberry Pi 4 Model B (40-Pin GPIO)',
    shortName: 'Raspberry Pi 4',
    family: 'arm-cortex-a',
    familyLabel: 'ARM Cortex-A72 (SBC)',
    cpu: 'BCM2711 Quad Cortex-A72',
    clockMhz: 1500,
    flashKb: 65536,
    ramKb: 4194304,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 244,
    height: rpi40Layout.height,
    bodyColor: '#15803d',
    accentColor: '#4ade80',
    supportedLanguages: ['micropython', 'hex'],
    defaultLanguage: 'micropython',
    datasheetUrl: 'https://datasheets.raspberrypi.com/rpi4/raspberry-pi-4-datasheet.pdf',
    specs: { CPU: 'Quad Cortex-A72', Clock: '1.5 GHz', RAM: '4 GB', GPIO: '40-pin 3.3V' },
    pins: rpi40Layout.pins,
    hasWifi: true,
    hasBle: true,
    hasUsb: true,
  },

  // ---- ESP FAMILY (12) — ALL SUPPORT ESP-IDF! ----
  {
    kind: 'esp32-devkit-v1',
    name: 'ESP32 DevKit V1 (ESP-WROOM-32)',
    shortName: 'ESP32 DevKit',
    family: 'esp-xtensa',
    familyLabel: 'ESP32 Xtensa LX6',
    cpu: 'Dual Xtensa LX6 @ 240MHz',
    clockMhz: 240,
    flashKb: 4096,
    ramKb: 520,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 196,
    height: esp32ClassicLayout.height,
    bodyColor: '#1e293b',
    accentColor: '#ef4444',
    supportedLanguages: ['espidf', 'arduino', 'micropython', 'hex'],
    defaultLanguage: 'espidf',
    datasheetUrl: 'https://www.espressif.com/sites/default/files/documentation/esp32_datasheet_en.pdf',
    specs: { CPU: 'Dual Xtensa LX6', Clock: '240 MHz', Flash: '4 MB', WiFi_BLE: '802.11b/g/n + BT4.2' },
    pins: esp32ClassicLayout.pins,
    hasWifi: true,
    hasBle: true,
    hasUsb: true,
    builtInLedGpio: 2,
  },
  {
    kind: 'esp32-s2',
    name: 'ESP32-S2 Saola-1',
    shortName: 'ESP32-S2',
    family: 'esp-xtensa',
    familyLabel: 'ESP32 Xtensa LX7',
    cpu: 'Single Xtensa LX7 @ 240MHz',
    clockMhz: 240,
    flashKb: 4096,
    ramKb: 320,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 204,
    height: esp32S2SaolaLayout.height,
    bodyColor: '#0f172a',
    accentColor: '#f97316',
    supportedLanguages: ['espidf', 'arduino', 'micropython', 'hex'],
    defaultLanguage: 'espidf',
    datasheetUrl: 'https://www.espressif.com/sites/default/files/documentation/esp32-s2_datasheet_en.pdf',
    specs: { CPU: 'Xtensa LX7', Clock: '240 MHz', Flash: '4 MB', USB_OTG: 'Native USB' },
    pins: esp32S2SaolaLayout.pins,
    hasWifi: true,
    hasUsb: true,
    builtInLedGpio: 18,
  },
  {
    kind: 'esp32-s3',
    revisions: DEVKITC1_REVISIONS,
    name: 'ESP32-S3-DevKitC-1',
    shortName: 'ESP32-S3',
    family: 'esp-xtensa',
    familyLabel: 'ESP32-S3 Dual LX7',
    cpu: 'Dual Xtensa LX7 + AI SIMD',
    clockMhz: S3_CPU_FREQ_DEFAULT_MHZ, // guestClock.ts is the one source for the S3 guest clock
    flashKb: 8192,
    ramKb: 512,
    psramKb: 2048, // card: "None (N8) or 2 MB (N8R2)"; the R2 module is the one that ships with PSRAM, so a board that can have 2 MB behaves as if it has 2 MB
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 212,
    height: esp32S3Layout.height,
    bodyColor: '#111827',
    accentColor: '#f59e0b',
    supportedLanguages: ['espidf', 'arduino', 'micropython', 'hex'],
    defaultLanguage: 'espidf',
    datasheetUrl: 'https://www.espressif.com/sites/default/files/documentation/esp32-s3_datasheet_en.pdf',
    specs: { CPU: 'Dual Xtensa LX7', Clock: guestClockSpecText('esp32-s3')!, Flash: '8 MB', PSRAM: 'None (N8) or 2 MB (N8R2)', Wireless: 'Wi-Fi + BLE 5' },
    pins: esp32S3Layout.pins,
    hasWifi: true,
    hasBle: true,
    hasUsb: true,
    builtInLedGpio: 48,
  },
  {
    kind: 'esp32-s3-n16r8',
    revisions: DEVKITC1_REVISIONS,
    name: 'ESP32-S3-DevKitC-1 N16R8',
    shortName: 'ESP32-S3 N16R8',
    family: 'esp-xtensa',
    familyLabel: 'ESP32-S3 Dual LX7',
    cpu: 'Dual Xtensa LX7 + AI SIMD',
    clockMhz: S3_CPU_FREQ_DEFAULT_MHZ, // guestClock.ts is the one source for the S3 guest clock
    flashKb: 16384,
    ramKb: 512,
    psramKb: 8192, // card: "PSRAM: 8 MB Octal SPI"
    psramMode: 'octal', // the same card line states the chip type
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 212,
    height: esp32S3Layout.height,
    bodyColor: '#111827',
    accentColor: '#f59e0b',
    supportedLanguages: ['espidf', 'arduino', 'micropython', 'hex'],
    defaultLanguage: 'espidf',
    datasheetUrl: 'https://www.espressif.com/sites/default/files/documentation/esp32-s3-wroom-1_wroom-1u_datasheet_en.pdf',
    specs: { Module: 'ESP32-S3-WROOM-1-N16R8', Clock: guestClockSpecText('esp32-s3')!, Flash: '16 MB Quad SPI', PSRAM: '8 MB Octal SPI', Reserved: 'GPIO35/36/37 (octal PSRAM)', Wireless: 'Wi-Fi 4 + BLE 5' },
    pins: esp32S3N16R8Pins(),
    hasWifi: true,
    hasBle: true,
    hasUsb: true,
    builtInLedGpio: 48,
  },
  {
    kind: 'esp32-s3-cam-n16r8',
    name: 'ESP32-S3-CAM N16R8 (OV2640)',
    shortName: 'ESP32-S3 CAM',
    family: 'esp-xtensa',
    familyLabel: 'ESP32-S3 Dual LX7',
    cpu: 'Dual Xtensa LX7 + AI SIMD',
    clockMhz: S3_CPU_FREQ_DEFAULT_MHZ, // guestClock.ts is the one source for the S3 guest clock
    flashKb: 16384,
    ramKb: 512,
    psramKb: 8192, // card: "PSRAM: 8 MB Octal SPI"
    psramMode: 'octal', // the same card line states the chip type
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 212,
    height: esp32S3CamLayout.height,
    bodyColor: '#0b3b2e',
    accentColor: '#22c55e',
    supportedLanguages: ['espidf', 'arduino', 'micropython', 'hex'],
    defaultLanguage: 'arduino',
    datasheetUrl: 'https://www.espressif.com/sites/default/files/documentation/esp32-s3-wroom-1_wroom-1u_datasheet_en.pdf',
    specs: {
      Module: 'ESP32-S3-WROOM-1-N16R8', Clock: guestClockSpecText('esp32-s3')!, Flash: '16 MB Quad SPI', PSRAM: '8 MB Octal SPI',
      Camera: 'OV2640 DVP (24-pin FPC)', SD: 'microSD via SD_MMC 1-bit (CLK39 CMD38 D0 40)',
      CameraPins: 'XCLK15 SIOD4 SIOC5 VSYNC6 HREF7 PCLK13 Y2-Y9 = 11,9,8,10,12,18,17,16',
    },
    pins: esp32S3CamLayout.pins,
    camera: S3_CAM_CAMERA,
    hasWifi: true,
    hasBle: true,
    hasUsb: true,
    builtInLedGpio: 2,
  },
  {
    kind: 'esp32-c3',
    name: 'ESP32-C3-DevKitM-1 (RISC-V)',
    shortName: 'ESP32-C3',
    family: 'esp-riscv',
    familyLabel: 'ESP32 RISC-V',
    cpu: '32-bit RISC-V RV32IMC',
    clockMhz: 160,
    flashKb: 4096,
    ramKb: 400,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 192,
    height: esp32C3DevKitLayout.height,
    bodyColor: '#1e1b4b',
    accentColor: '#a78bfa',
    supportedLanguages: ['espidf', 'arduino', 'micropython', 'hex'],
    defaultLanguage: 'espidf',
    datasheetUrl: 'https://www.espressif.com/sites/default/files/documentation/esp32-c3_datasheet_en.pdf',
    specs: { CPU: 'RISC-V RV32IMC', Clock: '160 MHz', Flash: '4 MB', Wireless: 'Wi-Fi + BLE 5' },
    pins: esp32C3DevKitLayout.pins,
    hasWifi: true,
    hasBle: true,
    hasUsb: true,
    builtInLedGpio: 8,
  },
  {
    kind: 'esp32-c3-supermini',
    name: 'ESP32-C3 SuperMini',
    shortName: 'C3 SuperMini',
    family: 'esp-riscv',
    familyLabel: 'ESP32 RISC-V',
    cpu: 'RISC-V RV32IMC @ 160MHz',
    clockMhz: 160,
    flashKb: 4096,
    ramKb: 400,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 176,
    height: esp32C3SuperMiniLayout.height,
    bodyColor: '#312e81',
    accentColor: '#c4b5fd',
    supportedLanguages: ['espidf', 'arduino', 'micropython', 'hex'],
    defaultLanguage: 'espidf',
    datasheetUrl: 'https://www.espressif.com/sites/default/files/documentation/esp32-c3_datasheet_en.pdf',
    specs: { CPU: 'RISC-V RV32IMC', Clock: '160 MHz', Form: 'SuperMini USB-C' },
    pins: esp32C3SuperMiniLayout.pins,
    hasWifi: true,
    hasBle: true,
    hasUsb: true,
    builtInLedGpio: 8,
    builtInLedActiveLow: true,
  },
  {
    kind: 'esp32-c6',
    name: 'ESP32-C6-DevKitC-1 (Wi-Fi 6 / Zigbee)',
    shortName: 'ESP32-C6',
    family: 'esp-riscv',
    familyLabel: 'ESP32-C6 RISC-V',
    cpu: 'HP + LP RISC-V RV32IMAC',
    clockMhz: 160,
    flashKb: 8192,
    ramKb: 512,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 196,
    height: esp32C6DevKitLayout.height,
    bodyColor: '#0f172a',
    accentColor: '#22d3ee',
    supportedLanguages: ['espidf', 'arduino', 'micropython', 'hex'],
    defaultLanguage: 'espidf',
    datasheetUrl: 'https://www.espressif.com/sites/default/files/documentation/esp32-c6_datasheet_en.pdf',
    specs: { CPU: 'RISC-V 160MHz', Radio: 'Wi-Fi 6 + BLE 5.3 + 802.15.4', Flash: '8 MB' },
    pins: esp32C6DevKitLayout.pins,
    hasWifi: true,
    hasBle: true,
    hasUsb: true,
    builtInLedGpio: 8,
  },
  {
    kind: 'esp32-h2',
    name: 'ESP32-H2-DevKitM-1 (Matter / Thread)',
    shortName: 'ESP32-H2',
    family: 'esp-riscv',
    familyLabel: 'ESP32-H2 RISC-V',
    cpu: '32-bit RISC-V @ 96MHz',
    clockMhz: 96,
    flashKb: 4096,
    ramKb: 320,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 192,
    height: esp32H2DevKitLayout.height,
    bodyColor: '#1e293b',
    accentColor: '#34d399',
    supportedLanguages: ['espidf', 'arduino', 'micropython', 'hex'],
    defaultLanguage: 'espidf',
    datasheetUrl: 'https://www.espressif.com/sites/default/files/documentation/esp32-h2_datasheet_en.pdf',
    specs: { CPU: 'RISC-V 96MHz', Radio: 'BLE 5.3 + Thread/Zigbee/Matter', Flash: '4 MB' },
    pins: esp32H2DevKitLayout.pins,
    hasBle: true,
    hasUsb: true,
    builtInLedGpio: 8,
  },
  {
    kind: 'esp32-p4',
    name: 'ESP32-P4 Function EV Board',
    shortName: 'ESP32-P4',
    family: 'esp-riscv',
    familyLabel: 'ESP32-P4 Dual RISC-V',
    cpu: 'Dual HP RISC-V @ 400MHz',
    clockMhz: 400,
    flashKb: 16384,
    ramKb: 768,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 212,
    height: p4Layout.height,
    bodyColor: '#18181b',
    accentColor: '#ec4899',
    supportedLanguages: ['espidf', 'arduino', 'hex'],
    defaultLanguage: 'espidf',
    datasheetUrl: 'https://www.espressif.com/sites/default/files/documentation/esp32-p4_datasheet_en.pdf',
    specs: { CPU: 'Dual RISC-V 400MHz', Flash: '16 MB', SRAM: '768 KB', Periph: 'MIPI-CSI/DSI + H.264' },
    pins: p4Layout.pins,
    revisions: P4_REVISIONS,
    hasUsb: true,
  },
  {
    kind: 'esp32-cam',
    name: 'AI-Thinker ESP32-CAM (OV2640)',
    shortName: 'ESP32-CAM',
    family: 'esp-xtensa',
    familyLabel: 'ESP32-CAM Xtensa',
    cpu: 'Dual Xtensa LX6 + OV2640',
    clockMhz: 240,
    flashKb: 4096,
    ramKb: 520,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 196,
    height: esp32CamLayout.height,
    bodyColor: '#0f172a',
    accentColor: '#f43f5e',
    supportedLanguages: ['espidf', 'arduino', 'micropython', 'hex'],
    defaultLanguage: 'espidf',
    datasheetUrl: 'https://www.espressif.com/sites/default/files/documentation/esp32_datasheet_en.pdf',
    specs: { CPU: 'Dual Xtensa LX6', Camera: 'OV2640 2MP', FlashLED: 'GPIO4' },
    pins: esp32CamLayout.pins,
    hasWifi: true,
    hasBle: true,
    builtInLedGpio: 4,
    camera: AI_THINKER_CAMERA,
  },
  {
    kind: 'esp8266-nodemcu',
    name: 'NodeMCU v3 (ESP8266 ESP-12E)',
    shortName: 'NodeMCU 8266',
    family: 'esp-xtensa',
    familyLabel: 'ESP8266 Xtensa L106',
    cpu: 'Tensilica L106 @ 80MHz',
    clockMhz: 80,
    flashKb: 4096,
    ramKb: 80,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 196,
    height: esp8266Layout.height,
    bodyColor: '#0f172a',
    accentColor: '#fb7185',
    supportedLanguages: ['espidf', 'arduino', 'micropython', 'hex'],
    defaultLanguage: 'espidf',
    datasheetUrl: 'https://www.espressif.com/sites/default/files/documentation/0a-esp8266ex_datasheet_en.pdf',
    specs: { CPU: 'Xtensa L106', Clock: '80/160 MHz', SDK: 'ESP8266_RTOS_SDK (ESP-IDF API)', WiFi: '802.11b/g/n' },
    pins: esp8266Layout.pins,
    adcDivider: { rTopOhm: 220000, rBottomOhm: 100000, fullScaleV: 1 }, // schematic page 7 R13 220k / R14 100k; ESP8266EX TOUT range 0 to 1.0 V
    hasWifi: true,
    hasUsb: true,
    builtInLedGpio: 2,
  },
  {
    kind: 'wemos-d1-mini',
    name: 'Wemos D1 Mini (ESP8266)',
    shortName: 'D1 Mini',
    family: 'esp-xtensa',
    familyLabel: 'ESP8266 Xtensa L106',
    cpu: 'ESP8266EX @ 80MHz',
    clockMhz: 80,
    flashKb: 4096,
    ramKb: 80,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 176,
    height: d1MiniLayout.height,
    bodyColor: '#1e3a8a',
    accentColor: '#60a5fa',
    supportedLanguages: ['espidf', 'arduino', 'micropython', 'hex'],
    defaultLanguage: 'espidf',
    datasheetUrl: 'https://www.espressif.com/sites/default/files/documentation/0a-esp8266ex_datasheet_en.pdf',
    specs: { CPU: 'ESP8266EX', Clock: '80 MHz', SDK: 'ESP8266_RTOS_SDK (ESP-IDF API)' },
    pins: d1MiniLayout.pins,
    adcDivider: { rTopOhm: 220000, rBottomOhm: 100000, fullScaleV: 1 }, // Wemos D1 mini V3.0.0 schematic R1 220k / R2 100k; ESP8266EX TOUT range 0 to 1.0 V
    hasWifi: true,
    hasUsb: true,
    builtInLedGpio: 2,
  },
  {
    kind: 'xiao-esp32c3',
    name: 'Seeed Studio XIAO ESP32C3',
    shortName: 'XIAO C3',
    family: 'esp-riscv',
    familyLabel: 'ESP32 RISC-V',
    cpu: 'ESP32-C3 RISC-V @ 160MHz',
    clockMhz: 160,
    flashKb: 4096,
    ramKb: 400,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 168,
    height: xiaoC3Layout.height,
    bodyColor: '#111827',
    accentColor: '#34d399',
    supportedLanguages: ['espidf', 'arduino', 'micropython', 'hex'],
    defaultLanguage: 'espidf',
    datasheetUrl: 'https://www.espressif.com/sites/default/files/documentation/esp32-c3_datasheet_en.pdf',
    specs: { CPU: 'ESP32-C3 RISC-V', Form: 'XIAO Thumb-Size', Wireless: 'Wi-Fi + BLE 5', 'Pinout source': XIAO_C3_SOURCE },
    pins: xiaoC3Layout.pins,
    hasWifi: true,
    hasBle: true,
    hasUsb: true,
  },
  {
    kind: 'ch32v003-dev',
    name: 'WCH CH32V003F4P6 RISC-V',
    shortName: 'CH32V003',
    family: 'riscv',
    familyLabel: 'RISC-V RV32EC',
    cpu: 'QingKe V2A RV32EC @ 48MHz',
    clockMhz: 48,
    flashKb: 16,
    ramKb: 2,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 176,
    height: ch32v003Layout.height,
    bodyColor: '#1e293b',
    accentColor: '#facc15',
    supportedLanguages: ['avrc', 'arduino', 'hex'],
    defaultLanguage: 'arduino',
    datasheetUrl: 'https://www.wch-ic.com/downloads/CH32V003DS0_PDF.html',
    specs: { CPU: 'QingKe RV32EC', Clock: '48 MHz', Flash: '16 KB', SRAM: '2 KB', 'Pinout source': 'WCH CH32V003DS0 V1.8 TSSOP20 pin table and the openwch arduino_core_ch32 variant (digital pin numbers, A0-A7). Only PC1, PC2, PC5, PC6 are 5 V tolerant. No on-board LED. UNVERIFIED: the numeric value of the core A0..A7 constants (the simulator uses the digital pin number)' },
    pins: ch32v003Layout.pins,
  },
  // ---- PARTNER & EXTENDED ESP + ARM + LINUX BOARDS (12) ----
  {
    kind: 'xiao-esp32-s3',
    name: 'Seeed Studio XIAO ESP32-S3 Sense',
    shortName: 'XIAO S3',
    family: 'esp-xtensa',
    familyLabel: 'ESP32-S3 Xtensa LX7',
    cpu: 'Dual Xtensa LX7 + Camera/Mic',
    clockMhz: S3_CPU_FREQ_DEFAULT_MHZ, // guestClock.ts is the one source for the S3 guest clock
    flashKb: 8192,
    ramKb: 512,
    psramKb: 8192, // card: "PSRAM: 8 MB"
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 176,
    height: xiaoS3Layout.height,
    bodyColor: '#0f172a',
    accentColor: '#10b981',
    supportedLanguages: ['espidf', 'arduino', 'micropython', 'hex'],
    defaultLanguage: 'espidf',
    datasheetUrl: 'https://www.espressif.com/sites/default/files/documentation/esp32-s3_datasheet_en.pdf',
    specs: { CPU: 'Dual LX7 (240 MHz max)', Clock: guestClockSpecText('esp32-s3')!, PSRAM: '8 MB', Camera: 'OV2640 Sense', Wireless: 'Wi-Fi + BLE 5', 'Pinout source': XIAO_S3_SOURCE },
    pins: xiaoS3Layout.pins,
    hasWifi: true,
    hasBle: true,
    hasUsb: true,
    builtInLedGpio: 21,
  },
  {
    kind: 'metro-esp32-s3',
    name: 'Adafruit Metro ESP32-S3',
    shortName: 'Metro S3',
    family: 'esp-xtensa',
    familyLabel: 'ESP32-S3 Xtensa LX7',
    cpu: 'ESP32-S3 N16R8 dual Xtensa LX7',
    clockMhz: S3_CPU_FREQ_DEFAULT_MHZ, // guestClock.ts is the one source for the S3 guest clock
    flashKb: 16384,
    ramKb: 512,
    psramKb: 8192, // card: "PSRAM: 8 MB"
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 196,
    height: metroS3Layout.height,
    bodyColor: '#1e293b',
    accentColor: '#c084fc',
    supportedLanguages: ['espidf', 'arduino', 'micropython', 'hex'],
    defaultLanguage: 'arduino',
    datasheetUrl: 'https://www.espressif.com/sites/default/files/documentation/esp32-s3_datasheet_en.pdf',
    specs: { CPU: 'Dual LX7 (240 MHz max)', Clock: guestClockSpecText('esp32-s3')!, Flash: '16 MB', PSRAM: '8 MB', Wireless: 'Wi-Fi + BLE 5', Logic: '3.3V (not 5V tolerant)', 'Pinout source': METRO_S3_SOURCE },
    pins: metroS3Layout.pins,
    sketchAliases: METRO_S3_ALIASES,
    hasWifi: true,
    hasBle: true,
    hasUsb: true,
    builtInLedGpio: 13,
  },
  {
    kind: 'xiao-esp32-c6',
    name: 'Seeed Studio XIAO ESP32-C6',
    shortName: 'XIAO C6',
    family: 'esp-riscv',
    familyLabel: 'ESP32-C6 RISC-V',
    cpu: 'ESP32-C6 RISC-V @ 160MHz',
    clockMhz: 160,
    flashKb: 4096,
    ramKb: 512,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 176,
    height: xiaoC6Layout.height,
    bodyColor: '#0f172a',
    accentColor: '#06b6d4',
    supportedLanguages: ['espidf', 'arduino', 'micropython', 'hex'],
    defaultLanguage: 'espidf',
    datasheetUrl: 'https://www.espressif.com/sites/default/files/documentation/esp32-c6_datasheet_en.pdf',
    specs: { CPU: 'RISC-V 160MHz', Radio: 'Wi-Fi 6 + BLE 5.3 + Thread/Zigbee', 'Pinout source': XIAO_C6_SOURCE },
    pins: xiaoC6Layout.pins,
    hasWifi: true,
    hasBle: true,
    hasUsb: true,
    builtInLedGpio: 15,
  },
  {
    kind: 'thing-plus-esp32-c6',
    name: 'SparkFun Thing Plus ESP32-C6',
    shortName: 'Thing Plus C6',
    family: 'esp-riscv',
    familyLabel: 'ESP32-C6 RISC-V',
    cpu: 'ESP32-C6 RISC-V @ 160MHz',
    clockMhz: 160,
    flashKb: 16384,
    ramKb: 512,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 196,
    height: thingPlusC6Layout.height,
    bodyColor: '#1f2937',
    accentColor: '#ef4444',
    supportedLanguages: ['espidf', 'arduino', 'micropython', 'hex'],
    defaultLanguage: 'espidf',
    datasheetUrl: 'https://www.espressif.com/sites/default/files/documentation/esp32-c6_datasheet_en.pdf',
    specs: { CPU: 'RISC-V 160MHz', Radio: 'Wi-Fi 6 + BLE 5.3 + Thread/Zigbee', 'Pinout source': THING_PLUS_C6_SOURCE },
    pins: thingPlusC6Layout.pins,
    hasWifi: true,
    hasBle: true,
    hasUsb: true,
    builtInLedGpio: 23,
  },
  {
    kind: 'arduino-nano-esp32',
    name: 'Arduino Nano ESP32 (ESP32-S3)',
    shortName: 'Nano ESP32',
    family: 'esp-xtensa',
    familyLabel: 'ESP32-S3 Nano',
    cpu: 'u-blox NORA-W106 (ESP32-S3)',
    clockMhz: S3_CPU_FREQ_DEFAULT_MHZ, // guestClock.ts is the one source for the S3 guest clock
    flashKb: 16384,
    ramKb: 512,
    psramKb: 8192, // card: "PSRAM: 8 MB (octal)"
    psramMode: 'octal', // the same card line states the chip type
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 190,
    height: nanoEsp32Layout.height,
    bodyColor: '#0e7490',
    accentColor: '#38bdf8',
    supportedLanguages: ['espidf', 'arduino', 'micropython', 'hex'],
    defaultLanguage: 'espidf',
    datasheetUrl: 'https://docs.arduino.cc/resources/datasheets/ABX00083-datasheet.pdf',
    specs: { CPU: 'ESP32-S3 LX7', Clock: guestClockSpecText('esp32-s3')!, Flash: '16 MB', PSRAM: '8 MB (octal)', Form: 'Arduino Nano', 'Pinout source': NANO_ESP32_SOURCE },
    pins: nanoEsp32Layout.pins,
    hasWifi: true,
    hasBle: true,
    hasUsb: true,
    builtInLedGpio: 48,
  },
  {
    kind: 'wemos-lolin32',
    name: 'Wemos LOLIN32 Lite (ESP32)',
    shortName: 'LOLIN32 Lite',
    family: 'esp-xtensa',
    familyLabel: 'ESP32 Xtensa LX6',
    cpu: 'ESP32-D0WDQ6 Dual LX6',
    clockMhz: 240,
    flashKb: 4096,
    ramKb: 520,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 196,
    height: lolin32LiteLayout.height,
    bodyColor: '#1e293b',
    accentColor: '#38bdf8',
    supportedLanguages: ['espidf', 'arduino', 'micropython', 'hex'],
    defaultLanguage: 'espidf',
    datasheetUrl: 'https://www.espressif.com/sites/default/files/documentation/esp32_datasheet_en.pdf',
    specs: { CPU: 'Dual Xtensa LX6', Charger: 'LiPo JST', Wireless: 'Wi-Fi + BT', 'Pinout source': 'UNVERIFIED: pin set and order from a third-party list; bus pins and LED from the arduino-esp32 variant' },
    pins: lolin32LiteLayout.pins,
    hasWifi: true,
    hasBle: true,
    hasUsb: true,
    builtInLedGpio: 22,
  },
  {
    kind: 'wemos-lolin32-v1',
    name: 'Wemos LOLIN32 v1.0.0 (ESP32)',
    shortName: 'LOLIN32 v1',
    family: 'esp-xtensa',
    familyLabel: 'ESP32 Xtensa LX6',
    cpu: 'ESP32 (ESP-WROOM-32) Dual LX6',
    clockMhz: 240,
    flashKb: 4096,
    ramKb: 520,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 196,
    height: lolin32Layout.height,
    bodyColor: '#1e293b',
    accentColor: '#38bdf8',
    supportedLanguages: ['espidf', 'arduino', 'micropython', 'hex'],
    defaultLanguage: 'espidf',
    datasheetUrl: 'https://www.espressif.com/sites/default/files/documentation/esp32_datasheet_en.pdf',
    specs: { CPU: 'Dual Xtensa LX6', Charger: 'LiPo JST', Wireless: 'Wi-Fi + BT' },
    pins: lolin32Layout.pins,
    hasWifi: true,
    hasBle: true,
    hasUsb: true,
    builtInLedGpio: 5,
    builtInLedActiveLow: true,
  },
  {
    kind: 'm5stack-core',
    name: 'M5Stack Core (ESP32 + TFT + Speaker)',
    shortName: 'M5Stack Core',
    family: 'esp-xtensa',
    familyLabel: 'ESP32 Modular Kit',
    cpu: 'ESP32-D0WDQ6-V3 @ 240MHz',
    clockMhz: 240,
    flashKb: 16384,
    ramKb: 520,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 210,
    height: m5coreLayout.height,
    bodyColor: '#18181b',
    accentColor: '#f97316',
    supportedLanguages: ['espidf', 'arduino', 'micropython', 'hex'],
    defaultLanguage: 'espidf',
    datasheetUrl: 'https://www.espressif.com/sites/default/files/documentation/esp32_datasheet_en.pdf',
    specs: { CPU: 'ESP32 240MHz', Screen: '2.0" ILI9342C', Flash: '16 MB', Buttons: 'A/B/C' },
    pins: m5coreLayout.pins,
    hasWifi: true,
    hasBle: true,
    hasUsb: true,
    builtInLedGpio: 2,
  },
  {
    kind: 'm5stack-cardputer',
    name: 'M5Stack Cardputer ADV (ESP32-S3)',
    shortName: 'Cardputer S3',
    family: 'esp-xtensa',
    familyLabel: 'ESP32-S3 Handheld',
    cpu: 'M5StampS3 (ESP32-S3FN8)',
    clockMhz: 240,
    flashKb: 8192,
    ramKb: 512,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 214,
    height: m5CardputerLayout.height,
    bodyColor: '#27272a',
    accentColor: '#fb923c',
    supportedLanguages: ['espidf', 'arduino', 'micropython', 'hex'],
    defaultLanguage: 'espidf',
    datasheetUrl: 'https://www.espressif.com/sites/default/files/documentation/esp32-s3_datasheet_en.pdf',
    specs: { CPU: 'ESP32-S3', Display: '1.14" ST7789V2', Keyboard: '56-Key Matrix', IR: 'TX Built-in' },
    pins: m5CardputerLayout.pins,
    hasWifi: true,
    hasBle: true,
    hasUsb: true,
    builtInLedGpio: 21,
  },
  {
    kind: 'xiao-rp2040',
    name: 'Seeed Studio XIAO RP2040',
    shortName: 'XIAO RP2040',
    family: 'arm-cortex-m',
    familyLabel: 'ARM Cortex-M0+',
    cpu: 'RP2040 Dual Cortex-M0+',
    clockMhz: 133,
    flashKb: 2048,
    ramKb: 264,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 176,
    height: xiaoRp2040Layout.height,
    bodyColor: '#064e3b',
    accentColor: '#34d399',
    supportedLanguages: ['arduino', 'micropython', 'hex'],
    defaultLanguage: 'micropython',
    datasheetUrl: 'https://datasheets.raspberrypi.com/rp2040/rp2040-datasheet.pdf',
    specs: { CPU: 'RP2040 133MHz', Form: 'XIAO Stamp', RGB: 'WS2812 Built-in', 'Pinout source': XIAO_RP2040_SOURCE },
    pins: xiaoRp2040Layout.pins,
    hasUsb: true,
    builtInLedGpio: 25,
  },
  {
    kind: 'xiao-samd21',
    name: 'Seeed Studio XIAO SAMD21 (SAMD21G18)',
    shortName: 'XIAO SAMD21',
    family: 'arm-cortex-m',
    familyLabel: 'ARM Cortex-M0+',
    cpu: 'ATSAMD21G18A Cortex-M0+',
    clockMhz: 48,
    flashKb: 256,
    ramKb: 32,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 176,
    height: xiaoSamd21Layout.height,
    bodyColor: '#0b1220',
    accentColor: '#fbbf24',
    supportedLanguages: ['arduino', 'micropython', 'hex'],
    defaultLanguage: 'arduino',
    datasheetUrl: 'https://ww1.microchip.com/downloads/aemDocuments/documents/MCU32/ProductDocuments/DataSheets/SAM-D21-DA1-Family-Data-Sheet-DS40001882H.pdf',
    specs: {
      CPU: 'ARM Cortex-M0+',
      Clock: '48 MHz',
      Flash: '256 KB',
      SRAM: '32 KB',
      Logic: '3.3V (not 5V tolerant)',
      ADC: '12-bit, 11 inputs on D0-D10 (10-bit reads by default in the Arduino API)',
      DAC: '1 channel, 10-bit, on D0',
      PWM: '10 pads (D1-D10); D0 has no PWM channel',
      'Pinout source': XIAO_SAMD21_SOURCE,
    },
    pins: xiaoSamd21Layout.pins,
    // The Seeed core defines A0..A10 as the same numbers as D0..D10 (variant XIAO_m0: PIN_A0 0 to PIN_A10 10), so a sketch can write analogRead(A2) for the D2 pad.
    sketchAliases: { A0: 'D0', A1: 'D1', A2: 'D2', A3: 'D3', A4: 'D4', A5: 'D5', A6: 'D6', A7: 'D7', A8: 'D8', A9: 'D9', A10: 'D10' },
    hasUsb: true,
    internalLed: { gpio: 13, name: 'USER_LED', label: 'On-board user LED (PA17, not on a header pad)', labelAr: 'الـ LED المدمج (PA17، غير موجود في الهيدر)', aliases: ['LED', 'USER_LED'] },
    builtInLedActiveLow: true,
  },
  {
    kind: 'feather-rp2040',
    name: 'Adafruit Feather RP2040',
    shortName: 'Feather RP2040',
    family: 'arm-cortex-m',
    familyLabel: 'ARM Cortex-M0+',
    cpu: 'RP2040 Dual Cortex-M0+',
    clockMhz: 133,
    flashKb: 8192,
    ramKb: 264,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 196,
    height: featherRp2040Layout.height,
    bodyColor: '#1f2937',
    accentColor: '#f472b6',
    supportedLanguages: ['arduino', 'micropython', 'hex'],
    defaultLanguage: 'arduino',
    datasheetUrl: 'https://datasheets.raspberrypi.com/rp2040/rp2040-datasheet.pdf',
    specs: {
      CPU: 'Dual Cortex-M0+',
      Clock: '133 MHz',
      Flash: '8 MB QSPI',
      SRAM: '264 KB',
      Logic: '3.3V (not 5V tolerant)',
      ADC: '12-bit, 4 inputs on A0-A3 (10-bit reads by default in the Arduino API)',
      PWM: 'All GPIOs (8 slices, 16 channels)',
      'Pinout source': FEATHER_RP2040_SOURCE,
    },
    pins: featherRp2040Layout.pins,
    hasUsb: true,
    builtInLedGpio: 13,
  },
  {
    kind: 'thing-plus-rp2040',
    name: 'SparkFun Thing Plus RP2040',
    shortName: 'Thing Plus RP2040',
    family: 'arm-cortex-m',
    familyLabel: 'ARM Cortex-M0+',
    cpu: 'RP2040 Dual Cortex-M0+',
    clockMhz: 133,
    flashKb: 16384,
    ramKb: 264,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 196,
    height: thingPlusRp2040Layout.height,
    bodyColor: '#1f2937',
    accentColor: '#ef4444',
    supportedLanguages: ['arduino', 'micropython', 'hex'],
    defaultLanguage: 'arduino',
    datasheetUrl: 'https://datasheets.raspberrypi.com/rp2040/rp2040-datasheet.pdf',
    specs: {
      CPU: 'Dual Cortex-M0+',
      Clock: '133 MHz',
      Flash: '16 MB (W25Q128, 128 Mbit)',
      SRAM: '264 KB',
      Logic: '3.3V (not 5V tolerant)',
      ADC: '12-bit, 4 inputs on A0-A3 (10-bit reads by default in the Arduino API)',
      'Pinout source': THING_PLUS_RP2040_SOURCE,
    },
    pins: thingPlusRp2040Layout.pins,
    hasUsb: true,
    builtInLedGpio: 25,
  },
  {
    kind: 'badger-2350',
    name: 'Pimoroni Badger 2350 (RP2350 + ePaper)',
    shortName: 'Badger 2350',
    family: 'arm-cortex-m',
    familyLabel: 'ARM Cortex-M33',
    cpu: 'RP2350A Dual Cortex-M33',
    clockMhz: 250,
    flashKb: 16384,
    ramKb: 520,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 210,
    height: badgerLayout.height,
    bodyColor: '#1e1b4b',
    accentColor: '#f472b6',
    supportedLanguages: ['micropython', 'arduino', 'hex'],
    defaultLanguage: 'micropython',
    datasheetUrl: 'https://datasheets.raspberrypi.com/rp2350/rp2350-datasheet.pdf',
    specs: { CPU: 'RP2350 250MHz', Display: '2.7" four-level greyscale e-paper, 264 x 176', Flash: '16 MB QSPI', PSRAM: '8 MB', 'Pinout source': 'pimoroni/badger2350 board/pins.csv and the Pimoroni product page (opened 2026-11-27). UNVERIFIED: on-screen pin order (the board has no header) and the RM2 radio lines' },
    pins: badgerLayout.pins,
    hasUsb: true,
    hasWifi: true,
    hasBle: true,
  },
  {
    kind: 'rpi-zero-2w',
    name: 'Raspberry Pi Zero 2 W (40-Pin)',
    shortName: 'RPi Zero 2W',
    family: 'arm-cortex-a',
    familyLabel: 'ARM Cortex-A53 (Linux)',
    cpu: 'RP3A0 Quad Cortex-A53 @ 1GHz',
    clockMhz: 1000,
    flashKb: 65536,
    ramKb: 524288,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 236,
    height: rpi40Layout.height,
    bodyColor: '#166534',
    accentColor: '#86efac',
    supportedLanguages: ['micropython', 'hex'],
    defaultLanguage: 'micropython',
    datasheetUrl: 'https://datasheets.raspberrypi.com/rpizero2/raspberry-pi-zero-2-w-datasheet.pdf',
    specs: { CPU: 'Quad Cortex-A53', Clock: '1 GHz', RAM: '512 MB', Wireless: 'Wi-Fi + BLE' },
    pins: rpi40Layout.pins,
    hasWifi: true,
    hasBle: true,
    hasUsb: true,
  },
  {
    kind: 'rpi-3b',
    name: 'Raspberry Pi 3 Model B+ (40-Pin)',
    shortName: 'RPi 3B+',
    family: 'arm-cortex-a',
    familyLabel: 'ARM Cortex-A53 (Linux)',
    cpu: 'BCM2837B0 Quad Cortex-A53',
    clockMhz: 1400,
    flashKb: 65536,
    ramKb: 1048576,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 244,
    height: rpi40Layout.height,
    bodyColor: '#15803d',
    accentColor: '#4ade80',
    supportedLanguages: ['micropython', 'hex'],
    defaultLanguage: 'micropython',
    datasheetUrl: 'https://datasheets.raspberrypi.com/rpi3/raspberry-pi-3-b-plus-datasheet.pdf',
    specs: { CPU: 'Quad Cortex-A53', Clock: '1.4 GHz', RAM: '1 GB', GPIO: '40-Pin' },
    pins: rpi40Layout.pins,
    hasWifi: true,
    hasBle: true,
    hasUsb: true,
  },
  {
    kind: 'rpi-5',
    name: 'Raspberry Pi 5 (BCM2712 40-Pin)',
    shortName: 'Raspberry Pi 5',
    family: 'arm-cortex-a',
    familyLabel: 'ARM Cortex-A76 (Linux)',
    cpu: 'BCM2712 Quad Cortex-A76 @ 2.4GHz',
    clockMhz: 2400,
    flashKb: 65536,
    ramKb: 8388608,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 248,
    height: rpi40Layout.height,
    bodyColor: '#14532d',
    accentColor: '#22c55e',
    supportedLanguages: ['micropython', 'hex'],
    defaultLanguage: 'micropython',
    datasheetUrl: 'https://datasheets.raspberrypi.com/rpi5/raspberry-pi-5-datasheet.pdf',
    specs: { CPU: 'Quad Cortex-A76', Clock: '2.4 GHz', RAM: '8 GB', Southbridge: 'RP1 I/O' },
    pins: rpi40Layout.pins,
    hasWifi: true,
    hasBle: true,
    hasUsb: true,
  },
  {
    kind: 'unihiker-m10',
    name: 'DFRobot UNIHIKER M10 (Linux + Co-MCU)',
    shortName: 'UNIHIKER M10',
    family: 'arm-cortex-a',
    familyLabel: 'ARM Cortex-A35 (Python SBC)',
    cpu: 'Quad Cortex-A35 + GD32VF103',
    clockMhz: 1200,
    flashKb: 16777216,
    ramKb: 524288,
    operatingVoltage: 3.3,
    fiveVoltTolerantDefault: false,
    width: 220,
    height: unihikerLayoutDef.height,
    bodyColor: '#0f172a',
    accentColor: '#f59e0b',
    supportedLanguages: ['micropython', 'arduino', 'hex'],
    defaultLanguage: 'micropython',
    datasheetUrl: 'https://www.unihiker.com/wiki/hardware-spec',
    specs: { CPU: 'Quad Cortex-A35', Screen: '2.8" Touchscreen', Sensors: 'IMU + Mic + Light' },
    pins: unihikerLayoutDef.pins,
    hasWifi: true,
    hasBle: true,
    hasUsb: true,
  },
];

export function isEspBoard(board: BoardDefinition): boolean {
  return board.family === 'esp-xtensa' || board.family === 'esp-riscv' || board.kind.includes('esp');
}

const revisionCache = new Map<string, BoardDefinition>();
export function getBoardDefinition(
  kind: string,
  customBoards: BoardDefinition[] = [],
  revision?: string
): BoardDefinition {
  const normalized = kind === 'esp32' ? 'esp32-devkit-v1' : kind;
  const custom = customBoards.find((b) => b.kind === normalized || b.kind === kind);
  // An unknown kind draws as itself, not as the catalog's first board: drawing the Uno's geometry under another board's
  // name is the substitution the loader now refuses, and it would make a wrong board look real.
  const base = custom ?? MCU_CATALOG.find((b) => b.kind === normalized || b.kind === kind) ?? unresolvedBoardDefinition(normalized);
  const rev = revision && !custom ? base.revisions?.find((r) => r.id === revision) : undefined;
  if (!rev || rev === base.revisions![0]) return base;
  const key = `${base.kind}@${rev.id}`;
  let d = revisionCache.get(key);
  if (!d) { d = { ...base, builtInLedGpio: rev.builtInLedGpio ?? base.builtInLedGpio, pins: rev.pins ?? base.pins }; revisionCache.set(key, d); }
  return d;
}

/**
 * The board a project's `boardKind` names, or `undefined` when nothing defines it.
 * This is the plain catalog lookup: it answers what exists and nothing else, so a caller can ask whether a kind is
 * defined without being handed a stand-in. `getBoardDefinition` is the drawing path: it never falls back to another
 * board, and returns `unresolvedBoardDefinition(kind)` for a kind nothing defines, which draws a neutral card and
 * refuses to run. Anything that decides whether a board may run asks `getBoardDefinition(...).unresolved`.
 */
export function findBoardDefinition(kind: string, customBoards: BoardDefinition[] = []): BoardDefinition | undefined {
  const normalized = kind === 'esp32' ? 'esp32-devkit-v1' : kind;
  return customBoards.find((b) => b.kind === normalized || b.kind === kind)
    ?? MCU_CATALOG.find((b) => b.kind === normalized || b.kind === kind);
}

/**
 * What is drawn for a board whose kind nothing defines. Not another board: no pins, no cpu, no clock, a neutral card,
 * carrying the kind it could not resolve. The canvas shows the refusal in its place and the run refuses it too, so an
 * unresolved board is never mistaken for the Uno R3 the catalog used to substitute.
 */
export function unresolvedBoardDefinition(kind: string): BoardDefinition {
  return {
    kind,
    name: `Unknown board "${kind}"`,
    shortName: kind,
    family: 'avr8', // never read: a placeholder has no pins and no cpu, and nothing may run it
    familyLabel: 'Unknown',
    cpu: 'unknown',
    clockMhz: 0,
    flashKb: 0,
    ramKb: 0,
    operatingVoltage: 0,
    fiveVoltTolerantDefault: false,
    width: 160,
    height: 90,
    bodyColor: '#3a3f46',
    accentColor: '#8a8f98',
    // No language: nothing runs on this board, so no pane may claim one.
    supportedLanguages: [],
    defaultLanguage: 'arduino',
    datasheetUrl: '',
    specs: {},
    pins: [],
    unresolved: true,
  };
}

/** The one sentence an unknown board kind is refused with, so the loader and the folder import say the same thing. */
export function unknownBoardKindMessage(kind: string): string {
  return `The board kind "${kind}" is not a catalog kind and no custom board defines it, so the board it names could not be found. Nothing is run as another board: correct the kind, or add a custom board with that kind.`;
}

export function getDefaultSdkConfig(board: BoardDefinition): EspSdkConfig {
  let target = 'esp32';
  if (board.kind.includes('s3')) target = 'esp32s3';
  else if (board.kind.includes('s2')) target = 'esp32s2';
  else if (board.kind.includes('c3')) target = 'esp32c3';
  else if (board.kind.includes('c6')) target = 'esp32c6';
  else if (board.kind.includes('h2')) target = 'esp32h2';
  else if (board.kind.includes('p4')) target = 'esp32p4';
  else if (board.kind.includes('8266') || board.kind.includes('d1-mini')) target = 'esp8266';

  return {
    target,
    cpuFreqMhz: guestCpuDefaultMhz(board.kind) ?? board.clockMhz, // one configured guest clock (guestClock.ts); the catalog value only for a kind it does not describe
    flashSizeMb: Math.max(2, Math.round(board.flashKb / 1024)),
    freeRtosHz: 1000,
    logLevel: 'INFO',
    wifiEnabled: Boolean(board.hasWifi),
    bleEnabled: Boolean(board.hasBle),
    psramEnabled: board.kind.includes('s3') || board.kind.includes('cam'),
    stackSizeBytes: 4096,
  };
}

export interface StarterTemplateOption {
  id: string;
  title: string;
  language: LanguageMode;
  fileName: string;
  code: string;
}

/** Starter templates for a board that is already in a project: uses the board's own revision (LED pin). */
export function getStarterTemplatesForProjectBoard(board: TcsBoard, customBoards: BoardDefinition[] = []): StarterTemplateOption[] {
  return getStarterTemplatesForBoard(getBoardDefinition(board.boardKind, customBoards, board.revision));
}

export function getStarterTemplatesForBoard(board: BoardDefinition): StarterTemplateOption[] {
  const ledGpio = board.builtInLedGpio ?? 2;
  const templates: StarterTemplateOption[] = [];

  if (board.camera && board.supportedLanguages.includes('arduino')) {
    // Camera boards start with a working capture sketch; camera_pins macros come from this board's own wiring.
    templates.push({
      id: 'camera-capture',
      title: `${board.camera.sensor} camera capture (Arduino)`,
      language: 'arduino',
      fileName: 'camera_capture.ino',
      code: `// ${board.shortName}: initialise the on-board ${board.camera.sensor} and grab frames.
// Set what the camera sees in Board settings -> Camera (test pattern, picture or webcam).
#include "esp_camera.h"
#include "camera_pins.h"   // PWDN_GPIO_NUM, XCLK_GPIO_NUM, Y2..Y9_GPIO_NUM ... for this board

camera_config_t config;

void setup() {
  Serial.begin(115200);

  config.ledc_channel = LEDC_CHANNEL_0;
  config.ledc_timer   = LEDC_TIMER_0;
  config.pin_d0 = Y2_GPIO_NUM;  config.pin_d1 = Y3_GPIO_NUM;
  config.pin_d2 = Y4_GPIO_NUM;  config.pin_d3 = Y5_GPIO_NUM;
  config.pin_d4 = Y6_GPIO_NUM;  config.pin_d5 = Y7_GPIO_NUM;
  config.pin_d6 = Y8_GPIO_NUM;  config.pin_d7 = Y9_GPIO_NUM;
  config.pin_xclk  = XCLK_GPIO_NUM;
  config.pin_pclk  = PCLK_GPIO_NUM;
  config.pin_vsync = VSYNC_GPIO_NUM;
  config.pin_href  = HREF_GPIO_NUM;
  config.pin_sccb_sda = SIOD_GPIO_NUM;
  config.pin_sccb_scl = SIOC_GPIO_NUM;
  config.pin_pwdn  = PWDN_GPIO_NUM;
  config.pin_reset = RESET_GPIO_NUM;
  config.xclk_freq_hz = 20000000;
  config.pixel_format = PIXFORMAT_JPEG;
  config.frame_size   = FRAMESIZE_VGA;
  config.jpeg_quality = 12;
  config.fb_count     = 1;
  // DRAM, not the driver's PSRAM default: this one sketch ships for both camera boards, and the AI-Thinker module has no PSRAM,
  // so a PSRAM frame buffer there fails init. DRAM is valid on the S3-CAM too, it just holds fewer buffers.
  config.fb_location  = CAMERA_FB_IN_DRAM;

  esp_err_t err = esp_camera_init(&config);
  if (err != ESP_OK) {
    Serial.printf("Camera init failed with error 0x%x\n", err);
    return;
  }

  sensor_t * s = esp_camera_sensor_get();
  s->set_framesize(s, FRAMESIZE_QVGA);
  Serial.printf("Sensor PID=0x%x\n", s->id.PID);
}

void loop() {
  camera_fb_t * fb = esp_camera_fb_get();
  if (!fb) {
    Serial.println("Camera capture failed");
    delay(1000);
    return;
  }
  Serial.printf("Frame %dx%d, %d bytes\n", fb->width, fb->height, fb->len);
  esp_camera_fb_return(fb);   // always give the buffer back
  delay(1000);
}
`,
    });
  }

  if (board.supportedLanguages.includes('espidf')) {
    templates.push(
      {
        id: 'espidf-blink',
        title: 'ESP-IDF GPIO Blink (FreeRTOS)',
        language: 'espidf',
        fileName: 'main.c',
        code: `// ESP-IDF Blink & Telemetry Example (${board.shortName})
#include <stdio.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "driver/gpio.h"
#include "esp_log.h"

static const char *TAG = "MAIN";
#define LED_PIN GPIO_NUM_${ledGpio}

void app_main(void)
{
    gpio_reset_pin(LED_PIN);
    gpio_set_direction(LED_PIN, GPIO_MODE_OUTPUT);
    ESP_LOGI(TAG, "Starting ${board.shortName} ESP-IDF Blink on GPIO%d", LED_PIN);

    int tick = 0;
    while (1) {
        gpio_set_level(LED_PIN, 1);
        ESP_LOGI(TAG, "[%d] LED ON", tick);
        vTaskDelay(pdMS_TO_TICKS(500));

        gpio_set_level(LED_PIN, 0);
        ESP_LOGI(TAG, "[%d] LED OFF", tick++);
        vTaskDelay(pdMS_TO_TICKS(500));
    }
}
`,
      },
      {
        id: 'espidf-ledc-pwm',
        title: 'ESP-IDF LEDC PWM Breathing',
        language: 'espidf',
        fileName: 'main.c',
        code: `// ESP-IDF LEDC Hardware PWM Fade (${board.shortName})
#include <stdio.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "driver/ledc.h"
#include "esp_log.h"

#define PWM_GPIO GPIO_NUM_${ledGpio}

void app_main(void)
{
    ledc_timer_config_t timer = {
        .speed_mode = LEDC_LOW_SPEED_MODE,
        .duty_resolution = LEDC_TIMER_8_BIT,
        .timer_num = LEDC_TIMER_0,
        .freq_hz = 5000
    };
    ledc_timer_config(&timer);

    ledc_channel_config_t ch = {
        .gpio_num = PWM_GPIO,
        .speed_mode = LEDC_LOW_SPEED_MODE,
        .channel = LEDC_CHANNEL_0,
        .duty = 0
    };
    ledc_channel_config(&ch);
    ESP_LOGI("LEDC", "Breathing PWM initialized on GPIO%d", PWM_GPIO);

    while (1) {
        for (int duty = 0; duty <= 255; duty += 25) {
            ledc_set_duty(LEDC_LOW_SPEED_MODE, LEDC_CHANNEL_0, duty);
            ledc_update_duty(LEDC_LOW_SPEED_MODE, LEDC_CHANNEL_0);
            vTaskDelay(pdMS_TO_TICKS(60));
        }
        for (int duty = 255; duty >= 0; duty -= 25) {
            ledc_set_duty(LEDC_LOW_SPEED_MODE, LEDC_CHANNEL_0, duty);
            ledc_update_duty(LEDC_LOW_SPEED_MODE, LEDC_CHANNEL_0);
            vTaskDelay(pdMS_TO_TICKS(60));
        }
    }
}
`,
      },
      {
        id: 'espidf-i2c-pn532',
        title: 'ESP-IDF I2C Scanner + PN532 NFC + FreeRTOS',
        language: 'espidf',
        fileName: 'main.c',
        code: `// ESP-IDF I2C + FreeRTOS Multi-Task Demo
#include <stdio.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "driver/gpio.h"
#include "driver/i2c.h"
#include "esp_log.h"

static const char *TAG = "IDF_I2C";
#define LED_GPIO GPIO_NUM_${ledGpio}

void blink_task(void *pvParam) {
    gpio_reset_pin(LED_GPIO);
    gpio_set_direction(LED_GPIO, GPIO_MODE_OUTPUT);
    while (1) {
        gpio_set_level(LED_GPIO, 1);
        vTaskDelay(pdMS_TO_TICKS(400));
        gpio_set_level(LED_GPIO, 0);
        vTaskDelay(pdMS_TO_TICKS(400));
    }
}

void app_main(void)
{
    i2c_config_t conf = {
        .mode = I2C_MODE_MASTER,
        .sda_io_num = 8,
        .scl_io_num = 9,
        .master.clk_speed = 400000
    };
    i2c_param_config(I2C_NUM_0, &conf);
    i2c_driver_install(I2C_NUM_0, I2C_MODE_MASTER, 0, 0, 0);
    ESP_LOGI(TAG, "I2C Master ready (SDA=8, SCL=9)");

    xTaskCreate(blink_task, "blink_task", 2048, NULL, 5, NULL);

    while (1) {
        ESP_LOGI(TAG, "Polling I2C bus for PN532 / OLED / BME280...");
        vTaskDelay(pdMS_TO_TICKS(1500));
    }
}
`,
      }
    );
  }

  if (board.supportedLanguages.includes('arduino')) {
    templates.push({
      id: 'arduino-blink-serial',
      title: 'Arduino C++ Blink + Serial Monitor',
      language: 'arduino',
      fileName: 'sketch.ino',
      code: `// Arduino C++ Sketch (${board.shortName})
#define LED_PIN ${ledGpio}

void setup() {
  Serial.begin(115200);
  pinMode(LED_PIN, OUTPUT);
  Serial.println("${board.shortName} ready!");
}

void loop() {
  digitalWrite(LED_PIN, HIGH);
  Serial.println("LED -> HIGH");
  delay(500);
  digitalWrite(LED_PIN, LOW);
  Serial.println("LED -> LOW");
  delay(500);
}
`,
    });
  }

  if (board.supportedLanguages.includes('stm32hal')) {
    templates.push({
      id: 'stm32-hal-blink',
      title: 'STM32 HAL GPIO Toggle (PC13 / PA5)',
      language: 'stm32hal',
      fileName: 'main.c',
      code: `// STM32Cube HAL Firmware (${board.shortName})
#include "main.h"

int main(void) {
  HAL_Init();
  SystemClock_Config();
  MX_GPIO_Init();

  while (1) {
    HAL_GPIO_TogglePin(GPIOC, GPIO_PIN_13);
    HAL_UART_Transmit(&huart1, "STM32 HAL Tick\\r\\n", 16, 100);
    HAL_Delay(500);
  }
}
`,
    });
  }

  if (board.supportedLanguages.includes('avrc')) {
    const portLetter = board.kind.includes('atmega32a') || board.kind.includes('atmega16a') ? 'A' : 'B';
    const bit = board.kind === 'arduino-uno' || board.kind === 'arduino-nano' || board.kind === 'atmega328p-dip28' ? 5 : 0;
    templates.push({
      id: 'avr-bare-metal',
      title: `AVR Bare-Metal DDR${portLetter}/PORT${portLetter} Registers`,
      language: 'avrc',
      fileName: 'main.c',
      code: `// Bare-Metal AVR C Register Programming (${board.shortName})
#include <avr/io.h>
#include <util/delay.h>

int main(void) {
  DDR${portLetter} |= (1 << ${bit});
  while (1) {
    PORT${portLetter} ^= (1 << ${bit});
    _delay_ms(500);
  }
}
`,
    });
  }

  if (board.supportedLanguages.includes('micropython')) {
    templates.push({
      id: 'micropython-blink',
      title: 'MicroPython machine.Pin Blink',
      language: 'micropython',
      fileName: 'main.py',
      code: `# MicroPython Firmware (${board.shortName})
from machine import Pin
import time

led = Pin(${ledGpio}, Pin.OUT)
print("${board.shortName} MicroPython Booted")

while True:
    led.value(1)
    print("LED ON")
    time.sleep(0.5)
    led.value(0)
    print("LED OFF")
    time.sleep(0.5)
`,
    });
  }

  return templates;
}

/** An active-low on-board LED (Blue Pill PC13) lights only while its pin is an output driven low; an input or undriven pin leaves it off (the real LED has no current path then). */
export function activeLowLedLit(drive: { mode: string; digitalHigh: boolean } | undefined): boolean {
  return drive !== undefined && drive.mode === 'output' && !drive.digitalHigh;
}
