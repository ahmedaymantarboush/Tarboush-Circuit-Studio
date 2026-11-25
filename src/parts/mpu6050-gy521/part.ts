import { definePart } from '../sdk';
import './art';
import { pinTypeOf } from '../moduleArt';

const NAMES = ['VCC', 'GND', 'SCL', 'SDA', 'XDA', 'XCL', 'AD0', 'INT'];

/** GY-521 breakout (MPU-6050 + 3.3 V regulator), single 8-pin header. LOOK ONLY: behaviour is attached by the Simulation team. */
export default definePart({
  part: {
    kind: 'mpu6050-gy521',
    name: 'MPU6050 GY-521 Module',
    partNumber: 'GY-521',
    category: 'Sensors',
    accuracy: 'visual-only',
    geometry: {
      width: 132,
      height: 176,
      pins: NAMES.map((n, i) => ({ id: n, label: n, type: pinTypeOf(n), x: 0, y: 24 + i * 18, side: 'left' as const })),
    },
    variants: [{ id: 'gy-521', label: 'GY-521' }],
    defaultVariant: 'gy-521',
    source: { datasheetUrl: 'https://github.com/RobTillaart/GY521' },
    views: { realistic: { id: 'gy521-board' }, schematic: { id: 'gy521-symbol' } },
  },
});
