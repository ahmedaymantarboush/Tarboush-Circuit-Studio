import { definePart } from '../sdk';
import './art';
import { pinTypeOf } from '../moduleArt';

const NAMES = ['32K', 'SQW', 'SCL', 'SDA', 'VCC', 'GND'];

/** ZS-042 DS3231 clock module (adds an AT24C32 memory chip and a coin-cell holder), main 6-pin header.
 * Two I2C devices attach via the factory: DS3231 at 0x68 and AT24C32 EEPROM at 0x57 (A0-A2 pads open).
 * Pin order per docs/notes/module-variants-pinout.md. */
export default definePart({
  part: {
    kind: 'ds3231-zs042',
    name: 'DS3231 ZS-042 Clock Module',
    partNumber: 'ZS-042',
    category: 'Sensors',
    accuracy: 'generic-model',
    geometry: {
      width: 140,
      height: 150,
      pins: NAMES.map((n, i) => ({ id: n, label: n, type: pinTypeOf(n), x: 0, y: 24 + i * 18, side: 'left' as const })),
    },
    variants: [{ id: 'zs-042', label: 'ZS-042' }],
    defaultVariant: 'zs-042',
    defaultProps: { temperatureC: 24.5 },
    source: { datasheetUrl: 'https://www.analog.com/media/en/technical-documentation/data-sheets/DS3231.pdf' },
    views: { realistic: { id: 'zs042-board' }, schematic: { id: 'zs042-symbol' } },
  },
  electrical: { type: 'behavioral', bus: 'i2c', i2cAddress: 0x68 },
  claims: { telemetry: [], faults: [] },
});
