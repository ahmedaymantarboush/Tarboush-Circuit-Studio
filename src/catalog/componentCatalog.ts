import type {
  BehaviorModelType,
  ComponentCategory,
  ComponentDefinition,
  InteractiveControlDef,
  PackageStyle,
  PinDef,
  PinType,
} from '../types/circuit';
import { ADDED_PARTS } from './addedParts';
import { registeredPartDefinitions } from '../parts/catalogAdapter';
import { BB_H, BB_W, breadboardHalfPins } from '../parts/breadboardStrips';

function twoPin(aLabel = 'A', bLabel = 'B', aType: PinType = 'passive', bType: PinType = 'passive'): PinDef[] {
  return [
    { id: 'A', label: aLabel, side: 'left', offset: 22, type: aType },
    { id: 'B', label: bLabel, side: 'right', offset: 22, type: bType },
  ];
}

function ledPins(): PinDef[] {
  return [
    { id: 'A', label: 'A (+)', side: 'left', offset: 22, type: 'passive' },
    { id: 'K', label: 'K (-)', side: 'right', offset: 22, type: 'passive' },
  ];
}

function modulePinsLeft(list: Array<[string, string, PinType]>, start = 20, pitch = 16): { pins: PinDef[]; height: number } {
  const pins: PinDef[] = list.map(([id, label, type], idx) => ({
    id,
    label,
    side: 'left',
    offset: start + idx * pitch,
    type,
  }));
  return { pins, height: Math.max(56, start + Math.max(0, list.length - 1) * pitch + 20) };
}

function dipIcPins(
  leftLabels: Array<[string, PinType]>,
  rightLabels: Array<[string, PinType]>,
  start = 22,
  pitch = 16
): { pins: PinDef[]; height: number } {
  const pins: PinDef[] = [];
  leftLabels.forEach(([label, type], i) => {
    pins.push({ id: label, label: `${i + 1} ${label}`, side: 'left', offset: start + i * pitch, type });
  });
  rightLabels.forEach(([label, type], i) => {
    const num = leftLabels.length + rightLabels.length - i;
    pins.push({ id: label, label: `${num} ${label}`, side: 'right', offset: start + i * pitch, type });
  });
  return {
    pins,
    height: Math.max(64, start + (Math.max(leftLabels.length, rightLabels.length) - 1) * pitch + 20),
  };
}

function makePart(
  kind: string,
  name: string,
  partNumber: string,
  category: ComponentCategory,
  description: string,
  packageStyle: PackageStyle,
  width: number,
  height: number,
  bodyColor: string,
  pins: PinDef[],
  behavior: BehaviorModelType,
  datasheetUrl: string,
  specs: Record<string, string>,
  defaultProps: Record<string, any> = {},
  interactiveControls?: InteractiveControlDef[],
  extra?: Partial<ComponentDefinition>
): ComponentDefinition {
  return {
    kind,
    name,
    partNumber,
    category,
    description,
    packageStyle,
    width,
    height,
    bodyColor,
    pins,
    datasheetUrl,
    specs,
    behavior,
    defaultProps,
    interactiveControls,
    ...extra,
  };
}

// Helper for 2-pin LED variants
/** `dcMaxMa` is the datasheet DC forward-current limit when one was read for this colour (it sets the overcurrent warning); other colours keep the solver default. */
function ledPart(kind: string, name: string, colorHex: string, vf: number, wavelength: string, dcMaxMa?: number, sheet?: { part: string; url: string }): ComponentDefinition {
  return makePart(
    kind,
    name,
    sheet?.part ?? `LED-${kind.replace('led-', '').toUpperCase()}`,
    'LEDs & Lighting',
    `${name} with realistic forward voltage Vf=${vf}V and SPICE thermal current modeling.`,
    'led',
    68,
    44,
    colorHex,
    ledPins(),
    'led',
    sheet?.url ?? 'https://www.kingbrightusa.com/images/catalog/SPEC/WP7113ID.pdf',
    { ForwardVoltage: `${vf}V`, MaxCurrent: dcMaxMa ? `${dcMaxMa} mA DC` : '20 mA (35mA abs)', Peak: wavelength },
    dcMaxMa ? { color: colorHex, forwardVoltage: vf, maxCurrentMa: dcMaxMa } : { color: colorHex, forwardVoltage: vf },
    [{ key: 'color', label: 'Color', kind: 'color' }],
    { typicalCurrentMa: 15, accentColor: colorHex }
  );
}

// Helper for quick breakout sensor modules
function sensorModule(
  kind: string,
  name: string,
  partNumber: string,
  description: string,
  bodyColor: string,
  pinSpecs: Array<[string, string, PinType]>,
  behavior: BehaviorModelType,
  datasheetUrl: string,
  specs: Record<string, string>,
  defaultProps: Record<string, any>,
  controls: InteractiveControlDef[],
  i2cAddress?: number
): ComponentDefinition {
  const { pins, height } = modulePinsLeft(pinSpecs);
  return makePart(
    kind,
    name,
    partNumber,
    'Sensors',
    description,
    'sensor-module',
    132,
    height,
    bodyColor,
    pins,
    behavior,
    datasheetUrl,
    specs,
    defaultProps,
    controls,
    { i2cAddress, typicalCurrentMa: 2 }
  );
}

const dip74hc595 = dipIcPins(
  [['QB', 'gpio'], ['QC', 'gpio'], ['QD', 'gpio'], ['QE', 'gpio'], ['QF', 'gpio'], ['QG', 'gpio'], ['QH', 'gpio'], ['GND', 'gnd']],
  [['VCC', 'vcc'], ['QA', 'gpio'], ['SER', 'spi_mosi'], ['OE', 'gpio'], ['RCLK', 'spi_cs'], ['SRCLK', 'spi_sck'], ['SRCLR', 'gpio'], ['QH*', 'gpio']]
);

const dip74hc165 = dipIcPins(
  [['SH/LD', 'gpio'], ['CLK', 'spi_sck'], ['E', 'gpio'], ['F', 'gpio'], ['G', 'gpio'], ['H', 'gpio'], ['!QH', 'gpio'], ['GND', 'gnd']],
  [['VCC', 'vcc'], ['CLK_INH', 'gpio'], ['D', 'gpio'], ['C', 'gpio'], ['B', 'gpio'], ['A', 'gpio'], ['SER', 'gpio'], ['QH', 'spi_miso']]
);

const dipNe555 = dipIcPins(
  [['GND', 'gnd'], ['TRIG', 'passive'], ['OUT', 'gpio'], ['RESET', 'passive']],
  [['VCC', 'vcc'], ['DISCH', 'passive'], ['THRES', 'passive'], ['CTRL', 'passive']]
);

const dipLm358 = dipIcPins(
  [['OUT1', 'passive'], ['IN1-', 'passive'], ['IN1+', 'passive'], ['GND', 'gnd']],
  [['VCC', 'vcc'], ['OUT2', 'passive'], ['IN2-', 'passive'], ['IN2+', 'passive']]
);

// LM741 (TI LM741 datasheet SNOSC25D, section 5, 8-pin PDIP): 1 OFFSET NULL, 2 IN-, 3 IN+, 4 V-, 5 OFFSET NULL, 6 OUT, 7 V+, 8 NC.
// Right-hand column is listed from pin 8 down to pin 5.
const dipLm741 = dipIcPins(
  [['NULL1', 'passive'], ['IN-', 'passive'], ['IN+', 'passive'], ['V-', 'gnd']],
  [['NC', 'passive'], ['V+', 'vcc'], ['OUT', 'passive'], ['NULL2', 'passive']]
);

const dipLogic14 = (fnLabel: string) =>
  dipIcPins(
    [['1A', 'gpio'], ['1B', 'gpio'], ['1Y', 'gpio'], ['2A', 'gpio'], ['2B', 'gpio'], [`2Y`, 'gpio'], ['GND', 'gnd']],
    [['VCC', 'vcc'], ['4B', 'gpio'], ['4A', 'gpio'], ['4Y', 'gpio'], ['3B', 'gpio'], ['3A', 'gpio'], ['3Y', 'gpio']]
  );

const dipNot14 = dipIcPins(
  [['1A', 'gpio'], ['1Y', 'gpio'], ['2A', 'gpio'], ['2Y', 'gpio'], ['3A', 'gpio'], ['3Y', 'gpio'], ['GND', 'gnd']],
  [['VCC', 'vcc'], ['6A', 'gpio'], ['6Y', 'gpio'], ['5A', 'gpio'], ['5Y', 'gpio'], ['4A', 'gpio'], ['4Y', 'gpio']]
);

const dipL293d = dipIcPins(
  [['EN1', 'pwm'], ['IN1', 'gpio'], ['OUT1', 'passive'], ['GND', 'gnd'], ['GND2', 'gnd'], ['OUT2', 'passive'], ['IN2', 'gpio'], ['VCC2', 'vcc']],
  [['VCC1', 'vcc'], ['IN4', 'gpio'], ['OUT4', 'passive'], ['GND3', 'gnd'], ['GND4', 'gnd'], ['OUT3', 'passive'], ['IN3', 'gpio'], ['EN2', 'pwm']]
);

const dipUln2003 = dipIcPins(
  [['IN1', 'gpio'], ['IN2', 'gpio'], ['IN3', 'gpio'], ['IN4', 'gpio'], ['IN5', 'gpio'], ['IN6', 'gpio'], ['IN7', 'gpio'], ['GND', 'gnd']],
  [['OUT1', 'passive'], ['OUT2', 'passive'], ['OUT3', 'passive'], ['OUT4', 'passive'], ['OUT5', 'passive'], ['OUT6', 'passive'], ['OUT7', 'passive'], ['COM', 'vcc']]
);

const dipMcp23017 = dipIcPins(
  [['GPB0', 'gpio'], ['GPB1', 'gpio'], ['GPB2', 'gpio'], ['GPB3', 'gpio'], ['GPB4', 'gpio'], ['GPB5', 'gpio'], ['GPB6', 'gpio'], ['GPB7', 'gpio'], ['VDD', 'vcc'], ['VSS', 'gnd'], ['NC', 'passive'], ['SCL', 'i2c_scl'], ['SDA', 'i2c_sda'], ['NC2', 'passive']],
  [['GPA7', 'gpio'], ['GPA6', 'gpio'], ['GPA5', 'gpio'], ['GPA4', 'gpio'], ['GPA3', 'gpio'], ['GPA2', 'gpio'], ['GPA1', 'gpio'], ['GPA0', 'gpio'], ['INTA', 'gpio'], ['INTB', 'gpio'], ['RESET', 'gpio'], ['A2', 'gpio'], ['A1', 'gpio'], ['A0', 'gpio']],
  22,
  14
);

const dipCd4017 = dipIcPins(
  [['Q5', 'gpio'], ['Q1', 'gpio'], ['Q0', 'gpio'], ['Q2', 'gpio'], ['Q6', 'gpio'], ['Q7', 'gpio'], ['Q3', 'gpio'], ['VSS', 'gnd']],
  [['VDD', 'vcc'], ['RST', 'gpio'], ['CLK', 'gpio'], ['CLK_EN', 'gpio'], ['CO', 'gpio'], ['Q9', 'gpio'], ['Q4', 'gpio'], ['Q8', 'gpio']]
);

export const COMPONENT_CATALOG: ComponentDefinition[] = [
  // ============ 1. PASSIVES & POWER (18) ============
  makePart(
    'resistor',
    'Axial Resistor',
    'RES-AXIAL-1/4W',
    'Passives & Power',
    'Precision 1/4W axial resistor with dynamic 4-band color rings and full MNA SPICE conductance.',
    'axial-passive',
    92,
    44,
    '#d6b37c',
    twoPin('A', 'B'),
    'resistor',
    'https://www.yageo.com/upload/media/product/productsearch/datasheet/rchip/PYu-CFR_51.pdf',
    { Power: '0.25 W', Tolerance: '±5%', TempCoeff: '±200 ppm/°C' },
    { resistance: 220 },
    [{ key: 'resistance', label: 'Resistance (Ω)', kind: 'number', min: 1, max: 10000000, step: 10, unit: 'Ω' }]
  ),
  makePart(
    'capacitor-ceramic',
    'Ceramic Capacitor',
    'CAP-MLCC-100nF',
    'Passives & Power',
    'Non-polarized MLCC decoupling/filtering capacitor used in RC low-pass and crystal circuits.',
    'axial-passive',
    78,
    44,
    '#d97706',
    twoPin('1', '2'),
    'capacitor',
    'https://datasheets.avx.com/cx5r.pdf',
    { Capacitance: '100 nF – 10 µF', Voltage: '50V', Dielectric: 'X7R' },
    { capacitanceUf: 0.1, polarized: false },
    [{ key: 'capacitanceUf', label: 'Capacitance (µF)', kind: 'number', min: 0.001, max: 1000, step: 0.1, unit: 'µF' }]
  ),
  makePart(
    'capacitor-electrolytic',
    'Electrolytic Capacitor',
    'CAP-ELEC-100uF',
    'Passives & Power',
    'Polarized aluminum electrolytic bulk filter capacitor. Warns on reverse polarity!',
    'axial-passive',
    82,
    46,
    '#1d4ed8',
    twoPin('+ (A)', '- (K)'),
    'capacitor',
    'https://www.nichicon.com/getmedia/fbce3bfe-2a92-4d81-8c8d-1bee760e082f/e-uvr.pdf',
    { Capacitance: '1 to 22000 µF (UVR series)', Tolerance: '±20 % at 120 Hz, 20 °C', 'tan δ': '0.08 to 0.28 max at 120 Hz (6.3 to 100 V ratings)', Polarized: 'Yes' },
    { capacitanceUf: 100, polarized: true },
    [{ key: 'capacitanceUf', label: 'Capacitance (µF)', kind: 'number', min: 1, max: 4700, step: 10, unit: 'µF' }]
  ),
  makePart(
    'inductor',
    'Power Inductor',
    'IND-100uH',
    'Passives & Power',
    'Ferrite-core inductor for LC filters and buck/boost converter simulation.',
    'axial-passive',
    84,
    44,
    '#334155',
    twoPin('1', '2'),
    'inductor',
    'https://www.bourns.com/docs/Product-Datasheets/srn6045.pdf',
    { Inductance: '100 µH ±20 %', DCR: '0.494 Ω max', Irms: '0.7 A', Isat: '0.8 A' },
    { inductanceUh: 100 },
    [{ key: 'inductanceUh', label: 'Inductance (µH)', kind: 'number', min: 1, max: 10000, step: 10, unit: 'µH' }]
  ),
  makePart(
    'potentiometer',
    'Rotary Potentiometer (10kΩ)',
    'POT-B10K',
    'Passives & Power',
    '3-terminal variable voltage divider with interactive knob directly feeding MNA/ADC pins.',
    'three-pin',
    92,
    72,
    '#0284c7',
    [
      { id: 'VCC', label: '1 (VCC)', side: 'left', offset: 20, type: 'passive' },
      { id: 'SIG', label: '2 (WIPER)', side: 'left', offset: 36, type: 'passive' },
      { id: 'GND', label: '3 (GND)', side: 'left', offset: 52, type: 'passive' },
    ],
    'potentiometer',
    'https://www.bourns.com/docs/Product-Datasheets/PTV09.pdf',
    { TotalResistance: '10 kΩ', Taper: 'Linear (B)', Power: '0.05 W' },
    { resistance: 10000, position: 0.5 },
    [
      { key: 'position', label: 'Knob Position', kind: 'slider', min: 0, max: 1, step: 0.01 },
      { key: 'resistance', label: 'Total Resistance (Ω)', kind: 'number', min: 100, max: 1000000, step: 1000, unit: 'Ω' },
    ]
  ),
  makePart(
    'slide-potentiometer',
    'Linear Slide Potentiometer',
    'POT-SLIDE-10K',
    'Passives & Power',
    'Linear fader potentiometer for analog dimming and audio/control inputs.',
    'pcb-module',
    116,
    66,
    '#0f766e',
    [
      { id: 'VCC', label: 'VCC', side: 'left', offset: 18, type: 'passive' },
      { id: 'SIG', label: 'OUT', side: 'left', offset: 34, type: 'passive' },
      { id: 'GND', label: 'GND', side: 'left', offset: 50, type: 'passive' },
    ],
    'potentiometer',
    'https://www.bourns.com/docs/Product-Datasheets/PTL.pdf',
    { Travel: '45 mm', Resistance: '10 kΩ', Power: '0.125 W' },
    { resistance: 10000, position: 0.5 },
    [{ key: 'position', label: 'Slider Position', kind: 'slider', min: 0, max: 1, step: 0.01 }]
  ),
  makePart(
    'ldr',
    'Photoresistor (GL5528 LDR)',
    'LDR-GL5528',
    'Passives & Power',
    'CdS light-dependent resistor: 8 to 20 kΩ at 10 lux, 1 MΩ minimum in the dark, gamma 0.7.',
    'axial-passive',
    82,
    46,
    '#b45309',
    twoPin('1', '2'),
    'resistor',
    'https://cdn.sparkfun.com/datasheets/Sensors/LightImaging/SEN-09088.pdf',
    { DarkRes: '1 MΩ min (0 lux)', LightRes10Lux: '8 to 20 kΩ (model uses 14 kΩ, the midpoint: an assumption)', Gamma: '0.7 (10 to 100 lux)', Power: '100 mW', Vmax: '150 V' },
    { resistance: 10000, lux: 400, ldrR10Ohm: 14000, ldrGamma: 0.7 },
    [{ key: 'lux', label: 'Ambient Light (Lux)', kind: 'slider', min: 0, max: 2000, step: 10, unit: 'lx' }]
  ),
  makePart(
    'thermistor-ntc',
    'NTC Thermistor (10kΩ, NTCLE100E3103)',
    'NTCLE100E3103',
    'Passives & Power',
    '10 kΩ NTC thermistor, B25/85 3977 K, beta-equation resistance curve (-40 to +125 °C).',
    'axial-passive',
    82,
    46,
    '#0f172a',
    twoPin('1', '2'),
    'resistor',
    'https://www.vishay.com/docs/29049/ntcle100.pdf',
    { R25: '10 kΩ (tolerance 2, 3 or 5 % by suffix)', 'B25/85': '3977 K ±0.75 %', Range: '-40 °C to +125 °C', Pmax: '500 mW at 55 °C', 'Time constant': '15 s' },
    { resistance: 10000, temperatureC: 25, r25: 10000, beta: 3977 },
    [{ key: 'temperatureC', label: 'Temperature (°C)', kind: 'slider', min: -40, max: 125, step: 1, unit: '°C' }]
  ),
  makePart(
    'fuse-500ma',
    'Resettable PTC Fuse (500mA)',
    '60R050',
    'Passives & Power',
    'Resettable PTC fuse, hold 0.50 A, trip 1.00 A, 60 V. The simulator shows the current and warns above hold and trip; it does not trip.',
    'axial-passive',
    76,
    44,
    '#ca8a04',
    twoPin('1', '2'),
    'resistor',
    'https://www.farnell.com/datasheets/578265.pdf',
    { Ihold: '0.50 A (20 °C still air)', Itrip: '1.00 A', Vmax: '60 V', Imax: '40 A', Pd: '0.77 W (tripped)', 'Time to trip': '4.0 s max at 2.5 A', 'R min': '0.500 Ω', 'R 1max': '1.170 Ω' },
    { resistance: 0.5, ptcHoldMa: 500, ptcTripMa: 1000 }
  ),
  makePart(
    'crystal-16mhz',
    '16 MHz Quartz Crystal',
    'XTAL-16.000MHZ',
    'Passives & Power',
    'HC-49S 16MHz crystal resonator for bare AVR/ARM clock pins.',
    'axial-passive',
    82,
    44,
    '#94a3b8',
    twoPin('XTAL1', 'XTAL2'),
    'none',
    'https://abracon.com/Resonators/ABLS.pdf',
    { Frequency: '16.000 MHz', LoadCap: '18 pF' },
    { frequencyMhz: 16 }
  ),
  makePart(
    'power-5v',
    'VCC 5V Rail Source',
    'PWR-5V',
    'Passives & Power',
    'Regulated +5.0V DC power rail source.',
    'power-source',
    72,
    44,
    '#dc2626',
    [{ id: 'OUT', label: '+5V', side: 'right', offset: 22, type: 'vcc' }],
    'power-vcc',
    'https://www.ti.com/lit/ds/symlink/lm7805.pdf',
    { Voltage: '5.0 V', CurrentLimit: 'none (ideal source, not enforced)' },
    { voltage: 5.0 }
  ),
  makePart(
    'power-3v3',
    'VCC 3.3V Rail Source',
    'PWR-3V3',
    'Passives & Power',
    'Regulated +3.3V DC power rail source.',
    'power-source',
    72,
    44,
    '#ea580c',
    [{ id: 'OUT', label: '+3.3V', side: 'right', offset: 22, type: 'vcc' }],
    'power-vcc',
    'https://www.ti.com/lit/ds/symlink/lm1117.pdf',
    { Voltage: '3.3 V', CurrentLimit: 'none (ideal source, not enforced)' },
    { voltage: 3.3 }
  ),
  makePart(
    'power-gnd',
    'GND Ground Reference',
    'PWR-GND',
    'Passives & Power',
    '0V ground reference node for SPICE nodal analysis.',
    'power-source',
    72,
    44,
    '#334155',
    [{ id: 'GND', label: 'GND (0V)', side: 'left', offset: 22, type: 'gnd' }],
    'power-gnd',
    'https://en.wikipedia.org/wiki/Ground_(electricity)',
    { Reference: '0.0 V' },
    {}
  ),
  makePart(
    'battery-9v',
    '9V Alkaline Battery',
    'BAT-6LR61-9V',
    'Passives & Power',
    '9V battery pack with 550mAh capacity for battery life estimator.',
    'power-source',
    96,
    58,
    '#1e293b',
    twoPin('+', '-'),
    'power-vcc',
    'https://data.energizer.com/pdfs/522.pdf',
    { Voltage: '9.0 V', Capacity: 'about 550 mAh (sheet chart: 600, 560, 440 at 10, 25, 50 mA)' },
    { voltage: 9.0, capacityMah: 550 }
  ),
  makePart(
    'battery-cr2032',
    'CR2032 3V Coin Cell',
    'BAT-CR2032',
    'Passives & Power',
    '3.0V lithium coin cell (235mAh typical to 2.0V) for low-power IoT nodes and RTC backup.',
    'power-source',
    78,
    56,
    '#64748b',
    twoPin('+', '-'),
    'power-vcc',
    'https://energizer.com/wp-content/uploads/2025/01/cr2032.pdf',
    { Voltage: '3.0 V', Capacity: '235 mAh (typ, to 2.0 V at 15 kohm)' },
    { voltage: 3.0, capacityMah: 235 }
  ),
  makePart(
    'battery-18650',
    '18650 Li-Ion Cell (3.6V)',
    'NCR18650B',
    'Passives & Power',
    'Rechargeable 3.6V lithium-ion battery cell (Panasonic NCR18650B, 3350mAh typical).',
    'power-source',
    102,
    52,
    '#2563eb',
    twoPin('+', '-'),
    'power-vcc',
    'https://www.batteryspace.com/prod-specs/NCR18650B.pdf',
    { Nominal: '3.6 V', Capacity: '3350 mAh typ (3200 mAh min rated)' },
    { voltage: 3.6, capacityMah: 3350 }
  ),
  makePart(
    'bench-psu',
    'Variable Bench Power Supply',
    'PSU-VAR-DC',
    'Passives & Power',
    'Adjustable 1.2V–24V regulated DC power supply.',
    'power-source',
    114,
    62,
    '#0f172a',
    twoPin('+', '-'),
    'power-vcc',
    'https://www.ti.com/lit/ds/symlink/lm317.pdf',
    { Range: '1.2V - 24.0V (slider range)', CurrentLimit: 'none (ideal source, not enforced)' },
    { voltage: 5.0 },
    [{ key: 'voltage', label: 'Output Voltage (V)', kind: 'slider', min: 1.2, max: 24, step: 0.1, unit: 'V' }]
  ),

  // ============ 2. SEMICONDUCTORS & ANALOG ICs (19) ============
  makePart('diode-1n4148', '1N4148 Signal Diode', '1N4148', 'Semiconductors & Analog ICs', 'Fast switching silicon diode (Vf = 0.7V).', 'axial-passive', 80, 42, '#dc2626', twoPin('A', 'K'), 'diode', 'https://www.vishay.com/docs/81857/1n4148.pdf', { Vf: '1V max @10mA', Vrrm: '100V', If: '300mA' }, { forwardVoltage: 0.7 }),
  makePart('diode-1n4007', '1N4007 Rectifier Diode', '1N4007', 'Semiconductors & Analog ICs', '1A 1000V general purpose rectifier & flyback diode.', 'axial-passive', 80, 42, '#1e293b', twoPin('A', 'K'), 'diode', 'https://www.vishay.com/docs/88503/1n4001.pdf', { Vf: '1.1V max @1A', Vrrm: '1000V', If: '1A' }, { forwardVoltage: 0.75 }),
  makePart('diode-zener-5v1', '5.1V Zener Diode (1N4733A)', '1N4733A', 'Semiconductors & Analog ICs', '5.1V Zener voltage clamp & shunt reference diode.', 'axial-passive', 82, 42, '#b91c1c', twoPin('A', 'K'), 'zener', 'https://www.vishay.com/docs/85816/1n4728a.pdf', { Vz: '5.1 V nom. at 49 mA (±5 %)', Power: '1300 mW (Ptot, leads at ambient)', Izm: '178 mA max' }, { forwardVoltage: 0.7, zenerVoltage: 5.1, zenerTestMa: 49, zenerImpedanceOhm: 7 }),
  makePart('diode-schottky-1n5819', '1N5819 Schottky Diode', '1N5819', 'Semiconductors & Analog ICs', 'Fast Schottky barrier diode, 1 A, 40 V, low forward drop.', 'axial-passive', 82, 42, '#0f172a', twoPin('A', 'K'), 'diode', 'https://www.vishay.com/docs/88525/1n5817.pdf', { Vf: '0.60 V max VF at 1 A (0.90 V max at 3.1 A); a maximum, so the model reads high at light load', 'IF(AV)': '1 A', VRRM: '40 V', IFSM: '25 A (8.3 ms)' }, { forwardVoltage: 0.6, vfCurrentMa: 1000 }),
  makePart(
    'bridge-rectifier',
    'Bridge Rectifier (MB10S)',
    'MB10S',
    'Semiconductors & Analog ICs',
    'Full-wave 4-diode bridge rectifier IC.',
    'dip-ic',
    92,
    64,
    '#1e293b',
    [
      { id: 'AC1', label: '~1', side: 'left', offset: 22, type: 'passive' },
      { id: 'AC2', label: '~2', side: 'left', offset: 42, type: 'passive' },
      { id: 'PLUS', label: '+', side: 'right', offset: 22, type: 'vcc' },
      { id: 'MINUS', label: '-', side: 'right', offset: 42, type: 'gnd' },
    ],
    'bridge-rectifier',
    'https://www.diodes.com/assets/Datasheets/MB10S.pdf',
    { Vrrm: '1000V', Io: '0.8A', Vf: '1.1V max @0.8A per diode' },
    { forwardVoltage: 1.0 }
  ),
  makePart(
    'bjt-2n2222',
    'NPN Transistor (2N2222A)',
    '2N2222A',
    'Semiconductors & Analog ICs',
    'General-purpose NPN BJT amplifier/switch in TO-92 (Ic max 600mA continuous).',
    'three-pin',
    76,
    66,
    '#18181b',
    [
      { id: 'C', label: 'C (Collector)', side: 'right', offset: 18, type: 'passive' },
      { id: 'B', label: 'B (Base)', side: 'left', offset: 33, type: 'passive' },
      { id: 'E', label: 'E (Emitter)', side: 'right', offset: 48, type: 'passive' },
    ],
    'transistor-npn',
    'https://www.onsemi.com/pdf/datasheet/p2n2222a-d.pdf',
    { Type: 'NPN', IcMax: '600 mA', hFE: '100–300' },
    { beta: 150 }
  ),
  makePart(
    'bjt-2n3906',
    'PNP Transistor (2N3906)',
    '2N3906',
    'Semiconductors & Analog ICs',
    'General-purpose PNP high-side switching transistor.',
    'three-pin',
    76,
    66,
    '#27272a',
    [
      { id: 'E', label: 'E (Emitter)', side: 'right', offset: 18, type: 'passive' },
      { id: 'B', label: 'B (Base)', side: 'left', offset: 33, type: 'passive' },
      { id: 'C', label: 'C (Collector)', side: 'right', offset: 48, type: 'passive' },
    ],
    'transistor-pnp',
    'https://www.onsemi.com/pdf/datasheet/2n3906-d.pdf',
    { Type: 'PNP', IcMax: '200 mA', hFE: '100–300' },
    { beta: 150 }
  ),
  makePart(
    'mosfet-irlz44n',
    'N-MOSFET Logic Level (IRLZ44N)',
    'IRLZ44N',
    'Semiconductors & Analog ICs',
    'Logic-level 55V 47A N-Channel power MOSFET driven directly by 3.3V/5V GPIO.',
    'three-pin',
    84,
    68,
    '#0f172a',
    [
      { id: 'G', label: 'G (Gate)', side: 'left', offset: 34, type: 'gpio' },
      { id: 'D', label: 'D (Drain)', side: 'right', offset: 20, type: 'passive' },
      { id: 'S', label: 'S (Source)', side: 'right', offset: 48, type: 'passive' },
    ],
    'mosfet-n',
    'https://www.infineon.com/dgdl/irlz44npbf.pdf',
    { Vds: '55V', Id: '47A', RdsOn: '22 mΩ', VgsTh: '1.0–2.0V' },
    { vth: 1.5, rdsOn: 0.022 }
  ),
  makePart(
    'mosfet-irf9540',
    'P-MOSFET (IRF9540N)',
    'IRF9540N',
    'Semiconductors & Analog ICs',
    'High-side P-Channel power MOSFET (-100V, -23A).',
    'three-pin',
    84,
    68,
    '#1e293b',
    [
      { id: 'G', label: 'G (Gate)', side: 'left', offset: 34, type: 'gpio' },
      { id: 'S', label: 'S (Source)', side: 'right', offset: 20, type: 'passive' },
      { id: 'D', label: 'D (Drain)', side: 'right', offset: 48, type: 'passive' },
    ],
    'mosfet-p',
    'https://www.infineon.com/dgdl/irf9540npbf.pdf',
    { Vds: '-100V', Id: '-23A', RdsOn: '0.117 Ω max @VGS -10V' },
    { vth: 3, rdsOn: 0.117, rdsOnVgs: 10 }
  ),
  makePart('uln2003a', 'ULN2003A 7-Ch Darlington Array', 'ULN2003A', 'Semiconductors & Analog ICs', '7-channel 500mA high-voltage Darlington sink driver for relays & steppers.', 'dip-ic', 124, dipUln2003.height, '#18181b', dipUln2003.pins, 'logic-gate', 'https://www.ti.com/lit/ds/symlink/uln2003a.pdf', { Channels: '7', IcPerCh: '500 mA peak', VceMax: '50V', VceSat: '1.0 V typ at 200 mA', ClampVf: '1.7 V typ at 350 mA' }, {}),
  makePart(
    'optocoupler-pc817',
    'PC817 Optocoupler',
    'PC817',
    'Semiconductors & Analog ICs',
    'Galvanically isolated LED-phototransistor optocoupler (5kVrms).',
    'dip-ic',
    92,
    58,
    '#f8fafc',
    [
      { id: 'A', label: '1 Anode', side: 'left', offset: 20, type: 'passive' },
      { id: 'K', label: '2 Cathode', side: 'left', offset: 38, type: 'passive' },
      { id: 'C', label: '4 Collector', side: 'right', offset: 20, type: 'passive' },
      { id: 'E', label: '3 Emitter', side: 'right', offset: 38, type: 'passive' },
    ],
    'optocoupler',
    'https://www.farnell.com/datasheets/73758.pdf',
    { Isolation: '5000 Vrms', CTR: '50–600% (IF 5 mA)' },
    {}
  ),
  makePart('lm358', 'LM358 Dual Op-Amp', 'LM358', 'Semiconductors & Analog ICs', 'Dual single-supply operational amplifier DIP-8 IC.', 'dip-ic', 112, dipLm358.height, '#1e293b', dipLm358.pins, 'opamp', 'https://www.ti.com/lit/ds/symlink/lm358.pdf', { Channels: '2', GBW: '1 MHz', Supply: '3V–32V' }, {}),
  makePart('lm741', 'LM741 General Op-Amp', 'LM741', 'Semiconductors & Analog ICs', 'Classic general-purpose operational amplifier.', 'dip-ic', 112, dipLm741.height, '#1e293b', dipLm741.pins, 'opamp', 'https://www.ti.com/lit/ds/symlink/lm741.pdf', { SlewRate: '0.5 V/µs', Gain: '200 V/mV' }, { opampPins: 'IN+,IN-,OUT,V+,V-' }),
  makePart('lm393', 'LM393 Dual Comparator', 'LM393', 'Semiconductors & Analog ICs', 'Dual differential voltage comparator with open-collector output.', 'dip-ic', 112, dipLm358.height, '#1e293b', dipLm358.pins, 'opamp', 'https://www.ti.com/lit/ds/symlink/lm393.pdf', { ResponseTime: '1.3 µs', Supply: '2V–36V' }, { openCollector: true }),
  makePart('ne555', 'NE555 Precision Timer IC', 'NE555P', 'Semiconductors & Analog ICs', 'Classic 555 timer: comparators on TRIG, THRES and CTRL set a latch that drives OUT and DISCH. Astable or monostable behaviour comes from the RA, RB and C you wire to it.', 'dip-ic', 114, dipNe555.height, '#1e293b', dipNe555.pins, 'ne555', 'https://www.ti.com/lit/ds/symlink/ne555.pdf', { Supply: '4.5V–16V', MaxFreq: '500 kHz', Output: '200 mA' }, {}),
  makePart(
    'reg-7805',
    'L7805 5V Linear Regulator',
    'L7805CV',
    'Semiconductors & Analog ICs',
    '1.5A fixed +5V linear voltage regulator.',
    'three-pin',
    86,
    66,
    '#0f172a',
    [
      { id: 'IN', label: '1 IN (7-35V)', side: 'left', offset: 20, type: 'vcc' },
      { id: 'GND', label: '2 GND', side: 'left', offset: 46, type: 'gnd' },
      { id: 'OUT', label: '3 OUT (+5V)', side: 'right', offset: 33, type: 'vcc' },
    ],
    'regulator',
    'https://www.st.com/resource/en/datasheet/l78.pdf',
    { Vout: '5.0 V', IoutMax: '1.5 A' },
    { outputVoltage: 5.0, dropoutV: 2 }
  ),
  makePart(
    'reg-ams1117-3v3',
    'AMS1117-3.3 LDO Regulator',
    'AMS1117-3.3',
    'Semiconductors & Analog ICs',
    '1A low-dropout +3.3V regulator for ESP32/ARM supplies.',
    'three-pin',
    92,
    66,
    '#1e293b',
    [
      { id: 'IN', label: 'VIN (4.5-12V)', side: 'left', offset: 20, type: 'vcc' },
      { id: 'GND', label: 'GND', side: 'left', offset: 46, type: 'gnd' },
      { id: 'OUT', label: 'VOUT (+3.3V)', side: 'right', offset: 33, type: 'vcc' },
    ],
    'regulator',
    'http://www.advanced-monolithic.com/pdf/ds1117.pdf',
    { Vout: '3.3 V', Dropout: '1.1 V', IoutMax: '1.0 A' },
    { outputVoltage: 3.3, dropoutV: 1.1 }
  ),
  makePart(
    'reg-lm317',
    'LM317 Adjustable Regulator',
    'LM317T',
    'Semiconductors & Analog ICs',
    '1.25V–37V adjustable linear regulator.',
    'three-pin',
    86,
    66,
    '#1e293b',
    [
      { id: 'IN', label: 'VIN', side: 'left', offset: 20, type: 'vcc' },
      { id: 'ADJ', label: 'ADJ', side: 'left', offset: 46, type: 'passive' },
      { id: 'OUT', label: 'VOUT', side: 'right', offset: 33, type: 'vcc' },
    ],
    'regulator',
    'https://www.ti.com/lit/ds/symlink/lm317.pdf',
    { Range: '1.25V–37V', IoutMax: '1.5 A' },
    { outputVoltage: 3.3, dropoutV: 3 }
  ),
  makePart(
    'level-shifter-4ch',
    '4-Ch Bidirectional Level Shifter (3.3V ↔ 5V)',
    'BSS138-4CH',
    'Semiconductors & Analog ICs',
    'Protects 3.3V ESP32/ARM pins when interfacing with 5V Arduino/LCD/Ultrasonic signals.',
    'pcb-module',
    132,
    114,
    '#1d4ed8',
    [
      { id: 'LV', label: 'LV (3.3V)', side: 'left', offset: 20, type: 'vcc' },
      { id: 'LV1', label: 'LV1', side: 'left', offset: 36, type: 'gpio' },
      { id: 'LV2', label: 'LV2', side: 'left', offset: 52, type: 'gpio' },
      { id: 'LV3', label: 'LV3', side: 'left', offset: 68, type: 'gpio' },
      { id: 'LV4', label: 'LV4', side: 'left', offset: 84, type: 'gpio' },
      { id: 'GND', label: 'GND', side: 'left', offset: 100, type: 'gnd' },
      { id: 'HV', label: 'HV (5V)', side: 'right', offset: 20, type: 'vcc' },
      { id: 'HV1', label: 'HV1', side: 'right', offset: 36, type: 'gpio' },
      { id: 'HV2', label: 'HV2', side: 'right', offset: 52, type: 'gpio' },
      { id: 'HV3', label: 'HV3', side: 'right', offset: 68, type: 'gpio' },
      { id: 'HV4', label: 'HV4', side: 'right', offset: 84, type: 'gpio' },
      { id: 'GND2', label: 'GND', side: 'right', offset: 100, type: 'gnd' },
    ],
    'level-shifter',
    'https://cdn.sparkfun.com/datasheets/BreakoutBoards/BSS138.pdf',
    { Channels: '4 bidirectional', PullUps: '10 kΩ to LV and to HV on every channel', BSS138: 'VGS(th) 0.8 to 1.5 V, RDS(on) 6.0 Ω max at VGS 4.5 V' },
    {}
  ),

  // ============ 3. LEDs & LIGHTING (15) ============
  ledPart('led-red', 'Red LED (5mm)', '#ef4444', 1.85, '627 nm', 30),
  ledPart('led-green', 'Green LED (5mm)', '#22c55e', 2.0, '565 nm', 25, { part: 'WP7113GD', url: 'https://www.kingbrightusa.com/images/catalog/SPEC/WP7113GD.pdf' }),
  ledPart('led-blue', 'Blue LED (5mm)', '#3b82f6', 3.3, '460 nm', 30, { part: 'WP7113QBC-D', url: 'https://www.kingbrightusa.com/images/catalog/SPEC/WP7113QBC-D.pdf' }),
  ledPart('led-yellow', 'Yellow LED (5mm)', '#eab308', 1.95, '590 nm', 30, { part: 'WP7113YD', url: 'https://www.kingbrightusa.com/images/catalog/SPEC/WP7113YD.pdf' }),
  ledPart('led-white', 'White LED (5mm)', '#f8fafc', 3.3, 'x 0.31, y 0.31', 30, { part: 'WP7113QWC-D', url: 'https://www.kingbrightusa.com/images/catalog/SPEC/WP7113QWC-D.pdf' }),
  ledPart('led-orange', 'Orange LED (5mm)', '#f97316', 2.0, '610 nm', 30, { part: 'WP7113SEC', url: 'https://www.kingbrightusa.com/images/catalog/SPEC/WP7113SEC.pdf' }),
  ledPart('led-purple', 'Purple / UV LED', '#a855f7', 3.8, '400 nm', 30, { part: 'L-7113UVC', url: 'https://www.rcscomponents.kiev.ua/datasheets/l7113uvc.pdf' }),
  ledPart('led-ir', 'IR Emitter LED (940nm)', '#7f1d1d', 1.2, '940 nm', 50, { part: 'WP7113F3C', url: 'https://www.kingbrightusa.com/images/catalog/SPEC/WP7113F3C.pdf' }),
  makePart(
    'led-rgb',
    'RGB LED (Common Cathode)',
    'LED-RGB-CC',
    'LEDs & Lighting',
    'Tri-color R/G/B LED with real independent PWM color mixing.',
    'led',
    86,
    78,
    '#64748b',
    [
      { id: 'R', label: 'R', side: 'left', offset: 18, type: 'passive' },
      { id: 'GND', label: 'COM (-)', side: 'left', offset: 34, type: 'gnd' },
      { id: 'G', label: 'G', side: 'left', offset: 50, type: 'passive' },
      { id: 'B', label: 'B', side: 'left', offset: 66, type: 'passive' },
    ],
    'rgb-led',
    'https://uelectronics.com/wp-content/uploads/2018/02/Led-RGB-Catodo-comun-YSL-R596CR3G4B5C-C10.pdf',
    { Type: 'Common Cathode', Vf_R: '2.0V', Vf_G: '3.2V', Vf_B: '3.2V', TestCurrent: '20 mA' },
    { commonAnode: false, vfR: 2.0, vfG: 3.2, vfB: 3.2, vfCurrentMa: 20, maxCurrentMa: 20 }
  ),
  makePart(
    'led-rgb-ca',
    'RGB LED (Common Anode)',
    'LED-RGB-CA',
    'LEDs & Lighting',
    'Tri-color R/G/B LED with shared +VCC anode.',
    'led',
    86,
    78,
    '#475569',
    [
      { id: 'R', label: 'R', side: 'left', offset: 18, type: 'passive' },
      { id: 'VCC', label: 'COM (+)', side: 'left', offset: 34, type: 'vcc' },
      { id: 'G', label: 'G', side: 'left', offset: 50, type: 'passive' },
      { id: 'B', label: 'B', side: 'left', offset: 66, type: 'passive' },
    ],
    'rgb-led',
    'https://uelectronics.com/wp-content/uploads/2018/02/Led-RGB-Catodo-comun-YSL-R596CR3G4B5C-C10.pdf',
    { Type: 'Common Anode', Vf_R: '2.0V', Vf_G: '3.2V', Vf_B: '3.2V', TestCurrent: '20 mA' },
    { commonAnode: true, vfR: 2.0, vfG: 3.2, vfB: 3.2, vfCurrentMa: 20, maxCurrentMa: 20 }
  ),
  makePart(
    'led-bar-graph',
    '10-Segment LED Bar Graph',
    'HDSP-4830',
    'LEDs & Lighting',
    '10 independent red LEDs, one anode and one cathode pin each (Broadcom HDSP-4830), driven from GPIO or 74HC595 with a resistor per segment.',
    'display',
    136,
    182,
    '#1e293b',
    // Sheet pinout (AV02-1798EN): pins 1..10 are the anodes of segments a..j, pins 20..11 their cathodes (segment a: pin 1 and 20, segment j: pin 10 and 11).
    Array.from({ length: 10 }, (_, i): PinDef => ({
      id: `A${i + 1}`,
      label: `A${i + 1}`,
      side: 'left',
      offset: 18 + i * 16,
      type: 'passive',
    })).concat(
      Array.from({ length: 10 }, (_, i): PinDef => ({
        id: `K${i + 1}`,
        label: `K${i + 1}`,
        side: 'right',
        offset: 18 + i * 16,
        type: 'passive',
      })),
    ),
    'led',
    'https://docs.broadcom.com/doc/AV02-1798EN',
    { Segments: '10', Color: 'Red (AlInGaP)', ForwardVoltage: '2.05V', MaxCurrent: '30 mA DC per segment', Peak: '631 nm' },
    { segments: 10, forwardVoltage: 2.05, maxCurrentMa: 30 }
  ),
  makePart(
    'neopixel-single',
    'WS2812B Single NeoPixel',
    'WS2812B',
    'LEDs & Lighting',
    'Addressable 24-bit GRB NeoPixel LED driven by Adafruit_NeoPixel or ESP-IDF RMT.',
    'led',
    88,
    66,
    '#0f172a',
    [
      { id: 'VCC', label: 'VDD', side: 'left', offset: 18, type: 'vcc' },
      { id: 'DIN', label: 'DIN', side: 'left', offset: 34, type: 'gpio' },
      { id: 'GND', label: 'GND', side: 'left', offset: 50, type: 'gnd' },
      { id: 'DOUT', label: 'DOUT', side: 'right', offset: 34, type: 'gpio' },
    ],
    'neopixel',
    'https://cdn-shop.adafruit.com/datasheets/WS2812B.pdf',
    { Protocol: '800 kHz 1-Wire GRB', Supply: '3.5V–5.3V' },
    { count: 1 }
  ),
  makePart(
    'neopixel-strip-8',
    'WS2812B NeoPixel Stick (8 LEDs)',
    'WS2812B-8',
    'LEDs & Lighting',
    '8-pixel addressable RGB LED bar.',
    'pcb-module',
    180,
    64,
    '#0f172a',
    [
      { id: 'VCC', label: '5V', side: 'left', offset: 18, type: 'vcc' },
      { id: 'DIN', label: 'DIN', side: 'left', offset: 34, type: 'gpio' },
      { id: 'GND', label: 'GND', side: 'left', offset: 50, type: 'gnd' },
      { id: 'DOUT', label: 'DOUT', side: 'right', offset: 34, type: 'gpio' },
    ],
    'neopixel',
    'https://cdn-shop.adafruit.com/datasheets/WS2812B.pdf',
    { LEDs: '8 x WS2812B', MaxCurrent: '480 mA' },
    { count: 8 }
  ),
  makePart(
    'neopixel-ring-16',
    'WS2812B NeoPixel Ring (16 LEDs)',
    'WS2812B-RING16',
    'LEDs & Lighting',
    '16-pixel circular addressable RGB ring.',
    'pcb-module',
    136,
    136,
    '#0f172a',
    [
      { id: 'VCC', label: '5V', side: 'left', offset: 48, type: 'vcc' },
      { id: 'DIN', label: 'DIN', side: 'left', offset: 68, type: 'gpio' },
      { id: 'GND', label: 'GND', side: 'left', offset: 88, type: 'gnd' },
    ],
    'neopixel',
    'https://cdn-shop.adafruit.com/datasheets/WS2812B.pdf',
    { LEDs: '16 x WS2812B', MaxCurrent: '960 mA' },
    { count: 16 }
  ),
  makePart(
    'traffic-light',
    'Traffic Light LED Module',
    'TRAFFIC-3LED',
    'LEDs & Lighting',
    'Pre-resistered Red/Yellow/Green signal module.',
    'pcb-module',
    92,
    92,
    '#18181b',
    [
      { id: 'GND', label: 'GND', side: 'left', offset: 20, type: 'gnd' },
      { id: 'R', label: 'RED', side: 'left', offset: 38, type: 'gpio' },
      { id: 'Y', label: 'YEL', side: 'left', offset: 56, type: 'gpio' },
      { id: 'G', label: 'GRN', side: 'left', offset: 74, type: 'gpio' },
    ],
    'led',
    'https://www.kingbrightusa.com/images/catalog/SPEC/WP7113ID.pdf',
    { Supply: '3.3V–5V', Resistors: '330Ω per LED (assumed, no sheet)' },
    {}
  ),

  // ============ 4. DISPLAYS (10) ============
  makePart(
    'lcd-1602-i2c',
    'LCD 16x2 Display (I2C PCF8574)',
    'LCD1602-I2C',
    'Displays',
    '16-character x 2-line alphanumeric LCD at I2C 0x27 (LiquidCrystal_I2C).',
    'display',
    196,
    96,
    '#14532d',
    [
      { id: 'GND', label: 'GND', side: 'left', offset: 24, type: 'gnd' },
      { id: 'VCC', label: 'VCC', side: 'left', offset: 40, type: 'vcc' },
      { id: 'SDA', label: 'SDA', side: 'left', offset: 56, type: 'i2c_sda' },
      { id: 'SCL', label: 'SCL', side: 'left', offset: 72, type: 'i2c_scl' },
    ],
    'lcd1602',
    'https://www.sparkfun.com/datasheets/LCD/HD44780.pdf',
    { Resolution: '16x2 chars', Interface: 'I2C (0x27)', Supply: '5.0V' },
    { cols: 16, rows: 2, i2cAddress: 0x27 },
    undefined,
    { i2cAddress: 0x27, typicalCurrentMa: 25 }
  ),
  makePart(
    'lcd-1602-parallel',
    'LCD 16x2 Parallel (HD44780)',
    'LCD1602-PAR',
    'Displays',
    'Classic 16-pin HD44780 parallel 4-bit/8-bit LCD.',
    'display',
    196,
    116,
    '#166534',
    [
      { id: 'VSS', label: 'VSS(GND)', side: 'left', offset: 18, type: 'gnd' },
      { id: 'VDD', label: 'VDD(5V)', side: 'left', offset: 34, type: 'vcc' },
      { id: 'RS', label: 'RS', side: 'left', offset: 50, type: 'gpio' },
      { id: 'EN', label: 'E', side: 'left', offset: 66, type: 'gpio' },
      { id: 'D4', label: 'D4', side: 'left', offset: 82, type: 'gpio' },
      { id: 'D5', label: 'D5', side: 'left', offset: 98, type: 'gpio' },
      { id: 'D6', label: 'D6', side: 'right', offset: 34, type: 'gpio' },
      { id: 'D7', label: 'D7', side: 'right', offset: 50, type: 'gpio' },
    ],
    'lcd1602',
    'https://www.sparkfun.com/datasheets/LCD/HD44780.pdf',
    { Controller: 'HD44780', Mode: '4-bit / 8-bit' },
    { cols: 16, rows: 2 },
    undefined,
    { typicalCurrentMa: 25 }
  ),
  makePart(
    'lcd-2004-i2c',
    'LCD 20x4 Display (I2C)',
    'LCD2004-I2C',
    'Displays',
    '20-character x 4-line blue backlight I2C LCD.',
    'display',
    218,
    114,
    '#1e3a8a',
    [
      { id: 'GND', label: 'GND', side: 'left', offset: 28, type: 'gnd' },
      { id: 'VCC', label: 'VCC', side: 'left', offset: 46, type: 'vcc' },
      { id: 'SDA', label: 'SDA', side: 'left', offset: 64, type: 'i2c_sda' },
      { id: 'SCL', label: 'SCL', side: 'left', offset: 82, type: 'i2c_scl' },
    ],
    'lcd1602',
    'https://www.sparkfun.com/datasheets/LCD/HD44780.pdf',
    { Resolution: '20x4 chars', Interface: 'I2C (0x27)' },
    { cols: 20, rows: 4, i2cAddress: 0x27 },
    undefined,
    { i2cAddress: 0x27, typicalCurrentMa: 30 }
  ),
  makePart(
    'oled-ssd1306-i2c',
    'SSD1306 OLED 128x64 (I2C)',
    'SSD1306-I2C',
    'Displays',
    'Crisp 0.96" 128x64 monochrome OLED display at I2C 0x3C.',
    'display',
    164,
    112,
    '#0f172a',
    [
      { id: 'GND', label: 'GND', side: 'left', offset: 26, type: 'gnd' },
      { id: 'VCC', label: 'VCC', side: 'left', offset: 44, type: 'vcc' },
      { id: 'SCL', label: 'SCL', side: 'left', offset: 62, type: 'i2c_scl' },
      { id: 'SDA', label: 'SDA', side: 'left', offset: 80, type: 'i2c_sda' },
    ],
    'oled-ssd1306',
    'https://cdn-shop.adafruit.com/datasheets/SSD1306.pdf',
    { Pixels: '128x64', Interface: 'I2C (0x3C)', Supply: '3.3V–5V' },
    { i2cAddress: 0x3c },
    undefined,
    { i2cAddress: 0x3c, typicalCurrentMa: 15 }
  ),
  makePart(
    'oled-ssd1306-spi',
    'SSD1306 OLED 128x64 (SPI)',
    'SSD1306-SPI',
    'Displays',
    '7-pin SPI monochrome 128x64 OLED display.',
    'display',
    164,
    126,
    '#0f172a',
    [
      { id: 'GND', label: 'GND', side: 'left', offset: 18, type: 'gnd' },
      { id: 'VCC', label: 'VCC', side: 'left', offset: 34, type: 'vcc' },
      { id: 'SCK', label: 'D0/SCK', side: 'left', offset: 50, type: 'spi_sck' },
      { id: 'MOSI', label: 'D1/MOSI', side: 'left', offset: 66, type: 'spi_mosi' },
      { id: 'RES', label: 'RES', side: 'left', offset: 82, type: 'gpio' },
      { id: 'DC', label: 'DC', side: 'left', offset: 98, type: 'gpio' },
      { id: 'CS', label: 'CS', side: 'left', offset: 114, type: 'spi_cs' },
    ],
    'oled-ssd1306',
    'https://cdn-shop.adafruit.com/datasheets/SSD1306.pdf',
    { Pixels: '128x64', Interface: '4-Wire SPI' },
    {},
    undefined,
    { typicalCurrentMa: 15 }
  ),
  makePart(
    'tft-ili9341',
    'ILI9341 2.4" Color TFT (240x320 SPI)',
    'ILI9341-TFT',
    'Displays',
    '16-bit RGB565 SPI TFT LCD display module.',
    'display',
    182,
    144,
    '#7f1d1d',
    [
      { id: 'VCC', label: 'VCC', side: 'left', offset: 20, type: 'vcc' },
      { id: 'GND', label: 'GND', side: 'left', offset: 36, type: 'gnd' },
      { id: 'CS', label: 'CS', side: 'left', offset: 52, type: 'spi_cs' },
      { id: 'RST', label: 'RESET', side: 'left', offset: 68, type: 'gpio' },
      { id: 'DC', label: 'DC/RS', side: 'left', offset: 84, type: 'gpio' },
      { id: 'MOSI', label: 'MOSI', side: 'left', offset: 100, type: 'spi_mosi' },
      { id: 'SCK', label: 'SCK', side: 'left', offset: 116, type: 'spi_sck' },
      { id: 'MISO', label: 'MISO', side: 'left', offset: 132, type: 'spi_miso' },
    ],
    'tft-ili9341',
    'https://cdn-shop.adafruit.com/datasheets/ILI9341.pdf',
    { Resolution: '240x320 RGB565', Interface: 'SPI' },
    {},
    undefined,
    { typicalCurrentMa: 45 }
  ),
  makePart(
    'seven-seg-1digit',
    '7-Segment 1-Digit Display',
    '7SEG-5161AS',
    'Displays',
    'Single digit 7-segment LED display (A-G + DP).',
    'display',
    96,
    148,
    '#1e293b',
    ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'DP', 'GND'].map((p, i) => ({
      id: p,
      label: p,
      side: 'left' as const,
      offset: 16 + i * 15,
      type: p === 'GND' ? ('gnd' as const) : ('passive' as const),
    })),
    'seven-segment',
    'https://www.kingbrightusa.com/images/catalog/SPEC/SA56-11SRWA.pdf',
    { Digits: '1', Common: 'Cathode' },
    { digits: 1 }
  ),
  makePart(
    'seven-seg-tm1637',
    '4-Digit 7-Segment (TM1637)',
    'TM1637-4DIG',
    'Displays',
    '4-digit clock/counter 7-segment module over 2-wire CLK/DIO.',
    'display',
    154,
    78,
    '#0f172a',
    [
      { id: 'CLK', label: 'CLK', side: 'left', offset: 18, type: 'gpio' },
      { id: 'DIO', label: 'DIO', side: 'left', offset: 34, type: 'gpio' },
      { id: 'VCC', label: 'VCC', side: 'left', offset: 50, type: 'vcc' },
      { id: 'GND', label: 'GND', side: 'left', offset: 66, type: 'gnd' },
    ],
    'seven-segment',
    'https://www.mcielectronics.cl/website_MCI/static/documents/Datasheet_TM1637.pdf',
    { Digits: '4', Driver: 'TM1637' },
    { digits: 4 },
    undefined,
    { typicalCurrentMa: 20 }
  ),
  makePart(
    'matrix-max7219',
    'MAX7219 8x8 LED Matrix',
    'MAX7219-8X8',
    'Displays',
    'SPI-controlled 64-LED dot matrix module.',
    'display',
    126,
    112,
    '#14532d',
    [
      { id: 'VCC', label: 'VCC', side: 'left', offset: 20, type: 'vcc' },
      { id: 'GND', label: 'GND', side: 'left', offset: 38, type: 'gnd' },
      { id: 'DIN', label: 'DIN', side: 'left', offset: 56, type: 'spi_mosi' },
      { id: 'CS', label: 'CS', side: 'left', offset: 74, type: 'spi_cs' },
      { id: 'CLK', label: 'CLK', side: 'left', offset: 92, type: 'spi_sck' },
    ],
    'led-matrix',
    'https://www.analog.com/media/en/technical-documentation/data-sheets/MAX7219-MAX7221.pdf',
    { Matrix: '8x8 Red', Interface: 'SPI' },
    {},
    undefined,
    { typicalCurrentMa: 40 }
  ),
  makePart(
    'epaper-ssd1680',
    '2.13" e-Paper Display (SSD1680)',
    'EPD-213-BW',
    'Displays',
    'Ultra-low-power SPI bi-stable e-Ink panel.',
    'display',
    176,
    120,
    '#e2e8f0',
    [
      { id: 'VCC', label: 'VCC', side: 'left', offset: 18, type: 'vcc' },
      { id: 'GND', label: 'GND', side: 'left', offset: 34, type: 'gnd' },
      { id: 'MOSI', label: 'SDI', side: 'left', offset: 50, type: 'spi_mosi' },
      { id: 'SCK', label: 'SCK', side: 'left', offset: 66, type: 'spi_sck' },
      { id: 'CS', label: 'CS', side: 'left', offset: 82, type: 'spi_cs' },
      { id: 'DC', label: 'D/C', side: 'left', offset: 98, type: 'gpio' },
    ],
    'oled-ssd1306',
    'https://www.good-display.com/companyfile/SSD1680-175.html',
    { Resolution: '250x122', Interface: 'SPI' },
    {}
  ),

  // ============ 5. SWITCHES & INPUTS (10) ============
  makePart(
    'pushbutton',
    'Tactile Pushbutton (NO)',
    'SW-TACT-6X6',
    'Switches & Inputs',
    'Interactive momentary NO pushbutton. Click directly on the canvas to press or latch!',
    'switch',
    76,
    56,
    '#334155',
    twoPin('1', '2'),
    'pushbutton',
    'https://omronfs.omron.com/en_US/ecb/products/pdf/en-b3f.pdf',
    { Contact: 'SPST-NO', Bounce: '5 ms max', Rating: '1–50 mA, 3–24 VDC' },
    { pressed: false, latched: false, buttonColor: '#ef4444' },
    [
      { key: 'pressed', label: 'Press Button', kind: 'button' },
      { key: 'latched', label: 'Latch Held', kind: 'toggle' },
    ]
  ),
  makePart(
    'toggle-switch',
    'Toggle Switch (SPST)',
    'SW-TOGGLE',
    'Switches & Inputs',
    'Latching SPST toggle switch.',
    'switch',
    78,
    56,
    '#475569',
    twoPin('1', '2'),
    'toggle-switch',
    'https://www.littelfuse.com/assetdocs/littelfuse-ck-toggle-7000-series-datasheet?assetguid=fed01bc6-88d0-4bda-b896-13c98cf9e90e',
    { Rating: '5 A @ 120 V AC / 28 V DC (Q contacts)' },
    { closed: false },
    [{ key: 'closed', label: 'Switch Closed', kind: 'toggle' }]
  ),
  makePart(
    'slide-switch-spdt',
    'SPDT Slide Switch',
    'SS12D00',
    'Switches & Inputs',
    '3-pin Single-Pole Double-Throw slide switch connecting COM to L or R (never both).',
    'switch',
    86,
    64,
    '#1e293b',
    [
      { id: 'L', label: 'L', side: 'left', offset: 18, type: 'passive' },
      { id: 'COM', label: 'COM', side: 'left', offset: 34, type: 'passive' },
      { id: 'R', label: 'R', side: 'left', offset: 50, type: 'passive' },
    ],
    'toggle-switch',
    'https://www.mouser.com/datasheet/2/60/ss-1280350.pdf',
    { Throw: 'SPDT 2-Position', Rating: '0.3 A @ 6 VDC' },
    { closed: false }
  ),
  makePart(
    'dip-switch-4',
    '4-Way DIP Switch',
    'DIP-SW-4',
    'Switches & Inputs',
    '4 independent toggle DIP switches for address/mode selection.',
    'switch',
    102,
    88,
    '#dc2626',
    [
      { id: 'A1', label: '1A', side: 'left', offset: 18, type: 'passive' },
      { id: 'A2', label: '2A', side: 'left', offset: 36, type: 'passive' },
      { id: 'A3', label: '3A', side: 'left', offset: 54, type: 'passive' },
      { id: 'A4', label: '4A', side: 'left', offset: 72, type: 'passive' },
      { id: 'B1', label: '1B', side: 'right', offset: 18, type: 'passive' },
      { id: 'B2', label: '2B', side: 'right', offset: 36, type: 'passive' },
      { id: 'B3', label: '3B', side: 'right', offset: 54, type: 'passive' },
      { id: 'B4', label: '4B', side: 'right', offset: 72, type: 'passive' },
    ],
    'dip-switch',
    'https://www.ctscorp.com/Files/DataSheets/Switches/DIP-Switches/CTS-Switches-DIP-206-Series-Datasheet.pdf',
    { Positions: '4', Contact: 'SPST per position' },
    { sw1: false, sw2: false, sw3: false, sw4: false },
    [
      { key: 'sw1', label: 'SW1', kind: 'toggle' },
      { key: 'sw2', label: 'SW2', kind: 'toggle' },
      { key: 'sw3', label: 'SW3', kind: 'toggle' },
      { key: 'sw4', label: 'SW4', kind: 'toggle' },
    ]
  ),
  makePart(
    'keypad-4x4',
    '4x4 Membrane Matrix Keypad',
    'KEYPAD-4X4',
    'Switches & Inputs',
    '16-key matrix keypad (0-9, A-D, *, #) with interactive on-canvas keys.',
    'pcb-module',
    136,
    154,
    '#1e293b',
    ['R1', 'R2', 'R3', 'R4', 'C1', 'C2', 'C3', 'C4'].map((k, i) => ({
      id: k,
      label: k,
      side: 'left' as const,
      offset: 20 + i * 16,
      type: 'gpio' as const,
    })),
    'keypad',
    'https://www.adafruit.com/product/3844',
    { Matrix: '4 Rows x 4 Cols', Keys: '16' },
    { lastKey: '' },
    [{ key: 'lastKey', label: 'Simulated Key Press', kind: 'select', options: ['1', '2', '3', 'A', '4', '5', '6', 'B', '7', '8', '9', 'C', '*', '0', '#', 'D'] }]
  ),
  makePart(
    'rotary-encoder',
    'KY-040 Rotary Encoder',
    'KY-040',
    'Switches & Inputs',
    'Quadrature rotary encoder (CLK/DT) + push switch (SW).',
    'pcb-module',
    112,
    98,
    '#1e293b',
    [
      { id: 'CLK', label: 'CLK', side: 'left', offset: 18, type: 'gpio' },
      { id: 'DT', label: 'DT', side: 'left', offset: 34, type: 'gpio' },
      { id: 'SW', label: 'SW', side: 'left', offset: 50, type: 'gpio' },
      { id: 'VCC', label: '+', side: 'left', offset: 66, type: 'vcc' },
      { id: 'GND', label: 'GND', side: 'left', offset: 82, type: 'gnd' },
    ],
    'encoder',
    'https://www.handsontec.com/dataspecs/module/Rotary%20Encoder.pdf',
    { PPR: '20 Pulses/Rev', Switch: 'Push SPST' },
    { stepCount: 0, pressed: false },
    [
      { key: 'stepCount', label: 'Encoder Steps', kind: 'slider', min: -50, max: 50, step: 1 },
      { key: 'pressed', label: 'Push Switch', kind: 'toggle' },
    ]
  ),
  makePart(
    'joystick-2axis',
    '2-Axis Analog Thumb Joystick',
    'KY-023',
    'Switches & Inputs',
    'Dual X/Y analog potentiometers + center push switch.',
    'pcb-module',
    116,
    98,
    '#1e293b',
    [
      { id: 'GND', label: 'GND', side: 'left', offset: 18, type: 'gnd' },
      { id: 'VCC', label: '+5V', side: 'left', offset: 34, type: 'vcc' },
      { id: 'VRX', label: 'VRx', side: 'left', offset: 50, type: 'adc' },
      { id: 'VRY', label: 'VRy', side: 'left', offset: 66, type: 'adc' },
      { id: 'SW', label: 'SW', side: 'left', offset: 82, type: 'gpio' },
    ],
    'joystick',
    'https://components101.com/modules/joystick-module',
    { Axes: 'X/Y Analog', Switch: 'Push button', Supply: '5V', Potentiometers: '10k each' },
    { x: 0.5, y: 0.5, pressed: false },
    [
      { key: 'x', label: 'X Axis', kind: 'slider', min: 0, max: 1, step: 0.02 },
      { key: 'y', label: 'Y Axis', kind: 'slider', min: 0, max: 1, step: 0.02 },
      { key: 'pressed', label: 'Button SW', kind: 'toggle' },
    ]
  ),
  makePart(
    'ttp223-touch',
    'TTP223 Capacitive Touch Sensor',
    'TTP223B',
    'Switches & Inputs',
    'Digital capacitive touch pad outputting HIGH when touched.',
    'pcb-module',
    96,
    66,
    '#dc2626',
    [
      { id: 'VCC', label: 'VCC', side: 'left', offset: 18, type: 'vcc' },
      { id: 'SIG', label: 'I/O', side: 'left', offset: 34, type: 'gpio' },
      { id: 'GND', label: 'GND', side: 'left', offset: 50, type: 'gnd' },
    ],
    'analog-sensor',
    'https://oms.techtonions.com/documents/repository/DATASHEETS/Active%20Components/TTP223-BA6-datasheet.pdf',
    { Supply: '2.0V–5.5V', Output: 'Active High' },
    { touched: false },
    [{ key: 'touched', label: 'Touch Active', kind: 'toggle' }]
  ),
  makePart(
    'reed-switch',
    'Magnetic Reed Switch Module',
    'KY-025',
    'Switches & Inputs',
    'Magnet-actuated switch module.',
    'pcb-module',
    96,
    66,
    '#1e293b',
    [
      { id: 'VCC', label: 'VCC', side: 'left', offset: 18, type: 'vcc' },
      { id: 'DO', label: 'DO', side: 'left', offset: 34, type: 'gpio' },
      { id: 'GND', label: 'GND', side: 'left', offset: 50, type: 'gnd' },
    ],
    'analog-sensor',
    'https://uelectronics.com/wp-content/uploads/2017/06/KY-025-Joy-IT.pdf',
    { Actuation: 'Magnetic Field' },
    { triggered: false },
    [{ key: 'triggered', label: 'Magnet Near', kind: 'toggle' }]
  ),

  // ============ 6. SENSORS (26) ============
  sensorModule('dht22', 'DHT22 Temp & Humidity', 'AM2302 / DHT22', 'High-accuracy 1-Wire digital temperature & humidity sensor.', '#f8fafc', [['VCC', 'VCC', 'vcc'], ['SDA', 'DATA', 'onewire'], ['NC', 'NC', 'passive'], ['GND', 'GND', 'gnd']], 'dht', 'https://cdn-shop.adafruit.com/datasheets/Digital+humidity+and+temperature+sensor+AM2302.pdf', { Temp: '-40 to +80°C (±0.5°C)', Humidity: '0–100% (±2%)' }, { temperatureC: 24.5, humidity: 52.0 }, [{ key: 'temperatureC', label: 'Temp (°C)', kind: 'slider', min: -40, max: 80, step: 0.5, unit: '°C' }, { key: 'humidity', label: 'Humidity (%)', kind: 'slider', min: 0, max: 100, step: 1, unit: '%' }]),
  sensorModule('dht11', 'DHT11 Temp & Humidity', 'DHT11', 'Low-cost digital temperature & humidity sensor.', '#0284c7', [['VCC', 'VCC', 'vcc'], ['SDA', 'DATA', 'onewire'], ['GND', 'GND', 'gnd']], 'dht', 'https://www.mouser.com/datasheet/2/758/DHT11-Technical-Data-Sheet-Translated-Version-1143054.pdf', { Temp: '0 to +50°C', Humidity: '20–90%' }, { temperatureC: 23.0, humidity: 48.0 }, [{ key: 'temperatureC', label: 'Temp (°C)', kind: 'slider', min: 0, max: 50, step: 1, unit: '°C' }, { key: 'humidity', label: 'Humidity (%)', kind: 'slider', min: 20, max: 90, step: 1, unit: '%' }]),
  sensorModule('ds18b20', 'DS18B20 1-Wire Temp Sensor', 'DS18B20', 'Maxim Dallas 1-Wire programmable temperature sensor.', '#0f172a', [['GND', 'GND', 'gnd'], ['DQ', 'DQ', 'onewire'], ['VDD', 'VDD', 'vcc']], 'dht', 'https://www.analog.com/media/en/technical-documentation/data-sheets/DS18B20.pdf', { Resolution: '9–12 bit', Range: '-55 to +125°C' }, { temperatureC: 26.2 }, [{ key: 'temperatureC', label: 'Temp (°C)', kind: 'slider', min: -55, max: 125, step: 0.5, unit: '°C' }]),
  sensorModule('lm35', 'LM35 Precision Analog Temp', 'LM35DZ', 'Linear 10mV/°C analog temperature sensor.', '#18181b', [['VCC', 'VS', 'vcc'], ['OUT', 'VOUT', 'adc'], ['GND', 'GND', 'gnd']], 'analog-sensor', 'https://www.ti.com/lit/ds/symlink/lm35.pdf', { Scale: '10 mV/°C', Range: '2–150°C (single supply)', Supply: '4V–30V' }, { temperatureC: 25, maxVolt: 1.5 }, [{ key: 'temperatureC', label: 'Temp (°C)', kind: 'slider', min: 0, max: 150, step: 1, unit: '°C' }]),
  sensorModule('tmp36', 'TMP36 Low-Voltage Temp Sensor', 'TMP36GT9Z', 'Analog temperature sensor (750mV @ 25°C, 10mV/°C).', '#18181b', [['VCC', 'VS', 'vcc'], ['OUT', 'VOUT', 'adc'], ['GND', 'GND', 'gnd']], 'analog-sensor', 'https://www.analog.com/media/en/technical-documentation/data-sheets/TMP35_36_37.pdf', { Offset: '500 mV @ 0°C', Scale: '10 mV/°C', Supply: '2.7V–5.5V' }, { temperatureC: 25 }, [{ key: 'temperatureC', label: 'Temp (°C)', kind: 'slider', min: -40, max: 125, step: 1, unit: '°C' }]),
  sensorModule('bme280', 'BME280 Temp/Hum/Pressure (I2C)', 'BME280', 'Bosch environmental I2C sensor (0x76) for temp, humidity & pressure.', '#4c1d95', [['VCC', 'VCC', 'vcc'], ['GND', 'GND', 'gnd'], ['SCL', 'SCL', 'i2c_scl'], ['SDA', 'SDA', 'i2c_sda']], 'i2c-device', 'https://www.bosch-sensortec.com/media/boschsensortec/downloads/datasheets/bst-bme280-ds002.pdf', { I2C: '0x76 / 0x77', Pressure: '300–1100 hPa' }, { temperatureC: 24.0, humidity: 50.0, pressureHpa: 1013.2 }, [{ key: 'temperatureC', label: 'Temp (°C)', kind: 'slider', min: -20, max: 60, step: 0.5, unit: '°C' }, { key: 'humidity', label: 'Humidity (%)', kind: 'slider', min: 0, max: 100, step: 1, unit: '%' }, { key: 'pressureHpa', label: 'Pressure (hPa)', kind: 'slider', min: 900, max: 1100, step: 0.5, unit: 'hPa' }], 0x76),
  sensorModule('bmp280', 'BMP280 Barometer & Altitude (I2C)', 'BMP280', 'Bosch barometric pressure & temperature I2C sensor.', '#5b21b6', [['VCC', 'VCC', 'vcc'], ['GND', 'GND', 'gnd'], ['SCL', 'SCL', 'i2c_scl'], ['SDA', 'SDA', 'i2c_sda']], 'i2c-device', 'https://www.bosch-sensortec.com/media/boschsensortec/downloads/datasheets/bst-bmp280-ds001.pdf', { I2C: '0x76', Accuracy: '±0.12 hPa' }, { temperatureC: 23.5, pressureHpa: 1012.8 }, [{ key: 'pressureHpa', label: 'Pressure (hPa)', kind: 'slider', min: 900, max: 1100, step: 0.5, unit: 'hPa' }], 0x76),
  sensorModule('hcsr04', 'HC-SR04 Ultrasonic Distance', 'HC-SR04', 'Ultrasonic rangefinder responding to TRIG 10µs pulse with timed ECHO pulse.', '#0369a1', [['VCC', 'VCC', 'vcc'], ['TRIG', 'TRIG', 'gpio'], ['ECHO', 'ECHO', 'gpio'], ['GND', 'GND', 'gnd']], 'ultrasonic', 'https://cdn.sparkfun.com/datasheets/Sensors/Proximity/HCSR04.pdf', { Range: '2 cm – 400 cm', Angle: '15°' }, { distanceCm: 42 }, [{ key: 'distanceCm', label: 'Target Distance (cm)', kind: 'slider', min: 2, max: 400, step: 1, unit: 'cm' }]),
  sensorModule('vl53l0x', 'VL53L0X Laser ToF Distance (I2C)', 'VL53L0X', '940nm laser time-of-flight ranging sensor at I2C 0x29.', '#4c1d95', [['VCC', 'VIN', 'vcc'], ['GND', 'GND', 'gnd'], ['SCL', 'SCL', 'i2c_scl'], ['SDA', 'SDA', 'i2c_sda']], 'i2c-device', 'https://www.st.com/resource/en/datasheet/vl53l0x.pdf', { Range: '30–2000 mm', I2C: '0x29' }, { distanceMm: 280 }, [{ key: 'distanceMm', label: 'Distance (mm)', kind: 'slider', min: 30, max: 2000, step: 10, unit: 'mm' }], 0x29),
  sensorModule('pir-hcsr501', 'HC-SR501 PIR Motion Sensor', 'HC-SR501', 'Passive infrared human motion detector.', '#15803d', [['VCC', 'VCC', 'vcc'], ['OUT', 'OUT', 'gpio'], ['GND', 'GND', 'gnd']], 'analog-sensor', 'https://www.taydaelectronics.com/datasheets/files/A-4432.pdf', { Range: '7 meters', Supply: '4.5V–20V' }, { motion: false }, [{ key: 'motion', label: 'Motion Detected', kind: 'toggle' }]),
  sensorModule('mpu6050', 'MPU6050 6-Axis Accel + Gyro (I2C)', 'MPU-6050', 'InvenSense 3-axis accelerometer + 3-axis gyroscope at I2C 0x68.', '#1d4ed8', [['VCC', 'VCC', 'vcc'], ['GND', 'GND', 'gnd'], ['SCL', 'SCL', 'i2c_scl'], ['SDA', 'SDA', 'i2c_sda'], ['INT', 'INT', 'gpio']], 'i2c-device', 'https://invensense.tdk.com/wp-content/uploads/2015/02/MPU-6000-Datasheet1.pdf', { I2C: '0x68', DOF: '6-Axis IMU' }, { ax: 0.0, ay: 0.0, az: 1.0, gx: 0, gy: 0, gz: 0 }, [{ key: 'ax', label: 'Accel X (g)', kind: 'slider', min: -2, max: 2, step: 0.05, unit: 'g' }, { key: 'ay', label: 'Accel Y (g)', kind: 'slider', min: -2, max: 2, step: 0.05, unit: 'g' }], 0x68),
  sensorModule('adxl345', 'ADXL345 3-Axis Accelerometer', 'ADXL345', 'Digital ±16g 3-axis accelerometer (I2C 0x53, or 0x1D with ALT high / SPI).', '#1e40af', [['VCC', 'VCC', 'vcc'], ['GND', 'GND', 'gnd'], ['SCL', 'SCL', 'i2c_scl'], ['SDA', 'SDA', 'i2c_sda'], ['ALT', 'SDO/ALT', 'gpio']], 'i2c-device', 'https://www.analog.com/media/en/technical-documentation/data-sheets/ADXL345.pdf', { I2C: '0x53 (ALT low) or 0x1D (ALT high)', Range: '±16g' }, { ax: 0, ay: 0, az: 1 }, [{ key: 'ax', label: 'Accel X (g)', kind: 'slider', min: -4, max: 4, step: 0.1 }], 0x53),
  sensorModule('bh1750', 'BH1750 Digital Lux Sensor (I2C)', 'BH1750FVI', '16-bit ambient light illuminance sensor at I2C 0x23 (ADDR low) or 0x5C (ADDR high).', '#1e3a8a', [['VCC', 'VCC', 'vcc'], ['GND', 'GND', 'gnd'], ['SCL', 'SCL', 'i2c_scl'], ['SDA', 'SDA', 'i2c_sda'], ['ADDR', 'ADDR', 'gpio']], 'i2c-device', 'https://www.mouser.com/datasheet/2/348/bh1750fvi-e-186247.pdf', { Range: '1–65535 lx', I2C: '0x23 (ADDR low) or 0x5C (ADDR high)' }, { lux: 350 }, [{ key: 'lux', label: 'Illuminance (lx)', kind: 'slider', min: 0, max: 5000, step: 25, unit: 'lx' }], 0x23),
  sensorModule('mq2-gas', 'MQ-2 Smoke & Combustible Gas', 'MQ-2', 'Analog/digital LPG, propane & smoke gas sensor.', '#991b1b', [['VCC', 'VCC', 'vcc'], ['GND', 'GND', 'gnd'], ['DO', 'DO', 'gpio'], ['AO', 'AO', 'adc']], 'analog-sensor', 'https://www.pololu.com/file/0J309/MQ2.pdf', { Gases: 'LPG/Propane/Smoke', Threshold: 'Adjustable', Range: '300–10000 ppm (sheet)', Heater: '5V, 31 ohm' }, { ppm: 120 }, [{ key: 'ppm', label: 'Gas Concentration (ppm)', kind: 'slider', min: 10, max: 2000, step: 10, unit: 'ppm' }]),
  sensorModule('mq135-air', 'MQ-135 Air Quality Sensor', 'MQ-135', 'NH3, NOx, benzene, CO2 air quality module.', '#b91c1c', [['VCC', 'VCC', 'vcc'], ['GND', 'GND', 'gnd'], ['DO', 'DO', 'gpio'], ['AO', 'AO', 'adc']], 'analog-sensor', 'https://www.olimex.com/Products/Components/Sensors/Gas/SNS-MQ135/resources/SNS-MQ135.pdf', { Target: 'NH3, benzene, alcohol (sheet); CO2 not given', Heater: '5V, 33 ohm' }, { ppm: 420 }, [{ key: 'ppm', label: 'CO2 eq (ppm)', kind: 'slider', min: 200, max: 2500, step: 20, unit: 'ppm' }]),
  sensorModule('soil-moisture', 'Capacitive Soil Moisture Sensor', 'SOIL-CAP-V1.2', 'Corrosion-resistant capacitive soil moisture analog probe.', '#0f172a', [['VCC', 'VCC', 'vcc'], ['GND', 'GND', 'gnd'], ['AOUT', 'AOUT', 'adc']], 'analog-sensor', 'https://wiki.dfrobot.com/Capacitive_Soil_Moisture_Sensor_SKU_SEN0193', { Output: '0–3.0V (sheet); model 1.2V wet to 3.0V dry', Supply: '3.3V–5.5V' }, { moisturePct: 45 }, [{ key: 'moisturePct', label: 'Soil Moisture (%)', kind: 'slider', min: 0, max: 100, step: 1, unit: '%' }]),
  sensorModule('rain-sensor', 'Rain Drop Detection Module', 'YL-83', 'Rain/water level analog + digital threshold detector.', '#1e3a8a', [['VCC', 'VCC', 'vcc'], ['GND', 'GND', 'gnd'], ['DO', 'DO', 'gpio'], ['AO', 'AO', 'adc']], 'analog-sensor', 'https://components101.com/sensors/rain-drop-sensor-module', { Supply: '3.3V–5V' }, { wetnessPct: 0 }, [{ key: 'wetnessPct', label: 'Rain Wetness (%)', kind: 'slider', min: 0, max: 100, step: 2, unit: '%' }]),
  sensorModule('sound-sensor', 'KY-037 Microphone Sound Sensor', 'KY-037', 'Analog & digital acoustic threshold sensor.', '#dc2626', [['AO', 'AO', 'adc'], ['GND', 'GND', 'gnd'], ['VCC', 'VCC', 'vcc'], ['DO', 'DO', 'gpio']], 'analog-sensor', 'https://download.kamami.pl/p587610-KY-037.pdf', { Sensitivity: 'Adjustable' }, { soundDb: 45 }, [{ key: 'soundDb', label: 'Sound Level (dB)', kind: 'slider', min: 20, max: 110, step: 1, unit: 'dB' }]),
  sensorModule('hall-sensor', 'A3144 Hall Effect Magnetic Sensor', 'A3144', 'Digital magnetic field switch for RPM/endstop sensing.', '#18181b', [['VCC', 'VCC', 'vcc'], ['GND', 'GND', 'gnd'], ['OUT', 'OUT', 'gpio']], 'analog-sensor', 'https://www.allegromicro.com/-/media/files/datasheets/a3141-2-3-4-datasheet.ashx', { Output: 'Open Collector', Supply: '4.5V–24V', Operate: '70–350 G (A3144)' }, { magnetPresent: false }, [{ key: 'magnetPresent', label: 'Magnet Present', kind: 'toggle' }]),
  sensorModule('ir-obstacle', 'IR Obstacle Avoidance Module', 'FC-51', 'IR reflective proximity detector module.', '#1e3a8a', [['VCC', 'VCC', 'vcc'], ['GND', 'GND', 'gnd'], ['OUT', 'OUT', 'gpio']], 'analog-sensor', 'https://components101.com/sensors/ir-sensor-module', { Range: 'up to 20 cm, adjustable', Supply: '5V' }, { obstacle: false }, [{ key: 'obstacle', label: 'Obstacle Near', kind: 'toggle' }]),
  sensorModule('tcrt5000', 'TCRT5000 Line Tracking Sensor', 'TCRT5000', 'Reflective optical sensor for line-following robots.', '#1d4ed8', [['VCC', 'VCC', 'vcc'], ['GND', 'GND', 'gnd'], ['DO', 'DO', 'gpio'], ['AO', 'AO', 'adc']], 'analog-sensor', 'https://www.vishay.com/docs/83760/tcrt5000.pdf', { PeakWavelength: '950 nm (940 nm in the basic table)', Ic: '1 mA typ at IF 10 mA, 12 mm' }, { onBlackLine: false }, [{ key: 'onBlackLine', label: 'Over Black Line', kind: 'toggle' }]),
  sensorModule('hx711-loadcell', 'HX711 24-Bit Load Cell Amplifier', 'HX711', 'Precision 24-bit bridge ADC for strain-gauge scales.', '#15803d', [['VCC', 'VCC', 'vcc'], ['SCK', 'PD_SCK', 'gpio'], ['DT', 'DOUT', 'gpio'], ['GND', 'GND', 'gnd']], 'spi-device', 'https://cdn.sparkfun.com/datasheets/Sensors/ForceFlex/hx711_english.pdf', { Resolution: '24-Bit', Gain: '128 / 64 / 32' }, { weightGrams: 250 }, [{ key: 'weightGrams', label: 'Load Weight (g)', kind: 'slider', min: 0, max: 5000, step: 10, unit: 'g' }]),
  sensorModule('max30102', 'MAX30102 Pulse Oximeter & Heart Rate (I2C)', 'MAX30102', 'Optical SpO2 & BPM biometric I2C sensor (0x57).', '#7f1d1d', [['VIN', 'VIN', 'vcc'], ['SDA', 'SDA', 'i2c_sda'], ['SCL', 'SCL', 'i2c_scl'], ['GND', 'GND', 'gnd']], 'i2c-device', 'https://www.analog.com/media/en/technical-documentation/data-sheets/MAX30102.pdf', { I2C: '0x57', LEDs: 'Red + IR' }, { bpm: 72, spo2: 98 }, [{ key: 'bpm', label: 'Heart Rate (BPM)', kind: 'slider', min: 40, max: 180, step: 1, unit: 'BPM' }, { key: 'spo2', label: 'SpO2 (%)', kind: 'slider', min: 80, max: 100, step: 1, unit: '%' }], 0x57),
  sensorModule('ina219', 'INA219 DC Current & Power Monitor (I2C)', 'INA219', 'High-side I2C current/voltage/power sensor at 0x40.', '#1e3a8a', [['VCC', 'VCC', 'vcc'], ['GND', 'GND', 'gnd'], ['SCL', 'SCL', 'i2c_scl'], ['SDA', 'SDA', 'i2c_sda']], 'i2c-device', 'https://www.ti.com/lit/ds/symlink/ina219.pdf', { I2C: '0x40', MaxVbus: '26V', MaxCurrent: '±3.2A' }, { currentMa: 145, busVolts: 5.0 }, [{ key: 'currentMa', label: 'Load Current (mA)', kind: 'slider', min: 0, max: 2000, step: 10, unit: 'mA' }], 0x40),
  sensorModule('acs712', 'ACS712 Hall Current Sensor (5A)', 'ACS712ELCTR-05B', 'Analog bi-directional Hall current sensor (185mV/A).', '#1d4ed8', [['VCC', 'VCC', 'vcc'], ['OUT', 'OUT', 'adc'], ['GND', 'GND', 'gnd']], 'analog-sensor', 'https://www.allegromicro.com/-/media/files/datasheets/acs712-datasheet.ashx', { Sensitivity: '185 mV/A', Range: '±5A', Supply: '4.5V–5.5V', Zero: 'VCC/2' }, { currentAmps: 0.5 }, [{ key: 'currentAmps', label: 'Current (A)', kind: 'slider', min: -5, max: 5, step: 0.1, unit: 'A' }]),

  // ============ 7. MOTORS & ACTUATORS (15) ============
  makePart('servo-sg90', 'SG90 Micro Servo (180°)', 'SG90', 'Motors & Actuators', 'Standard 50Hz PWM micro servo showing live physical horn angle.', 'motor', 124, 88, '#0284c7', [{ id: 'SIG', label: 'PWM (Orange)', side: 'left', offset: 22, type: 'pwm' }, { id: 'VCC', label: 'VCC (Red)', side: 'left', offset: 44, type: 'vcc' }, { id: 'GND', label: 'GND (Brown)', side: 'left', offset: 66, type: 'gnd' }], 'servo', 'http://www.ee.ic.ac.uk/pcheung/teaching/DE1_EE/stores/sg90_datasheet.pdf', { Torque: '1.8 kg·cm', PulseWidth: '500–2400 µs' }, { angle: 90 }, undefined, { typicalCurrentMa: 90 }),
  makePart('servo-mg996r', 'MG996R High-Torque Metal Servo', 'MG996R', 'Motors & Actuators', 'High-torque metal-geared PWM servo motor (10 kg·cm).', 'motor', 132, 92, '#1e293b', [{ id: 'SIG', label: 'PWM', side: 'left', offset: 22, type: 'pwm' }, { id: 'VCC', label: 'VCC (5-7V)', side: 'left', offset: 46, type: 'vcc' }, { id: 'GND', label: 'GND', side: 'left', offset: 70, type: 'gnd' }], 'servo', 'https://www.electronicoscaldas.com/datasheet/MG996R_Tower-Pro.pdf', { Torque: '11 kg·cm', Supply: '4.8V–7.2V' }, { angle: 90 }, undefined, { typicalCurrentMa: 250 }),
  makePart('dc-motor', 'Brushed DC Hobby Motor', 'MOT-130-DC', 'Motors & Actuators', 'Animated spinning DC motor driven by voltage polarity and PWM duty.', 'motor', 108, 76, '#64748b', twoPin('+', '-'), 'dc-motor', 'https://www.pololu.com/file/0J11/fa_130ra.pdf', { Voltage: '3V–6V', RPM: '9000 RPM' }, {}, undefined, { typicalCurrentMa: 150 }),
  makePart('stepper-28byj48', '28BYJ-48 Unipolar Stepper + ULN2003', '28BYJ-48', 'Motors & Actuators', '5V 4-phase geared stepper motor with live step angle animation.', 'motor', 124, 112, '#475569', [{ id: 'IN1', label: 'IN1', side: 'left', offset: 18, type: 'gpio' }, { id: 'IN2', label: 'IN2', side: 'left', offset: 34, type: 'gpio' }, { id: 'IN3', label: 'IN3', side: 'left', offset: 50, type: 'gpio' }, { id: 'IN4', label: 'IN4', side: 'left', offset: 66, type: 'gpio' }, { id: 'VCC', label: '5V', side: 'left', offset: 82, type: 'vcc' }, { id: 'GND', label: 'GND', side: 'left', offset: 98, type: 'gnd' }], 'stepper', 'https://www.mouser.com/datasheet/2/758/stepd-01-data-sheet-1143075.pdf', { StepsPerRev: '2048 (Half/Full)', Supply: '5V' }, { angleDeg: 0 }),
  makePart('stepper-nema17', 'NEMA 17 Bipolar Stepper Motor', '17HS4401', 'Motors & Actuators', '200 steps/rev (1.8°) bipolar stepper motor.', 'motor', 118, 96, '#18181b', [{ id: 'A1', label: 'A+', side: 'left', offset: 20, type: 'passive' }, { id: 'A2', label: 'A-', side: 'left', offset: 38, type: 'passive' }, { id: 'B1', label: 'B+', side: 'left', offset: 56, type: 'passive' }, { id: 'B2', label: 'B-', side: 'left', offset: 74, type: 'passive' }], 'stepper', 'https://www.oyostepper.com/images/upload/File/17HS4401.pdf', { StepAngle: '1.8° (200 steps)', RatedCurrent: '1.7 A' }, { angleDeg: 0 }),
  makePart('a4988-driver', 'A4988 Stepper Motor Driver', 'A4988', 'Motors & Actuators', 'Microstepping STEP/DIR bipolar stepper driver.', 'pcb-module', 124, 132, '#b91c1c', [{ id: 'EN', label: 'ENABLE', side: 'left', offset: 20, type: 'gpio' }, { id: 'STEP', label: 'STEP', side: 'left', offset: 38, type: 'gpio' }, { id: 'DIR', label: 'DIR', side: 'left', offset: 56, type: 'gpio' }, { id: 'VDD', label: 'VDD', side: 'left', offset: 74, type: 'vcc' }, { id: 'GND', label: 'GND', side: 'left', offset: 92, type: 'gnd' }, { id: 'VMOT', label: 'VMOT', side: 'right', offset: 20, type: 'vcc' }, { id: '1A', label: '1A', side: 'right', offset: 42, type: 'passive' }, { id: '1B', label: '1B', side: 'right', offset: 60, type: 'passive' }, { id: '2A', label: '2A', side: 'right', offset: 78, type: 'passive' }, { id: '2B', label: '2B', side: 'right', offset: 96, type: 'passive' }], 'stepper', 'https://www.pololu.com/file/0J450/a4988_DMOS_microstepping_driver_with_translator.pdf', { Microsteps: 'Full to 1/16', MaxCurrent: '2A' }, {}),
  makePart('l298n-driver', 'L298N Dual H-Bridge Motor Driver', 'L298N', 'Motors & Actuators', 'Dual full-bridge driver for 2 DC motors or 1 bipolar stepper.', 'pcb-module', 148, 136, '#991b1b', [{ id: 'ENA', label: 'ENA', side: 'left', offset: 20, type: 'pwm' }, { id: 'IN1', label: 'IN1', side: 'left', offset: 36, type: 'gpio' }, { id: 'IN2', label: 'IN2', side: 'left', offset: 52, type: 'gpio' }, { id: 'IN3', label: 'IN3', side: 'left', offset: 68, type: 'gpio' }, { id: 'IN4', label: 'IN4', side: 'left', offset: 84, type: 'gpio' }, { id: 'ENB', label: 'ENB', side: 'left', offset: 100, type: 'pwm' }, { id: 'GND', label: 'GND', side: 'left', offset: 116, type: 'gnd' }, { id: 'V12', label: '+12V', side: 'right', offset: 20, type: 'vcc' }, { id: 'V5', label: '+5V', side: 'right', offset: 36, type: 'vcc' }, { id: 'OUT1', label: 'OUT1', side: 'right', offset: 56, type: 'passive' }, { id: 'OUT2', label: 'OUT2', side: 'right', offset: 74, type: 'passive' }, { id: 'OUT3', label: 'OUT3', side: 'right', offset: 94, type: 'passive' }, { id: 'OUT4', label: 'OUT4', side: 'right', offset: 112, type: 'passive' }], 'h-bridge', 'https://www.st.com/resource/en/datasheet/l298.pdf', { Channels: '2 H-Bridge', PeakCurrent: '2A/ch' }, {}),
  makePart('l293d', 'L293D Quad Half-H Driver IC', 'L293D', 'Motors & Actuators', '16-pin DIP dual DC motor driver with internal clamp diodes.', 'dip-ic', 124, dipL293d.height, '#18181b', dipL293d.pins, 'h-bridge', 'https://www.ti.com/lit/ds/symlink/l293.pdf', { Current: '600 mA/ch', Supply: '4.5V–36V' }, {}),
  makePart('pca9685', 'PCA9685 16-Ch 12-Bit PWM Servo Driver', 'PCA9685', 'Motors & Actuators', 'I2C (0x40) 16-channel PWM servo controller.', 'pcb-module', 142, 94, '#1e3a8a', [{ id: 'GND', label: 'GND', side: 'left', offset: 20, type: 'gnd' }, { id: 'VCC', label: 'VCC', side: 'left', offset: 36, type: 'vcc' }, { id: 'SCL', label: 'SCL', side: 'left', offset: 52, type: 'i2c_scl' }, { id: 'SDA', label: 'SDA', side: 'left', offset: 68, type: 'i2c_sda' }], 'i2c-device', 'https://www.nxp.com/docs/en/data-sheet/PCA9685.pdf', { Channels: '16', Resolution: '12-bit', I2C: '0x40' }, {}, undefined, { i2cAddress: 0x40 }),
  makePart('relay-1ch', '5V 1-Channel Relay Module', 'SRD-05VDC-SL-C', 'Motors & Actuators', 'Opto-isolated SPDT mechanical relay with live COM-NO/NC switching.', 'pcb-module', 128, 96, '#0284c7', [{ id: 'VCC', label: 'VCC', side: 'left', offset: 20, type: 'vcc' }, { id: 'IN', label: 'IN', side: 'left', offset: 44, type: 'gpio' }, { id: 'GND', label: 'GND', side: 'left', offset: 68, type: 'gnd' }, { id: 'NO', label: 'NO', side: 'right', offset: 20, type: 'passive' }, { id: 'COM', label: 'COM', side: 'right', offset: 44, type: 'passive' }, { id: 'NC', label: 'NC', side: 'right', offset: 68, type: 'passive' }], 'relay', 'https://www.circuitbasics.com/wp-content/uploads/2015/11/SRD-05VDC-SL-C-Datasheet.pdf', { Coil: '5V DC 71.4mA, 70 ohm', Contact: '10A 250VAC' }, { energized: false, activeLow: false }, [{ key: 'activeLow', label: 'Active-LOW Trigger', kind: 'toggle' }]),
  makePart('relay-2ch', '5V 2-Channel Relay Module', 'RELAY-2CH', 'Motors & Actuators', 'Two-channel relay board for AC/DC load control. Each channel has COM and NO contacts only (this part has no NC pins); each coil follows its own IN pin.', 'pcb-module', 136, 118, '#0369a1', [{ id: 'VCC', label: 'VCC', side: 'left', offset: 20, type: 'vcc' }, { id: 'IN1', label: 'IN1', side: 'left', offset: 42, type: 'gpio' }, { id: 'IN2', label: 'IN2', side: 'left', offset: 64, type: 'gpio' }, { id: 'GND', label: 'GND', side: 'left', offset: 86, type: 'gnd' }, { id: 'COM1', label: 'COM1', side: 'right', offset: 24, type: 'passive' }, { id: 'NO1', label: 'NO1', side: 'right', offset: 44, type: 'passive' }, { id: 'COM2', label: 'COM2', side: 'right', offset: 72, type: 'passive' }, { id: 'NO2', label: 'NO2', side: 'right', offset: 92, type: 'passive' }], 'relay', 'https://www.circuitbasics.com/wp-content/uploads/2015/11/SRD-05VDC-SL-C-Datasheet.pdf', { Channels: '2', Contact: '10A' }, { activeLow: false }, [{ key: 'activeLow', label: 'Active-LOW Trigger', kind: 'toggle' }]),
  makePart('solenoid-5v', '5V Push-Pull Solenoid', 'SOL-5V', 'Motors & Actuators', 'Linear electromagnetic solenoid actuator.', 'motor', 108, 66, '#475569', twoPin('+', '-'), 'dc-motor', 'https://www.adafruit.com/product/2776', { Force: '0.8 N', Supply: '5V' }, {}),
  makePart('buzzer-passive', 'Passive Piezo Buzzer (Murata PKM13EPYH4000-A0)', 'PKM13EPYH4000-A0', 'Motors & Actuators', 'Piezo disc driven by a tone or PWM signal: a 5.5 nF capacitor, no steady current. Modelled on the Murata PKM13EPYH4000-A0.', 'motor', 76, 62, '#18181b', twoPin('+', '-'), 'buzzer', 'https://doc.platan.ru/pdf/datasheets/murata/SPEC-PKM13EPYH4000-A0.pdf_1517839212000.pdf', { Capacitance: '5.5 nF ±30 % at 1 kHz', 'Max input': '±15 V o-p', SPL: '70 dB min at 0.1 m (±1.5 V o-p, 4 kHz square)', Size: '12.6 mm' }, { active: false, soundEnabled: true, capacitanceNf: 5.5, maxInputV: 15 }, [{ key: 'soundEnabled', label: 'Play Audio Sound', kind: 'toggle' }]),
  makePart('buzzer-active', 'Active 5V Buzzer', 'BUZZER-ACT-5V', 'Motors & Actuators', 'Built-in oscillator buzzer, about 2300 Hz, sounds while powered with 3 to 7 V (5 V optimum), 30 mA max.', 'motor', 76, 62, '#0f172a', twoPin('+', '-'), 'buzzer', 'https://www.net4web.de/downloads/datasheets/datasheet_active_buzzer_5v_english_190523.pdf', { Tone: '2300 Hz ±500 Hz', Supply: '3 to 7 V (5 V optimum)', Current: '30 mA max', Loudness: '79 dB at 5 V, over 85 dB at 7 V' }, { active: true, soundEnabled: true, minVoltage: 3, maxVoltage: 7, loadOhm: 180 }, [{ key: 'soundEnabled', label: 'Play Audio Sound', kind: 'toggle' }]),
  makePart('speaker-8ohm', '8Ω Micro Speaker (CMS-15118D-SP)', 'CMS-15118D-SP', 'Motors & Actuators', 'Dynamic cone micro-speaker, 8 Ω, 0.7 W typ / 1.0 W max, for audio PWM/DAC signals through a driver.', 'motor', 88, 72, '#334155', twoPin('+', '-'), 'buzzer', 'https://www.sameskydevices.com/product/resource/cms-15118d-sp.pdf', { Impedance: '8 Ω (6.8 to 9.2) at 2 kHz', Power: '0.7 W typ, 1.0 W max', Fo: '500 Hz typ at 1 V (425 to 575)', SPL: '91 dB typ at 0.7 W, 0.1 m' }, { active: false, impedanceOhm: 8, maxPowerW: 1 }),

  // ============ 8. LOGIC, MEMORY & EXPANDERS (16) ============
  makePart('ic-74hc595', '74HC595 8-Bit Shift Register', '74HC595N', 'Logic, Memory & Expanders', 'Serial-in parallel-out shift register for expanding 3 GPIO pins to 8 outputs.', 'dip-ic', 124, dip74hc595.height, '#18181b', dip74hc595.pins, 'shift-register', 'https://www.ti.com/lit/ds/symlink/sn74hc595.pdf', { Bits: '8-Bit SIPO', Supply: '2V–6V' }, { latchBits: 0 }),
  makePart('ic-74hc165', '74HC165 Parallel-In Shift Register', '74HC165N', 'Logic, Memory & Expanders', '8-bit parallel-in serial-out input expander.', 'dip-ic', 124, dip74hc165.height, '#18181b', dip74hc165.pins, 'shift-register', 'https://www.ti.com/lit/ds/symlink/sn74hc165.pdf', { Bits: '8-Bit PISO' }, {}),
  makePart('pcf8574', 'PCF8574 I2C 8-Bit IO Expander', 'PCF8574T', 'Logic, Memory & Expanders', 'I2C (0x20) 8-bit quasi-bidirectional GPIO expander.', 'pcb-module', 128, 124, '#991b1b', [{ id: 'VCC', label: 'VCC', side: 'left', offset: 20, type: 'vcc' }, { id: 'GND', label: 'GND', side: 'left', offset: 38, type: 'gnd' }, { id: 'SDA', label: 'SDA', side: 'left', offset: 56, type: 'i2c_sda' }, { id: 'SCL', label: 'SCL', side: 'left', offset: 74, type: 'i2c_scl' }, ...Array.from({ length: 8 }, (_, i) => ({ id: `P${i}`, label: `P${i}`, side: 'right' as const, offset: 14 + i * 14, type: 'gpio' as const }))], 'i2c-device', 'https://www.ti.com/lit/ds/symlink/pcf8574.pdf', { I2C: '0x20–0x27', Pins: '8 GPIO' }, {}, undefined, { i2cAddress: 0x20 }),
  makePart('mcp23017', 'MCP23017 16-Bit I2C Expander', 'MCP23017', 'Logic, Memory & Expanders', '16-bit I2C GPIO expander DIP-28.', 'dip-ic', 142, dipMcp23017.height, '#18181b', dipMcp23017.pins, 'i2c-device', 'https://ww1.microchip.com/downloads/en/devicedoc/20001952c.pdf', { I2C: '0x20', Pins: '16 GPIO' }, {}, undefined, { i2cAddress: 0x20 }),
  makePart('cd74hc4067', '74HC4067 16-Ch Analog Multiplexer', 'CD74HC4067', 'Logic, Memory & Expanders', '16-channel analog/digital mux/demux controlled by S0..S3; COM connects to the selected channel I0..I15, E high opens every switch.', 'pcb-module', 132, 292, '#7f1d1d', [{ id: 'VCC', label: 'VCC', side: 'left', offset: 18, type: 'vcc' }, { id: 'GND', label: 'GND', side: 'left', offset: 34, type: 'gnd' }, { id: 'S0', label: 'S0', side: 'left', offset: 50, type: 'gpio' }, { id: 'S1', label: 'S1', side: 'left', offset: 66, type: 'gpio' }, { id: 'S2', label: 'S2', side: 'left', offset: 82, type: 'gpio' }, { id: 'S3', label: 'S3', side: 'left', offset: 98, type: 'gpio' }, { id: 'E', label: 'E', side: 'left', offset: 114, type: 'gpio' }, { id: 'SIG', label: 'COM', side: 'right', offset: 18, type: 'adc' }, { id: 'I0', label: 'I0', side: 'right', offset: 34, type: 'adc' }, { id: 'I1', label: 'I1', side: 'right', offset: 50, type: 'adc' }, { id: 'I2', label: 'I2', side: 'right', offset: 66, type: 'adc' }, { id: 'I3', label: 'I3', side: 'right', offset: 82, type: 'adc' }, { id: 'I4', label: 'I4', side: 'right', offset: 98, type: 'adc' }, { id: 'I5', label: 'I5', side: 'right', offset: 114, type: 'adc' }, { id: 'I6', label: 'I6', side: 'right', offset: 130, type: 'adc' }, { id: 'I7', label: 'I7', side: 'right', offset: 146, type: 'adc' }, { id: 'I8', label: 'I8', side: 'right', offset: 162, type: 'adc' }, { id: 'I9', label: 'I9', side: 'right', offset: 178, type: 'adc' }, { id: 'I10', label: 'I10', side: 'right', offset: 194, type: 'adc' }, { id: 'I11', label: 'I11', side: 'right', offset: 210, type: 'adc' }, { id: 'I12', label: 'I12', side: 'right', offset: 226, type: 'adc' }, { id: 'I13', label: 'I13', side: 'right', offset: 242, type: 'adc' }, { id: 'I14', label: 'I14', side: 'right', offset: 258, type: 'adc' }, { id: 'I15', label: 'I15', side: 'right', offset: 274, type: 'adc' }], 'logic-gate', 'https://www.ti.com/lit/ds/symlink/cd74hc4067.pdf', { Channels: '16', Ron: '70 Ω' }, {}),
  makePart('ads1115', 'ADS1115 16-Bit 4-Ch ADC (I2C)', 'ADS1115', 'Logic, Memory & Expanders', 'Ultra-precise 16-bit I2C ADC (0x48) with PGA.', 'pcb-module', 128, 128, '#1e3a8a', [{ id: 'VDD', label: 'VDD', side: 'left', offset: 18, type: 'vcc' }, { id: 'GND', label: 'GND', side: 'left', offset: 34, type: 'gnd' }, { id: 'SCL', label: 'SCL', side: 'left', offset: 50, type: 'i2c_scl' }, { id: 'SDA', label: 'SDA', side: 'left', offset: 66, type: 'i2c_sda' }, { id: 'A0', label: 'A0', side: 'right', offset: 24, type: 'adc' }, { id: 'A1', label: 'A1', side: 'right', offset: 44, type: 'adc' }, { id: 'A2', label: 'A2', side: 'right', offset: 64, type: 'adc' }, { id: 'A3', label: 'A3', side: 'right', offset: 84, type: 'adc' }], 'i2c-device', 'https://www.ti.com/lit/ds/symlink/ads1115.pdf', { Bits: '16-Bit', I2C: '0x48' }, {}, undefined, { i2cAddress: 0x48 }),
  makePart('mcp4725', 'MCP4725 12-Bit DAC (I2C)', 'MCP4725', 'Logic, Memory & Expanders', '12-bit I2C DAC (0x60, or 0x61 with A0 high) outputting true analog voltages.', 'pcb-module', 122, 110, '#7f1d1d', [{ id: 'VCC', label: 'VCC', side: 'left', offset: 20, type: 'vcc' }, { id: 'GND', label: 'GND', side: 'left', offset: 38, type: 'gnd' }, { id: 'SCL', label: 'SCL', side: 'left', offset: 56, type: 'i2c_scl' }, { id: 'SDA', label: 'SDA', side: 'left', offset: 74, type: 'i2c_sda' }, { id: 'A0', label: 'A0', side: 'left', offset: 92, type: 'gpio' }, { id: 'OUT', label: 'VOUT', side: 'right', offset: 55, type: 'adc' }], 'i2c-device', 'https://ww1.microchip.com/downloads/en/DeviceDoc/22039d.pdf', { Bits: '12-Bit', I2C: '0x60 (A0 low) or 0x61 (A0 high)' }, {}, undefined, { i2cAddress: 0x60 }),
  makePart('ds3231-rtc', 'DS3231 Precision RTC Module (I2C)', 'DS3231', 'Logic, Memory & Expanders', 'Temperature-compensated RTC (±2 ppm) with CR2032 backup at I2C 0x68. ZS-042 style header: 32K, SQW, SCL, SDA, VCC, GND.', 'pcb-module', 128, 128, '#1e3a8a', [{ id: '32K', label: '32K', side: 'left', offset: 20, type: 'gpio' }, { id: 'SQW', label: 'SQW/INT', side: 'left', offset: 38, type: 'gpio' }, { id: 'SCL', label: 'SCL', side: 'left', offset: 56, type: 'i2c_scl' }, { id: 'SDA', label: 'SDA', side: 'left', offset: 74, type: 'i2c_sda' }, { id: 'VCC', label: 'VCC', side: 'left', offset: 92, type: 'vcc' }, { id: 'GND', label: 'GND', side: 'left', offset: 110, type: 'gnd' }], 'i2c-device', 'https://www.analog.com/media/en/technical-documentation/data-sheets/DS3231.pdf', { Accuracy: '±2 ppm (0–40 °C)', I2C: '0x68', Supply: '2.3 V – 5.5 V', Backup: 'CR2032 on VBAT', Alarms: '2 time-of-day alarms', Temperature: '10-bit, ±3 °C' }, { temperatureC: 24.5 }, undefined, { i2cAddress: 0x68, typicalCurrentMa: 0.2 }),
  makePart('at24c256', 'AT24C256 256Kb I2C EEPROM', 'AT24C256', 'Logic, Memory & Expanders', '32KB non-volatile I2C EEPROM memory module (0x50 to 0x53 by A1, A0; WP high blocks writes).', 'pcb-module', 124, 146, '#1e293b', [{ id: 'VCC', label: 'VCC', side: 'left', offset: 20, type: 'vcc' }, { id: 'GND', label: 'GND', side: 'left', offset: 38, type: 'gnd' }, { id: 'SCL', label: 'SCL', side: 'left', offset: 56, type: 'i2c_scl' }, { id: 'SDA', label: 'SDA', side: 'left', offset: 74, type: 'i2c_sda' }, { id: 'A0', label: 'A0', side: 'left', offset: 92, type: 'gpio' }, { id: 'A1', label: 'A1', side: 'left', offset: 110, type: 'gpio' }, { id: 'WP', label: 'WP', side: 'left', offset: 128, type: 'gpio' }], 'i2c-device', 'https://ww1.microchip.com/downloads/en/devicedoc/doc0670.pdf', { Capacity: '32 KB', I2C: '0x50 to 0x53 (A1, A0)' }, {}, undefined, { i2cAddress: 0x50 }),
  makePart('microsd-module', 'MicroSD Card SPI Module', 'MICROSD-SPI', 'Logic, Memory & Expanders', 'Virtual FAT32 MicroSD storage module over SPI.', 'pcb-module', 132, 114, '#1e3a8a', [{ id: 'CS', label: 'CS', side: 'left', offset: 18, type: 'spi_cs' }, { id: 'SCK', label: 'SCK', side: 'left', offset: 34, type: 'spi_sck' }, { id: 'MOSI', label: 'MOSI', side: 'left', offset: 50, type: 'spi_mosi' }, { id: 'MISO', label: 'MISO', side: 'left', offset: 66, type: 'spi_miso' }, { id: 'VCC', label: 'VCC', side: 'left', offset: 82, type: 'vcc' }, { id: 'GND', label: 'GND', side: 'left', offset: 98, type: 'gnd' }], 'spi-device', 'https://www.sdcard.org/downloads/pls/', { FileSystem: 'Virtual FAT32', Interface: 'SPI' }, { filesCount: 2 }),
  makePart('ic-74hc00', '74HC00 Quad 2-Input NAND Gate', 'SN74HC00N', 'Logic, Memory & Expanders', 'Quadruple 2-input positive-NAND gates (DIP-14).', 'dip-ic', 124, dipLogic14('NAND').height, '#18181b', dipLogic14('NAND').pins, 'logic-gate', 'https://www.ti.com/lit/ds/symlink/sn74hc00.pdf', { Gates: '4 x NAND' }, { gateType: 'NAND' }),
  makePart('ic-74hc04', '74HC04 Hex Inverter (NOT)', 'SN74HC04N', 'Logic, Memory & Expanders', 'Six independent inverter gates (DIP-14).', 'dip-ic', 124, dipNot14.height, '#18181b', dipNot14.pins, 'logic-gate', 'https://www.ti.com/lit/ds/symlink/sn74hc04.pdf', { Gates: '6 x NOT' }, { gateType: 'NOT' }),
  makePart('ic-74hc08', '74HC08 Quad 2-Input AND Gate', 'SN74HC08N', 'Logic, Memory & Expanders', 'Quadruple 2-input positive-AND gates (DIP-14).', 'dip-ic', 124, dipLogic14('AND').height, '#18181b', dipLogic14('AND').pins, 'logic-gate', 'https://www.ti.com/lit/ds/symlink/sn74hc08.pdf', { Gates: '4 x AND' }, { gateType: 'AND' }),
  makePart('ic-74hc32', '74HC32 Quad 2-Input OR Gate', 'SN74HC32N', 'Logic, Memory & Expanders', 'Quadruple 2-input positive-OR gates (DIP-14).', 'dip-ic', 124, dipLogic14('OR').height, '#18181b', dipLogic14('OR').pins, 'logic-gate', 'https://www.ti.com/lit/ds/symlink/sn74hc32.pdf', { Gates: '4 x OR' }, { gateType: 'OR' }),
  makePart('ic-74hc86', '74HC86 Quad 2-Input XOR Gate', 'SN74HC86N', 'Logic, Memory & Expanders', 'Quadruple 2-input exclusive-OR gates (DIP-14).', 'dip-ic', 124, dipLogic14('XOR').height, '#18181b', dipLogic14('XOR').pins, 'logic-gate', 'https://www.ti.com/lit/ds/symlink/sn74hc86.pdf', { Gates: '4 x XOR' }, { gateType: 'XOR' }),
  makePart('ic-cd4017', 'CD4017 Decade Counter (1-of-10)', 'CD4017BE', 'Logic, Memory & Expanders', '5-stage Johnson decade counter with 10 decoded outputs (DIP-16).', 'dip-ic', 124, dipCd4017.height, '#18181b', dipCd4017.pins, 'logic-gate', 'https://www.onsemi.com/pdf/datasheet/mc14017b-d.pdf', { Outputs: '10 Decoded', Supply: '3V–18V' }, { count: 0 }),

  // ============ 9. WIRELESS, RFID & COMMS (12) ============
  makePart(
    'pn532-nfc',
    'PN532 NFC / RFID Controller (I2C/SPI/HSU)',
    'PN532',
    'Wireless, RFID & Comms',
    '13.56MHz NFC/RFID reader/writer (compatible with Adafruit PN532). Click "Tap NFC Tag" to simulate card reads!',
    'pcb-module',
    144,
    132,
    '#b91c1c',
    [
      { id: 'GND', label: 'GND', side: 'left', offset: 18, type: 'gnd' },
      { id: 'VCC', label: 'VCC', side: 'left', offset: 34, type: 'vcc' },
      { id: 'SDA', label: 'SDA/MOSI', side: 'left', offset: 50, type: 'i2c_sda' },
      { id: 'SCL', label: 'SCL/SCK', side: 'left', offset: 66, type: 'i2c_scl' },
      { id: 'SS', label: 'SS/CS', side: 'left', offset: 82, type: 'spi_cs' },
      { id: 'IRQ', label: 'IRQ', side: 'left', offset: 98, type: 'gpio' },
      { id: 'RST', label: 'RSTOUT', side: 'left', offset: 114, type: 'gpio' },
    ],
    'i2c-device',
    'https://www.nxp.com/docs/en/user-guide/141520.pdf',
    { Frequency: '13.56 MHz', I2C: '0x24', Protocols: 'ISO14443A/B, MIFARE, NTAG' },
    { cardPresent: false, cardUid: '04:A3:29:7B:1C:40:80' },
    [
      { key: 'cardPresent', label: 'Tag / Card Near Antenna', kind: 'toggle' },
      { key: 'cardUid', label: 'NFC Tag UID', kind: 'text' },
    ],
    { i2cAddress: 0x24, typicalCurrentMa: 45 }
  ),
  makePart('mfrc522-rfid', 'MFRC522 13.56MHz RFID Reader (SPI)', 'MFRC522', 'Wireless, RFID & Comms', 'SPI MIFARE RFID reader module.', 'pcb-module', 140, 128, '#1d4ed8', [{ id: 'SDA', label: 'SDA(SS)', side: 'left', offset: 18, type: 'spi_cs' }, { id: 'SCK', label: 'SCK', side: 'left', offset: 34, type: 'spi_sck' }, { id: 'MOSI', label: 'MOSI', side: 'left', offset: 50, type: 'spi_mosi' }, { id: 'MISO', label: 'MISO', side: 'left', offset: 66, type: 'spi_miso' }, { id: 'GND', label: 'GND', side: 'left', offset: 82, type: 'gnd' }, { id: 'RST', label: 'RST', side: 'left', offset: 98, type: 'gpio' }, { id: 'VCC', label: '3.3V', side: 'left', offset: 114, type: 'vcc' }], 'spi-device', 'https://www.nxp.com/docs/en/data-sheet/MFRC522.pdf', { Interface: 'SPI 10MHz', Supply: '3.3V' }, { cardPresent: false, cardUid: 'DE:AD:BE:EF' }, [{ key: 'cardPresent', label: 'RFID Card Tap', kind: 'toggle' }]),
  makePart('hc05-bluetooth', 'HC-05 Bluetooth SPP Module', 'HC-05', 'Wireless, RFID & Comms', 'Classic Bluetooth 2.0 serial UART wireless bridge.', 'pcb-module', 132, 110, '#1e3a8a', [{ id: 'VCC', label: 'VCC', side: 'left', offset: 22, type: 'vcc' }, { id: 'GND', label: 'GND', side: 'left', offset: 40, type: 'gnd' }, { id: 'TXD', label: 'TXD', side: 'left', offset: 58, type: 'uart_tx' }, { id: 'RXD', label: 'RXD', side: 'left', offset: 76, type: 'uart_rx' }, { id: 'STATE', label: 'STATE', side: 'left', offset: 94, type: 'gpio' }], 'uart-device', 'https://components101.com/sites/default/files/component_datasheet/HC-05%20Datasheet.pdf', { Baud: '9600 / 38400', Range: '10m' }, { paired: true }),
  makePart('nrf24l01', 'nRF24L01+ 2.4GHz Transceiver (SPI)', 'NRF24L01+', 'Wireless, RFID & Comms', 'Ultra-low-power 2.4GHz ISM band SPI radio.', 'pcb-module', 136, 128, '#111827', [{ id: 'GND', label: 'GND', side: 'left', offset: 18, type: 'gnd' }, { id: 'VCC', label: 'VCC(3.3V)', side: 'left', offset: 34, type: 'vcc' }, { id: 'CE', label: 'CE', side: 'left', offset: 50, type: 'gpio' }, { id: 'CSN', label: 'CSN', side: 'left', offset: 66, type: 'spi_cs' }, { id: 'SCK', label: 'SCK', side: 'left', offset: 82, type: 'spi_sck' }, { id: 'MOSI', label: 'MOSI', side: 'left', offset: 98, type: 'spi_mosi' }, { id: 'MISO', label: 'MISO', side: 'left', offset: 114, type: 'spi_miso' }], 'spi-device', 'https://www.sparkfun.com/datasheets/Components/SMD/nRF24L01Pluss_Preliminary_Product_Specification_v1_0.pdf', { Band: '2.4 GHz', Rate: '2 Mbps' }, {}),
  makePart('sx1278-lora', 'SX1278 LoRa RA-02 433MHz (SPI)', 'SX1278', 'Wireless, RFID & Comms', 'Long-range LoRa spread-spectrum wireless transceiver.', 'pcb-module', 136, 128, '#0f172a', [{ id: 'GND', label: 'GND', side: 'left', offset: 18, type: 'gnd' }, { id: 'VCC', label: '3.3V', side: 'left', offset: 34, type: 'vcc' }, { id: 'SCK', label: 'SCK', side: 'left', offset: 50, type: 'spi_sck' }, { id: 'MISO', label: 'MISO', side: 'left', offset: 66, type: 'spi_miso' }, { id: 'MOSI', label: 'MOSI', side: 'left', offset: 82, type: 'spi_mosi' }, { id: 'NSS', label: 'NSS', side: 'left', offset: 98, type: 'spi_cs' }, { id: 'RST', label: 'RST', side: 'left', offset: 114, type: 'gpio' }], 'spi-device', 'https://www.semtech.com/products/wireless-rf/lora-connect/sx1278', { Freq: '433 MHz', LinkBudget: '168 dB' }, {}),
  makePart('neo6m-gps', 'NEO-6M GPS Receiver (UART NMEA)', 'NEO-6M', 'Wireless, RFID & Comms', 'GPS satellite receiver streaming live NMEA $GPGGA/$GPRMC strings.', 'pcb-module', 132, 92, '#1d4ed8', [{ id: 'VCC', label: 'VCC', side: 'left', offset: 20, type: 'vcc' }, { id: 'RX', label: 'RX', side: 'left', offset: 38, type: 'uart_rx' }, { id: 'TX', label: 'TX', side: 'left', offset: 56, type: 'uart_tx' }, { id: 'GND', label: 'GND', side: 'left', offset: 74, type: 'gnd' }], 'uart-device', 'https://content.u-blox.com/sites/default/files/products/documents/NEO-6_DataSheet_%28GPS.G6-HW-09005%29.pdf', { Baud: '9600 bps', Channels: '50' }, { lat: 30.0444, lon: 31.2357 }, [{ key: 'lat', label: 'Latitude', kind: 'number', min: -90, max: 90, step: 0.01 }, { key: 'lon', label: 'Longitude', kind: 'number', min: -180, max: 180, step: 0.01 }]),
  makePart('sim800l-gsm', 'SIM800L GSM/GPRS Modem', 'SIM800L', 'Wireless, RFID & Comms', 'Quad-band cellular AT-command UART modem.', 'pcb-module', 134, 96, '#991b1b', [{ id: 'VCC', label: 'VCC(4.0V)', side: 'left', offset: 20, type: 'vcc' }, { id: 'RST', label: 'RST', side: 'left', offset: 38, type: 'gpio' }, { id: 'TXD', label: 'TXD', side: 'left', offset: 56, type: 'uart_tx' }, { id: 'RXD', label: 'RXD', side: 'left', offset: 74, type: 'uart_rx' }, { id: 'GND', label: 'GND', side: 'right', offset: 48, type: 'gnd' }], 'uart-device', 'https://www.elecrow.com/download/SIM800L_Hardware_Design_V1.00.pdf', { Bands: 'Quad-Band GSM', AT: 'UART', Baud: 'Autobauding: 1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200 bps' }, {}),
  makePart('mcp2515-can', 'MCP2515 CAN Bus Module (SPI)', 'MCP2515', 'Wireless, RFID & Comms', 'Automotive CAN 2.0B controller + TJA1050 transceiver.', 'pcb-module', 136, 128, '#1e3a8a', [{ id: 'VCC', label: 'VCC', side: 'left', offset: 18, type: 'vcc' }, { id: 'GND', label: 'GND', side: 'left', offset: 34, type: 'gnd' }, { id: 'CS', label: 'CS', side: 'left', offset: 50, type: 'spi_cs' }, { id: 'MOSI', label: 'SI', side: 'left', offset: 66, type: 'spi_mosi' }, { id: 'MISO', label: 'SO', side: 'left', offset: 82, type: 'spi_miso' }, { id: 'SCK', label: 'SCK', side: 'left', offset: 98, type: 'spi_sck' }, { id: 'INT', label: 'INT', side: 'left', offset: 114, type: 'gpio' }], 'spi-device', 'https://ww1.microchip.com/downloads/en/DeviceDoc/MCP2515-Stand-Alone-CAN-Controller-with-SPI-20001801J.pdf', { Bitrate: '1 Mbps CAN 2.0B' }, {}),
  makePart('max485-rs485', 'MAX485 RS-485 Transceiver', 'MAX485', 'Wireless, RFID & Comms', 'Differential RS-485 industrial Modbus transceiver.', 'pcb-module', 124, 96, '#1e40af', [{ id: 'VCC', label: 'VCC', side: 'left', offset: 18, type: 'vcc' }, { id: 'RO', label: 'RO', side: 'left', offset: 36, type: 'uart_tx' }, { id: 'DE', label: 'DE/RE', side: 'left', offset: 54, type: 'gpio' }, { id: 'DI', label: 'DI', side: 'left', offset: 72, type: 'uart_rx' }, { id: 'GND', label: 'GND', side: 'right', offset: 48, type: 'gnd' }], 'uart-device', 'https://www.analog.com/media/en/technical-documentation/data-sheets/MAX1487-MAX491.pdf', { Standard: 'RS-485 / Modbus', maxDataRate: '2.5 Mbps' }, {}),
  makePart('dfplayer-mp3', 'DFPlayer Mini MP3 Audio Player', 'DFPLAYER', 'Wireless, RFID & Comms', 'UART-controlled microSD MP3/WAV player.', 'pcb-module', 130, 96, '#0f172a', [{ id: 'VCC', label: 'VCC', side: 'left', offset: 20, type: 'vcc' }, { id: 'RX', label: 'RX', side: 'left', offset: 38, type: 'uart_rx' }, { id: 'TX', label: 'TX', side: 'left', offset: 56, type: 'uart_tx' }, { id: 'GND', label: 'GND', side: 'left', offset: 74, type: 'gnd' }], 'uart-device', 'https://picaxe.com/docs/spe033.pdf', { Audio: '24-Bit DAC', Baud: '9600 bps' }, {}),
  makePart('ir-receiver', 'VS1838B 38kHz IR Receiver + Remote', 'VS1838B', 'Wireless, RFID & Comms', 'NEC IR remote receiver with interactive remote buttons.', 'pcb-module', 112, 82, '#18181b', [{ id: 'SIG', label: 'OUT', side: 'left', offset: 20, type: 'gpio' }, { id: 'GND', label: 'GND', side: 'left', offset: 40, type: 'gnd' }, { id: 'VCC', label: 'VCC', side: 'left', offset: 60, type: 'vcc' }], 'analog-sensor', 'https://uelectronics.com/wp-content/uploads/2017/06/VS1838B-Infrared-Receiver.pdf', { Carrier: '38 kHz', Supply: '2.7V–5.5V' }, { lastNecCode: '0xFF30CF (1)', held: false }, [{ key: 'lastNecCode', label: 'Remote button', kind: 'select', options: ['0xFFA25D (POWER)', '0xFF30CF (1)', '0xFF18E7 (2)', '0xFF7A85 (3)', '0xFF6897 (0)', '0xFF02FD (OK)'] }, { key: 'held', label: 'Hold the key down (sends the code, then a repeat every 110 ms)', kind: 'button' }]),

  // ============ 10. PROTOTYPING & INSTRUMENTS (8) ============
  makePart(
    'breadboard-half',
    'Half Breadboard (400 Tie-Points)',
    'BB-400',
    'Prototyping & Instruments',
    '400-point solderless breadboard: four separate power rails (top and bottom, + and -) and 60 five-hole strips (30 numbered positions, each split by the centre channel into rows a-e and rows f-j). Every strip is its own pin and its own net.',
    'breadboard',
    BB_W,
    BB_H,
    '#f8fafc',
    breadboardHalfPins(),
    'breadboard',
    'https://www.jameco.com/Jameco/Products/ProdDS/2123830.pdf',
    { Points: '400', Pitch: '2.54 mm', Rating: '36 V, 2 A' },
    {}
  ),
  makePart(
    'breadboard-mini',
    'Mini Breadboard (170 Tie-Points)',
    'BB-170',
    'Prototyping & Instruments',
    'Compact 170-point breadboard: 17 columns, each split by the centre notch into two 5-hole strips, no power rails. Each pin is one strip; only 4 are exposed.',
    'breadboard',
    210,
    102,
    '#e2e8f0',
    [
      { id: 'COL_1', label: 'C1', side: 'top', offset: 34, type: 'passive' },
      { id: 'COL_5', label: 'C5', side: 'top', offset: 84, type: 'passive' },
      { id: 'COL_10', label: 'C10', side: 'top', offset: 134, type: 'passive' },
      { id: 'COL_15', label: 'C15', side: 'top', offset: 176, type: 'passive' },
    ],
    'breadboard',
    'https://www.jameco.com/Jameco/Products/ProdDS/2890287.pdf',
    { Points: '170', Pitch: '2.54 mm', Rating: '36 V, 2 A' },
    {}
  ),
  makePart('ftdi232-uart', 'FT232RL USB-to-TTL Serial Adapter', 'FT232RL', 'Prototyping & Instruments', 'USB-UART bridge for bare AVR/ARM/ESP chips.', 'pcb-module', 124, 96, '#dc2626', [{ id: 'DTR', label: 'DTR', side: 'left', offset: 18, type: 'gpio' }, { id: 'RXD', label: 'RXD', side: 'left', offset: 34, type: 'uart_rx' }, { id: 'TXD', label: 'TXD', side: 'left', offset: 50, type: 'uart_tx' }, { id: 'VCC', label: 'VCC', side: 'left', offset: 66, type: 'vcc' }, { id: 'GND', label: 'GND', side: 'left', offset: 82, type: 'gnd' }], 'uart-device', 'https://ftdichip.com/wp-content/uploads/2020/08/DS_FT232R.pdf', { BaudMax: '3 Mbps' }, {}),
  makePart('stlink-v2', 'ST-Link V2 SWD Programmer', 'STLINK-V2', 'Prototyping & Instruments', 'SWD/JTAG programmer probe for STM32 ARM microcontrollers.', 'pcb-module', 124, 92, '#1d4ed8', [{ id: 'SWDIO', label: 'SWDIO', side: 'left', offset: 20, type: 'gpio' }, { id: 'SWCLK', label: 'SWCLK', side: 'left', offset: 38, type: 'gpio' }, { id: 'GND', label: 'GND', side: 'left', offset: 56, type: 'gnd' }, { id: '3V3', label: '3.3V', side: 'left', offset: 74, type: 'vcc' }], 'none', 'https://www.st.com/resource/en/user_manual/um1075-stlinkv2-indepth-debuggerprogrammer-for-stm8-and-stm32-stmicroelectronics.pdf', { Interface: 'SWD / SWIM' }, {}),
  makePart('voltage-probe', 'Live Voltage Test Probe', 'PROBE-V', 'Prototyping & Instruments', 'Shows real-time SPICE nodal voltage directly on canvas.', 'instrument', 112, 54, '#0f172a', [{ id: 'IN', label: 'PROBE', side: 'left', offset: 27, type: 'passive' }], 'none', 'https://en.wikipedia.org/wiki/Voltmeter', { Range: 'any solved voltage, no limit', Input: 'ideal, draws no current' }, {}),
  makePart('multimeter-node', 'Digital Multimeter (DC voltage)', 'DMM-PRO', 'Prototyping & Instruments', 'Measures DC voltage between V+ and COM (no current or resistance mode).', 'instrument', 124, 72, '#ca8a04', [{ id: 'VPLUS', label: 'V/Ω (+)', side: 'left', offset: 22, type: 'passive' }, { id: 'COM', label: 'COM (-)', side: 'left', offset: 50, type: 'gnd' }], 'none', 'https://en.wikipedia.org/wiki/Multimeter', { Display: 'DC volts, 2 decimals', Input: 'ideal, draws no current' }, {}),
  makePart('oscilloscope-probe', '4-Ch Oscilloscope Probe Pod', 'SCOPE-4CH', 'Prototyping & Instruments', 'Streams CH1–CH4 waveforms directly into the bottom Oscilloscope panel.', 'instrument', 132, 96, '#0f172a', [{ id: 'CH1', label: 'CH1', side: 'left', offset: 18, type: 'passive' }, { id: 'CH2', label: 'CH2', side: 'left', offset: 36, type: 'passive' }, { id: 'CH3', label: 'CH3', side: 'left', offset: 54, type: 'passive' }, { id: 'CH4', label: 'CH4', side: 'left', offset: 72, type: 'passive' }, { id: 'GND', label: 'GND', side: 'right', offset: 48, type: 'gnd' }], 'none', 'https://en.wikipedia.org/wiki/Oscilloscope', { Channels: '4 voltage channels, ground-referenced' }, {}),
  makePart('siggen-node', 'Function Signal Generator', 'SIGGEN-1', 'Prototyping & Instruments', 'Generates Sine, Square, or Triangle waves onto the canvas.', 'instrument', 134, 74, '#334155', [{ id: 'OUT', label: 'OUT', side: 'right', offset: 24, type: 'passive' }, { id: 'GND', label: 'GND', side: 'right', offset: 50, type: 'gnd' }], 'ne555', 'https://en.wikipedia.org/wiki/Signal_generator', { Waveform: 'Square / Sine / Tri' }, { frequencyHz: 5, amplitudeV: 3.3, waveform: 'square' }, [{ key: 'frequencyHz', label: 'Freq (Hz)', kind: 'slider', min: 0.5, max: 50, step: 0.5, unit: 'Hz' }, { key: 'amplitudeV', label: 'Amplitude (V)', kind: 'slider', min: 1, max: 12, step: 0.1, unit: 'V' }]),
];

COMPONENT_CATALOG.push(...ADDED_PARTS);
// Component SDK parts (src/parts/<kind>/part.ts) join the picker automatically.
COMPONENT_CATALOG.push(...registeredPartDefinitions());

export const COMPONENT_CATEGORIES: ComponentCategory[] = [
  'Passives & Power',
  'Semiconductors & Analog ICs',
  'LEDs & Lighting',
  'Displays',
  'Switches & Inputs',
  'Sensors',
  'Motors & Actuators',
  'Logic, Memory & Expanders',
  'Wireless, RFID & Comms',
  'Prototyping & Instruments',
  'Custom',
];

export function getComponentDefinition(
  kind: string,
  customComponents: ComponentDefinition[] = []
): ComponentDefinition {
  const custom = customComponents.find((c) => c.kind === kind);
  if (custom) return custom;
  return COMPONENT_CATALOG.find((c) => c.kind === kind) ?? COMPONENT_CATALOG[0];
}
