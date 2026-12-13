import React, { useCallback, useEffect, useState } from 'react';
import { Wrench, X, RefreshCw } from 'lucide-react';
import { backendAvailable, studioCall } from '../services/studioBackend';
import { idf, type IdfInfo } from '../services/idfClient';
import { ErrorLine } from './ErrorLine';
import { makePK } from '../services/modalStrings';

interface ToolInfo {
  id: string;
  label: string;
  purpose: string;
  source: 'override' | 'env' | 'bundled' | 'system' | 'missing';
  path: string | null;
  version?: string;
  note?: string;
}

const SOURCE_KEY: Record<ToolInfo['source'], 'tcSrcYourPath' | 'tcSrcEnv' | 'tcSrcBundled' | 'tcSrcSystem' | 'tcSrcMissing'> = {
  override: 'tcSrcYourPath',
  env: 'tcSrcEnv',
  bundled: 'tcSrcBundled',
  system: 'tcSrcSystem',
  missing: 'tcSrcMissing',
};


/**
 * Optional ESP-IDF folder for building ESP-IDF projects. Off until the user types a folder and presses Set.
 * Setting it runs that folder's export script once to read the version (the button says so). It is never guessed or scanned for.
 */
export const IdfPathSection: React.FC<{ lang?: string }> = ({ lang }) => {
  const pk = makePK(lang);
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
      <b>{pk('tcIdfHeading')}</b>
      <div style={{ fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.5 }}>
        {pk('tcIdfBody')}
      </div>
      <div style={{ display: 'flex', gap: 4 }}>
        <input className="input mono" aria-label={pk('tcIdfAria')} placeholder="/absolute/path/to/esp-idf" value={value} onChange={(e) => setValue(e.target.value)} />
        <button className="btn btn-sm btn-primary" disabled={busy || !value.trim()} onClick={() => void run(value.trim())}>{pk('tcIdfSetCheck')}</button>
        <button className="btn btn-sm" disabled={busy} onClick={() => void run(null)}>{pk('tcIdfClear')}</button>
      </div>
      {info && <div className="mono" style={{ fontSize: 11, color: 'var(--syn-ok)', wordBreak: 'break-all' }}>✔ {info.idfPath} ({info.version})</div>}
      {error && <ErrorLine style={{ fontSize: 12 }}>{error}</ErrorLine>}
    </div>
  );
};

/** Where each third-party tool comes from: your own path → environment → bundled copy in the project → system PATH. */
export const ToolchainModal: React.FC<{ lang?: string; onClose: () => void }> = ({ lang, onClose }) => {
  const pk = makePK(lang);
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
            <Wrench size={16} color="var(--accent)" /> {pk('tcTitle')}
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button className="btn btn-sm" onClick={() => void load()} title={pk('tcRedetect')}><RefreshCw size={13} /></button>
            <button className="btn btn-sm" onClick={onClose}><X size={14} /></button>
          </div>
        </div>
        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {available === false && (
            <div style={{ fontSize: 12.5, color: 'var(--text-muted)', lineHeight: 1.5 }}>
              {pk('tcNoBackend')} <span className="mono">npm start</span> {pk('tcNoBackendOr')} <span className="mono">npm run serve</span>{pk('tcNoBackendTail')}
            </div>
          )}
          {error && <ErrorLine style={{ fontSize: 12 }}>{error}</ErrorLine>}
          {tools && (
            <>
              {/* One instruction per line: the old paragraph ran four sources and three code tokens together on one line, and
                  in Arabic the closing full stop landed on the wrong side of the isolated filename. */}
              <ol style={{ fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.6, margin: 0, paddingInlineStart: 18 }}>
                <li>{pk('tcOrder1')}</li>
                <li>{pk('tcOrder2')} <span className="mono">STUDIO_TOOL_&lt;ID&gt;</span></li>
                <li>{pk('tcOrder3')} <span className="mono">vendor/tools/&lt;id&gt;/bin</span> {pk('tcOrder3Note')}</li>
                <li>{pk('tcOrder4')}</li>
              </ol>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                {pk('tcOrderStore')} <span className="mono">tools.local.json</span>
              </div>
              <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ textAlign: 'left', color: 'var(--text-muted)' }}><th>{pk('tcColTool')}</th><th>{pk('tcColFound')}</th><th>{pk('tcColOverride')}</th></tr>
                </thead>
                <tbody>
                  {tools.map((t) => (
                    <tr key={t.id} style={{ borderTop: '1px solid var(--border)', verticalAlign: 'top' }}>
                      <td style={{ padding: '6px 6px 6px 0' }}>
                        <b>{t.label}</b>
                        <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>{t.purpose}</div>
                      </td>
                      <td style={{ padding: 6 }}>
                        <span style={{ color: t.path ? 'var(--syn-ok)' : 'var(--syn-err)' }}>{t.path ? '✔' : '✘'} {pk(SOURCE_KEY[t.source])}</span>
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
                          <button className="btn btn-sm btn-primary" disabled={!(edit[t.id] ?? '').trim()} onClick={() => void save(t.id, edit[t.id].trim())}>{pk('tcSet')}</button>
                          {t.source === 'override' && <button className="btn btn-sm" onClick={() => void save(t.id, null)}>{pk('tcAuto')}</button>}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          {available && <IdfPathSection lang={lang} />}
        </div>
      </div>
    </div>
  );
};
