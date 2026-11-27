import { definePart } from '../sdk';
import './art';
import { pinTypeOf } from '../moduleArt';

const NAMES = ['VCC', 'GND', 'SCL', 'SDA', 'XDA', 'XCL', 'AD0', 'INT'];

/** GY-521 breakout (MPU-6050 + 3.3 V regulator), single 8-pin header. Register-level behavior via the
 * I2C device factory: address from the AD0 pin (0x68 low/floating, 0x69 high), LDO reflected in MIN_VDD.
 * Pin order per docs/notes/module-variants-pinout.md. */
export default definePart({
  part: {
    kind: 'mpu6050-gy521',
    name: 'MPU6050 GY-521 Module',
    partNumber: 'GY-521',
    category: 'Sensors',
    accuracy: 'generic-model',
    geometry: {
      width: 132,
      height: 176,
      pins: NAMES.map((n, i) => ({ id: n, label: n, type: pinTypeOf(n), x: 0, y: 24 + i * 18, side: 'left' as const })),
    },
    variants: [{ id: 'gy-521', label: 'GY-521' }],
    defaultVariant: 'gy-521',
    defaultProps: { accelX: 0, accelY: 0, accelZ: 1, gyroX: 0, gyroY: 0, gyroZ: 0, temperatureC: 24, noise: false },
    source: { datasheetUrl: 'https://github.com/RobTillaart/GY521' },
    views: { realistic: { id: 'gy521-board' }, schematic: { id: 'gy521-symbol' } },
  },
  electrical: { type: 'behavioral', bus: 'i2c', i2cAddress: 0x68 },
  claims: { telemetry: [], faults: [] },
});
