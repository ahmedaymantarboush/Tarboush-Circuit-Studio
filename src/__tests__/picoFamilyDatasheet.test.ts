// Raspberry Pi Pico W (Rev3) and Pico 2 headers against their own datasheets, Figure 2 (opened 2026-11-27):
//   https://datasheets.raspberrypi.com/picow/pico-w-datasheet.pdf  and  https://datasheets.raspberrypi.com/pico/pico-2-datasheet.pdf
// Both figures show the same 40-pin arrangement as the Pico (physical pins 1 to 20 down the left, 40 down to 21 on the right).
// UNVERIFIED: the figures were read as rendered images; alternate functions beyond the defaults are not modelled (one type per pin).
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';

const ledger = readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8');
const get = (k: string) => MCU_CATALOG.find((x) => x.kind === k)! as any;
const col = (b: any, side: 'left' | 'right') => b.pins.filter((p: any) => p.side === side).sort((a: any, c: any) => a.offset - c.offset);
const physical = (b: any, n: number) => (n <= 20 ? col(b, 'left')[n - 1] : col(b, 'right')[40 - n]);

// Figure 2 on both boards: physical pin -> label
const FIG: Record<number, string> = {
  1: 'GP0', 2: 'GP1', 3: 'GND', 4: 'GP2', 5: 'GP3', 6: 'GP4', 7: 'GP5', 8: 'GND', 9: 'GP6', 10: 'GP7',
  11: 'GP8', 12: 'GP9', 13: 'GND', 14: 'GP10', 15: 'GP11', 16: 'GP12', 17: 'GP13', 18: 'GND', 19: 'GP14', 20: 'GP15',
  21: 'GP16', 22: 'GP17', 23: 'GND', 24: 'GP18', 25: 'GP19', 26: 'GP20', 27: 'GP21', 28: 'GND', 29: 'GP22', 30: 'RUN',
  31: 'GP26', 32: 'GP27', 33: 'AGND', 34: 'GP28', 35: 'ADC_VREF', 36: '3V3', 37: '3V3_EN', 38: 'GND', 39: 'VSYS', 40: 'VBUS',
};
const BOARDS = [
  { kind: 'rp2040-pico-w', url: 'https://datasheets.raspberrypi.com/picow/pico-w-datasheet.pdf', card: 'rp2040-pico-w' },
  { kind: 'rp2350-pico2', url: 'https://datasheets.raspberrypi.com/pico/pico-2-datasheet.pdf', card: 'rp2350-pico2' },
];

describe.each(BOARDS)('$kind against Figure 2 of its datasheet', ({ kind, url, card }) => {
  const b = get(kind);
  const text = readFileSync(`${__dirname}/../../docs/validation/boards/${card}.md`, 'utf8');
  it('40 pins, 20 per side, every physical pin has the figure label', () => {
    expect(b.pins).toHaveLength(40);
    expect(col(b, 'left')).toHaveLength(20);
    for (let n = 1; n <= 40; n++) {
      const p = physical(b, n);
      const want = FIG[n];
      if (want.startsWith('GP')) expect(p.gpioNumber, `pin ${n}`).toBe(Number(want.slice(2)));
      else if (want === 'GND') expect(p.type, `pin ${n}`).toBe('gnd');
      else expect(p.id, `pin ${n}`).toBe(want === 'AGND' ? 'AGND' : want);
    }
  });
  it('GPIO0 to GPIO22 and GPIO26 to GPIO28 only; GPIO23, 24, 25 and 29 are not on the header', () => {
    const g = b.pins.map((p: any) => p.gpioNumber).filter((x: any) => x !== undefined).sort((x: number, y: number) => x - y);
    expect(g).toEqual([...Array(23).keys(), 26, 27, 28]);
    expect(new Set(g).size).toBe(26);
  });
  it('ADC0 to ADC2 on GP26 to GP28 and the default UART0 / I2C0 / SPI0 roles in the figure', () => {
    const by = (n: number) => b.pins.find((p: any) => p.gpioNumber === n);
    expect([by(26).adcChannel, by(27).adcChannel, by(28).adcChannel]).toEqual([0, 1, 2]);
    expect([by(0).type, by(1).type, by(4).type, by(5).type]).toEqual(['uart_tx', 'uart_rx', 'i2c_sda', 'i2c_scl']);
    expect([by(16).type, by(17).type, by(18).type, by(19).type]).toEqual(['spi_miso', 'spi_cs', 'spi_sck', 'spi_mosi']);
  });
  it('same logic level, not 5 V tolerant, and 3.3 V supply', () => {
    expect(b.operatingVoltage).toBe(3.3);
    expect(b.fiveVoltTolerantDefault).toBe(false);
  });
  it('card has the label, an UNVERIFIED line, the source, and the ledger has the URL', () => {
    expect(text).toContain('`generic-model`');
    expect(text).toContain('UNVERIFIED');
    expect(text).toContain('Windows and macOS are unverified');
    expect(text).toContain(url);
    expect(ledger).toContain(url);
  });
});

describe('what differs between the three boards', () => {
  it('Pico W: 2 MB flash, 264 KB SRAM, 133 MHz; the LED is WL_GPIO0 on the wireless chip, not an RP2040 pin', () => {
    const w = get('rp2040-pico-w');
    expect([w.flashKb, w.ramKb, w.clockMhz]).toEqual([2048, 264, 133]);
    expect(w.internalLed.name).toBe('WL_GPIO0');
    expect(w.pins.some((p: any) => p.gpioNumber === w.internalLed.gpio)).toBe(false);
    expect(w.builtInLedGpio).toBeUndefined();
    // GPIO25 is the wireless SPI chip select on the Pico W, so the LED must not use it; 100 is the simulator's own number (above any RP2040 GPIO).
    expect(w.internalLed.gpio).toBe(100);
    expect(w.hasWifi && w.hasBle).toBe(true);
    // Datasheet feature list: 802.11n (Wi-Fi 4) and Bluetooth 5.2.
    expect(w.specs.Wireless).toBe('Wi-Fi 4 + BLE 5.2');
  });
  it('Pico 2: 4 MB flash, 520 KB SRAM, 150 MHz; the LED is GP25 (figure: LED (GP25)), not on the header', () => {
    const p = get('rp2350-pico2');
    expect([p.flashKb, p.ramKb, p.clockMhz]).toEqual([4096, 520, 150]);
    expect(p.builtInLedGpio).toBe(25);
    expect(p.pins.some((x: any) => x.gpioNumber === 25)).toBe(false);
    expect(p.hasWifi ?? false).toBe(false);
  });
});
