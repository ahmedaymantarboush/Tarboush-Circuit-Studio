import { definePart } from '../../sdk';

/** Worked example: a simple I2C sensor (TMP102-like, generic model). Logic is in behavior.ts. */
export default definePart({
  part: {
    kind: 'example-i2c-temp-sensor',
    name: 'I2C temperature sensor (example)',
    partNumber: 'EX-TMP',
    category: 'Sensors',
    accuracy: 'generic-model',
    geometry: {
      width: 80,
      height: 60,
      pins: [
        { id: 'VCC', label: 'VCC', type: 'vcc', x: 0, y: 10, side: 'left' },
        { id: 'GND', label: 'GND', type: 'gnd', x: 0, y: 30, side: 'left' },
        { id: 'SDA', label: 'SDA', type: 'i2c_sda', x: 80, y: 10, side: 'right' },
        { id: 'SCL', label: 'SCL', type: 'i2c_scl', x: 80, y: 30, side: 'right' },
      ],
    },
    variants: [
      { id: 'addr48', label: 'Address 0x48', props: { address: 0x48 } },
      { id: 'addr49', label: 'Address 0x49', props: { address: 0x49 } },
    ],
    defaultVariant: 'addr48',
    defaultProps: { address: 0x48, tempC: 25, noiseC: 0.05 },
    source: { datasheetUrl: 'https://example.com/ex-tmp-datasheet.pdf', dimensionsMm: { width: 3, height: 2 } },
    views: { realistic: { id: 'sensor-module' }, schematic: { id: 'ic-box' } },
  },
  electrical: { type: 'behavioral', bus: 'i2c', i2cAddress: 0x48 },
});
