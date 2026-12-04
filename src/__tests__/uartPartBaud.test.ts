// @vitest-environment node
// Catalog baud fields and the routed baud (ledger row sim-uart-parts-no-catalog-baud-spec): the route reads each
// part's baud from the catalog, never the 115200 console default. DFPlayer: 9600 bps (DFR0299 datasheet V1.0 Table
// 2.1 / section 3.1). SIM800L: autobauding 1200-115200 bps, factory default (SIM800 Hardware Design V1.09 section
// 2.1): any baud in the range matches, not only the endpoints. MAX485 carries maxDataRate, no Baud (transparent).
// Accuracy label of the parts: generic-model. Every source here is a fake engine: no real firmware ran. Written red
// first. Windows, macOS and real hardware: UNVERIFIED.
import { describe, expect, it } from 'vitest';
import '../simulation/esp32sim/uartParts';
import { UartPadRouter, routeUartTxRecords, uartPartBauds, uartPartBaudRange } from '../simulation/esp32sim/uartRoute';
import { getComponentDefinition } from '../catalog/componentCatalog';
import type { TcsProject, TcsWire } from '../types/circuit';
import type { UartTxRecord } from '../simulation/esp32sim/uartRecords';

const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
const rec = (over: Partial<UartTxRecord> = {}): UartTxRecord => ({ cycle: 1000, txPinsLo: 0, txPinsHi: 1 << (43 - 32), baud: 9600, rxPin: -1, port: 0, byte: 0x41, ...over });
function project(wires: TcsWire[], kinds: Array<[string, string]>): TcsProject {
  return {
    format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'espidf', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.c', content: '' }] },
    components: kinds.map(([id, kind]) => ({ id, kind, x: 300, y: 0, props: {} })),
    wires,
  } as unknown as TcsProject;
}

describe('catalog: MAX485 pins, maxDataRate, and the baud fields', () => {
  it('MAX485: DI is the part receive pin (uart_rx), RO its answer pin (uart_tx), DE/RE a gpio, maxDataRate cited, no Baud (transparent)', () => {
    const def = getComponentDefinition('max485-rs485');
    expect(def.pins.find((p) => p.id === 'DI')?.type).toBe('uart_rx'); // DI = Driver Input (datasheet)
    expect(def.pins.find((p) => p.id === 'RO')?.type).toBe('uart_tx'); // RO = Receiver Output (datasheet)
    expect(def.pins.find((p) => p.id === 'DE')?.type).toBe('gpio');
    expect(def.specs?.maxDataRate).toBe('2.5 Mbps'); // datasheet: slew rate not limited, transmits up to 2.5 Mbps
    expect(def.specs?.Baud).toBeUndefined(); // a transceiver has no baud of its own
  });
  it('DFPlayer carries Baud 9600 bps (datasheet Table 2.1 / section 3.1); SIM800L carries its autobauding range', () => {
    expect(getComponentDefinition('dfplayer-mp3').specs?.Baud).toBe('9600 bps');
    const s8 = getComponentDefinition('sim800l-gsm').specs?.Baud;
    expect(typeof s8).toBe('string');
    expect(s8!.toLowerCase()).toContain('autobaud');
    expect(s8).toContain('1200');
    expect(s8).toContain('115200');
  });
});

describe('routed baud: the route reads the catalog, not the 115200 console default', () => {
  const dfProj = () => project([w('1', ['b', 'TX'], ['d', 'RX'])], [['d', 'dfplayer-mp3']]);
  const s8Proj = () => project([w('1', ['b', 'TX'], ['m', 'RXD'])], [['m', 'sim800l-gsm']]);
  const opts = (p: TcsProject) => ({ partBauds: (id: string) => uartPartBauds(p, id), partBaudRange: (id: string) => uartPartBaudRange(p, id) });
  it('uartPartBauds reads the catalog Baud: DFPlayer 9600; an autobauding part has no exact baud (its range governs)', () => {
    expect(uartPartBauds(dfProj(), 'd')).toEqual([9600]);
    expect(uartPartBauds(s8Proj(), 'm')).toBeNull();
    expect(uartPartBaudRange(s8Proj(), 'm')).toEqual([1200, 115200]);
    expect(uartPartBaudRange(dfProj(), 'd')).toBeNull();
  });
  it('DFPlayer: firmware bytes at 9600 are delivered, at 115200 refused as a baud mismatch', () => {
    const p = dfProj();
    const router = new UartPadRouter({ powered: () => true });
    const good = routeUartTxRecords(router, p, 'b', [rec({ baud: 9600, byte: 0x41 })], opts(p));
    expect(good.deliveries).toHaveLength(1);
    expect(good.mismatches).toEqual([]);
    const bad = routeUartTxRecords(router, p, 'b', [rec({ baud: 115200, byte: 0x41 })], opts(p));
    expect(bad.deliveries).toEqual([]);
    expect(bad.mismatches).toHaveLength(1);
    expect(bad.mismatches[0].sent).toEqual([115200]);
    expect(bad.mismatches[0].expected).toEqual([9600]);
  });
  it('SIM800L autobauding: any baud in 1200-115200 is delivered (not only the endpoints), outside is refused', () => {
    const p = s8Proj();
    const router = new UartPadRouter({ powered: () => true });
    for (const baud of [1200, 57600, 115200]) {
      const r = routeUartTxRecords(router, p, 'b', [rec({ baud, byte: 0x41 })], opts(p));
      expect(r.deliveries).toHaveLength(1);
      expect(r.mismatches).toEqual([]);
    }
    const out = routeUartTxRecords(router, p, 'b', [rec({ baud: 230400, byte: 0x41 })], opts(p));
    expect(out.deliveries).toEqual([]);
    expect(out.mismatches).toHaveLength(1);
  });
});
