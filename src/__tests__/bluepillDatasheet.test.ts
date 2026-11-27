// STM32F103C8T6 Blue Pill against the ST datasheet DS5319 Rev 20 Table 5 (LQFP48 column, opened 2026-11-27):
// https://www.st.com/resource/en/datasheet/stm32f103c8.pdf  and the STM32-base Blue Pill page (header tables, user LED).
// Table 5 gives I/O level FT (5 V tolerant) and the default and remap alternate functions. It does not give a Blue Pill header order.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';

const bp = MCU_CATALOG.find((b) => b.kind === 'stm32f103-bluepill')!;
const pin = (id: string) => bp.pins.find((p) => p.id === id)! as any;
const card = readFileSync(`${__dirname}/../../docs/validation/boards/stm32f103-bluepill.md`, 'utf8');
const ledger = readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8');

// Table 5, I/O level column, for the pins on the header (PB2 and PA13/PA14 are not on it).
const FT = ['PB3', 'PB4', 'PB6', 'PB7', 'PB8', 'PB9', 'PB10', 'PB11', 'PB12', 'PB13', 'PB14', 'PB15', 'PA8', 'PA9', 'PA10', 'PA11', 'PA12', 'PA15'];
const NOT_FT = ['PC13', 'PC14', 'PC15', 'PA0', 'PA1', 'PA2', 'PA3', 'PA4', 'PA5', 'PA6', 'PA7', 'PB0', 'PB1', 'PB5'];

describe('Blue Pill pins against datasheet Table 5', () => {
  it('5 V tolerant (FT) pins: exactly the ones the table marks FT', () => {
    for (const id of FT) expect(pin(id).fiveVoltTolerant, id).toBe(true);
    for (const id of NOT_FT) expect(pin(id).fiveVoltTolerant ?? false, id).toBe(false);
    expect(FT.length + NOT_FT.length).toBe(bp.pins.filter((p) => p.stmPort).length);
  });
  it('port and pin follow the id for all 32 GPIOs, gpio numbers unique', () => {
    const g = bp.pins.filter((p) => p.stmPort);
    expect(g).toHaveLength(32);
    for (const p of g) expect(p.id).toBe(`P${p.stmPort}${p.stmPin}`);
    expect(new Set(g.map((p) => p.gpioNumber)).size).toBe(32);
  });
  it('the built-in LED gpio is the PC13 pin (STM32-base: User LED on PC13)', () => {
    expect((bp.pins.find((p) => p.gpioNumber === bp.builtInLedGpio) as any).id).toBe('PC13');
  });
  it('default functions: USART1 PA9 TX and PA10 RX, USART2 PA2 TX and PA3 RX, USART3 PB10 TX and PB11 RX', () => {
    expect([pin('PA9').type, pin('PA10').type, pin('PA2').type, pin('PA3').type, pin('PB10').type, pin('PB11').type]).toEqual(['uart_tx', 'uart_rx', 'uart_tx', 'uart_rx', 'uart_tx', 'uart_rx']);
  });
  it('SPI1 on PA4 NSS, PA5 SCK, PA6 MISO, PA7 MOSI and SPI2 on PB12 NSS, PB13 SCK, PB14 MISO, PB15 MOSI', () => {
    expect(['PA4', 'PA5', 'PA6', 'PA7', 'PB12', 'PB13', 'PB14', 'PB15'].map((i) => pin(i).type)).toEqual(['spi_cs', 'spi_sck', 'spi_miso', 'spi_mosi', 'spi_cs', 'spi_sck', 'spi_miso', 'spi_mosi']);
  });
  it('I2C1 SCL PB6 and SDA PB7 (default), SCL PB8 and SDA PB9 (remap)', () => {
    expect(['PB6', 'PB7', 'PB8', 'PB9'].map((i) => pin(i).type)).toEqual(['i2c_scl', 'i2c_sda', 'i2c_scl', 'i2c_sda']);
  });
  it('ADC channels 0 to 9 on PA0..PA7, PB0, PB1 (ADC12_IN0..IN9); no other pin has an ADC index', () => {
    const ids = ['PA0', 'PA1', 'PA2', 'PA3', 'PA4', 'PA5', 'PA6', 'PA7', 'PB0', 'PB1'];
    ids.forEach((i, n) => expect(pin(i).adcChannel, i).toBe(n));
    expect(bp.pins.filter((p: any) => p.adcChannel !== undefined).map((p) => p.id)).toEqual(ids);
  });
  it('PWM timer channels: PB0 and PB1 (TIM3_CH3, CH4) and PA8 (TIM1_CH1) are pwm', () => {
    expect(['PB0', 'PB1', 'PA8'].map((i) => pin(i).type)).toEqual(['pwm', 'pwm', 'pwm']);
  });
});

describe('Blue Pill card', () => {
  it('has all sections, the label and the sources, in the card and the ledger', () => {
    for (const h of ['## Part', '## Accuracy label', '## Sources', '## Model', '## Test cases', '## Known limits', '## Status']) expect(card).toContain(h);
    expect(card).toContain('`generic-model`');
    for (const u of ['https://stm32-base.org/boards/STM32F103C8T6-Blue-Pill.html', 'https://www.st.com/resource/en/datasheet/stm32f103c8.pdf']) {
      expect(card).toContain(u);
      expect(ledger).toContain(u);
    }
    expect(card).toContain('Windows and macOS are unverified');
    expect(card).toMatch(/UNVERIFIED/);
  });
});
