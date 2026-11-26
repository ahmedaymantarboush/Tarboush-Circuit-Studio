/**
 * SPI wiring resolution, mirroring I2cBusFactory: an SD module is on the bus
 * only when its SCK/MOSI/MISO pins net to the board's chosen SPI pins AND its
 * CS pin nets to the GPIO the sketch passed to SD.begin() - a missing or wrong
 * wire means no card, like real hardware.
 */
import type { BoardDefinition, ComponentDefinition, TcsProject } from '../../types/circuit';
import { getComponentDefinition } from '../../catalog/componentCatalog';
import { buildNets } from './factory';
import { SdCard } from './sd';
import type { PinType } from '../../types/circuit';

/** Minimum VCC (V) for an SD card in SPI mode (spec: 2.7-3.6 V). */
const SD_MIN_VDD = 2.7;

interface Ctx {
  project: () => TcsProject;
  voltage: (compId: string, pinId: string) => number;
  customComponents: ComponentDefinition[];
}

export class SpiBusFactory {
  /** Cards persist per component so logged files survive circuit edits. */
  private cards = new Map<string, SdCard>();

  constructor(private ctx: Ctx, private boardId: string, private boardDef: BoardDefinition) {}

  private boardPins(type: PinType, gpio?: number): string[] {
    if (gpio === undefined) return this.boardDef.pins.filter((p) => p.type === type).map((p) => p.id);
    const chosen = this.boardDef.pins.find((p) => p.gpioNumber === gpio);
    return chosen ? [chosen.id] : [];
  }

  /** The board's default chip-select GPIO (first pin typed spi_cs). */
  defaultCsGpio(): number | undefined {
    return this.boardDef.pins.find((p) => p.type === 'spi_cs')?.gpioNumber;
  }

  /** Card wired to this board with CS on csGpio, or null (wrong/missing wires, unpowered, or no module). */
  sdCard(csGpio: number, sckGpio?: number, mosiGpio?: number, misoGpio?: number): SdCard | null {
    const project = this.ctx.project();
    const net = buildNets(project);
    const sckNets = new Set(this.boardPins('spi_sck', sckGpio).map((p) => net(this.boardId, p)));
    const mosiNets = new Set(this.boardPins('spi_mosi', mosiGpio).map((p) => net(this.boardId, p)));
    const misoNets = new Set(this.boardPins('spi_miso', misoGpio).map((p) => net(this.boardId, p)));
    const csPin = this.boardDef.pins.find((p) => p.gpioNumber === csGpio);
    if (!csPin) return null;
    const csNet = net(this.boardId, csPin.id);
    for (const comp of project.components) {
      const def = getComponentDefinition(comp.kind, this.ctx.customComponents);
      if (def.behavior !== 'spi-device') continue;
      const cs = def.pins.find((p) => p.type === 'spi_cs');
      const sck = def.pins.find((p) => p.type === 'spi_sck');
      const mosi = def.pins.find((p) => p.type === 'spi_mosi');
      const miso = def.pins.find((p) => p.type === 'spi_miso');
      if (!cs || !sck || !mosi || !miso) continue;
      if (net(comp.id, cs.id) !== csNet) continue;
      if (!sckNets.has(net(comp.id, sck.id))) continue;
      if (!mosiNets.has(net(comp.id, mosi.id))) continue;
      if (!misoNets.has(net(comp.id, miso.id))) continue;
      const vcc = def.pins.find((p) => p.type === 'vcc');
      if (vcc && this.ctx.voltage(comp.id, vcc.id) < SD_MIN_VDD) continue;
      let card = this.cards.get(comp.id);
      if (!card) {
        card = new SdCard();
        this.cards.set(comp.id, card);
      }
      return card;
    }
    return null;
  }

  /**
   * The MFRC522 reader module wired to this board for an `MFRC522 rfid(ss, rst)` object, or null: SCK/MOSI/MISO must net to the board's
   * SPI pins, SDA(SS) to the sketch's SS GPIO, RST to the sketch's RST GPIO when it gave one, and VCC must be powered
   * (>= 2.5 V; the datasheet supply range is UNVERIFIED here, the catalog lists 3.3 V).
   */
  rfidReader(ssGpio: number, rstGpio?: number): string | null {
    const project = this.ctx.project();
    const net = buildNets(project);
    const ssPin = this.boardDef.pins.find((p) => p.gpioNumber === ssGpio);
    if (!ssPin) return null;
    const ssNet = net(this.boardId, ssPin.id);
    const sckNets = new Set(this.boardPins('spi_sck').map((p) => net(this.boardId, p)));
    const mosiNets = new Set(this.boardPins('spi_mosi').map((p) => net(this.boardId, p)));
    const misoNets = new Set(this.boardPins('spi_miso').map((p) => net(this.boardId, p)));
    const rstPin = rstGpio === undefined ? undefined : this.boardDef.pins.find((p) => p.gpioNumber === rstGpio);
    for (const comp of project.components) {
      if (comp.kind !== 'mfrc522-rfid') continue;
      if (net(comp.id, 'SDA') !== ssNet) continue;
      if (!sckNets.has(net(comp.id, 'SCK')) || !mosiNets.has(net(comp.id, 'MOSI')) || !misoNets.has(net(comp.id, 'MISO'))) continue;
      if (rstPin && net(comp.id, 'RST') !== net(this.boardId, rstPin.id)) continue;
      // an unwired GND pin reads 0 V in the solver, which would look like a good ground: the module needs a real wire on GND
      if (!project.wires.some((w) => (w.from.nodeId === comp.id && w.from.pinId === 'GND') || (w.to.nodeId === comp.id && w.to.pinId === 'GND'))) continue;
      if (this.ctx.voltage(comp.id, 'VCC') - this.ctx.voltage(comp.id, 'GND') < 2.5) continue;
      return comp.id;
    }
    return null;
  }
}
