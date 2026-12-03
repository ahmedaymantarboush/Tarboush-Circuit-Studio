import React, { useState } from 'react';
import { Check, Sliders, X } from 'lucide-react';
import type { BoardDefinition, EspSdkConfig, TcsBoard } from '../types/circuit';
import { getDefaultSdkConfig } from '../catalog/mcuCatalog';
import { guestCpuChoicesMhz } from '../simulation/guestClock';
import { tupleFor } from '../simulation/esp32sim/engineKinds';

interface Props {
  board: TcsBoard;
  boardDef: BoardDefinition;
  onSave: (boardId: string, cfg: EspSdkConfig) => void;
  onClose: () => void;
}

export const SdkConfigModal: React.FC<Props> = ({ board, boardDef, onSave, onClose }) => {
  const [cfg, setCfg] = useState<EspSdkConfig>(() => board.sdkConfig ?? getDefaultSdkConfig(boardDef));
  // The chip's own frequency list from guestClock.ts; the generic list covers boards that module does not describe.
  // A stored value outside the list is kept selectable, never silently dropped.
  // What the engine will actually give this board: only a kind with an engine row runs on esp32sim at all, then its own card
  // (psramKb) decides the size and the row is the fallback. A kind with no row gets no worker, so nothing is simulated there.
  const engineRow = tupleFor(boardDef.kind);
  const psramMb = engineRow === null ? 0 : boardDef.psramKb !== undefined ? boardDef.psramKb / 1024 : engineRow.psramMb;
  const cpuOptions = (() => {
    const choices = guestCpuChoicesMhz(boardDef.kind) ?? [80, 96, 160, 240, 400];
    return choices.includes(cfg.cpuFreqMhz) ? [...choices] : [cfg.cpuFreqMhz, ...choices];
  })();

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
            <Sliders size={16} color="#f59e0b" />
            ESP-IDF sdkconfig Menuconfig — {boardDef.shortName}
          </div>
          <button className="btn btn-sm" onClick={onClose}>
            <X size={14} /> Close
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
          <div className="resp-grid-2">
            <div>
              <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>IDF Target Chip</label>
              <input className="input mono" value={cfg.target} onChange={(e) => setCfg({ ...cfg, target: e.target.value })} />
            </div>
            <div>
              <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>CPU Frequency (MHz)</label>
              <select
                className="select"
                style={{ width: '100%' }}
                value={cfg.cpuFreqMhz}
                onChange={(e) => setCfg({ ...cfg, cpuFreqMhz: Number(e.target.value) })}
              >
                {cpuOptions.map((m) => (
                  <option key={m} value={m}>{m} MHz</option>
                ))}
              </select>
              {guestCpuChoicesMhz(boardDef.kind) !== null && !guestCpuChoicesMhz(boardDef.kind)!.includes(cfg.cpuFreqMhz) && (
                <div style={{ fontSize: 11, color: '#f59e0b', marginTop: 3 }}>
                  Not a frequency this chip can run. A saved value like this stops the board loudly or falls back to the default with a notice, never a silent wrong clock.
                </div>
              )}
            </div>
            <div>
              <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>Flash Size (MB)</label>
              <select
                className="select"
                style={{ width: '100%' }}
                value={cfg.flashSizeMb}
                onChange={(e) => setCfg({ ...cfg, flashSizeMb: Number(e.target.value) })}
              >
                {[2, 4, 8, 16].map((mb) => (
                  <option key={mb} value={mb}>{mb} MB</option>
                ))}
              </select>
            </div>
            <div>
              <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>FreeRTOS Tick Rate (Hz)</label>
              <select
                className="select"
                style={{ width: '100%' }}
                value={cfg.freeRtosHz}
                onChange={(e) => setCfg({ ...cfg, freeRtosHz: Number(e.target.value) })}
              >
                {[100, 250, 500, 1000].map((hz) => (
                  <option key={hz} value={hz}>{hz} Hz</option>
                ))}
              </select>
            </div>
            <div>
              <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>ESP_LOG Verbosity Level</label>
              <select
                className="select"
                style={{ width: '100%' }}
                value={cfg.logLevel}
                onChange={(e) => setCfg({ ...cfg, logLevel: e.target.value as EspSdkConfig['logLevel'] })}
              >
                {['NONE', 'ERROR', 'WARN', 'INFO', 'DEBUG', 'VERBOSE'].map((lvl) => (
                  <option key={lvl} value={lvl}>{lvl}</option>
                ))}
              </select>
            </div>
            <div>
              <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>Main Task Stack (bytes)</label>
              <input
                type="number"
                className="input"
                value={cfg.stackSizeBytes}
                onChange={(e) => setCfg({ ...cfg, stackSizeBytes: Number(e.target.value) || 4096 })}
              />
            </div>
          </div>

          <div style={{ display: 'flex', gap: 16, paddingTop: 6 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input type="checkbox" checked={cfg.wifiEnabled} onChange={(e) => setCfg({ ...cfg, wifiEnabled: e.target.checked })} />
              CONFIG_ESP_WIFI_ENABLED
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input type="checkbox" checked={cfg.bleEnabled} onChange={(e) => setCfg({ ...cfg, bleEnabled: e.target.checked })} />
              CONFIG_BT_BLE_ENABLED
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input type="checkbox" checked={cfg.psramEnabled} onChange={(e) => setCfg({ ...cfg, psramEnabled: e.target.checked })} />
              CONFIG_SPIRAM_SUPPORT
            </label>
            {/* Said here, where the checkbox is: the board's own card decides the PSRAM size (psramKb), the kind's row is the
                fallback, and the line says what is and is not modelled so the tick is not read as more than it is. Gap:
                docs/ledgers/known-gaps.json psram-partially-modelled. */}
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 22, lineHeight: 1.35 }}>
              {engineRow === null ? (
                <>
                  This board does not run on the esp32sim engine yet, so PSRAM is not simulated here and this option changes
                  nothing.
                </>
              ) : psramMb > 0 ? (
                <>
                  Simulated on this board: {psramMb} MB of PSRAM in the cache window at 0x3C000000, reachable once firmware maps
                  it with an MMU entry; untick to run the board with none. PSRAM over the SPI peripheral is not simulated.
                  Known gap <code>psram-partially-modelled</code>.
                </>
              ) : (
                <>
                  No PSRAM on this board: the engine runs it without PSRAM, so ticking this changes nothing. Known gap{' '}
                  <code>psram-partially-modelled</code>.
                </>
              )}
            </div>
          </div>

          <button
            className="btn btn-success"
            style={{ justifyContent: 'center', marginTop: 6 }}
            onClick={() => {
              onSave(board.id, cfg);
              onClose();
            }}
          >
            <Check size={14} /> Apply sdkconfig & Save
          </button>
        </div>
      </div>
    </div>
  );
};
