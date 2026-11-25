import { definePart } from '../sdk';
import './art';
import { pinTypeOf } from '../moduleArt';

const FRONT = [['GND', 'GND'], ['VCC', 'VCC'], ['SDA', 'SDA'], ['SCL', 'SCL']] as const;
const SIDE = [['SCK', 'SCK'], ['MISO', 'MISO'], ['MOSI', 'MOSI'], ['SS', 'SS'], ['VCC2', 'VCC'], ['GND2', 'GND'], ['IRQ', 'IRQ'], ['RSTO', 'RSTO']] as const;
const W = 190;

/**
 * Elechouse PN532 NFC module V3: 4-pin front header plus 8-pin side header. The side header repeats VCC and GND,
 * so their ids are VCC2 and GND2 (same label on screen). LOOK ONLY: the interface switch and behaviour belong to Simulation.
 */
export default definePart({
  part: {
    kind: 'pn532-elechouse',
    name: 'Elechouse PN532 NFC Module V3',
    partNumber: 'PN532 V3',
    category: 'Wireless, RFID & Comms',
    accuracy: 'visual-only',
    geometry: {
      width: W,
      height: 170,
      pins: [
        ...FRONT.map(([id, label], i) => ({ id, label, type: pinTypeOf(id), x: 0, y: 30 + i * 22, side: 'left' as const })),
        ...SIDE.map(([id, label], i) => ({ id, label, type: pinTypeOf(id), x: W, y: 20 + i * 18, side: 'right' as const })),
      ],
    },
    variants: [{ id: 'v3', label: 'V3' }],
    defaultVariant: 'v3',
    source: { datasheetUrl: 'http://www.elechouse.com/elechouse/images/product/PN532_module_V3/PN532_%20Manual_V3.pdf' },
    views: { realistic: { id: 'pn532v3-board' }, schematic: { id: 'pn532v3-symbol' } },
  },
});
