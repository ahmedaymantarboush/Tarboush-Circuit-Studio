import React, { useEffect, useMemo, useState } from 'react';
import { Cpu, FileCode2, Hammer, Upload, X } from 'lucide-react';
import type { BoardDefinition, FirmwareBinaryInfo } from '../types/circuit';
import { studioCall } from '../services/studioBackend';
import { parseIntelHex } from '../simulation/firmwareParsers';
import { makePK } from '../services/modalStrings';
import { ErrorLine } from './ErrorLine';
import { isAr } from '../services/uiLang';

interface Props {
  lang?: string;
  boardDef: BoardDefinition;
  onLoad: (info: FirmwareBinaryInfo) => void;
  onOpenToolchain?: () => void;
  onClose: () => void;
}

interface ArduinoInfo {
  found: boolean;
  path?: string;
  version?: string;
  cores?: { id: string; version: string; name: string }[];
  message?: string | null;
  install?: { tool: string; url: string; steps: string[] };
}
interface Board { fqbn: string; name: string }
interface Diagnostic { file: string; line: number; column: number | null; severity: string; message: string }
interface BuildResult {
  ok: boolean;
  reason?: string;
  log: string;
  diagnostics: Diagnostic[];
  hex?: { fileName: string; size: number; sha256: string; bytesBase64: string };
  sizeLine?: string | null;
}

/** The board the circuit has, as an FQBN the installed cores can build. Falls back to the first board the toolchain lists. */
const fqbnFor = (def: BoardDefinition, boards: Board[]): string => {
  const byKind: Record<string, string> = {
    'arduino-uno': 'arduino:avr:uno',
    'arduino-nano': 'arduino:avr:nano',
    'arduino-mega': 'arduino:avr:mega',
    'arduino-leonardo': 'arduino:avr:leonardo',
    'arduino-micro': 'arduino:avr:micro',
  };
  const want = byKind[def.kind];
  if (want && boards.some((b) => b.fqbn === want)) return want;
  return boards[0]?.fqbn ?? '';
};

const TEMPLATE = `void setup() {
  pinMode(13, OUTPUT);
}

void loop() {
  digitalWrite(13, HIGH);
  delay(500);
  digitalWrite(13, LOW);
  delay(500);
}
`;

/**
 * Build a sketch (.ino) with the user's own arduino-cli and load the hex it produces. Nothing is downloaded: the
 * toolchain the user already installed is what compiles, and when it is not installed the panel says so with the
 * install steps instead of offering a button that fails. The compiler's own errors are shown as it printed them.
 */
export const ArduinoBuildModal: React.FC<Props> = ({ boardDef, onLoad, onOpenToolchain, onClose, lang }) => {
  const pk = makePK(lang);
  const rtl = isAr(lang);
  const [info, setInfo] = useState<ArduinoInfo | null>(null);
  const [boards, setBoards] = useState<Board[]>([]);
  const [fqbn, setFqbn] = useState('');
  const [sketchName, setSketchName] = useState('Blink.ino');
  const [sketchText, setSketchText] = useState(TEMPLATE);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<BuildResult | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const i = await studioCall<ArduinoInfo>('GET', '/arduino/info');
        if (!live) return;
        setInfo(i);
        if (!i.found) return;
        const b = await studioCall<{ boards: Board[] }>('GET', '/arduino/boards');
        if (!live) return;
        setBoards(b.boards);
        setFqbn((cur) => cur || fqbnFor(boardDef, b.boards));
      } catch (e) {
        if (live) setError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      live = false;
    };
  }, [boardDef]);

  const canBuild = useMemo(() => Boolean(info?.found && fqbn && sketchText.trim() && !busy), [info, fqbn, sketchText, busy]);

  const build = async () => {
    setError('');
    setResult(null);
    setBusy(true);
    try {
      const r = await studioCall<BuildResult>('POST', '/arduino/build', { fqbn, sketchName, sketchText });
      setResult(r);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const load = () => {
    if (!result?.hex) return;
    // base64 from the backend, decoded without Buffer (this is browser code)
    const binary = atob(result.hex.bytesBase64);
    const text = new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
    const parsed = parseIntelHex(text, result.hex.fileName);
    if (!parsed.valid || !parsed.info) {
      setError(`The hex came back and could not be read: ${parsed.errors[0] ?? 'unknown format'}`);
      return;
    }
    onLoad(parsed.info);
    onClose();
  };

  const pickFile = async (f: File | undefined) => {
    if (!f) return;
    setSketchName(f.name.endsWith('.ino') ? f.name : `${f.name}.ino`);
    setSketchText(await f.text());
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 860 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
            <Hammer size={16} color="var(--accent)" /> {pk('ardTitle', boardDef.shortName)}
          </div>
          <button className="btn btn-sm" onClick={onClose}><X size={14} /></button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {error && <ErrorLine testId="arduino-error" style={{ fontSize: 12.5 }}>{error}</ErrorLine>}

          {info && !info.found && (
            <div data-testid="arduino-missing" style={{ border: '1px solid var(--border)', borderRadius: 9, padding: 10, fontSize: 12.5, lineHeight: 1.6 }}>
              <b>{pk('ardMissing')}</b>
              {/* the steps below carry the same guidance; printing info.message here repeated all three */}
              <ol style={{ margin: '6px 0 0 18px', padding: 0, color: 'var(--text-muted)' }}>
                {info.install?.steps.map((s) => <li key={s}>{s}</li>)}
              </ol>
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                {onOpenToolchain && <button className="btn btn-sm" onClick={onOpenToolchain}>{pk('ardToolchainSettings')}</button>}
                <a className="btn btn-sm" href={info.install?.url} target="_blank" rel="noreferrer">{pk('ardInstallPage')}</a>
              </div>
            </div>
          )}

          {info?.found && (
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 12 }}>
              {/* each pair is its own LTR run: in an RTL panel the bidi algorithm otherwise flips the label and the value
                  and the line reads "arduino:avr :Cores 1.6.0 :Toolchain" */}
              <span dir={rtl ? undefined : 'ltr'} style={{ display: 'inline-flex', gap: 4 }}>
                <span style={{ color: 'var(--text-muted)' }}>{pk('ardToolchainLabel')}</span>
                <span className="mono">{info.version}</span>
              </span>
              <span dir={rtl ? undefined : 'ltr'} style={{ display: 'inline-flex', gap: 4 }}>
                <span style={{ color: 'var(--text-muted)' }}>{pk('ardCoresLabel')}</span>
                <span className="mono">{info.cores?.map((c) => c.id).join(', ') || pk('ardNone')}</span>
              </span>
            </div>
          )}
          {info?.found && info.message && (
            <div data-testid="arduino-no-core" style={{ color: 'var(--syn-warn)', fontSize: 12.5 }}>{info.message}</div>
          )}

          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
            <span style={{ color: 'var(--text-muted)' }}>{pk('ardBoard')}</span>
            <select className="input" aria-label={pk('ardBoard')} value={fqbn} onChange={(e) => setFqbn(e.target.value)} disabled={!boards.length}>
              {boards.length === 0 && <option value="">{pk('ardNoBoard')}</option>}
              {boards.map((b) => <option key={b.fqbn} value={b.fqbn}>{b.name} ({b.fqbn})</option>)}
            </select>
          </label>

          <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12 }}>
            <label className="btn btn-sm" style={{ cursor: 'pointer' }}>
              <Upload size={13} /> {pk('ardLoadIno')}
              <input type="file" accept=".ino" hidden aria-label={pk('ardSketchFile')} onChange={(e) => void pickFile(e.target.files?.[0])} />
            </label>
            <span className="mono">{sketchName}</span>
          </div>

          <textarea
            className="input mono"
            aria-label={pk('ardSketchSource')}
            rows={10}
            value={sketchText}
            onChange={(e) => setSketchText(e.target.value)}
            style={{ fontSize: 11.5 }}
          />

          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button className="btn btn-sm btn-primary" data-testid="arduino-build" disabled={!canBuild} onClick={() => void build()}>
              <Hammer size={13} /> {busy ? pk('ardBuilding') : pk('ardBuild')}
            </button>
            {!info?.found && <span data-testid="arduino-build-reason" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{pk('ardCannotBuild')}</span>}
            {result?.ok && (
              <button className="btn btn-sm btn-success" data-testid="arduino-load" onClick={load}>
                <Cpu size={13} /> {pk('ardLoadInto', boardDef.shortName)}
              </button>
            )}
          </div>

          {result && (
            <div data-testid="arduino-result" style={{ fontSize: 12 }}>
              {result.ok && result.hex && (
                <div style={{ color: 'var(--syn-ok)' }}>
                  <FileCode2 size={13} /> {result.hex.fileName}, {result.hex.size} bytes, sha256 {result.hex.sha256.slice(0, 12)}…
                  {/* the log below already carries the "Sketch uses" line; printing it twice was noise */}
                </div>
              )}
              {!result.ok && (
                <div style={{ color: 'var(--syn-err)' }}>
                  {result.reason === 'no-hex' ? pk('ardNoHex') : pk('ardBuildFailed')}
                </div>
              )}
              {result.diagnostics.length > 0 && (
                <ul data-testid="arduino-diagnostics" style={{ margin: '6px 0 0 16px', padding: 0, color: 'var(--syn-err)' }}>
                  {result.diagnostics.map((d, i) => (
                    <li key={`${d.file}:${d.line}:${i}`} className="mono" style={{ fontSize: 11.5 }}>
                      {d.file}:{d.line}{d.column ? `:${d.column}` : ''} {d.severity}: {d.message}
                    </li>
                  ))}
                </ul>
              )}
              <pre className="mono" style={{ margin: '6px 0 0', maxHeight: 160, overflow: 'auto', fontSize: 11, background: 'var(--code-bg)', border: '1px solid var(--border)', borderRadius: 7, padding: 8 }}>
                {result.log}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
