import React, { useMemo, useState } from 'react';
import { BookOpen, Cpu, Play, Search } from 'lucide-react';
import type { BoardDefinition } from '../types/circuit';
import { MCU_CATALOG, isEspBoard } from '../catalog/mcuCatalog';

interface Props {
  onLaunchBoard: (board: BoardDefinition) => void;
  onOpenDatasheet: (query: string, url?: string) => void;
}

export const BoardSimulatorsPage: React.FC<Props> = ({ onLaunchBoard, onOpenDatasheet }) => {
  const [search, setSearch] = useState('');
  const [family, setFamily] = useState('ALL');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return MCU_CATALOG.filter((b) => {
      if (family === 'ESP' && !isEspBoard(b)) return false;
      if (family === 'AVR' && b.family !== 'avr8') return false;
      if (family === 'ARM' && b.family !== 'arm-cortex-m') return false;
      if (family === 'LINUX' && b.family !== 'arm-cortex-a') return false;
      if (!q) return true;
      return (
        b.name.toLowerCase().includes(q) ||
        b.cpu.toLowerCase().includes(q) ||
        b.familyLabel.toLowerCase().includes(q)
      );
    });
  }, [search, family]);

  return (
    <div className="site-scroll-page">
      <div className="site-container" style={{ padding: '28px 20px 60px' }}>
        <span className="chip chip-amber">SUPPORTED HARDWARE MATRIX</span>
        <h1 style={{ margin: '8px 0 4px', fontSize: 28 }}>All {MCU_CATALOG.length} Microcontrollers & Dev Kits</h1>
        <p style={{ margin: '0 0 18px', color: 'var(--text-muted)' }}>
          Includes AVR8 kits & bare DIP chips, STM32 & RP2040/RP2350 ARM Cortex-M, Raspberry Pi Linux 40-pin SBCs, partner kits, and ESP-IDF support on every ESP device.
        </p>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 18 }}>
          <div style={{ position: 'relative', flex: 1, minWidth: 'min(200px, 100%)' }}>
            <Search size={14} style={{ position: 'absolute', left: 10, top: 9, color: 'var(--text-muted)' }} />
            <input
              className="input"
              style={{ paddingLeft: 30 }}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search boards, CPUs, ATmega, STM32, ESP32, RP2040, M5Stack..."
            />
          </div>
          {(['ALL', 'ESP', 'AVR', 'ARM', 'LINUX'] as const).map((f) => (
            <button key={f} className={`btn btn-sm ${family === f ? 'btn-primary' : ''}`} onClick={() => setFamily(f)}>
              {f}
            </button>
          ))}
        </div>

        <div className="cards-grid-3">
          {filtered.map((b) => (
            <div key={b.kind} className="showcase-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
                    <Cpu size={14} color={b.accentColor} /> {b.name}
                  </span>
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 4 }}>
                  {b.cpu} · {b.clockMhz} MHz · {b.flashKb} KB Flash · {b.operatingVoltage}V
                </div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 8 }}>
                  {b.supportedLanguages.map((l) => (
                    <span key={l} className={`chip ${l === 'espidf' ? 'chip-amber' : ''}`}>{l.toUpperCase()}</span>
                  ))}
                  {b.isBareMcu && <span className="chip chip-purple">Bare MCU</span>}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6, marginTop: 12 }}>
                <button className="btn btn-sm btn-primary" style={{ flex: 1, justifyContent: 'center' }} onClick={() => onLaunchBoard(b)}>
                  <Play size={12} /> Launch Simulator
                </button>
                <button className="btn btn-sm" onClick={() => onOpenDatasheet(b.name, b.datasheetUrl)}>
                  <BookOpen size={12} /> Datasheet
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
