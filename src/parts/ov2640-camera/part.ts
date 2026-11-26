import { definePart } from '../sdk';
import './art';

const NAMES_LEFT = ['VCC', 'GND', 'SCL', 'SDATA', 'VSYNC', 'HREF', 'PCLK', 'XCLK', 'RST', 'PWDN'];
const NAMES_RIGHT = ['D9', 'D8', 'D7', 'D6', 'D5', 'D4', 'D3', 'D2', 'D1', 'D0'];
const W = 150;
const H = 206;
const y = (i: number) => 22 + i * 18;
const typeOf = (n: string) => (n === 'VCC' ? 'vcc' : n === 'GND' ? 'gnd' : n === 'SCL' ? 'i2c_scl' : n === 'SDATA' ? 'i2c_sda' : 'gpio');

/**
 * OV2640 2 MP camera on a 2.54 mm breakout (Arducam-style, 20 pins). Behavior: SCCB register slave at
 * 0x30 (gated on PWDN/RESET/power like the real sensor) plus a frame source on the esp32-camera path whose
 * pin map comes from the actual wiring (8-bit DVP reads D9..D2, so d0..d7 = breakout D2..D9).
 */
export default definePart({
  part: {
    kind: 'ov2640-camera',
    name: 'OV2640 Camera Module (2.54 mm breakout)',
    partNumber: 'OV2640',
    category: 'Sensors',
    accuracy: 'generic-model',
    geometry: {
      width: W,
      height: H,
      pins: [
        ...NAMES_LEFT.map((n, i) => ({ id: n, label: n, type: typeOf(n) as 'gpio', x: 0, y: y(i), side: 'left' as const })),
        ...NAMES_RIGHT.map((n, i) => ({ id: n, label: n, type: 'gpio' as const, x: W, y: y(i), side: 'right' as const })),
      ],
    },
    variants: [{ id: 'breakout', label: 'Breakout (20-pin header)' }],
    defaultVariant: 'breakout',
    source: { datasheetUrl: 'https://www.arducam.com/blog/product/2mp-ov2640-camera-module/' },
    views: { realistic: { id: 'ov2640-breakout' }, schematic: { id: 'ov2640-symbol' } },
  },
  electrical: { type: 'behavioral', bus: 'i2c', i2cAddress: 0x30 },
  claims: { telemetry: [], faults: [] },
});

