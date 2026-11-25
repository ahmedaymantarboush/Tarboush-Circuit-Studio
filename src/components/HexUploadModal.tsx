import React, { useMemo, useState } from 'react';
import { CheckCircle2, Cpu, Download, FileCode2, Upload, X, AlertTriangle } from 'lucide-react';
import type { BoardDefinition, FirmwareBinaryInfo, TcsBoard } from '../types/circuit';
import {
  autoParseFirmwareBytes,
  disassembleImage,
  getBuiltInSampleHexFiles,
  parseIntelHex,
  type ParsedHexResult,
} from '../simulation/firmwareParsers';

interface Props {
  board: TcsBoard;
  boardDef: BoardDefinition;
  onFlashFirmware: (boardId: string, info: FirmwareBinaryInfo) => void;
  onClose: () => void;
}

export const HexUploadModal: React.FC<Props> = ({
  board,
  boardDef,
  onFlashFirmware,
  onClose,
}) => {
  const samples = useMemo(() => getBuiltInSampleHexFiles(), []);
  const [hexText, setHexText] = useState(board.firmwareBinary?.rawText ?? samples[0].hexText);
  const [parsed, setParsed] = useState<ParsedHexResult | null>(() =>
    board.firmwareBinary
      ? { valid: board.firmwareBinary.checksumValid, errors: [], info: board.firmwareBinary }
      : parseIntelHex(samples[0].hexText, samples[0].fileName)
  );

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buf = new Uint8Array(await file.arrayBuffer());
    const res = autoParseFirmwareBytes(buf, file.name);
    setParsed(res);
    if (res.info.rawText) setHexText(res.info.rawText);
  };

  const handleParseText = (text: string) => {
    setHexText(text);
    const res = parseIntelHex(text, 'custom_paste.hex');
    setParsed(res);
  };

  const disasm = useMemo(() => {
    if (!parsed?.info) return [];
    return disassembleImage(parsed.info, boardDef.family, 32);
  }, [parsed, boardDef.family]);

  const hexDumpPreview = useMemo(() => {
    if (!parsed?.info?.bytes?.length) return '';
    const rows: string[] = [];
    const bytes = parsed.info.bytes.slice(0, 128);
    for (let i = 0; i < bytes.length; i += 16) {
      const addr = (parsed.info.baseAddress + i).toString(16).padStart(8, '0');
      const slice = bytes.slice(i, i + 16);
      const hex = slice.map((b) => b.toString(16).padStart(2, '0')).join(' ');
      const ascii = slice.map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : '.')).join('');
      rows.push(`${addr}: ${hex.padEnd(48, ' ')} |${ascii}|`);
    }
    return rows.join('\n');
  }, [parsed]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 920 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 14 }}>
            <FileCode2 size={17} color="#c084fc" />
            Direct .HEX / .BIN / .UF2 / .ELF Firmware Uploader — {boardDef.shortName}
          </div>
          <button className="btn btn-sm" onClick={onClose}>
            <X size={14} /> Close
          </button>
        </div>

        <div className="modal-body resp-modal-split">
          {/* Left: File Picker + Samples + Raw HEX Input */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <label
              style={{
                border: '2px dashed var(--border-bright)',
                borderRadius: 10,
                padding: 16,
                textAlign: 'center',
                cursor: 'pointer',
                background: 'color-mix(in srgb, var(--bg-panel) 70%, transparent)',
              }}
            >
              <Upload size={22} color="#FF9852" style={{ marginBottom: 4 }} />
              <div style={{ fontWeight: 600 }}>Click to select .HEX, .BIN, .UF2, or .ELF file</div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                Supports ATmega/ATtiny (avr8js), RP2040/STM32 (ARM Thumb), and ESP32/C3/S3
              </div>
              <input
                type="file"
                accept=".hex,.ihex,.bin,.uf2,.elf"
                hidden
                onChange={handleFileChange}
              />
            </label>

            <div>
              <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-muted)', marginBottom: 6 }}>
                1-Click Built-in Verified .HEX Sample Binaries
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5, maxHeight: 165, overflowY: 'auto' }}>
                {samples.map((s) => (
                  <button
                    key={s.id}
                    className="btn btn-sm"
                    style={{ justifyContent: 'space-between', textAlign: 'left', padding: '6px 9px' }}
                    onClick={() => {
                      setHexText(s.hexText);
                      setParsed(parseIntelHex(s.hexText, s.fileName));
                    }}
                  >
                    <span>
                      <b>{s.name}</b>
                      <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>{s.description}</div>
                    </span>
                    <span className="chip">{s.targetArch}</span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-muted)' }}>
                  Intel HEX Editor / Paste
                </span>
                {parsed?.info.rawText && (
                  <button
                    className="btn btn-sm"
                    onClick={() => {
                      const blob = new Blob([hexText], { type: 'text/plain' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = parsed.info.fileName || 'firmware.hex';
                      a.click();
                      URL.revokeObjectURL(url);
                    }}
                  >
                    <Download size={11} /> Save .HEX
                  </button>
                )}
              </div>
              <textarea
                className="input mono"
                rows={7}
                value={hexText}
                onChange={(e) => handleParseText(e.target.value)}
                style={{ fontSize: 11 }}
              />
            </div>
          </div>

          {/* Right: Checksum Validation + Memory Map + Disassembly */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {parsed && (
              <div
                style={{
                  background: 'var(--bg-elevated)',
                  border: `1px solid ${parsed.valid ? '#22c55e' : '#ef4444'}`,
                  borderRadius: 9,
                  padding: 10,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
                  {parsed.valid ? (
                    <>
                      <CheckCircle2 size={15} color="#22c55e" /> Valid Firmware Image ({parsed.info.format.toUpperCase()})
                    </>
                  ) : (
                    <>
                      <AlertTriangle size={15} color="#ef4444" /> Validation Errors ({parsed.errors.length})
                    </>
                  )}
                </div>
                {parsed.errors.length > 0 && (
                  <div style={{ fontSize: 11, color: '#fca5a5', marginTop: 4 }}>{parsed.errors[0]}</div>
                )}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginTop: 8, fontSize: 11.5 }}>
                  <div>Size: <b>{parsed.info.totalBytes} bytes</b></div>
                  <div>Base: <b className="mono">0x{parsed.info.baseAddress.toString(16).padStart(8, '0')}</b></div>
                  <div>Entry: <b className="mono">0x{parsed.info.entryPoint.toString(16).padStart(8, '0')}</b></div>
                  <div>Target: <b>{parsed.info.archHint}</b></div>
                </div>
              </div>
            )}

            <div>
              <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-muted)', marginBottom: 4 }}>
                Flash Memory Hex Dump
              </div>
              <pre
                className="mono"
                style={{
                  margin: 0,
                  background: 'var(--code-bg)',
                  border: '1px solid var(--border)',
                  borderRadius: 7,
                  padding: 8,
                  fontSize: 10.5,
                  maxHeight: 120,
                  overflow: 'auto',
                  color: '#93c5fd',
                }}
              >
                {hexDumpPreview || 'No binary bytes loaded.'}
              </pre>
            </div>

            <div>
              <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-muted)', marginBottom: 4 }}>
                Decoded Instruction Disassembly ({boardDef.familyLabel})
              </div>
              <div
                className="mono"
                style={{
                  background: 'var(--code-bg)',
                  border: '1px solid var(--border)',
                  borderRadius: 7,
                  padding: 8,
                  fontSize: 11,
                  maxHeight: 150,
                  overflowY: 'auto',
                }}
              >
                {disasm.map((d, i) => (
                  <div key={i} style={{ display: 'grid', gridTemplateColumns: '86px 96px 1fr', gap: 8 }}>
                    <span style={{ color: 'var(--text-faint)' }}>{d.address}</span>
                    <span style={{ color: 'var(--text-muted)' }}>{d.bytesHex}</span>
                    <span style={{ color: 'var(--syn-ok)' }}>{d.mnemonic}</span>
                  </div>
                ))}
              </div>
            </div>

            <button
              className="btn btn-success"
              disabled={!parsed || !parsed.valid}
              style={{ justifyContent: 'center', padding: '9px 14px', fontSize: 13 }}
              onClick={() => {
                if (parsed?.valid) {
                  onFlashFirmware(board.id, parsed.info);
                  onClose();
                }
              }}
            >
              <Cpu size={15} /> Flash Firmware to {boardDef.shortName} & Switch to HEX Mode
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
