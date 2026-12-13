import React, { useCallback, useEffect, useState } from 'react';
import { Wrench, X, RefreshCw } from 'lucide-react';
import { backendAvailable, studioCall } from '../services/studioBackend';
import { idf, type IdfInfo } from '../services/idfClient';
import { ErrorLine } from './ErrorLine';

interface ToolInfo {
  id: string;
  label: string;
  purpose: string;
  source: 'override' | 'env' | 'bundled' | 'system' | 'missing';
  path: string | null;
  version?: string;
  note?: string;
}

const SOURCE_LABEL: Record<ToolInfo['source'], string> = {
  override: 'your path',
  env: 'environment',
  bundled: 'bundled (vendor/tools)',
  system: 'system PATH',
  missing: 'not found',
};


/**
 * Optional ESP-IDF folder for building ESP-IDF projects. Off until the user types a folder and presses Set.
 * Setting it runs that folder's export script once to read the version (the button says so). It is never guessed or scanned for.
 */
export const IdfPathSection: React.FC = () => {
  const [value, setValue] = useState('');
  const [info, setInfo] = useState<IdfInfo | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (path: string | null) => {
    setError(''); setBusy(true);
    try {
      const r = await idf.setPath(path);
      setInfo(path && 'idfPath' in r ? (r as IdfInfo) : null);
      if (!path) setValue('');
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  return (
    <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
      <b>ESP-IDF (optional)</b>
      <div style={{ fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.5 }}>
        Your own installed ESP-IDF, used only when you press Build on an ESP-IDF project. Nothing is downloaded. Pressing Set runs the export script in that folder once to read its version, so only set a folder you installed yourself.
      </div>
      <div style={{ display: 'flex', gap: 4 }}>
        <input className="input mono" aria-label="ESP-IDF folder" placeholder="/absolute/path/to/esp-idf" value={value} onChange={(e) => setValue(e.target.value)} />
        <button className="btn btn-sm btn-primary" disabled={busy || !value.trim()} onClick={() => void run(value.trim())}>Set and check</button>
        <button className="btn btn-sm" disabled={busy} onClick={() => void run(null)}>Clear</button>
      </div>
      {info && <div className="mono" style={{ fontSize: 11, color: 'var(--syn-ok)', wordBreak: 'break-all' }}>✔ {info.idfPath} ({info.version})</div>}
      {error && <ErrorLine style={{ fontSize: 12 }}>{error}</ErrorLine>}
    </div>
  );
};

/** Where each third-party tool comes from: your own path → environment → bundled copy in the project → system PATH. */
export const ToolchainModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [tools, setTools] = useState<ToolInfo[] | null>(null);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [edit, setEdit] = useState<Record<string, string>>({});
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    const ok = await backendAvailable();
    setAvailable(ok);
    if (!ok) return;
    try {
      setTools((await studioCall<{ tools: ToolInfo[] }>('GET', '/tools')).tools);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async (id: string, path: string | null) => {
    setError('');
    try {
      setTools((await studioCall<{ tools: ToolInfo[] }>('POST', '/tools', { id, path })).tools);
      setEdit((e) => {
        const { [id]: _drop, ...rest } = e;
        return rest;
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 860 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
            <Wrench size={16} color="var(--accent)" /> Toolchain &amp; third-party paths
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button className="btn btn-sm" onClick={() => void load()} title="Re-detect"><RefreshCw size={13} /></button>
            <button className="btn btn-sm" onClick={onClose}><X size={14} /></button>
          </div>
        </div>
        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {available === false && (
            <div style={{ fontSize: 12.5, color: 'var(--text-muted)', lineHeight: 1.5 }}>
              Tool discovery runs in the local backend, which this build doesn't have. Use <span className="mono">npm start</span>, <span className="mono">npm run serve</span> or the desktop app.
            </div>
          )}
          {error && <ErrorLine style={{ fontSize: 12 }}>{error}</ErrorLine>}
          {tools && (
            <>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.5 }}>
                Order: your path → <span className="mono">STUDIO_TOOL_&lt;ID&gt;</span> env var → a portable copy dropped into <span className="mono">vendor/tools/&lt;id&gt;/bin</span> (works offline) → system PATH. Paths are saved in <span className="mono">tools.local.json</span>.
              </div>
              <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ textAlign: 'left', color: 'var(--text-muted)' }}><th>Tool</th><th>Found</th><th>Path override</th></tr>
                </thead>
                <tbody>
                  {tools.map((t) => (
                    <tr key={t.id} style={{ borderTop: '1px solid var(--border)', verticalAlign: 'top' }}>
                      <td style={{ padding: '6px 6px 6px 0' }}>
                        <b>{t.label}</b>
                        <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>{t.purpose}</div>
                      </td>
                      <td style={{ padding: 6 }}>
                        <span style={{ color: t.path ? 'var(--syn-ok)' : 'var(--syn-err)' }}>{t.path ? '✔' : '✘'} {SOURCE_LABEL[t.source]}</span>
                        {t.path && <div className="mono" style={{ fontSize: 11, wordBreak: 'break-all' }}>{t.path}</div>}
                        {t.version && <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>{t.version}</div>}
                        {t.note && <div style={{ color: 'var(--syn-warn)', fontSize: 11 }}>{t.note}</div>}
                      </td>
                      <td style={{ padding: 6, minWidth: 230 }}>
                        <div style={{ display: 'flex', gap: 4 }}>
                          <input
                            className="input mono"
                            placeholder="/absolute/path/to/executable"
                            value={edit[t.id] ?? ''}
                            onChange={(e) => setEdit((x) => ({ ...x, [t.id]: e.target.value }))}
                          />
                          <button className="btn btn-sm btn-primary" disabled={!(edit[t.id] ?? '').trim()} onClick={() => void save(t.id, edit[t.id].trim())}>Set</button>
                          {t.source === 'override' && <button className="btn btn-sm" onClick={() => void save(t.id, null)}>Auto</button>}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          {available && <IdfPathSection />}
        </div>
      </div>
    </div>
  );
};
