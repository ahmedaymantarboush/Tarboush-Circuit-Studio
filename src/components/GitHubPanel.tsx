import React, { useCallback, useEffect, useState } from 'react';
import { getDesktopGit, friendlyError, isValidRepoUrl, type BranchList, type DiffResult, type PickedFolder, type RepoStatus, type TokenStatus } from '../services/githubBridge';

const STATE_LABEL: Record<string, string> = { added: 'New (staged)', modified: 'Changed', deleted: 'Deleted', untracked: 'New' };
const ltr: React.CSSProperties = { direction: 'ltr', unicodeBidi: 'isolate', textAlign: 'start' };
const card: React.CSSProperties = { border: '1px solid var(--border)', borderRadius: 8, padding: 12, marginBlockEnd: 12, background: 'var(--bg-panel, transparent)', color: 'var(--text-main)' };
const muted: React.CSSProperties = { color: 'var(--text-muted)', fontSize: 12, margin: '4px 0 8px' };
const row: React.CSSProperties = { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' };

interface Props { onClose: () => void }

/** Connect GitHub, open a folder, clone, and do everyday git work. Desktop app only. */
export const GitHubPanel: React.FC<Props> = ({ onClose }) => {
  const api = getDesktopGit();
  const [tok, setTok] = useState<TokenStatus | null>(null);
  const [tokenInput, setTokenInput] = useState('');
  const [folder, setFolder] = useState<PickedFolder | null>(null);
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

  useEffect(() => { if (api) void api.github.status().then((r) => { if (r.ok) setTok(r.data); }); }, [api]);

  if (!api) {
    return (
      <div className="modal-backdrop"><div className="modal-card" role="dialog" aria-label="GitHub and folders">
        <div className="modal-header"><strong>GitHub and folders</strong><button className="btn" onClick={onClose}>Close</button></div>
        <div className="modal-body"><p>GitHub and opening folders from your computer work in the desktop app only. This web page cannot do it.</p></div>
      </div></div>
    );
  }

  const run = async (fn: () => Promise<void>) => { setBusy(true); setNote(null); try { await fn(); } finally { setBusy(false); } };

  const saveToken = () => run(async () => {
    const t = tokenInput.trim();
    setTokenInput(''); // never keep the token in the page after the click
    if (!t) { say('err', 'Paste your token first.'); return; }
    const r = await api.github.saveToken(t);
    if (r.ok) { setTok(r.data); say('ok', 'GitHub is connected.'); } else say('err', friendlyError(r.error));
  });
  const clearToken = () => run(async () => { const r = await api.github.clearToken(); if (r.ok) { setTok(r.data); say('ok', 'Disconnected. The token was removed from this computer.'); } else say('err', friendlyError(r.error)); });
  const pick = () => run(async () => {
    const r = await api.folder.pick();
    if (!r.ok) { say('err', friendlyError(r.error)); return; }
    if (!r.data) return;
    setFolder(r.data); setDiff(null); setRepo(null); setBranches(null);
    await refresh(r.data.rootId);
  });
  const clone = () => run(async () => {
    if (!folder) return;
    if (!isValidRepoUrl(url)) { say('err', 'Use a link like https://github.com/name/repository'); return; }
    const r = await api.vcs.clone({ rootId: folder.rootId, url: url.trim() });
    if (r.ok) { say('ok', `Copied the repository. You are on "${r.data.branch}".`); await refresh(folder.rootId); } else say('err', friendlyError(r.error));
  });
  const showDiff = (path: string) => run(async () => {
    if (!folder) return;
    const r = await api.vcs.diff({ rootId: folder.rootId, path });
    if (r.ok) setDiff(r.data); else say('err', friendlyError(r.error));
  });
  const commit = () => run(async () => {
    if (!folder) return;
    if (!msg.trim() || !name.trim() || !email.trim()) { say('err', 'Write a short message, your name and your email.'); return; }
    const r = await api.vcs.commit({ rootId: folder.rootId, message: msg.trim(), name: name.trim(), email: email.trim() });
    if (r.ok) { setMsg(''); say('ok', 'Saved your changes (commit).'); await refresh(folder.rootId); } else say('err', friendlyError(r.error));
  });
  const pull = () => run(async () => {
    if (!folder) return;
    const r = await api.vcs.pull({ rootId: folder.rootId, ...(name.trim() && email.trim() ? { name: name.trim(), email: email.trim() } : {}) });
    if (!r.ok) { say('err', friendlyError(r.error)); return; }
    if (r.data.result === 'conflict') say('err', `Could not combine the changes. Nothing was changed. Files in conflict: ${(r.data.files ?? []).join(', ')}`);
    else say('ok', r.data.result === 'up-to-date' ? 'Already up to date.' : 'Got the latest changes.');
    await refresh(folder.rootId);
  });
  const push = () => run(async () => {
    if (!folder) return;
    const r = await api.vcs.push({ rootId: folder.rootId });
    if (r.ok) say('ok', 'Sent your commits to GitHub.'); else say('err', friendlyError(r.error));
  });
  const checkout = (branch: string, create = false) => run(async () => {
    if (!folder || !branch) return;
    const r = await api.vcs.checkout({ rootId: folder.rootId, branch, ...(create ? { create: true } : {}) });
    if (r.ok) { setNewBranch(''); say('ok', `Now on "${r.data.current}".`); await refresh(folder.rootId); } else say('err', friendlyError(r.error));
  });

  return (
    <div className="modal-backdrop">
      <div className="modal-card" role="dialog" aria-label="GitHub and folders" style={{ maxWidth: 640, width: '96vw' }}>
        <div className="modal-header"><strong>GitHub and folders</strong><button className="btn" onClick={onClose}>Close</button></div>
        <div className="modal-body" style={{ maxHeight: '75vh', overflow: 'auto' }}>
          {note && <div role="status" style={{ ...card, borderColor: note.kind === 'err' ? 'var(--danger, #dc2626)' : 'var(--success, #16a34a)' }}>{note.text}</div>}

          <section style={card} aria-label="Connect GitHub">
            <h3 style={{ margin: 0 }}>1. Connect GitHub</h3>
            <p style={muted}>Status: {tok?.connected ? 'Connected' : 'Not connected'}</p>
            {tok?.warning && <p role="alert" style={{ ...muted, color: 'var(--text-main)' }}>{tok.warning}</p>}
            <p style={muted}>Make a fine-grained personal access token on GitHub. Pick only the repositories you need. Give it Contents: read and write, and Metadata: read. Set an expiry date. The app never asks for your password.</p>
            {!tok?.connected && (
              <div style={row}>
                <input className="input" type="password" autoComplete="off" spellCheck={false} dir="ltr" aria-label="GitHub token" placeholder="Paste token here" value={tokenInput} onChange={(e) => setTokenInput(e.target.value)} style={{ flex: 1, minWidth: 200 }} />
                <button className="btn" disabled={busy} onClick={saveToken}>Connect</button>
              </div>
            )}
            {tok?.connected && <button className="btn" disabled={busy} onClick={clearToken}>Disconnect</button>}
          </section>

          <section style={card} aria-label="Open a folder">
            <h3 style={{ margin: 0 }}>2. Choose a folder</h3>
            <p style={muted}>Pick a folder on your computer. The app can only see inside the folder you pick.</p>
            <div style={row}>
              <button className="btn" disabled={busy} onClick={pick}>Choose folder…</button>
              {folder && <span style={ltr}>{folder.name}</span>}
            </div>
          </section>

          {folder && (
            <section style={card} aria-label="Copy a repository">
              <h3 style={{ margin: 0 }}>3. Copy a repository from GitHub</h3>
              <p style={muted}>The folder must be empty. Skip this if the folder is already a git project.</p>
              <div style={row}>
                <input className="input" dir="ltr" aria-label="Repository link" placeholder="https://github.com/name/repository" value={url} onChange={(e) => setUrl(e.target.value)} style={{ flex: 1, minWidth: 200 }} />
                <button className="btn" disabled={busy || !url.trim()} onClick={clone}>Copy</button>
              </div>
            </section>
          )}

          {folder && repo && (
            <section style={card} aria-label="Your changes">
              <h3 style={{ margin: 0 }}>4. Your changes</h3>
              <div style={{ ...row, marginBlockEnd: 8 }}>
                <label>Branch{' '}
                  <select className="select" dir="ltr" aria-label="Branch" value={branches?.current ?? repo.branch ?? ''} onChange={(e) => checkout(e.target.value)}>
                    {(branches?.branches ?? []).map((b) => <option key={b} value={b}>{b}</option>)}
                  </select>
                </label>
                <input className="input" dir="ltr" aria-label="New branch name" placeholder="new-branch-name" value={newBranch} onChange={(e) => setNewBranch(e.target.value)} />
                <button className="btn" disabled={busy || !newBranch.trim()} onClick={() => checkout(newBranch.trim(), true)}>New branch</button>
              </div>
              {repo.files.length === 0 ? <p style={muted}>No changes. Everything is saved.</p> : (
                <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 8px' }}>
                  {repo.files.map((f) => (
                    <li key={f.path} style={{ ...row, justifyContent: 'space-between' }}>
                      <span style={ltr}>{f.path}</span>
                      <span style={row}><span style={{ color: 'var(--text-muted)' }}>{STATE_LABEL[f.state] ?? f.state}</span>
                        <button className="btn" disabled={busy} onClick={() => showDiff(f.path)}>See changes</button></span>
                    </li>
                  ))}
                </ul>
              )}
              {diff && (
                <div style={{ ...card, ...ltr }} aria-label="File changes">
                  <strong>{diff.path}</strong>
                  {diff.binary ? <p style={muted}>This file is not text, so it cannot be shown.</p> : (
                    <>
                      {diff.truncated && <p style={muted}>The file is large. Only the start is shown.</p>}
                      <p style={muted}>Before</p><pre style={{ maxHeight: 140, overflow: 'auto' }}>{diff.before || '(empty)'}</pre>
                      <p style={muted}>Now</p><pre style={{ maxHeight: 140, overflow: 'auto' }}>{diff.after || '(empty)'}</pre>
                    </>
                  )}
                  <button className="btn" onClick={() => setDiff(null)}>Hide</button>
                </div>
              )}
              <div style={{ display: 'grid', gap: 6 }}>
                <input className="input" aria-label="Commit message" placeholder="What did you change?" value={msg} onChange={(e) => setMsg(e.target.value)} />
                <div style={row}>
                  <input className="input" aria-label="Your name" placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} />
                  <input className="input" dir="ltr" aria-label="Your email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
                </div>
                <div style={row}>
                  <button className="btn" disabled={busy || repo.files.length === 0} onClick={commit}>Save changes</button>
                  <button className="btn" disabled={busy} onClick={pull}>Get latest</button>
                  <button className="btn" disabled={busy} onClick={push}>Send to GitHub</button>
                </div>
                <p style={muted}>Sending never overwrites other people's work. If GitHub has newer changes, you will be asked to get the latest first.</p>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
