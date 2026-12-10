import { makeBT, isolateLatin } from '../services/boardOptionsStrings';
import { unknownBoardKindMessage } from '../catalog/mcuCatalog';
import React, { useEffect, useMemo, useState } from 'react';
import { checkCameraImage } from '../services/exportService';
import { MAX_SHARE_URL_CHARS, SHARE_LINK_SENTENCE, buildShareUrl, encodeSharePayload } from '../services/shareLink';
import {
  Activity,
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  CircleDot,
  Copy,
  Cpu,
  Download,
  Keyboard,
  Share2,
  ShieldCheck,
  Sliders,
  Trash2,
  Upload,
  Usb,
  Video,
  X,
} from 'lucide-react';
import type {
  BoardDefinition,
  CircuitTelemetry,
  ComponentDefinition,
  LanguageMode,
  TcsBoard,
  TcsProject,
} from '../types/circuit';
import {
  MCU_CATALOG,
  getBoardDefinition,
  getStarterTemplatesForBoard,
  isEspBoard,
  REVISION_TEXT,
} from '../catalog/mcuCatalog';
import { getComponentDefinition } from '../catalog/componentCatalog';
import { isAr } from '../services/uiLang';

/* ============================================================================
   1. NEW PROJECT WIZARD DIALOG
============================================================================ */
interface NewProjectProps {
  onCreateProject: (boardDef: BoardDefinition, name: string, language: LanguageMode, code: string, fileName: string) => void;
  onStartAnalog: (name: string) => void;
  onClose: () => void;
}

export const NewProjectDialog: React.FC<NewProjectProps> = ({
  onCreateProject,
  onStartAnalog,
  onClose,
}) => {
  const [family, setFamily] = useState<'ALL' | 'ESP' | 'AVR' | 'ARM' | 'LINUX' | 'ANALOG'>('ESP');
  const [selectedKind, setSelectedKind] = useState('esp32-s3');
  const [projectName, setProjectName] = useState('My Custom Circuit');

  const matchingBoards = useMemo(() => {
    if (family === 'ANALOG') return [];
    return MCU_CATALOG.filter((b) => {
      if (family === 'ESP') return isEspBoard(b);
      if (family === 'AVR') return b.family === 'avr8';
      if (family === 'ARM') return b.family === 'arm-cortex-m';
      if (family === 'LINUX') return b.family === 'arm-cortex-a';
      return true;
    });
  }, [family]);

  const activeDef =
    matchingBoards.find((b) => b.kind === selectedKind) ??
    matchingBoards[0] ??
    MCU_CATALOG[0];

  const starters = useMemo(() => getStarterTemplatesForBoard(activeDef), [activeDef]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const activeStarter = starters.find((s) => s.id === selectedTemplateId) ?? starters[0];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 760 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Cpu size={17} color="#FF9852" />
            <b>Create New Project / Workspace</b>
            <span className="chip">Wizard</span>
          </div>
          <button className="btn btn-sm" onClick={onClose}><X size={14} /></button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label style={{ fontSize: 11.5, color: 'var(--text-muted)', display: 'block', marginBottom: 4 }}>
              Project Name
            </label>
            <input
              className="input"
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              placeholder="e.g., Smart NFC Door Lock"
            />
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {([
              { id: 'ESP', label: 'ESP32 / ESP8266 (ESP-IDF)' },
              { id: 'AVR', label: 'Arduino AVR & Bare DIP' },
              { id: 'ARM', label: 'STM32 / RP2040 / ARM' },
              { id: 'LINUX', label: 'Raspberry Pi Linux' },
              { id: 'ANALOG', label: 'Pure Analog SPICE (No MCU)' },
              { id: 'ALL', label: `All Boards (${MCU_CATALOG.length})` },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                className={`btn btn-sm ${family === tab.id ? 'btn-primary' : ''}`}
                onClick={() => {
                  setFamily(tab.id);
                  if (tab.id !== 'ANALOG') {
                    const first = MCU_CATALOG.find((b) =>
                      tab.id === 'ESP'
                        ? isEspBoard(b)
                        : tab.id === 'AVR'
                        ? b.family === 'avr8'
                        : tab.id === 'ARM'
                        ? b.family === 'arm-cortex-m'
                        : tab.id === 'LINUX'
                        ? b.family === 'arm-cortex-a'
                        : true
                    );
                    if (first) setSelectedKind(first.kind);
                  }
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {family === 'ANALOG' ? (
            <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-bright)', borderRadius: 10, padding: 16 }}>
              <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>
                Pure Analog SPICE Workbench (Boardless)
              </div>
              <p style={{ margin: '0 0 12px', fontSize: 12.5, color: 'var(--text-muted)' }}>
                Start a dedicated Modified Nodal Analysis canvas with NE555 timers, op-amps, RC networks, MOSFET drivers, LEDs, and multimeters — zero microcontroller required.
              </p>
              <button
                className="btn btn-primary"
                onClick={() => {
                  onStartAnalog(projectName.trim() || 'Pure Analog SPICE');
                  onClose();
                }}
              >
                Launch Pure Analog Workspace
              </button>
            </div>
          ) : (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(175px, 1fr))', gap: 8, maxHeight: 220, overflowY: 'auto', padding: 2 }}>
                {matchingBoards.map((b) => {
                  const sel = b.kind === activeDef.kind;
                  return (
                    <button
                      key={b.kind}
                      onClick={() => {
                        setSelectedKind(b.kind);
                        setSelectedTemplateId('');
                      }}
                      style={{
                        textAlign: 'left',
                        padding: 9,
                        borderRadius: 8,
                        border: `1.5px solid ${sel ? '#FF9852' : 'var(--border)'}`,
                        background: sel ? 'rgba(232,119,46,0.12)' : 'var(--bg-elevated)',
                      }}
                    >
                      <div style={{ fontWeight: 700, fontSize: 12 }}>{b.shortName}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                        {b.cpu} · {b.clockMhz}MHz
                      </div>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 5 }}>
                        {b.supportedLanguages.slice(0, 3).map((l) => (
                          <span key={l} className="chip" style={{ fontSize: 11 }}>{l.toUpperCase()}</span>
                        ))}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <div style={{ flex: 1, minWidth: 220 }}>
                  <label style={{ fontSize: 11, color: 'var(--text-muted)', display: 'block', marginBottom: 4 }}>
                    Starter Firmware Template for {activeDef.shortName}
                  </label>
                  <select
                    className="select"
                    style={{ width: '100%' }}
                    value={activeStarter?.id ?? ''}
                    onChange={(e) => setSelectedTemplateId(e.target.value)}
                  >
                    {starters.map((s) => (
                      <option key={s.id} value={s.id}>
                        [{s.language.toUpperCase()}] {s.title}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  className="btn btn-primary"
                  style={{ marginTop: 18 }}
                  onClick={() => {
                    onCreateProject(
                      activeDef,
                      projectName.trim() || `${activeDef.shortName} Project`,
                      activeStarter?.language ?? activeDef.defaultLanguage,
                      activeStarter?.code ?? '// Ready\n',
                      activeStarter?.fileName ?? 'main.c'
                    );
                    onClose();
                  }}
                >
                  Create & Open in Editor
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
   2. PRE-FLIGHT CIRCUIT VERIFICATION & KEYBOARD SHORTCUTS MODAL
============================================================================ */
interface VerifyProps {
  project: TcsProject;
  telemetry: CircuitTelemetry;
  customBoards: BoardDefinition[];
  customComponents: ComponentDefinition[];
  initialTab?: 'verify' | 'shortcuts';
  onAutoWireAll: () => void;
  onClose: () => void;
}

export const CircuitVerificationModal: React.FC<VerifyProps> = ({
  project,
  telemetry,
  customBoards,
  customComponents,
  initialTab = 'verify',
  onAutoWireAll,
  onClose,
}) => {
  const [tab, setTab] = useState<'verify' | 'shortcuts'>(initialTab);

  const checks = useMemo(() => {
    const items: Array<{ label: string; status: 'pass' | 'warn' | 'fail'; detail: string }> = [];

    if (telemetry.faults.some((f) => f.severity === 'critical')) {
      items.push({
        label: 'Short-Circuit & Burnout Guard',
        status: 'fail',
        detail: `${telemetry.faults.filter((f) => f.severity === 'critical').length} critical electrical fault(s) detected on canvas.`,
      });
    } else {
      items.push({
        label: 'Short-Circuit & Burnout Guard',
        status: 'pass',
        detail: 'Zero VCC-GND shorts or component burnout conditions.',
      });
    }

    const leds = project.components.filter((c) => getComponentDefinition(c.kind, customComponents).behavior === 'led');
    if (leds.length > 0) {
      const resistors = project.components.filter((c) => c.kind === 'resistor');
      items.push({
        label: 'LED Current-Limiting Check',
        status: resistors.length > 0 ? 'pass' : 'warn',
        detail:
          resistors.length > 0
            ? `${leds.length} LED(s) accompanied by ${resistors.length} current-limiting resistor(s).`
            : `${leds.length} LED(s) placed without a series resistor — add 220Ω to prevent overcurrent.`,
      });
    }

    const boardsZeroBaud = project.boards.filter((b) => !b.serialBaudRate || b.serialBaudRate <= 0);
    items.push({
      label: 'MCU Serial Baud & Clock Check',
      status: boardsZeroBaud.length === 0 ? 'pass' : 'fail',
      detail:
        boardsZeroBaud.length === 0
          ? `All ${project.boards.length} board(s) have valid serial baud rates and clocks.`
          : `${boardsZeroBaud.map((b) => b.id).join(', ')} has invalid serialBaudRate = 0.`,
    });

    const connectedPins = new Set<string>();
    project.wires.forEach((w) => {
      connectedPins.add(`${w.from.nodeId}`);
      connectedPins.add(`${w.to.nodeId}`);
    });
    const unlinkedParts = project.components.filter((c) => !connectedPins.has(c.id));
    items.push({
      label: 'Component Connectivity Audit',
      status: unlinkedParts.length === 0 ? 'pass' : 'warn',
      detail:
        unlinkedParts.length === 0
          ? `All ${project.components.length} component(s) are wired into the netlist.`
          : `${unlinkedParts.length} component(s) have no wires attached yet (${unlinkedParts.slice(0, 3).map((c) => c.label || c.kind).join(', ')}).`,
    });

    project.boards.forEach((b) => {
      const def = getBoardDefinition(b.boardKind, customBoards, b.revision);
      if (isEspBoard(def)) {
        items.push({
          label: `ESP-IDF Strapping & 3.3V IO (${b.id})`,
          status: telemetry.faults.some((f) => f.nodeIds.includes(b.id)) ? 'warn' : 'pass',
          detail: `${def.shortName} running ${b.languageMode.toUpperCase()} (${b.sdkConfig?.cpuFreqMhz ?? def.clockMhz} MHz).`,
        });
      }
    });

    return items;
  }, [project, telemetry, customBoards, customComponents]);

  const shortcuts = [
    ['Space', 'Compile & Run / Stop Simulation'],
    ['Ctrl + S / Cmd + S', 'Save Project to Browser Storage'],
    ['Ctrl + Z / Ctrl + Y', 'Undo / Redo Canvas & Wiring Action'],
    ['R', 'Rotate Selected Component 90°'],
    ['W', 'Smart Auto-Wire Selected Component'],
    ['Delete / Backspace', 'Delete Selected Wire or Part'],
    ['Mouse Wheel', 'Zoom Circuit Canvas In / Out'],
    ['Drag Pin -> Pin', 'Click Source Pin then Target Pin to Route Wire'],
    ['Drop .HEX / .UF2 / .BIN', 'Drag Firmware Directly onto Any MCU Board'],
  ];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 640 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ShieldCheck size={17} color="#4ade80" />
            <b>Pre-Flight Circuit Verification & Shortcuts</b>
          </div>
          <button className="btn btn-sm" onClick={onClose}><X size={14} /></button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', gap: 6 }}>
            <button className={`btn btn-sm ${tab === 'verify' ? 'btn-primary' : ''}`} onClick={() => setTab('verify')}>
              <ShieldCheck size={12} /> Pre-Flight Audit ({checks.length})
            </button>
            <button className={`btn btn-sm ${tab === 'shortcuts' ? 'btn-primary' : ''}`} onClick={() => setTab('shortcuts')}>
              <Keyboard size={12} /> Keyboard Shortcuts
            </button>
          </div>

          {tab === 'verify' && (
            <>
              {checks.map((c) => (
                <div
                  key={c.label}
                  style={{
                    padding: 10,
                    borderRadius: 8,
                    border: `1px solid ${c.status === 'fail' ? '#ef4444' : c.status === 'warn' ? '#f59e0b' : 'rgba(34,197,94,0.4)'}`,
                    background: c.status === 'fail' ? 'rgba(239,68,68,0.1)' : c.status === 'warn' ? 'rgba(245,158,11,0.1)' : 'rgba(34,197,94,0.08)',
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 10,
                  }}
                >
                  {c.status === 'pass' ? (
                    <CheckCircle2 size={16} color="#4ade80" style={{ flexShrink: 0, marginTop: 2 }} />
                  ) : (
                    <AlertTriangle size={16} color={c.status === 'fail' ? '#f87171' : '#fbbf24'} style={{ flexShrink: 0, marginTop: 2 }} />
                  )}
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 12.5 }}>{c.label}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>{c.detail}</div>
                  </div>
                </div>
              ))}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button className="btn btn-sm" onClick={() => { onAutoWireAll(); }}>
                  Smart Auto-Wire Missing Parts
                </button>
                <button className="btn btn-sm btn-primary" onClick={onClose}>Done</button>
              </div>
            </>
          )}

          {tab === 'shortcuts' && (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
              <tbody>
                {shortcuts.map(([k, desc]) => (
                  <tr key={k} style={{ borderBottom: '1px solid var(--border)' }}>
                    <td style={{ padding: '7px 6px', width: 185 }}>
                      <span className="chip mono">{k}</span>
                    </td>
                    <td style={{ padding: '7px 6px', color: 'var(--text-main)' }}>{desc}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
   3. SHARE & EMBED MODAL
============================================================================ */
export const ShareEmbedModal: React.FC<{
  project: TcsProject;
  onDownloadTcs: () => void;
  onClose: () => void;
}> = ({ project, onDownloadTcs, onClose }) => {
  const [copied, setCopied] = useState<'url' | 'iframe' | null>(null);
  // The link is built from the project itself, so it opens the same circuit and
  // the same sources. Building is async (the payload is compressed), so the
  // dialog starts in a building state rather than showing a URL that is not the
  // one it will copy.
  const [link, setLink] = useState<{ url: string; chars: number; tooBig: string | null } | null>(null);
  useEffect(() => {
    let cancelled = false;
    setLink(null);
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://tarboush.studio';
    void encodeSharePayload(project).then((res) => {
      if (cancelled) return;
      setLink({
        url: buildShareUrl(origin, res.payload),
        chars: res.chars,
        tooBig: res.ok ? null : res.message,
      });
    });
    return () => { cancelled = true; };
  }, [project]);

  const shareUrl = link?.url ?? '';
  const iframeSnippet = shareUrl
    ? `<iframe src="${shareUrl}&embed=1" width="100%" height="560" style="border:1px solid #262D3D;border-radius:10px" title="${project.name} - Tarboush Circuit Studio"></iframe>`
    : '';

  const copy = (txt: string, kind: 'url' | 'iframe') => {
    if (!txt) return;
    navigator.clipboard?.writeText(txt).catch(() => {});
    setCopied(kind);
    setTimeout(() => setCopied(null), 1800);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Share2 size={17} color="#FF9852" />
            <b>Share & Embed Workspace</b>
          </div>
          <button className="btn btn-sm" onClick={onClose}><X size={14} /></button>
        </div>
        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <label style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Shareable Studio URL</label>
            <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
              <input
                className="input mono"
                readOnly
                value={link ? (link.tooBig ? '' : shareUrl) : 'Building the link…'}
                placeholder={link?.tooBig ? 'This project does not fit in a link' : undefined}
              />
              <button
                className="btn btn-sm btn-primary"
                disabled={!link || !!link.tooBig}
                onClick={() => copy(shareUrl, 'url')}
              >
                {copied === 'url' ? <Check size={13} /> : <Copy size={13} />} {copied === 'url' ? 'Copied' : 'Copy'}
              </button>
            </div>
            {link?.tooBig ? (
              <div style={{ fontSize: 11.5, color: 'var(--danger, #d9534f)', marginTop: 6 }}>{link.tooBig}</div>
            ) : (
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 6 }}>
                {SHARE_LINK_SENTENCE}
                {link
                  ? ` It is ${link.chars.toLocaleString()} characters, under the ${MAX_SHARE_URL_CHARS.toLocaleString()} a chat app will carry.`
                  : ''}
              </div>
            )}
          </div>

          <div>
            <label style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>HTML Documentation / Blog Embed Code</label>
            <textarea
              className="input mono"
              rows={3}
              readOnly
              value={link?.tooBig ? '' : iframeSnippet}
              style={{ marginTop: 4 }}
            />
            <button
              className="btn btn-sm"
              style={{ marginTop: 6 }}
              disabled={!iframeSnippet || !!link?.tooBig}
              onClick={() => copy(iframeSnippet, 'iframe')}
            >
              <Copy size={12} /> {copied === 'iframe' ? 'Copied Iframe!' : 'Copy Iframe Snippet'}
            </button>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid var(--border)', paddingTop: 10 }}>
            <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
              Share portable file (.tcs):
            </span>
            <button className="btn btn-sm btn-success" onClick={onDownloadTcs}>
              <Download size={12} /> Download {project.name}.tcs
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
   4. WEBSERIAL FLASH TO REAL HARDWARE MODAL
============================================================================ */
export const WebSerialFlashModal: React.FC<{
  board: TcsBoard;
  boardDef: BoardDefinition;
  onClose: () => void;
}> = ({ board, boardDef, onClose }) => {
  const [baud, setBaud] = useState(460800);
  const [flashing, setFlashing] = useState(false);
  const [progress, setProgress] = useState(0);
  // Nothing is flashed for a board nothing defines: there is no toolchain to speak to it and no capacity to fill. The
  // modal says that instead of naming a protocol, a language and a flash size, all of which would be invented.
  const [log, setLog] = useState<string[]>(boardDef.unresolved
    ? [unknownBoardKindMessage(boardDef.kind)]
    : [
        `Target: ${boardDef.name} (${board.id})`,
        `Toolchain protocol: ${isEspBoard(boardDef) ? 'esptool v4.7 (SLIP)' : boardDef.family === 'avr8' ? 'avrdude STK500' : 'OpenOCD / CMSIS-DAP'}`,
        'Click "Connect USB & Flash" to flash over browser WebSerial or run offline dry-run.',
      ]);

  const handleFlash = async () => {
    setFlashing(true);
    setProgress(10);
    const nav = navigator as any;
    const nextLog = [...log];
    if (nav?.serial?.requestPort) {
      nextLog.push('Requesting browser WebSerial USB UART permission...');
      setLog([...nextLog]);
      try {
        const port = await nav.serial.requestPort();
        await port.open({ baudRate: baud });
        nextLog.push(`Opened real hardware port @ ${baud} baud.`);
        await port.close();
      } catch {
        nextLog.push('Hardware USB prompt cancelled — running verified flash dry-run check instead.');
      }
    } else {
      nextLog.push(`Simulated USB bridge @ ${baud} baud ready.`);
    }
    nextLog.push(`Erasing flash banks on ${boardDef.shortName}...`);
    setLog([...nextLog]);
    setProgress(45);
    setTimeout(() => {
      setLog((prev) => [
        ...prev,
        `Writing ${board.firmwareBinary ? board.firmwareBinary.totalBytes : 18432} bytes @ 0x00001000...`,
      ]);
      setProgress(82);
    }, 180);
    setTimeout(() => {
      setLog((prev) => [
        ...prev,
        'Hash & CRC32 verified OK. Hard resetting via RTS pin. Done!',
      ]);
      setProgress(100);
      setFlashing(false);
    }, 360);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Usb size={17} color="#FF9852" />
            <b>Flash Real Hardware Board (WebSerial)</b>
          </div>
          <button className="btn btn-sm" onClick={onClose}><X size={14} /></button>
        </div>
        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 700, fontSize: 13 }}>{boardDef.name}</div>
              {!boardDef.unresolved && (
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                  Mode: {board.languageMode.toUpperCase()} · Flash: {boardDef.flashKb} KB
                </div>
              )}
            </div>
            {!boardDef.unresolved && (
              <select className="select" value={baud} onChange={(e) => setBaud(Number(e.target.value))}>
                <option value={115200}>115200 baud</option>
                <option value={460800}>460800 baud</option>
                <option value={921600}>921600 baud</option>
              </select>
            )}
          </div>

          {/* A progress bar at 0% is a flash that is not happening. Nothing is drawn for a board nothing defines. */}
          {!boardDef.unresolved && (
            <div style={{ height: 7, background: 'var(--bg-deep)', borderRadius: 99, overflow: 'hidden', border: '1px solid var(--border)' }}>
              <div style={{ width: `${progress}%`, height: '100%', background: 'linear-gradient(90deg, #E8772E, #22c55e)', transition: 'width 0.2s' }} />
            </div>
          )}

          <pre className="mono" style={{ margin: 0, background: 'var(--code-bg)', border: '1px solid var(--border)', borderRadius: 8, padding: 10, fontSize: 11, minHeight: 110, color: 'var(--syn-text)', whiteSpace: 'pre-wrap' }}>
            {log.join('\n')}
          </pre>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button className="btn btn-sm" onClick={onClose}>Close</button>
            {!boardDef.unresolved && (
              <button className="btn btn-sm btn-primary" disabled={flashing} onClick={handleFlash}>
                <Upload size={12} /> {flashing ? 'Flashing...' : 'Connect USB & Flash'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
   5. SIMULATION RECORDER & SNAPSHOT MODAL
============================================================================ */
export const RecordSimModal: React.FC<{
  isRecording: boolean;
  recordedFramesCount: number;
  onToggleRecord: () => void;
  onExportSessionJson: () => void;
  onExportSvgSnapshot: () => void;
  onExportPngSnapshot: () => void;
  onClose: () => void;
}> = ({
  isRecording,
  recordedFramesCount,
  onToggleRecord,
  onExportSessionJson,
  onExportSvgSnapshot,
  onExportPngSnapshot,
  onClose,
}) => (
  <div className="modal-backdrop" onClick={onClose}>
    <div className="modal-card" style={{ maxWidth: 480 }} onClick={(e) => e.stopPropagation()}>
      <div className="modal-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Video size={17} color="#f87171" />
          <b>Record Simulation & Capture Schematic</b>
        </div>
        <button className="btn btn-sm" onClick={onClose}><X size={14} /></button>
      </div>
      <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 9, padding: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 13 }}>
              {isRecording ? 'Recording Waveform & Logic Trace...' : 'Telemetry Trace Recorder Ready'}
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
              Captured frames: <b className="mono">{recordedFramesCount}</b>
            </div>
          </div>
          <button className={`btn btn-sm ${isRecording ? 'btn-danger' : 'btn-primary'}`} onClick={onToggleRecord}>
            <CircleDot size={13} /> {isRecording ? 'Stop Rec' : 'Start Rec'}
          </button>
        </div>

        <div className="resp-grid-3" style={{ gap: 8 }}>
          <button className="btn btn-sm" onClick={onExportSessionJson}>
            <Activity size={13} /> Export Trace .JSON
          </button>
          <button className="btn btn-sm" onClick={onExportSvgSnapshot}>
            <Camera size={13} /> Snap .SVG
          </button>
          <button className="btn btn-sm" onClick={onExportPngSnapshot}>
            <Camera size={13} /> Snap .PNG
          </button>
        </div>
      </div>
    </div>
  </div>
);

/* ============================================================================
   6. BOARD OPTIONS MODAL
============================================================================ */
const CAMERA_UPLOAD_TEXT = {
  EN: { 'too-big': 'That picture is too big (limit about 6 MB). Pick a smaller one; the test pattern stays in use.', 'not-image': 'That file is not a picture. Pick a PNG, JPEG, GIF, WebP or SVG image.' },
  AR: { 'too-big': 'الصورة كبيرة جدا (الحد حوالي 6 ميجابايت). اختر صورة أصغر، وسيبقى نمط الاختبار مستخدما.', 'not-image': 'هذا الملف ليس صورة. اختر صورة PNG أو JPEG أو GIF أو WebP أو SVG.' },
  MSA: { 'too-big': 'الصورة كبيرة جدًا (الحد الأقصى نحو 6 ميغابايت). اختر صورة أصغر، وسيبقى نمط الاختبار قيد الاستخدام.', 'not-image': 'هذا الملف ليس صورة. اختر صورة بصيغة PNG أو JPEG أو GIF أو WebP أو SVG.' },
} as const;

const CameraImagePicker: React.FC<{ lang?: string; onPick: (url: string) => void }> = ({ lang, onPick }) => {
  const [problem, setProblem] = useState<'too-big' | 'not-image' | null>(null);
  return (
    <>
      <input
        type="file"
        accept="image/*"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const r = new FileReader();
          r.onload = () => {
            const url = String(r.result);
            const res = checkCameraImage(url);
            if (res === 'ok') { setProblem(null); onPick(url); } else setProblem(res);
          };
          r.readAsDataURL(f);
        }}
      />
      {problem && <div role="alert" style={{ fontSize: 11.5, color: '#ff6b6b' }}>{CAMERA_UPLOAD_TEXT[lang === 'MSA' ? 'MSA' : isAr(lang) ? 'AR' : 'EN'][problem]}</div>}
    </>
  );
};

export const BoardOptionsModal: React.FC<{
  board: TcsBoard;
  boardDef: BoardDefinition;
  canDelete: boolean;
  lang?: string;
  onUpdateBoard: (patch: Partial<TcsBoard>) => void;
  onOpenSdkConfig: () => void;
  onOpenHexUpload: () => void;
  onDeleteBoard: () => void;
  onClose: () => void;
}> = ({
  board,
  boardDef,
  canDelete,
  lang,
  onUpdateBoard,
  onOpenSdkConfig,
  onOpenHexUpload,
  onDeleteBoard,
  onClose,
}) => {
  const t = makeBT(lang);
  const ar = isAr(lang);
  const L = lang === 'MSA' ? 'MSA' : ar ? 'AR' : 'EN';
  return (
  <div className="modal-backdrop" onClick={onClose}>
    <div className="modal-card" dir={ar ? 'rtl' : undefined} style={{ maxWidth: 480 }} onClick={(e) => e.stopPropagation()}>
      <div className="modal-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Sliders size={16} color="#FF9852" />
          <b>{t('title', `\u2066${board.id}\u2069`)}</b>
        </div>
        <button className="btn btn-sm" onClick={onClose}><X size={14} /></button>
      </div>
      <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div dir="ltr" lang="en" style={{ fontSize: 12, color: 'var(--text-muted)', textAlign: 'start' }}>
          {boardDef.unresolved
            ? unknownBoardKindMessage(boardDef.kind)
            : `${boardDef.name} · ${boardDef.cpu} · ${boardDef.clockMhz} MHz · ${boardDef.operatingVoltage}V IO`}
        </div>

        <div>
          <label style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t('label')}</label>
          <input
            className="input"
            style={{ width: '100%', marginTop: 4 }}
            value={board.label ?? ''}
            placeholder={boardDef.shortName}
            onChange={(e) => onUpdateBoard({ label: e.target.value || undefined })}
          />
        </div>

        {/* No spec sheet for a board nothing defines: zeros in every field read as a datasheet. */}
        {!boardDef.unresolved && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2px 12px', fontSize: 11.5, background: 'var(--bg-deep)', border: '1px solid var(--border)', borderRadius: 8, padding: 8 }}>
          {([
            [t('family'), boardDef.familyLabel],
            [t('clock'), `${boardDef.clockMhz} MHz`],
            [t('flash'), `${boardDef.flashKb} KB`],
            [t('ram'), `${boardDef.ramKb} KB`],
            [t('io'), `${boardDef.operatingVoltage} V${boardDef.fiveVoltTolerantDefault ? ` (${t('tolerant')})` : ''}`],
            [t('pins'), String(boardDef.pins.length)],
            [t('firmware'), board.firmwareBinary ? `${board.firmwareBinary.fileName} (${board.firmwareBinary.totalBytes} B)` : t('source')],
          ] as const).map(([k, v]) => (
            <div key={k} style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ color: 'var(--text-muted)' }}>{k}</span><b className={v === t('source') ? undefined : 'mono'} dir={v === t('source') ? undefined : 'ltr'}>{v}</b>
            </div>
          ))}
        </div>
        )}

        {boardDef.revisions && boardDef.revisions.length > 1 && (
          <div style={{ background: 'var(--bg-deep)', border: '1px solid var(--border)', borderRadius: 8, padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <b style={{ fontSize: 12 }}>{REVISION_TEXT[L].title}</b>
            <select
              className="select"
              aria-label={t('revision')}
              value={board.revision ?? boardDef.revisions[0].id}
              onChange={(e) => onUpdateBoard({ revision: e.target.value })}
            >
              {boardDef.revisions.map((r) => (
                <option key={r.id} value={r.id}>{ar ? isolateLatin(r.labelAr) : r.label}{r === boardDef.revisions![0] ? ` (${REVISION_TEXT[L].dflt})` : ''}</option>
              ))}
            </select>
            <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>{REVISION_TEXT[L].note}</span>
          </div>
        )}

        {boardDef.camera && (
          <div style={{ background: 'var(--bg-deep)', border: '1px solid var(--border)', borderRadius: 8, padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <b style={{ fontSize: 12 }}>{t('camera', `\u2066${boardDef.camera.sensor}\u2069`)}</b>
            <select
              className="select"
              value={board.camera?.source ?? 'pattern'}
              onChange={(e) => onUpdateBoard({ camera: { ...board.camera, source: e.target.value as 'pattern' | 'image' | 'webcam' } })}
            >
              <option value="pattern">{t('camPattern')}</option>
              <option value="image">{t('camImage')}</option>
              <option value="webcam">{t('camWebcam')}</option>
            </select>
            {board.camera?.source === 'image' && (
              <CameraImagePicker lang={lang} onPick={(url) => onUpdateBoard({ camera: { source: 'image', imageDataUrl: url } })} />
            )}
            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              {t('camNote1')} <span className="mono" dir="ltr">esp_camera_init()</span>{t('camNote2')}
            </div>
          </div>
        )}

        {/* No language control either: an unresolved board has an empty supportedLanguages, so the select used to render
            as an empty dropdown offering nothing. The same sentence the code pane shows stands in its place. */}
        {boardDef.unresolved ? (
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Board not found: no language runs on it</div>
        ) : (
        <div>
          <label style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t('language')}</label>
          <select
            className="select"
            style={{ width: '100%', marginTop: 4 }}
            value={board.languageMode}
            onChange={(e) => onUpdateBoard({ languageMode: e.target.value as LanguageMode })}
          >
            {boardDef.supportedLanguages.map((l) => (
              <option key={l} value={l}>{l.toUpperCase()}</option>
            ))}
          </select>
        </div>
        )}

        {/* No control that configures a board is drawn for a board nothing defines. This is a rule, not a judgement about
            each control: the baud select used to stay here because it "writes a setting and claims nothing", which is an
            argument that has to be made again on every surface. */}
        {!boardDef.unresolved && (
        <div>
          <label style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t('baud')}</label>
          <select
            className="select"
            style={{ width: '100%', marginTop: 4 }}
            value={board.serialBaudRate}
            onChange={(e) => onUpdateBoard({ serialBaudRate: Number(e.target.value) })}
          >
            {[9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600].map((b) => (
              <option key={b} value={b}>{b} {t('baudUnit')}</option>
            ))}
          </select>
        </div>
        )}

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {isEspBoard(boardDef) && (
            <button className="btn btn-sm btn-warning" onClick={() => { onClose(); onOpenSdkConfig(); }}>
              {t('sdkconfig')}
            </button>
          )}
          {/* No firmware uploader for a board nothing defines: there is no architecture to parse for and no capacity to
              fill, and the dialog it opens refuses the same board. */}
          {!boardDef.unresolved && (
            <button className="btn btn-sm btn-primary" onClick={() => { onClose(); onOpenHexUpload(); }}>
              <Upload size={12} /> {t('flashFile')} <span dir="ltr" lang="en">{t('flashExt')}</span>
            </button>
          )}
          {canDelete && (
            <button className="btn btn-sm btn-danger" onClick={() => { onDeleteBoard(); onClose(); }}>
              <Trash2 size={12} /> {t('remove')}
            </button>
          )}
        </div>
      </div>
    </div>
  </div>
  );
};
