import React, { useEffect, useRef, useState } from 'react';
import { Hammer, X } from 'lucide-react';
import type { BoardDefinition, FirmwareBinaryInfo } from '../types/circuit';
import { buildToFirmware, consentLines, idf, type IdfBuildResult, type IdfInfo } from '../services/idfClient';

interface Props {
  folder: string;
  boardDef: BoardDefinition;
  onLoad: (info: FirmwareBinaryInfo) => void;
  onClose: () => void;
}

type Step = 'intro' | 'checking' | 'consent' | 'building' | 'done' | 'failed';

/**
 * Build the linked project with the user's own ESP-IDF. Three explicit clicks, none automatic:
 *  1. "Check ESP-IDF" (runs the export script of the folder set in Settings, to read its version),
 *  2. "Build" on the consent screen that shows the folder, version and project (Cancel has focus),
 *  3. "Load into board" after a finished build (the image check runs first; nothing is loaded if it refuses).
 * The consent is asked again for every build. It is never remembered.
 */
export const IdfBuildModal: React.FC<Props> = ({ folder, boardDef, onLoad, onClose }) => {
  const [step, setStep] = useState<Step>('intro');
  const [info, setInfo] = useState<IdfInfo | null>(null);
  const [result, setResult] = useState<IdfBuildResult | null>(null);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (step === 'consent') cancelRef.current?.focus(); }, [step]);

  const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
  const check = async () => {
    setError(''); setStep('checking');
    try { setInfo(await idf.info()); setStep('consent'); } catch (e) { setError(msg(e)); setStep('failed'); }
  };
  const build = async () => {
    if (!info) return;
    setError(''); setStep('building');
    try { setResult(await idf.build(folder, { idfPath: info.idfPath, version: info.version })); setStep('done'); } catch (e) { setError(msg(e)); setStep('failed'); }
  };
  const load = async () => {
    setLoadError('');
    try {
      const r = buildToFirmware(await idf.image(folder), boardDef);
      if (!r.ok) { setLoadError(`Not loaded: ${r.reason}`); return; }
      onLoad(r.info); onClose();
    } catch (e) { setLoadError(`Not loaded: ${msg(e)}`); }
  };
  const close = () => { if (step === 'building') void idf.cancel().catch(() => undefined); onClose(); };

  return (
    <div className="modal-backdrop" onClick={close}>
      <div className="modal-card" role="dialog" aria-modal="true" aria-label="Build with ESP-IDF" style={{ maxWidth: 620 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}><Hammer size={16} color="var(--accent)" /> Build with your ESP-IDF</div>
          <button className="btn btn-sm" onClick={close}><X size={14} /> Close</button>
        </div>
        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 12.5, lineHeight: 1.5 }}>
          {step === 'intro' && (
            <>
              <div>This builds <b className="mono">{folder}</b> with the ESP-IDF you installed and chose in Toolchain settings. Nothing is downloaded and nothing starts until you confirm.</div>
              <div style={{ color: 'var(--text-muted)' }}>The next step runs that folder's export script to read its version.</div>
              <div><button className="btn btn-sm btn-primary" onClick={() => void check()}>Check ESP-IDF</button></div>
            </>
          )}
          {step === 'checking' && <div>Checking ESP-IDF…</div>}
          {step === 'consent' && info && (
            <>
              <div style={{ fontWeight: 700 }}>Confirm this build</div>
              <div className="mono" style={{ fontSize: 11.5, wordBreak: 'break-all', background: 'var(--bg-elevated, transparent)', padding: 8, border: '1px solid var(--border)', borderRadius: 6 }}>
                {consentLines(info, folder).map((l) => <div key={l}>{l}</div>)}
              </div>
              <div style={{ color: 'var(--warning-fg, var(--text-muted))' }}>Building runs this project's CMake files and component scripts with your user account's rights. Only build projects you trust. This is not a sandbox.</div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button ref={cancelRef} className="btn btn-sm" onClick={close}>Cancel</button>
                <button className="btn btn-sm btn-primary" onClick={() => void build()}>Build</button>
              </div>
            </>
          )}
          {step === 'building' && <div>Building… This can take several minutes. Close this window to cancel.</div>}
          {step === 'done' && result && (
            <>
              <div style={{ color: 'var(--syn-ok)', fontWeight: 700 }}>Build finished.</div>
              <pre className="mono" style={{ maxHeight: 180, overflow: 'auto', fontSize: 11, margin: 0 }}>{result.log.split('\n').slice(-12).join('\n')}</pre>
              <div style={{ color: 'var(--text-muted)' }}>Loading puts the built flash image on the active board, the same as dropping a .bin file. The emulator runs it as it is; how close the run is to real hardware follows the board's accuracy label, and nothing here was checked on a real board.</div>
              {loadError && <div style={{ color: 'var(--syn-err)' }}>{loadError}</div>}
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn btn-sm" onClick={close}>Not now</button>
                <button className="btn btn-sm btn-primary" onClick={() => void load()}>Load into board</button>
              </div>
            </>
          )}
          {step === 'failed' && (
            <>
              <div style={{ color: 'var(--syn-err)', whiteSpace: 'pre-wrap' }}>{error}</div>
              <div><button className="btn btn-sm" onClick={() => setStep('intro')}>Back</button></div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
