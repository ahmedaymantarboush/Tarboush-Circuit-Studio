import React, { useState } from 'react';
import { Check, Sliders, X } from 'lucide-react';
import type { BoardDefinition, EspSdkConfig, TcsBoard } from '../types/circuit';
import { getDefaultSdkConfig } from '../catalog/mcuCatalog';
import { guestCpuChoicesMhz, s3CpuRateUnsupportedReason } from '../simulation/guestClock';
import { tupleFor } from '../simulation/esp32sim/engineKinds';

interface Props {
  board: TcsBoard;
  boardDef: BoardDefinition;
  onSave: (boardId: string, cfg: EspSdkConfig) => void;
  onClose: () => void;
}

/**
 * A control the engine does not read says so, in the element that sits beside it. The panel keeps the option (a project
 * carries the value, like a menuconfig file) but no control is left reading as an effect it does not have. The note is the
 * only place that says it, so a test can hold the whole sentence: gap docs/ledgers/known-gaps.json sdkconfig-options-not-read.
 */
const NotRead: React.FC<{ field: keyof EspSdkConfig; children: React.ReactNode }> = ({ field, children }) => (
  <div data-sdk-notread={field} style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3, lineHeight: 1.35 }}>
    {children}
  </div>
);

export const SdkConfigModal: React.FC<Props> = ({ board, boardDef, onSave, onClose }) => {
  // The target follows the board, so the sentence beside it is true on every project, including one that saved a
  // different target: the saved value is replaced on open and saving writes the board's own. A read-only box showing a
  // saved esp32c6 on an S3 board under a line claiming it came from the board would be the panel lying in a new place.
  const boardTarget = getDefaultSdkConfig(boardDef).target;
  const savedTarget = board.sdkConfig?.target;
  const [cfg, setCfg] = useState<EspSdkConfig>(() => ({ ...(board.sdkConfig ?? getDefaultSdkConfig(boardDef)), target: boardTarget }));
  // The chip's own frequency list from guestClock.ts; the generic list covers boards that module does not describe.
  // A stored value outside the list is kept selectable, never silently dropped.
  // What the engine will actually give this board: only a kind with an engine row runs on esp32sim at all, then its own card
  // (psramKb) decides the size and the row is the fallback. A kind with no row gets no worker, so nothing is simulated there.
  const engineRow = tupleFor(boardDef.kind);
  const psramMb = engineRow === null ? 0 : boardDef.psramKb !== undefined ? boardDef.psramKb / 1024 : engineRow.psramMb;
  // Only boards the guest-clock module describes (the S3 family) are bound to the engine rate; other chips keep their generic list.
  const engineBound = guestCpuChoicesMhz(boardDef.kind) !== null;
  const rateReason = (m: number): string | null => (engineBound ? s3CpuRateUnsupportedReason(m) : null);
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
          {/* Said once at the top, and each control carries its own line below. Three options reach the engine; the rest are
              kept because a project carries them, and say what they do not do. */}
          <div data-sdk-panel="reads" style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.4 }}>
            The engine reads four of these: CPU frequency, PSRAM, flash size and the target (it prints it in the ESP-ROM boot
            banner). The other five are saved with the project and do not change what the engine runs; each one says so where
            it sits.
          </div>
          <div className="resp-grid-2">
            <div>
              <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>IDF Target Chip</label>
              {/* Read-only: the target is derived from the board's own kind, and nothing in the engine reads a typed one. */}
              <input className="input mono" value={cfg.target} readOnly aria-readonly="true" />
              {/* Read: cPythonRuntime prints it in the ESP-ROM boot banner ("ESP-ROM:esp32s3-20210327"), which is why this is a
                  read option and not one of the five that change nothing. The tree walk in sdkPsramClaim.test.ts found it. */}
              <div data-sdk-read="target" style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3, lineHeight: 1.35 }}>
                Follows the board: the target comes from the board's own kind, so it is shown here and cannot be edited. The
                engine prints it in the ESP-ROM boot banner.
                {savedTarget && savedTarget !== boardTarget
                  ? ` This project saved '${savedTarget}'; saving replaces it with the board's target.`
                  : ''}
              </div>
            </div>
            <div data-sdk-read="cpuFreqMhz">
              <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>CPU Frequency (MHz)</label>
              <select
                className="select"
                style={{ width: '100%' }}
                value={cfg.cpuFreqMhz}
                onChange={(e) => setCfg({ ...cfg, cpuFreqMhz: Number(e.target.value) })}
              >
                {cpuOptions.map((m) => {
                  const unsupported = rateReason(m);
                  // A rate this engine cannot execute is offered but not selectable for a new pick. A project that already
                  // saved one keeps it selected: the value is shown as unsupported with its reason, never rewritten here.
                  const isSaved = m === cfg.cpuFreqMhz;
                  return (
                    <option key={m} value={m} disabled={unsupported !== null && !isSaved}>
                      {unsupported === null ? `${m} MHz` : `${m} MHz - unsupported by this engine${isSaved ? ' (saved)' : ''}`}
                    </option>
                  );
                })}
              </select>
              {guestCpuChoicesMhz(boardDef.kind) !== null && !guestCpuChoicesMhz(boardDef.kind)!.includes(cfg.cpuFreqMhz) && (
                <div style={{ fontSize: 11, color: '#f59e0b', marginTop: 3 }}>
                  Not a frequency this chip can run. A saved value like this stops the board loudly or falls back to the default with a notice, never a silent wrong clock.
                </div>
              )}
              {rateReason(cfg.cpuFreqMhz) !== null && (
                <div style={{ fontSize: 11, color: '#f59e0b', marginTop: 3 }}>
                  {rateReason(cfg.cpuFreqMhz)}. {cfg.cpuFreqMhz} MHz stays saved for this project and the board will stop with this reason; choose a rate this engine executes to run it.
                </div>
              )}
            </div>
            <div data-sdk-read="flashSizeMb">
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
              <NotRead field="freeRtosHz">
                Not read: the engine's tick count is its own clock, one tick per simulated millisecond, so this value changes
                nothing.
              </NotRead>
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
              <NotRead field="logLevel">
                Not read: the simulator prints the sketch's ESP_LOG calls as they run, and an Arduino build sets its own level
                (CORE_DEBUG_LEVEL), so this value changes nothing.
              </NotRead>
            </div>
            <div>
              <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>Main Task Stack (bytes)</label>
              <input
                type="number"
                className="input"
                value={cfg.stackSizeBytes}
                onChange={(e) => setCfg({ ...cfg, stackSizeBytes: Number(e.target.value) || 4096 })}
              />
              <NotRead field="stackSizeBytes">
                Not read: the engine does not model per-task stack sizes, so this value changes nothing.
              </NotRead>
            </div>
          </div>

          {/* A wrapping grid, not fixed pixel columns: at 430px the Wi-Fi label did not fit a 160px column and the BLE
              label's first letter sat underneath it. The label wraps now, and the note wraps with it. */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12, paddingTop: 6 }}>
            <div style={{ minWidth: 0 }}>
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: 6, cursor: 'pointer' }}>
                <input type="checkbox" checked={cfg.wifiEnabled} onChange={(e) => setCfg({ ...cfg, wifiEnabled: e.target.checked })} style={{ marginTop: 2, flex: '0 0 auto' }} />
                <span style={{ overflowWrap: 'anywhere' }}>CONFIG_ESP_WIFI_ENABLED</span>
              </label>
              <NotRead field="wifiEnabled">
                Not read: the engine models Wi-Fi whenever the sketch starts it, so unticking this changes nothing.
              </NotRead>
            </div>
            <div style={{ minWidth: 0 }}>
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: 6, cursor: 'pointer' }}>
                <input type="checkbox" checked={cfg.bleEnabled} onChange={(e) => setCfg({ ...cfg, bleEnabled: e.target.checked })} style={{ marginTop: 2, flex: '0 0 auto' }} />
                <span style={{ overflowWrap: 'anywhere' }}>CONFIG_BT_BLE_ENABLED</span>
              </label>
              <NotRead field="bleEnabled">
                Not read: the engine models BLE whenever the sketch starts it, so unticking this changes nothing.
              </NotRead>
            </div>
            <div style={{ minWidth: 0 }}>
              <label data-sdk-read="psramEnabled" style={{ display: 'flex', alignItems: 'flex-start', gap: 6, cursor: 'pointer' }}>
                <input type="checkbox" checked={cfg.psramEnabled} onChange={(e) => setCfg({ ...cfg, psramEnabled: e.target.checked })} style={{ marginTop: 2, flex: '0 0 auto' }} />
                <span style={{ overflowWrap: 'anywhere' }}>CONFIG_SPIRAM_SUPPORT</span>
              </label>
              {/* Said here, where the checkbox is: the board's own card decides the PSRAM size (psramKb), the kind's row is the
                  fallback, and the line says what is and is not modelled so the tick is not read as more than it is. Gap:
                  docs/ledgers/known-gaps.json psram-partially-modelled. */}
              <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.35 }}>
                {engineRow === null ? (
                  <>
                    This board does not run on the esp32sim engine yet, so PSRAM is not simulated here and this option changes
                    nothing.
                  </>
                ) : psramMb > 0 ? (
                  <>
                    Simulated on this board: {psramMb} MB of PSRAM in the cache window at 0x3C000000, reachable once firmware
                    maps it with an MMU entry; untick to run the board with none. PSRAM over the SPI peripheral is not
                    simulated. Known gap <code>psram-partially-modelled</code>.
                  </>
                ) : (
                  <>
                    No PSRAM on this board: the engine runs it without PSRAM, so ticking this changes nothing. Known gap{' '}
                    <code>psram-partially-modelled</code>.
                  </>
                )}
              </div>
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
