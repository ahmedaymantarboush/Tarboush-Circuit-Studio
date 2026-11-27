import React, { useCallback, useEffect, useState } from 'react';
import { makeT } from '../services/githubStrings';
import { getDesktopGit, friendlyError, isValidRepoUrl, type BranchList, type DiffResult, type PickedFolder, type RepoStatus, type TokenStatus } from '../services/githubBridge';
import { isAr } from '../services/uiLang';

const ltr: React.CSSProperties = { direction: 'ltr', unicodeBidi: 'isolate', textAlign: 'start' };
const card: React.CSSProperties = { border: '1px solid var(--border)', borderRadius: 8, padding: 12, marginBlockEnd: 12, background: 'var(--bg-panel, transparent)', color: 'var(--text-main)' };
const muted: React.CSSProperties = { color: 'var(--text-muted)', fontSize: 12, margin: '4px 0 8px' };
const row: React.CSSProperties = { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' };

interface Props {
  onClose: () => void; lang?: string;
  /** The project folder that is already open in the app. When given, git works on this folder and the panel does not ask for another. */
  workspace?: { rootId: string; name: string } | null;
  /** Called after git changed files in the folder (clone, pull, checkout), so the app can offer to reload from disk. */
  onFilesChanged?: () => void;
}

/** Connect GitHub, open a folder, clone, and do everyday git work. Desktop app only. */
export const GitHubPanel: React.FC<Props> = ({ onClose, lang, workspace, onFilesChanged }) => {
  const t = makeT(lang);
  const api = getDesktopGit();
  const [tok, setTok] = useState<TokenStatus | null>(null);
  const [tokenInput, setTokenInput] = useState('');
  const [ownFolder, setFolder] = useState<PickedFolder | null>(null);
  const folder: PickedFolder | null = workspace ?? ownFolder;
  const [url, setUrl] = useState('');
  const [repo, setRepo] = useState<RepoStatus | null>(null);
  const [branches, setBranches] = useState<BranchList | null>(null);
  const [msg, setMsg] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [newBranch, setNewBranch] = useState('');
  const [diff, setDiff] = useState<DiffResult | null>(null);
  const [note, setNote] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const say = (kind: 'ok' | 'err', text: string) => setNote({ kind, text });

  const refresh = useCallback(async (rootId: string) => {
    if (!api) return;
    const s = await api.vcs.status({ rootId });
    if (s.ok) setRepo(s.data); else setRepo(null);
    const b = await api.vcs.branches({ rootId });
    if (b.ok) setBranches(b.data);
  }, [api]);

  useEffect(() => { if (api && workspace) { setDiff(null); void refresh(workspace.rootId); } }, [api, workspace?.rootId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (api) void api.github.status().then((r) => { if (r.ok) setTok(r.data); }); }, [api]);

  if (!api) {
    return (
      <div className="modal-backdrop"><div className="modal-card" role="dialog" aria-label={t('title')}>
        <div className="modal-header"><strong>{t('title')}</strong><button className="btn" onClick={onClose}>{t('close')}</button></div>
        <div className="modal-body"><p>{t('webOnly')}</p></div>
      </div></div>
    );
  }

  const run = async (fn: () => Promise<void>) => { setBusy(true); setNote(null); try { await fn(); } finally { setBusy(false); } };

  const saveToken = () => run(async () => {
    const raw = tokenInput.trim();
    setTokenInput(''); // never keep the token in the page after the click
    if (!raw) { say('err', t('pasteFirst')); return; }
    const r = await api.github.saveToken(raw);
    if (r.ok) { setTok(r.data); say('ok', t('connectedOk')); } else say('err', friendlyError(r.error, lang));
  });
  const clearToken = () => run(async () => { const r = await api.github.clearToken(); if (r.ok) { setTok(r.data); say('ok', t('disconnectedOk')); } else say('err', friendlyError(r.error, lang)); });
  const pick = () => run(async () => {
    const r = await api.folder.pick();
    if (!r.ok) { say('err', friendlyError(r.error, lang)); return; }
    if (!r.data) return;
    setFolder(r.data); setDiff(null); setRepo(null); setBranches(null);
    await refresh(r.data.rootId);
  });
  const clone = () => run(async () => {
    if (!folder) return;
    if (!isValidRepoUrl(url)) { say('err', t('badLink')); return; }
    const r = await api.vcs.clone({ rootId: folder.rootId, url: url.trim() });
    if (r.ok) { say('ok', t('copied', r.data.branch)); await refresh(folder.rootId); onFilesChanged?.(); } else say('err', friendlyError(r.error, lang));
  });
  const showDiff = (path: string) => run(async () => {
    if (!folder) return;
    const r = await api.vcs.diff({ rootId: folder.rootId, path });
    if (r.ok) setDiff(r.data); else say('err', friendlyError(r.error, lang));
  });
  const commit = () => run(async () => {
    if (!folder) return;
    if (!msg.trim() || !name.trim() || !email.trim()) { say('err', t('needFields')); return; }
    const r = await api.vcs.commit({ rootId: folder.rootId, message: msg.trim(), name: name.trim(), email: email.trim() });
    if (r.ok) { setMsg(''); say('ok', t('saved')); await refresh(folder.rootId); } else say('err', friendlyError(r.error, lang));
  });
  const pull = () => run(async () => {
    if (!folder) return;
    const r = await api.vcs.pull({ rootId: folder.rootId, ...(name.trim() && email.trim() ? { name: name.trim(), email: email.trim() } : {}) });
    if (!r.ok) { say('err', friendlyError(r.error, lang)); return; }
    if (r.data.result === 'conflict') say('err', t('conflict', (r.data.files ?? []).join(', ')));
    else say('ok', r.data.result === 'up-to-date' ? t('upToDate') : t('gotLatest'));
    await refresh(folder.rootId);
    if (r.data.result !== 'up-to-date') onFilesChanged?.();
  });
  const push = () => run(async () => {
    if (!folder) return;
    const r = await api.vcs.push({ rootId: folder.rootId });
    if (r.ok) say('ok', t('sent')); else say('err', friendlyError(r.error, lang));
  });
  const checkout = (branch: string, create = false) => run(async () => {
    if (!folder || !branch) return;
    const r = await api.vcs.checkout({ rootId: folder.rootId, branch, ...(create ? { create: true } : {}) });
    if (r.ok) { setNewBranch(''); say('ok', t('nowOn', r.data.current)); await refresh(folder.rootId); onFilesChanged?.(); } else say('err', friendlyError(r.error, lang));
  });

  return (
    <div className="modal-backdrop">
      <div className="modal-card" role="dialog" aria-label={t('title')} style={{ maxWidth: 640, width: '96vw' }}>
        <div className="modal-header"><strong>{t('title')}</strong><button className="btn" onClick={onClose}>{t('close')}</button></div>
        <div className="modal-body" style={{ maxHeight: '75vh', overflow: 'auto' }}>
          {note && <div role="status" style={{ ...card, borderColor: note.kind === 'err' ? 'var(--danger, #dc2626)' : 'var(--success, #16a34a)' }}>{note.text}</div>}

          <section style={card} aria-label={t('connectTitle')}>
            <h3 style={{ margin: 0 }}>{t('connectTitle')}</h3>
            <p style={muted}>{t('status')} {tok?.connected ? t('connected') : t('notConnected')}</p>
            {tok?.warning && <p role="alert" style={{ ...muted, color: 'var(--text-main)' }}>{isAr(lang) && tok.warningCode === 'session-only' ? t('sessionOnly') : tok.warning}</p>}
            <p style={muted}>{t('guidance')}</p>
            {!tok?.connected && (
              <div style={row}>
                <input className="input" type="password" autoComplete="off" spellCheck={false} dir="ltr" aria-label={t('tokenLabel')} placeholder={t('tokenPlaceholder')} value={tokenInput} onChange={(e) => setTokenInput(e.target.value)} style={{ flex: 1, minWidth: 200 }} />
                <button className="btn" disabled={busy} onClick={saveToken}>{t('connect')}</button>
              </div>
            )}
            {tok?.connected && <button className="btn" disabled={busy} onClick={clearToken}>{t('disconnect')}</button>}
          </section>

          <section style={card} aria-label={t('chooseTitle')}>
            <h3 style={{ margin: 0 }}>{t('chooseTitle')}</h3>
            <p style={muted}>{t('chooseHelp')}</p>
            <div style={row}>
              {!workspace && <button className="btn" disabled={busy} onClick={pick}>{t('chooseBtn')}</button>}
              {folder && <span style={ltr}>{folder.name}</span>}
            </div>
          </section>

          {folder && (
            <section style={card} aria-label={t('copyTitle')}>
              <h3 style={{ margin: 0 }}>{t('copyTitle')}</h3>
              <p style={muted}>{t('copyHelp')}</p>
              <div style={row}>
                <input className="input" dir="ltr" aria-label={t('repoLabel')} placeholder={t('repoPlaceholder')} value={url} onChange={(e) => setUrl(e.target.value)} style={{ flex: 1, minWidth: 200 }} />
                <button className="btn" disabled={busy || !url.trim()} onClick={clone}>{t('copyBtn')}</button>
              </div>
            </section>
          )}

          {folder && repo && (
            <section style={card} aria-label={t('changesTitle')}>
              <h3 style={{ margin: 0 }}>{t('changesTitle')}</h3>
              <div style={{ ...row, marginBlockEnd: 8 }}>
                <label>{t('branch')}{' '}
                  <select className="select" dir="ltr" aria-label={t('branch')} value={branches?.current ?? repo.branch ?? ''} onChange={(e) => checkout(e.target.value)}>
                    {(branches?.branches ?? []).map((b) => <option key={b} value={b}>{b}</option>)}
                  </select>
                </label>
                <input className="input" dir="ltr" aria-label={t('newBranchLabel')} placeholder={t('newBranchPlaceholder')} value={newBranch} onChange={(e) => setNewBranch(e.target.value)} />
                <button className="btn" disabled={busy || !newBranch.trim()} onClick={() => checkout(newBranch.trim(), true)}>{t('newBranchBtn')}</button>
              </div>
              {repo.files.length === 0 ? <p style={muted}>{t('noChanges')}</p> : (
                <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 8px' }}>
                  {repo.files.map((f) => (
                    <li key={f.path} style={{ ...row, justifyContent: 'space-between' }}>
                      <span style={ltr}>{f.path}</span>
                      <span style={row}><span style={{ color: 'var(--text-muted)' }}>{({ added: t('sAdded'), modified: t('sModified'), deleted: t('sDeleted'), untracked: t('sUntracked') } as Record<string, string>)[f.state] ?? f.state}</span>
                        <button className="btn" disabled={busy} onClick={() => showDiff(f.path)}>{t('seeChanges')}</button></span>
                    </li>
                  ))}
                </ul>
              )}
              {diff && (
                <div style={{ ...card, ...ltr }} aria-label={t('fileChanges')}>
                  <strong>{diff.path}</strong>
                  {diff.binary ? <p style={muted}>{t('notText')}</p> : (
                    <>
                      {diff.truncated && <p style={muted}>{t('large')}</p>}
                      <p style={muted}>{t('before')}</p><pre className="mono" style={{ maxHeight: 140, overflow: 'auto' }}>{diff.before || t('empty')}</pre>
                      <p style={muted}>{t('now')}</p><pre className="mono" style={{ maxHeight: 140, overflow: 'auto' }}>{diff.after || t('empty')}</pre>
                    </>
                  )}
                  <button className="btn" onClick={() => setDiff(null)}>{t('hide')}</button>
                </div>
              )}
              <div style={{ display: 'grid', gap: 6 }}>
                <input className="input" aria-label={t('commitLabel')} placeholder={t('commitPlaceholder')} value={msg} onChange={(e) => setMsg(e.target.value)} />
                <div style={row}>
                  <input className="input" aria-label={t('nameLabel')} placeholder={t('nameLabel')} value={name} onChange={(e) => setName(e.target.value)} />
                  <input className="input" dir="ltr" aria-label={t('emailLabel')} placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
                </div>
                <div style={row}>
                  <button className="btn" disabled={busy || repo.files.length === 0} onClick={commit}>{t('saveChanges')}</button>
                  <button className="btn" disabled={busy} onClick={pull}>{t('getLatest')}</button>
                  <button className="btn" disabled={busy} onClick={push}>{t('send')}</button>
                </div>
                <p style={muted}>{t('sendNote')}</p>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
