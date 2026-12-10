import { makeTT, describeError, type ToastNotice, type TT } from '../services/toastStrings';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FolderOpen, GitBranch, GitCommit, Github, Download, RefreshCw, Save, Upload, X } from 'lucide-react';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import {
  backendAvailable, folders, git,
  type FolderEntry, type GitAuth, type GitStatus,
} from '../services/studioBackend';
import {
  buildProjectFromFiles, canPickFolder, fetchPublicRepo, findProjectFile, pickFolder, readFileList, saveProjectToHandle,
  type SourceFile,
} from '../services/projectFolders';

/** Where the open project came from, so it can be saved back. */
export type ProjectLink =
  | { type: 'folder'; name: string; handle: FileSystemDirectoryHandle }
  | { type: 'repo'; folder: string };

interface Props {
  /** Serialized current project (including custom parts) — what gets written on save / commit. */
  getProjectJson: () => unknown;
  projectName: string;
  link: ProjectLink | null;
  initialTab?: 'computer' | 'git' | 'public';
  /** Hand a loaded project (raw JSON) to the app. */
  onOpen: (raw: unknown, link: ProjectLink | null, notice: ToastNotice) => void;
  onLinkChange: (link: ProjectLink | null) => void;
  onToast: (msg: string) => void;
  /** Says a table message in the current UI language. English when not given. */
  tt?: TT;
  onClose: () => void;
}

type Tab = 'computer' | 'git' | 'public';

export const OpenProjectModal: React.FC<Props> = ({ getProjectJson, projectName, link, initialTab = 'computer', onOpen, onLinkChange, onToast, onClose, tt: ttProp }) => {
  const tt = ttProp ?? makeTT('EN');
  const [tab, setTab] = useState<Tab>(initialTab);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [backend, setBackend] = useState<boolean | null>(null);
  const [boardKind, setBoardKind] = useState('esp32-s3');
  const [pending, setPending] = useState<{ name: string; files: SourceFile[]; handle?: FileSystemDirectoryHandle } | null>(null);
  const dirInput = useRef<HTMLInputElement>(null);

  // git tab
  const [auth, setAuth] = useState<GitAuth | null>(null);
  const [repoUrl, setRepoUrl] = useState('');
  const [token, setToken] = useState('');
  const [remember, setRemember] = useState(false);
  const [device, setDevice] = useState<{ code: string; uri: string } | null>(null);
  const [entries, setEntries] = useState<Array<FolderEntry & { status?: GitStatus }>>([]);
  const [commitMsg, setCommitMsg] = useState('Update from Tarboush Circuit Studio');
  const [publicUrl, setPublicUrl] = useState('');
  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(describeError(e, tt));
    } finally {
      setBusy('');
    }
  };

  const refresh = useCallback(async () => {
    const ok = await backendAvailable();
    setBackend(ok);
    if (!ok) return;
    const [a, list] = await Promise.all([git.auth().catch(() => null), folders.list().catch(() => [] as FolderEntry[])]);
    setAuth(a);
    const withStatus = await Promise.all(list.map(async (f) => (f.isRepo ? { ...f, status: await git.status(f.folder).catch(() => undefined) } : f)));
    setEntries(withStatus);
  }, []);

  useEffect(() => {
    void refresh();
    return () => {
      if (pollTimer.current) clearTimeout(pollTimer.current);
    };
  }, [refresh]);

  // ───── computer ─────
  const finishPicked = (name: string, files: SourceFile[], handle?: FileSystemDirectoryHandle) => {
    const projFile = findProjectFile(files);
    if (projFile) {
      try {
        onOpen(JSON.parse(projFile.content), handle ? { type: 'folder', name, handle } : null, { key: 'opened', args: [name] });
        onClose();
      } catch {
        setError(tt('badJsonAt', projFile.path));
      }
      return;
    }
    if (!files.length) {
      setError(tt('noSourceFiles'));
      return;
    }
    setPending({ name, files, handle });
  };

  const openFolder = () =>
    run('Reading folder…', async () => {
      if (canPickFolder()) {
        const { handle, files } = await pickFolder();
        finishPicked(handle.name, files, handle);
      } else {
        dirInput.current?.click();
      }
    });

  const importPending = () => {
    if (!pending) return;
    let raw: ReturnType<typeof buildProjectFromFiles>;
    try {
      raw = buildProjectFromFiles(pending.files, boardKind, pending.name);
    } catch (e) {
      // the only thing that throws there is an unknown board kind, and it names itself
      onToast(String((e as Error)?.message ?? e));
      return;
    }
    onOpen(raw, pending.handle ? { type: 'folder', name: pending.name, handle: pending.handle } : null, { key: 'importedFiles', args: [pending.files.length, pending.name] });
    onClose();
  };

  const saveToFolder = () =>
    run('Saving…', async () => {
      if (link?.type !== 'folder') return;
      await saveProjectToHandle(link.handle, JSON.stringify(getProjectJson(), null, 2));
      onToast(tt('savedTcsTo', link.name));
    });

  // ───── git ─────
  const cloneRepo = () =>
    run('Cloning…', async () => {
      const { folder } = await git.clone(repoUrl.trim());
      const raw = await folders.read(folder).catch(() => null);
      await refresh();
      if (raw) {
        onOpen(raw, { type: 'repo', folder }, { key: 'clonedOpened', args: [folder] });
        onClose();
      } else {
        setError(tt('clonedNoTcs', folder));
      }
    });

  const openRepoFolder = (folder: string) =>
    run('Opening…', async () => {
      const raw = await folders.read(folder);
      onOpen(raw, { type: 'repo', folder }, { key: 'opened', args: [folder] });
      onClose();
    });

  const saveTokenNow = () =>
    run('Saving token…', async () => {
      setAuth(await git.setToken(token.trim() || null, remember));
      setToken('');
    });

  const startDevice = () =>
    run('Contacting GitHub…', async () => {
      const d = await git.deviceStart();
      setDevice({ code: d.user_code, uri: d.verification_uri });
      const poll = async () => {
        try {
          const r = await git.devicePoll(d.device_code);
          if (r.linked) {
            setDevice(null);
            setAuth(await git.auth());
            return;
          }
          pollTimer.current = setTimeout(poll, Math.max(5, d.interval) * 1000);
        } catch (e) {
          setDevice(null);
          setError(describeError(e, tt));
        }
      };
      pollTimer.current = setTimeout(poll, Math.max(5, d.interval) * 1000);
    });

  const commitPush = (folder: string) =>
    run('Committing & pushing…', async () => {
      await folders.save(folder, getProjectJson());
      const c = await git.commit(folder, commitMsg);
      await git.push(folder);
      onToast(tt(c.committed ? 'committedPushed' : 'nothingNewPushed', folder));
      onLinkChange({ type: 'repo', folder });
      await refresh();
    });

  const pullRepo = (folder: string) =>
    run('Pulling…', async () => {
      await git.pull(folder);
      onToast(tt('pulledRepo', folder));
      await refresh();
    });

  // ───── public repo (read-only; works without backend) ─────
  const openPublic = () =>
    run('Downloading from GitHub…', async () => {
      const { name, files } = await fetchPublicRepo(publicUrl);
      finishPicked(name, files);
    });

  const field = { fontSize: 11, color: 'var(--text-muted)' } as const;
  const card = { background: 'var(--bg-deep)', border: '1px solid var(--border)', borderRadius: 8, padding: 12, display: 'flex', flexDirection: 'column', gap: 8 } as const;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 760 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
            <FolderOpen size={16} color="var(--accent)" /> Open / Save project
          </div>
          <button className="btn btn-sm" onClick={onClose}><X size={14} /></button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="tab-strip">
            <button className={`tab-btn ${tab === 'computer' ? 'active' : ''}`} onClick={() => setTab('computer')}><FolderOpen size={13} /> This computer</button>
            <button className={`tab-btn ${tab === 'git' ? 'active' : ''}`} onClick={() => setTab('git')}><Github size={13} /> GitHub / Git</button>
            <button className={`tab-btn ${tab === 'public' ? 'active' : ''}`} onClick={() => setTab('public')}><Download size={13} /> Public repo (read-only)</button>
          </div>

          {error && <div style={{ background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.4)', borderRadius: 8, padding: '8px 10px', fontSize: 12.5 }}>{error}</div>}
          {busy && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{busy}</div>}

          {pending && (
            <div style={{ ...card, borderColor: 'var(--accent)' }}>
              <b style={{ fontSize: 13 }}>"{pending.name}" has no project.tcs — import its {pending.files.length} source files?</b>
              <div>
                <label style={field}>Target board</label>
                <select className="select" style={{ width: '100%' }} value={boardKind} onChange={(e) => setBoardKind(e.target.value)}>
                  {MCU_CATALOG.map((b) => <option key={b.kind} value={b.kind}>{b.name}</option>)}
                </select>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn btn-primary" onClick={importPending}>Import as new project</button>
                <button className="btn" onClick={() => setPending(null)}>Cancel</button>
              </div>
            </div>
          )}

          {tab === 'computer' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={card}>
                <b style={{ fontSize: 13 }}>Open a project folder</b>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.5 }}>
                  Pick a folder that contains <span className="mono">project.tcs</span>, or any folder of source files (.ino, .c, .cpp, .py …) to import it.
                  {canPickFolder() ? ' The folder stays linked so you can save back into it.' : ' This browser can open folders but not save back into them — use Download Project, or Chrome / Edge / the desktop app.'}
                </div>
                <div><button className="btn btn-primary" onClick={openFolder}><FolderOpen size={14} /> Choose folder…</button></div>
                <input
                  ref={dirInput}
                  type="file"
                  hidden
                  // @ts-expect-error non-standard but widely supported directory picker attribute
                  webkitdirectory=""
                  multiple
                  onChange={(e) => {
                    const list = e.target.files;
                    if (!list?.length) return;
                    const name = (list[0] as File & { webkitRelativePath?: string }).webkitRelativePath?.split('/')[0] || 'project';
                    void run('Reading folder…', async () => finishPicked(name, await readFileList(list)));
                    e.target.value = '';
                  }}
                />
              </div>

              {link?.type === 'folder' && (
                <div style={card}>
                  <b style={{ fontSize: 13 }}>Linked folder: {link.name}</b>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button className="btn btn-primary" onClick={saveToFolder}><Save size={14} /> Save “{projectName}” to folder</button>
                    <button className="btn" onClick={() => onLinkChange(null)}>Unlink</button>
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'git' && backend === false && (
            <div style={card}>
              <b style={{ fontSize: 13 }}>Git needs the desktop app or `npm start`</b>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.5 }}>
                Cloning, committing and pushing run through the local studio backend, which this web build doesn't have. You can still open a public repo read-only from the “Public repo” tab.
              </div>
            </div>
          )}

          {tab === 'git' && backend && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={card}>
                <b style={{ fontSize: 13 }}>Clone a repository</b>
                <input className="input" placeholder="https://github.com/owner/repo  ·  git@github.com:owner/repo.git" value={repoUrl} onChange={(e) => setRepoUrl(e.target.value)} />
                <div><button className="btn btn-primary" disabled={!repoUrl.trim()} onClick={cloneRepo}><GitBranch size={14} /> Clone &amp; open</button></div>
              </div>

              <div style={card}>
                <b style={{ fontSize: 13 }}>GitHub access {auth?.linked ? <span className="chip chip-green">linked · {auth.source}</span> : <span className="chip chip-amber">not linked (public repos only)</span>}</b>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Needed for private repos and for pushing. Your token is sent only to GitHub (as a git credential for that host).</div>
                <div className="resp-grid-2">
                  <div>
                    <label style={field}>Personal access token (needs “repo” scope)</label>
                    <input className="input mono" type="password" autoComplete="off" placeholder="ghp_… / github_pat_…" value={token} onChange={(e) => setToken(e.target.value)} />
                    <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 11.5, marginTop: 4 }}>
                      <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember on this computer (plain file, owner-only permissions)
                    </label>
                    <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                      <button className="btn btn-sm btn-primary" disabled={!token.trim()} onClick={saveTokenNow}>Use token</button>
                      {auth?.linked && <button className="btn btn-sm" onClick={() => run('Removing…', async () => { setAuth(await git.setToken(null, false)); })}>Forget token</button>}
                    </div>
                  </div>
                  <div>
                    <label style={field}>Or sign in with GitHub</label>
                    {device ? (
                      <div style={{ fontSize: 12.5, lineHeight: 1.6 }}>
                        Open <a href={device.uri} target="_blank" rel="noreferrer" style={{ color: 'var(--accent-hover)' }}>{device.uri}</a> and enter<br />
                        <b className="mono" style={{ fontSize: 18, letterSpacing: 2 }}>{device.code}</b>
                        <div style={{ color: 'var(--text-muted)' }}>Waiting for approval…</div>
                      </div>
                    ) : (
                      <>
                        <button className="btn btn-sm" disabled={!auth?.deviceFlowAvailable} onClick={startDevice}><Github size={13} /> Sign in with GitHub</button>
                        {!auth?.deviceFlowAvailable && <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>Needs an OAuth app client id: set <span className="mono">githubClientId</span> in studio.config.json. Or use a token, or run <span className="mono">gh auth login</span> (picked up automatically).</div>}
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div style={card}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <b style={{ fontSize: 13 }}>Projects on this computer (Projects/ folder)</b>
                  <button className="btn btn-sm" onClick={() => void refresh()}><RefreshCw size={12} /></button>
                </div>
                <div>
                  <label style={field}>Commit message</label>
                  <input className="input" value={commitMsg} onChange={(e) => setCommitMsg(e.target.value)} />
                </div>
                {entries.length === 0 && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Nothing here yet — clone a repository above.</div>}
                {entries.map((e) => (
                  <div key={e.folder} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', borderTop: '1px solid var(--border)', paddingTop: 8 }}>
                    <div style={{ flex: 1, minWidth: 160 }}>
                      <b className="mono">{e.folder}</b>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        {e.isRepo
                          ? `${e.status?.branch ?? 'git'} · ${e.status?.changes?.length ?? 0} changed · ${e.status?.ahead ?? 0} to push`
                          : 'plain folder'}
                        {!e.hasProject && ' · no project.tcs'}
                        {link?.type === 'repo' && link.folder === e.folder && ' · linked'}
                      </div>
                    </div>
                    <button className="btn btn-sm" disabled={!e.hasProject} onClick={() => openRepoFolder(e.folder)}><Upload size={12} /> Open</button>
                    {e.isRepo && (
                      <>
                        <button className="btn btn-sm" onClick={() => pullRepo(e.folder)}>Pull</button>
                        <button className="btn btn-sm btn-primary" title="Save the open project into this folder, commit, push" onClick={() => commitPush(e.folder)}><GitCommit size={12} /> Save, commit &amp; push</button>
                      </>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'public' && (
            <div style={card}>
              <b style={{ fontSize: 13 }}>Open a public GitHub repository</b>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.5 }}>
                Downloads the repo's files in your browser (no sign-in). Opens <span className="mono">project.tcs</span> if present, otherwise imports the source files. Read-only — to push changes use the GitHub / Git tab in the desktop app.
              </div>
              <input className="input" placeholder="https://github.com/owner/repo (or …/tree/branch)" value={publicUrl} onChange={(e) => setPublicUrl(e.target.value)} />
              <div><button className="btn btn-primary" disabled={!publicUrl.trim()} onClick={openPublic}><Download size={14} /> Download &amp; open</button></div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
