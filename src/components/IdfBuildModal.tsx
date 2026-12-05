import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Hammer, X } from 'lucide-react';
import type { BoardDefinition, FirmwareBinaryInfo } from '../types/circuit';
import { buildToFirmware, consentLines, idf, type IdfInfo, type IdfTarget } from '../services/idfClient';
import { POLL_MS, applyProgress, initialStream, isTerminal, runningLine, stateLine, withFullLog, type StreamState } from '../services/idfStream';
import { rememberPath, rememberSession, rememberedPath, rememberedSession, targetKey } from '../services/idfSessions';

interface Props {
  folder: string;
  boardDef: BoardDefinition;
  onLoad: (info: FirmwareBinaryInfo) => void;
  onClose: () => void;
}

type Step = 'intro' | 'checking' | 'consent' | 'run';

/**
 * Build the linked project with the user's own ESP-IDF, or a folder they point at on this machine. Three explicit clicks, none
 * automatic: Check ESP-IDF (runs the export script to read the version), Build on the consent screen that shows the folder,
 * version and project, then Load into board after a finished build.
 *
 * The build itself streams: the panel polls the session from the offset it was last given, so output appears as it is printed and
 * a reconnect resumes instead of losing the middle. Closing the panel does not cancel and does not lose anything: the session id is
 * remembered per folder, and reopening reads that build's log back. Cancel is its own button, and the end of a build is stated in
 * words, with killed kept apart from failed.
 */
export const IdfBuildModal: React.FC<Props> = ({ folder, boardDef, onLoad, onClose }) => {
  const [step, setStep] = useState<Step>('intro');
  const [info, setInfo] = useState<IdfInfo | null>(null);
  const [extPath, setExtPath] = useState<string>(() => rememberedPath());
  const [session, setSession] = useState<string | null>(null);
  const [stream, setStream] = useState<StreamState>(initialStream);
  const [error, setError] = useState('');
  const [pollNote, setPollNote] = useState('');
  const [loadError, setLoadError] = useState('');
  const streamRef = useRef(stream);
  const logRef = useRef<HTMLPreElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (step === 'consent') cancelRef.current?.focus(); }, [step]);

  const typed = extPath.trim();
  const target: IdfTarget = useMemo(() => (typed ? { folderPath: typed } : { folder }), [typed, folder]);
  const shownPath = typed || folder;
  const key = targetKey(target);

  const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

  // Reopening the panel reads the log of the build this folder last ran, rather than starting blank. Read-only: nothing runs.
  useEffect(() => {
    const remembered = rememberedSession(targetKey(typed ? { folderPath: typed } : { folder }));
    if (!remembered) return;
    let dead = false;
    void (async () => {
      try {
        const log = await idf.log(remembered);
        if (dead || !log) return;
        if (!log.log && (log.state ?? 'unknown') === 'unknown') return;
        const s = withFullLog({ ...initialStream(), elapsedMs: null }, log);
        streamRef.current = s;
        setStream(s);
        setSession(remembered);
        setStep('run');
      } catch {
        /* nothing to show: the panel starts fresh */
      }
    })();
    return () => { dead = true; };
    // Once, on open: the folder it opened with is the one whose session it shows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Poll the session from the offset we are at. The first tick is immediate so output moves from the first slice; after that it is
  // POLL_MS apart, and a dropped poll is retried rather than treated as a failed build.
  useEffect(() => {
    if (step !== 'run' || !session) return;
    if (isTerminal(streamRef.current.state)) return;
    let dead = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      if (dead) return;
      try {
        const p = await idf.progress(session, streamRef.current.offset);
        if (dead) return;
        let s = applyProgress(streamRef.current, p);
        if (s.needsFullLog) {
          const full = await idf.log(session);
          if (dead) return;
          s = withFullLog(s, full);
        }
        streamRef.current = s;
        setStream(s);
        setPollNote('');
        if (isTerminal(s.state)) return;
      } catch {
        if (dead) return;
        setPollNote('Lost contact with the build for a moment. Still trying.');
      }
      timer = setTimeout(() => void tick(), POLL_MS);
    };
    void tick();
    return () => { dead = true; if (timer) clearTimeout(timer); };
  }, [step, session]);

  // Follow the output: the newest line stays in view as the build prints.
  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [stream.text]);

  const check = async () => {
    setError(''); setStep('checking');
    try { setInfo(await idf.info()); setStep('consent'); } catch (e) { setError(msg(e)); setStep('intro'); }
  };

  const build = async () => {
    if (!info) return;
    setError(''); setPollNote(''); setLoadError(''); setSession(null);
    const fresh = initialStream();
    streamRef.current = fresh;
    setStream(fresh);
    setStep('run');
    try {
      const started = await idf.start(target, { idfPath: info.idfPath, version: info.version });
      rememberSession(key, started.sessionId);
      if (typed) rememberPath(typed);
      setSession(started.sessionId);
    } catch (e) {
      setError(msg(e));
    }
  };

  const cancel = async () => {
    if (!session) return;
    try { await idf.cancel(session); } catch (e) { setPollNote(msg(e)); }
  };

  const load = async () => {
    setLoadError('');
    try {
      const r = buildToFirmware(await idf.image(target), boardDef);
      if (!r.ok) { setLoadError(`Not loaded: ${r.reason}`); return; }
      onLoad(r.info); onClose();
    } catch (e) { setLoadError(`Not loaded: ${msg(e)}`); }
  };

  const running = step === 'run' && !error && !isTerminal(stream.state);
  const finishedOk = step === 'run' && !error && stream.state === 'ok';

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" role="dialog" aria-modal="true" aria-label="Build with ESP-IDF" style={{ maxWidth: 680 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}><Hammer size={16} color="var(--accent)" /> Build with your ESP-IDF</div>
          <button className="btn btn-sm" onClick={onClose}><X size={14} /> Close</button>
        </div>
        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 12.5, lineHeight: 1.5 }}>
          {step === 'intro' && (
            <>
              {typed ? (
                <div>This builds the project at <b className="mono">{typed}</b> with the ESP-IDF you installed and chose in Toolchain settings. Nothing is downloaded and nothing starts until you confirm.</div>
              ) : (
                <div>This builds <b>{folder}</b> from this app's Projects folder with the ESP-IDF you installed and chose in Toolchain settings. Nothing is downloaded and nothing starts until you confirm.</div>
              )}
              <div>
                <label htmlFor="idf-ext-path" style={{ display: 'block', fontWeight: 700, marginBottom: 4 }}>Or build a folder on this machine</label>
                <input
                  id="idf-ext-path"
                  className="input mono"
                  style={{ width: '100%', fontSize: 11.5 }}
                  placeholder="/home/you/esp32-project"
                  value={extPath}
                  onChange={(e) => setExtPath(e.target.value)}
                  aria-label="Project folder path"
                />
                <div style={{ color: 'var(--text-muted)', marginTop: 4 }}>
                  An absolute path to an ESP-IDF project that sits outside this app's own folder. A folder inside this app,
                  including anything under its Projects folder, is refused here: it is built by its name above instead, and
                  an absolute path to it cannot be used. It must contain a CMakeLists.txt; the build checks the folder when
                  it starts.
                </div>
              </div>
              <div style={{ color: 'var(--text-muted)' }}>The next step runs that folder's export script to read its version.</div>
              {error && <div style={{ color: 'var(--syn-err)', whiteSpace: 'pre-wrap' }}>{error}</div>}
              <div><button className="btn btn-sm btn-primary" onClick={() => void check()}>Check ESP-IDF</button></div>
            </>
          )}
          {step === 'checking' && <div>Checking ESP-IDF…</div>}
          {step === 'consent' && info && (
            <>
              <div style={{ fontWeight: 700 }}>Confirm this build</div>
              <div className="mono" style={{ fontSize: 11.5, wordBreak: 'break-all', background: 'var(--bg-elevated, transparent)', padding: 8, border: '1px solid var(--border)', borderRadius: 6 }}>
                {consentLines(info, shownPath).map((l) => <div key={l}>{l}</div>)}
              </div>
              <div style={{ color: 'var(--warning-fg, var(--text-muted))' }}>Building runs this project's CMake files and component scripts with your user account's rights. Only build projects you trust. This is not a sandbox.</div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button ref={cancelRef} className="btn btn-sm" onClick={onClose}>Cancel</button>
                <button className="btn btn-sm btn-primary" onClick={() => void build()}>Build</button>
              </div>
            </>
          )}
          {step === 'run' && (
            <>
              {error ? (
                <div style={{ color: 'var(--syn-err)', whiteSpace: 'pre-wrap' }}>{error}</div>
              ) : (
                <>
                  <div data-testid="idf-build-state" style={{ fontWeight: 700, color: running ? 'var(--text)' : stream.state === 'ok' ? 'var(--syn-ok)' : 'var(--syn-err)' }}>
                    {running ? runningLine(stream.elapsedMs, stream.text.length) : stateLine(stream.state, stream.error, stream.elapsedMs)}
                  </div>
                  {pollNote && <div style={{ color: 'var(--text-muted)' }}>{pollNote}</div>}
                  <pre
                    ref={logRef}
                    data-testid="idf-build-log"
                    className="mono"
                    style={{ maxHeight: 260, minHeight: 120, overflow: 'auto', fontSize: 11, margin: 0, padding: 8, background: 'var(--bg-deep)', border: '1px solid var(--border)', borderRadius: 6, whiteSpace: 'pre-wrap' }}
                  >
                    {stream.text || 'Waiting for the first output…'}
                  </pre>
                  {stream.truncated && <div style={{ color: 'var(--warning-fg, var(--text-muted))' }}>The log was truncated by the server's output cap.</div>}
                  {loadError && <div style={{ color: 'var(--syn-err)' }}>{loadError}</div>}
                </>
              )}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {running && <button className="btn btn-sm btn-danger" onClick={() => void cancel()}>Cancel build</button>}
                {finishedOk && (
                  <>
                    <div style={{ color: 'var(--text-muted)', flexBasis: '100%' }}>Loading puts the built flash image on the active board, the same as dropping a .bin file. The emulator runs it as it is; how close the run is to real hardware follows the board's accuracy label, and nothing here was checked on a real board.</div>
                    <button className="btn btn-sm" onClick={() => { setError(''); setLoadError(''); setStep('intro'); }}>Build again</button>
                    <button className="btn btn-sm" onClick={onClose}>Not now</button>
                    <button className="btn btn-sm btn-primary" onClick={() => void load()}>Load into board</button>
                  </>
                )}
                {!running && !finishedOk && <button className="btn btn-sm" onClick={() => { setError(''); setStep('intro'); }}>Back</button>}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
