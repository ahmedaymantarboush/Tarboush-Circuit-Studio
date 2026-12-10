import React, { useMemo, useState } from 'react';
import { CheckCircle2, Cpu, Download, FileCode2, Upload, X, AlertTriangle } from 'lucide-react';
import type { BoardDefinition, FirmwareBinaryInfo, TcsBoard } from '../types/circuit';
import {
  autoParseFirmwareBytes,
  disassembleImage,
  getBuiltInSampleHexFiles,
  parseIntelHex,
  parseRawBinary,
  type ParsedHexResult,
} from '../simulation/firmwareParsers';
import { isEsp32Family, validateEsp32Image } from '../simulation/esp32sim/engineSelect';
import type { SampleHexEntry } from '../simulation/firmwareParsers';
import { makeHexUpload, hexRefusalReason, hexSampleDescription } from '../services/hexUploadStrings';
import { unknownBoardKindMessage } from '../catalog/mcuCatalog';

/** A sample's bytes, whichever container it ships in: .hex text, or a .bin image. */
const sampleInfo = (s: SampleHexEntry): ParsedHexResult =>
  s.binBytes ? parseRawBinary(new Uint8Array(s.binBytes), s.fileName) : parseIntelHex(s.hexText, s.fileName);

/**
 * Is this sample meant for this board at all? The sample says which chips it was written for; a board it was never
 * written for is not listed, rather than listed and then refused. Read from the sample's own targetArch and boardHint,
 * so a new sample is covered by its own data and not by a list here.
 */
const intendedFor = (s: SampleHexEntry, def: BoardDefinition): boolean => {
  const tokens = s.boardHint.split('/').map((t) => t.trim()).filter(Boolean);
  // A hint that names board kinds (they carry a dash: esp32-s3, arduino-uno) is authoritative: a board whose kind is
  // not named is not the board the sample was written for, even when the arch family matches. A hint with no kind in it
  // falls back to the family, so a sample that only says what family it is still reaches that family.
  if (tokens.some((t) => t.includes('-'))) return tokens.includes(def.kind);
  return s.targetArch === 'all' || s.targetArch === def.family;
};

interface Props {
  board: TcsBoard;
  boardDef: BoardDefinition;
  onFlashFirmware: (boardId: string, info: FirmwareBinaryInfo) => void;
  onClose: () => void;
  /** The UI language, for the dialog's own words. English when not given. */
  lang?: string;
}

export const HexUploadModal: React.FC<Props> = ({
  board,
  boardDef,
  onFlashFirmware,
  onClose,
  lang,
}) => {
  const hx = makeHexUpload(lang);
  const samples = useMemo(() => getBuiltInSampleHexFiles(), []);
  /**
   * A sample is offered only when the board's own validator accepts it, so a sample can never be listed and then
   * refused on load. The ones that are meant for this board but do not pass are shown with the validator's own words,
   * where the user is, instead of in a tooltip or nowhere.
   */
  const sampleFit = useMemo(() => samples.filter((s) => intendedFor(s, boardDef)).map((s) => {
    const none = { why: null as string | null, code: undefined as string | undefined, params: undefined as Record<string, string | number> | undefined };
    if (!isEsp32Family(boardDef)) return { s, ...none };
    const v = validateEsp32Image(sampleInfo(s).info, boardDef);
    // the validator's code and params travel with its sentence, so this line can word the clause like the refusal box does
    return v.ok ? { s, ...none } : { s, why: v.reason, code: v.code, params: v.params };
  }), [samples, boardDef]);
  const offered = sampleFit.filter((f) => f.why === null).map((f) => f.s);
  const refused = sampleFit.filter((f) => f.why !== null);
  const [hexText, setHexText] = useState(board.firmwareBinary?.rawText ?? offered[0]?.hexText ?? '');
  const [parsed, setParsed] = useState<ParsedHexResult | null>(() =>
    board.firmwareBinary
      ? { valid: board.firmwareBinary.checksumValid, errors: [], info: board.firmwareBinary }
      : offered[0] ? sampleInfo(offered[0]) : null
  );

  // The board's own validator, run on the bytes just loaded, so a refusal is said here - next to the file, before anything
  // is flashed. Without it the panel parsed the image, showed its dump and disassembly, flashed it, and the first word about
  // the refusal was a notice in the Logic tab after Compile & Run, a tab the user may not have open.
  const [loadedByUser, setLoadedByUser] = useState(false);
  const loadCheck = useMemo(() => {
    if (!parsed?.info) return null;
    if (!loadedByUser && !board.firmwareBinary) return null; // the sample the dialog opened with is not an image the user loaded
    return isEsp32Family(boardDef) ? validateEsp32Image(parsed.info, boardDef) : null;
  }, [parsed, boardDef, loadedByUser, board.firmwareBinary]);
  const loadRefused = loadCheck && !loadCheck.ok ? hexRefusalReason(lang, loadCheck.code, loadCheck.params, loadCheck.reason) : null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buf = new Uint8Array(await file.arrayBuffer());
    const res = autoParseFirmwareBytes(buf, file.name);
    setLoadedByUser(true);
    setParsed(res);
    if (res.info.rawText) setHexText(res.info.rawText);
  };

  const handleParseText = (text: string) => {
    setHexText(text);
    const res = parseIntelHex(text, 'custom_paste.hex');
    setLoadedByUser(true);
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

  // A board nothing defines cannot take firmware: nothing says what architecture to parse the image for, what capacity to
  // fill or what toolchain to speak to. Reaching this dialog another way used to present a drop zone, a sample list and a
  // "Flash Firmware to <kind>" button. It says the same sentence the rest of the app shows and offers no file input.
  if (boardDef.unresolved) {
    return (
      <div className="modal-backdrop" onClick={onClose}>
        <div className="modal-card" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
          <div className="modal-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, fontWeight: 700, fontSize: 14 }}>
              <FileCode2 size={17} color="#c084fc" />
              <span style={{ minWidth: 0 }}>{hx('title')} <span style={{ whiteSpace: 'nowrap' }}>— <span dir="ltr">{boardDef.shortName}</span></span></span>
            </div>
            <button className="btn btn-sm" onClick={onClose}>
              <X size={14} /> {hx('close')}
            </button>
          </div>
          <div className="modal-body">
            <div style={{ fontSize: 12.5, lineHeight: 1.55 }}>{unknownBoardKindMessage(boardDef.kind)}</div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 920 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          {/* The header wraps between its pieces, never inside the board name: at phone width the name used to break at its
              hyphen as "ESP32-/C3", which reads as a typo in the product name at the top of the dialog. */}
          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, minWidth: 0, fontWeight: 700, fontSize: 14 }}>
            <FileCode2 size={17} color="#c084fc" />
            <span style={{ minWidth: 0 }}>{hx('title')} <span style={{ whiteSpace: 'nowrap' }}>— <span dir="ltr">{boardDef.shortName}</span></span></span>
          </div>
          <button className="btn btn-sm" onClick={onClose}>
            <X size={14} /> {hx('close')}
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
              <div style={{ fontWeight: 600 }}>{hx('dropTitle')}</div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                {hx('dropHint')}
              </div>
              <input
                type="file"
                accept=".hex,.ihex,.bin,.uf2,.elf"
                hidden
                onChange={handleFileChange}
              />
            </label>

            {loadRefused && (
              <div
                data-testid="image-refusal"
                style={{
                  fontSize: 11.5,
                  lineHeight: 1.5,
                  color: 'var(--text-primary)',
                  background: 'color-mix(in srgb, var(--warning-fg, #f0a) 12%, transparent)',
                  borderLeft: '2px solid var(--warning-fg, var(--border-bright))',
                  borderRadius: 6,
                  padding: '7px 9px',
                }}
              >
                <b>{hx('refusalTitle', boardDef.shortName)}</b> {loadRefused}
              </div>
            )}

            <div>
              <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-muted)', marginBottom: 6 }}>
                {hx('samplesTitle')}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5, maxHeight: 165, overflowY: 'auto' }}>
                {offered.length === 0 && (
                  <div data-testid="no-sample-for-board" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                    {isEsp32Family(boardDef)
                      ? hx('noSampleEsp32', boardDef.shortName)
                      : hx('noSampleOther', boardDef.shortName)}
                  </div>
                )}
                {offered.map((s) => (
                  <button
                    key={s.id}
                    className="btn btn-sm"
                    style={{ justifyContent: 'space-between', textAlign: 'left', padding: '6px 9px' }}
                    onClick={() => {
                      setHexText(s.hexText);
                      setParsed(sampleInfo(s));
                    }}
                  >
                    <span>
                      <b>{s.name}</b>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{hexSampleDescription(lang, s.id, s.description)}</div>
                    </span>
                    <span className="chip">{s.targetArch}</span>
                  </button>
                ))}
                {refused.map(({ s, why, code, params }) => (
                  <div key={s.id} data-testid="sample-refusal" style={{ fontSize: 11.5, color: 'var(--text-muted)', borderLeft: '2px solid var(--warning-fg, var(--border-bright))', paddingLeft: 8 }}>
                    {hx('sampleRefused', s.name, boardDef.shortName, hexRefusalReason(lang, code, params, why ?? ''))}
                  </div>
                ))}
              </div>
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-muted)' }}>
                  {hx('pasteTitle')}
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
                    <Download size={11} /> {hx('saveHex')}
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
                  border: `1px solid ${parsed.valid ? (loadRefused ? '#f59e0b' : '#22c55e') : '#ef4444'}`,
                  borderRadius: 9,
                  padding: 10,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
                  {parsed.valid && loadRefused ? (
                    <>
                      <AlertTriangle size={15} color="#f59e0b" /> {hx('parsedNotValid', parsed.info.format.toUpperCase())}
                    </>
                  ) : parsed.valid ? (
                    <>
                      <CheckCircle2 size={15} color="#22c55e" /> {hx('validImage', parsed.info.format.toUpperCase())}
                    </>
                  ) : (
                    <>
                      <AlertTriangle size={15} color="#ef4444" /> {hx('validationErrors', parsed.errors.length)}
                    </>
                  )}
                </div>
                {parsed.errors.length > 0 && (
                  <div style={{ fontSize: 11, color: '#fca5a5', marginTop: 4 }}>{parsed.errors[0]}</div>
                )}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginTop: 8, fontSize: 11.5 }}>
                  <div>{hx('sizeLabel')} <b>{hx('sizeValue', parsed.info.totalBytes)}</b></div>
                  <div>{hx('baseLabel')} <b className="mono" dir="ltr">0x{parsed.info.baseAddress.toString(16).padStart(8, '0')}</b></div>
                  <div>{hx('entryLabel')} <b className="mono" dir="ltr">0x{parsed.info.entryPoint.toString(16).padStart(8, '0')}</b></div>
                  <div>{hx('targetLabel')} <b dir="ltr">{parsed.info.archHint}</b></div>
                </div>
              </div>
            )}

            <div>
              <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-muted)', marginBottom: 4 }}>
                {hx('dumpTitle')}
              </div>
              <pre
                className="mono"
                style={{
                  margin: 0,
                  background: 'var(--code-bg)',
                  border: '1px solid var(--border)',
                  borderRadius: 7,
                  padding: 8,
                  fontSize: 11,
                  maxHeight: 120,
                  overflow: 'auto',
                  color: '#93c5fd',
                }}
              >
                {hexDumpPreview || hx('noBytes')}
              </pre>
            </div>

            <div>
              <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-muted)', marginBottom: 4 }}>
                {hx('disasmTitle', boardDef.familyLabel)}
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
              // A refusal is not a success: the button keeps the danger colour while it is disabled for one, so the colour and
              // the label say the same thing. The global .btn:disabled rule only dims a button and is left alone on purpose -
              // greying every disabled button in the app is a sweep that needs its own row.
              className={loadRefused ? 'btn btn-warning' : 'btn btn-success'}
              disabled={!parsed || !parsed.valid || loadRefused !== null}
              title={loadRefused ? hx('cannotFlashTitle') : undefined}
              style={{ justifyContent: 'center', padding: '9px 14px', fontSize: 13 }}
              onClick={() => {
                if (parsed?.valid && !loadRefused) {
                  onFlashFirmware(board.id, parsed.info);
                  onClose();
                }
              }}
            >
              <Cpu size={15} /> {loadRefused ? hx('cannotFlash', boardDef.shortName) : hx('flashBtn', boardDef.shortName)}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
