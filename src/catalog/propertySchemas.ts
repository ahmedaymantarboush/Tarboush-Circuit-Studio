import type { ComponentDefinition, InteractiveControlDef } from '../types/circuit';

type Field = InteractiveControlDef;

const num = (key: string, label: string, unit: string, min: number, max: number, step: number): Field => ({
  key, label, kind: 'number', unit, min, max, step,
});
const slider = (key: string, label: string, unit: string, min: number, max: number, step: number): Field => ({
  key, label, kind: 'slider', unit, min, max, step,
});
const toggle = (key: string, label: string): Field => ({ key, label, kind: 'toggle' });
const color = (key: string, label: string): Field => ({ key, label, kind: 'color' });
const select = (key: string, label: string, options: string[]): Field => ({ key, label, kind: 'select', options });

/**
 * Properties the simulator actually reads (see spiceSolver / simulationEngine / CircuitCanvas),
 * grouped by behavior. Part-specific fields are appended last.
 */
const BY_BEHAVIOR: Partial<Record<ComponentDefinition['behavior'], Field[]>> = {
  resistor: [num('resistance', 'Resistance', 'Ω', 0.1, 100_000_000, 1)],
  potentiometer: [
    num('resistance', 'Total resistance', 'Ω', 100, 10_000_000, 100),
    slider('position', 'Wiper position', '', 0, 1, 0.01),
  ],
  capacitor: [num('capacitanceUf', 'Capacitance', 'µF', 0.001, 100_000, 0.1)],
  led: [
    color('color', 'Color'),
    num('forwardVoltage', 'Forward voltage (Vf)', 'V', 0.5, 5, 0.05),
    num('maxCurrentMa', 'Max current (overcurrent warning)', 'mA', 1, 1000, 1),
  ],
  'rgb-led': [toggle('commonAnode', 'Common anode')],
  diode: [num('forwardVoltage', 'Forward voltage (Vf)', 'V', 0.1, 5, 0.05)],
  zener: [
    num('forwardVoltage', 'Forward voltage (Vf)', 'V', 0.1, 2, 0.05),
    num('zenerVoltage', 'Zener voltage (Vz)', 'V', 1, 200, 0.1),
  ],
  'power-vcc': [num('voltage', 'Output voltage', 'V', 0, 60, 0.1)],
  regulator: [num('outputVoltage', 'Output voltage', 'V', 1, 40, 0.1)],
  pushbutton: [toggle('pressed', 'Pressed'), toggle('activeLow', 'Active low')],
  'toggle-switch': [toggle('closed', 'Closed')],
  buzzer: [],
  servo: [slider('angle', 'Angle', '°', 0, 180, 1)],
  'logic-gate': [],
  // The ne555 part is pin-driven (RA, RB, C), so it has no editable properties. The signal generator keeps its own below.
  ne555: [],
  joystick: [slider('x', 'X axis', '', 0, 1, 0.01), slider('y', 'Y axis', '', 0, 1, 0.01), toggle('pressed', 'Pressed')],
  ultrasonic: [slider('distanceCm', 'Distance', 'cm', 2, 400, 1)],
  dht: [slider('temperatureC', 'Temperature', '°C', -40, 80, 0.5), slider('humidity', 'Humidity', '%', 0, 100, 1)],
};

/** MPU-6050 sliders and the opt-in noise toggle, shared by the breakout and the GY-521 module. */
const MPU6050_FIELDS: Field[] = [
    slider('accelX', 'Acceleration X', 'g', -16, 16, 0.05), slider('accelY', 'Acceleration Y', 'g', -16, 16, 0.05), slider('accelZ', 'Acceleration Z', 'g', -16, 16, 0.05),
    slider('gyroX', 'Gyro X', '°/s', -2000, 2000, 5), slider('gyroY', 'Gyro Y', '°/s', -2000, 2000, 5), slider('gyroZ', 'Gyro Z', '°/s', -2000, 2000, 5),
    slider('temperatureC', 'Die temperature', '°C', -40, 85, 0.5),
    toggle('noise', 'Sensor noise (datasheet density)'),
];

/** Part-specific extras keyed by `kind`. */
const BY_KIND: Record<string, Field[]> = {
  'battery-9v': [num('internalResistanceOhm', 'Internal resistance (user-supplied)', 'Ω', 0, 1000, 0.1)],
  'battery-cr2032': [num('internalResistanceOhm', 'Internal resistance (user-supplied)', 'Ω', 0, 1000, 0.1)],
  'battery-18650': [num('internalResistanceOhm', 'Internal resistance (user-supplied)', 'Ω', 0, 1000, 0.1)],
  'siggen-node': [num('frequencyHz', 'Frequency', 'Hz', 0.1, 1_000_000, 1), select('waveform', 'Waveform', ['square', 'sine', 'triangle'])],
  ldr: [slider('lux', 'Light level', 'lux', 0, 10000, 10)],
  'thermistor-ntc': [slider('temperatureC', 'Temperature', '°C', -40, 150, 0.5)],
  'mq2-gas': [slider('ppm', 'Gas', 'ppm', 0, 10000, 10)],
  'soil-moisture': [slider('moisturePct', 'Moisture', '%', 0, 100, 1)],
  'pir-hcsr501': [toggle('motion', 'Motion detected')],
  'ir-obstacle': [toggle('obstacle', 'Obstacle')],
  'reed-switch': [toggle('magnetPresent', 'Magnet present')],
  'hall-sensor': [toggle('magnetPresent', 'Magnet present')],
  'ttp223-touch': [toggle('touched', 'Touched')],
  'microsd-module': [toggle('cardPresent', 'Card inserted')],
  'mfrc522-rfid': [toggle('cardPresent', 'Card present')],
  'pn532-nfc': [toggle('cardPresent', 'Card present')],
  mpu6050: MPU6050_FIELDS,
  'mpu6050-gy521': MPU6050_FIELDS,
  'ds3231-rtc': [slider('temperatureC', 'Temperature', '°C', -40, 85, 0.25)],
  lm35: [slider('temperatureC', 'Temperature', '°C', -55, 150, 0.5)],
  tmp36: [slider('temperatureC', 'Temperature', '°C', -40, 125, 0.5)],
};

/**
 * Editable properties for a part: behavior defaults, part extras, then the part's own
 * `interactiveControls` (which win on key conflicts). Only keys not already covered are added.
 */
export function getPropertyFields(def: ComponentDefinition): Field[] {
  const out = new Map<string, Field>();
  for (const f of [...(BY_BEHAVIOR[def.behavior] ?? []), ...(BY_KIND[def.kind] ?? [])]) out.set(f.key, f);
  for (const f of def.interactiveControls ?? []) out.set(f.key, f);
  return [...out.values()];
}
