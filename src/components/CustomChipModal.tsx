import React, { useState } from 'react';
import { Check, Cpu, X } from 'lucide-react';
import type { ComponentDefinition, PinDef, PinType } from '../types/circuit';
import { makePK } from '../services/modalStrings';

interface Props {
  onSaveCustomChip: (def: ComponentDefinition) => void;
  onPlaceOnCanvas: (def: ComponentDefinition) => void;
  lang?: string;
  onClose: () => void;
}

interface ChipPreset {
  id: string;
  name: string;
  partNumber: string;
  behavior: ComponentDefinition['behavior'];
  logicExpression: string;
  pins: Array<{ id: string; side: 'left' | 'right'; type: PinType }>;
  cCode: string;
}

const CHIP_PRESETS: ChipPreset[] = [
  {
    id: 'xor-gate',
    name: 'Custom XOR Gate IC',
    partNumber: 'CHIP-XOR',
    behavior: 'custom-logic',
    logicExpression: 'OUT = IN1 ^ IN2',
    pins: [
      { id: 'IN1', side: 'left', type: 'gpio' },
      { id: 'IN2', side: 'left', type: 'gpio' },
      { id: 'VCC', side: 'left', type: 'vcc' },
      { id: 'GND', side: 'left', type: 'gnd' },
      { id: 'OUT', side: 'right', type: 'gpio' },
    ],
    cCode: `// Tarboush Custom Chip C/WASM ABI\n#include "tarboush-chip.h"\nvoid chip_pin_change(void *data, pin_t pin, uint32_t val) {\n  pin_write(OUT, pin_read(IN1) ^ pin_read(IN2));\n}\n`,
  },
  {
    id: 'pulse-counter',
    name: '8-Bit Pulse Counter IC',
    partNumber: 'CHIP-CNT8',
    behavior: 'logic-gate',
    logicExpression: 'OUT = CLK_COUNT & 1',
    pins: [
      { id: 'CLK', side: 'left', type: 'gpio' },
      { id: 'RST', side: 'left', type: 'gpio' },
      { id: 'VCC', side: 'left', type: 'vcc' },
      { id: 'GND', side: 'left', type: 'gnd' },
      { id: 'Q0', side: 'right', type: 'gpio' },
      { id: 'Q1', side: 'right', type: 'gpio' },
      { id: 'Q2', side: 'right', type: 'gpio' },
      { id: 'Q3', side: 'right', type: 'gpio' },
    ],
    cCode: `// 8-Bit Rising Edge Counter\nstatic uint8_t count = 0;\nvoid on_clk_rising() { count++; write_bus(count); }\n`,
  },
  {
    id: 'i2c-eeprom',
    name: 'Custom I2C 24C256 EEPROM',
    partNumber: '24LC256-CHIP',
    behavior: 'i2c-device',
    logicExpression: 'I2C_ADDR = 0x50',
    pins: [
      { id: 'VCC', side: 'left', type: 'vcc' },
      { id: 'GND', side: 'left', type: 'gnd' },
      { id: 'SDA', side: 'right', type: 'i2c_sda' },
      { id: 'SCL', side: 'right', type: 'i2c_scl' },
    ],
    cCode: `// Custom I2C Slave Memory @ 0x50\nbool on_i2c_write(uint8_t data) { mem[ptr++] = data; return true; }\n`,
  },
  {
    id: 'uart-rot13',
    name: 'UART ROT13 Hardware Cipher Chip',
    partNumber: 'UART-ROT13',
    behavior: 'uart-device',
    logicExpression: 'TX = rot13(RX)',
    pins: [
      { id: 'VCC', side: 'left', type: 'vcc' },
      { id: 'GND', side: 'left', type: 'gnd' },
      { id: 'RX', side: 'left', type: 'uart_rx' },
      { id: 'TX', side: 'right', type: 'uart_tx' },
    ],
    cCode: `// UART Hardware ROT13 Transformer\nvoid on_uart_rx(uint8_t ch) { uart_tx(rot13(ch)); }\n`,
  },
  {
    id: 'z80-retro',
    name: 'Retro Z80 / 8080 Bus Interface Chip',
    partNumber: 'Z80-PIO',
    behavior: 'custom-logic',
    logicExpression: 'IORQ = !M1 & CE',
    pins: [
      { id: 'CLK', side: 'left', type: 'gpio' },
      { id: 'D0', side: 'left', type: 'gpio' },
      { id: 'D1', side: 'left', type: 'gpio' },
      { id: 'GND', side: 'left', type: 'gnd' },
      { id: 'VCC', side: 'right', type: 'vcc' },
      { id: 'A0', side: 'right', type: 'gpio' },
      { id: 'A1', side: 'right', type: 'gpio' },
      { id: 'IORQ', side: 'right', type: 'gpio' },
    ],
    cCode: `// Z80 Bus Peripheral Chip\nvoid chip_tick() { /* Latch address/data bus */ }\n`,
  },
];

export const CustomChipModal: React.FC<Props> = ({
  onSaveCustomChip,
  onPlaceOnCanvas,
  lang,
  onClose,
}) => {
  const pk = makePK(lang);
  const [selected, setSelected] = useState<ChipPreset>(CHIP_PRESETS[0]);
  const [name, setName] = useState(CHIP_PRESETS[0].name);
  const [partNum, setPartNum] = useState(CHIP_PRESETS[0].partNumber);
  const [cCode, setCCode] = useState(CHIP_PRESETS[0].cCode);
  const [chipJson, setChipJson] = useState(() =>
    JSON.stringify(
      {
        name: CHIP_PRESETS[0].name,
        author: 'Ahmed Tarboush',
        pins: CHIP_PRESETS[0].pins.map((p) => p.id),
      },
      null,
      2
    )
  );

  const loadPreset = (preset: ChipPreset) => {
    setSelected(preset);
    setName(preset.name);
    setPartNum(preset.partNumber);
    setCCode(preset.cCode);
    setChipJson(
      JSON.stringify(
        {
          name: preset.name,
          author: 'Ahmed Tarboush',
          pins: preset.pins.map((p) => p.id),
        },
        null,
        2
      )
    );
  };

  const buildDef = (): ComponentDefinition => {
    let pinNames: string[] = selected.pins.map((p) => p.id);
    try {
      const parsed = JSON.parse(chipJson);
      if (Array.isArray(parsed?.pins) && parsed.pins.length > 0) {
        pinNames = parsed.pins.map(String);
      }
    } catch {
      // keep preset pins
    }
    const half = Math.ceil(pinNames.length / 2);
    const pins: PinDef[] = pinNames.map((pid, idx) => {
      const isLeft = idx < half;
      const row = isLeft ? idx : idx - half;
      const presetPin = selected.pins.find((p) => p.id === pid);
      const inferredType: PinType =
        presetPin?.type ??
        (pid.includes('VCC') ? 'vcc' : pid.includes('GND') ? 'gnd' : 'gpio');
      return {
        id: pid,
        label: pid,
        side: isLeft ? 'left' : 'right',
        offset: 22 + row * 18,
        type: inferredType,
      };
    });

    return {
      kind: `chip-${partNum.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36).slice(-3)}`,
      name,
      partNumber: partNum,
      category: 'Custom',
      description: `Custom programmable IC (${partNum}) built in Tarboush Custom Chip Studio.`,
      packageStyle: 'dip-ic',
      width: 132,
      height: Math.max(72, 22 + Math.max(1, half - 1) * 18 + 24),
      bodyColor: '#1e1b4b',
      pins,
      datasheetUrl: '',
      specs: { Runtime: 'Custom Chip ABI', Pins: String(pins.length) },
      behavior: selected.behavior,
      defaultProps: { customSource: cCode },
      logicExpression: selected.logicExpression,
      i2cAddress: selected.behavior === 'i2c-device' ? 0x50 : undefined,
      isCustom: true,
    };
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 920 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 14 }}>
            <Cpu size={17} color="#c084fc" />
            {pk('ccTitle')}
          </div>
          <button className="btn btn-sm" onClick={onClose}>
            <X size={14} /> {pk('pkClose')}
          </button>
        </div>

        <div className="modal-body resp-sidebar-layout" style={{ gap: 14 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-muted)' }}>{pk('ccTemplates')}</div>
            {CHIP_PRESETS.map((p) => (
              <button
                key={p.id}
                className={`btn btn-sm ${selected.id === p.id ? 'btn-primary' : ''}`}
                style={{ justifyContent: 'flex-start', textAlign: 'left', padding: '7px 9px' }}
                onClick={() => loadPreset(p)}
              >
                <div>
                  <div style={{ fontWeight: 700 }}>{p.partNumber}</div>
                  <div style={{ fontSize: 11, opacity: 0.8 }}>{p.name}</div>
                </div>
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div>
                <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>{pk('ccName')}</label>
                <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <div>
                <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>{pk('ccPartId')}</label>
                <input className="input mono" value={partNum} onChange={(e) => setPartNum(e.target.value)} />
              </div>
            </div>

            <div className="resp-modal-split" style={{ gap: 10 }}>
              <div>
                <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>{pk('ccPinManifest')}</label>
                <textarea
                  className="input mono"
                  rows={10}
                  value={chipJson}
                  onChange={(e) => setChipJson(e.target.value)}
                  style={{ fontSize: 11 }}
                />
              </div>
              <div>
                <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>{pk('ccImpl')}</label>
                <textarea
                  className="input mono"
                  rows={10}
                  value={cCode}
                  onChange={(e) => setCCode(e.target.value)}
                  style={{ fontSize: 11 }}
                />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                className="btn"
                onClick={() => {
                  const def = buildDef();
                  onSaveCustomChip(def);
                  onClose();
                }}
              >
                {pk('ccSave')}
              </button>
              <button
                className="btn btn-success"
                onClick={() => {
                  const def = buildDef();
                  onSaveCustomChip(def);
                  onPlaceOnCanvas(def);
                  onClose();
                }}
              >
                <Check size={14} /> {pk('ccBuildPlace')}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
