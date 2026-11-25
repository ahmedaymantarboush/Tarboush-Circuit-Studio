import { definePart } from '../sdk';
import './art';
import { pinTypeOf } from '../moduleArt';

const FRONT = [['GND', 'GND'], ['VCC', 'VCC'], ['SDA', 'SDA'], ['SCL', 'SCL']] as const;
const SIDE = [['SCK', 'SCK'], ['MISO', 'MISO'], ['MOSI', 'MOSI'], ['SS', 'SS'], ['VCC2', 'VCC'], ['GND2', 'GND'], ['IRQ', 'IRQ'], ['RSTO', 'RSTO']] as const;
const W = 190;

/**
 * Elechouse PN532 NFC module V3: 4-pin front header plus 8-pin side header. The side header repeats VCC and GND,
 * so their ids are VCC2 and GND2 (same label on screen, same nets). The 2-bit DIP switch is the interfaceMode
 * prop (hsu/i2c/spi variants; factory default HSU). The PN532 answers on I2C (0x24) only in I2C mode.
 */
export default definePart({
  part: {
    kind: 'pn532-elechouse',
    name: 'Elechouse PN532 NFC Module V3',
    partNumber: 'PN532 V3',
    category: 'Wireless, RFID & Comms',
    accuracy: 'generic-model',
    geometry: {
      width: W,
      height: 170,
      pins: [
        ...FRONT.map(([id, label], i) => ({ id, label, type: pinTypeOf(id), x: 0, y: 30 + i * 22, side: 'left' as const })),
        ...SIDE.map(([id, label], i) => ({ id, label, type: pinTypeOf(id), x: W, y: 20 + i * 18, side: 'right' as const })),
      ],
    },
    variants: [
      { id: 'hsu', label: 'V3, DIP: HSU (factory default)', props: { interfaceMode: 'hsu' } },
      { id: 'i2c', label: 'V3, DIP: I2C (SW1 ON)', props: { interfaceMode: 'i2c' } },
      { id: 'spi', label: 'V3, DIP: SPI (SW2 ON)', props: { interfaceMode: 'spi' } },
    ],
    defaultVariant: 'hsu',
    defaultProps: { interfaceMode: 'hsu' },
    source: { datasheetUrl: 'http://www.elechouse.com/elechouse/images/product/PN532_module_V3/PN532_%20Manual_V3.pdf' },
    views: { realistic: { id: 'pn532v3-board' }, schematic: { id: 'pn532v3-symbol' } },
  },
  electrical: { type: 'behavioral', bus: 'i2c', i2cAddress: 0x24 },
  claims: { telemetry: [], faults: [] },
});
