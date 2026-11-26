import React, { useEffect, useMemo, useState } from 'react';
import { File as FileIcon, Folder, FolderOpen, FilePlus, FolderPlus, Pencil, Trash2 } from 'lucide-react';
import type { FolderWorkspace } from '../hooks/useFolderWorkspace';
import type { TreeNode } from '../services/folderTree';
import { copyPath, gitMarks, type Mark } from '../services/folderTreeUi';
import { getDesktopGit } from '../services/githubBridge';
import { makeFT, type FKey } from '../services/folderStrings';

const ltr: React.CSSProperties = { direction: 'ltr', unicodeBidi: 'isolate', textAlign: 'start' };
const card: React.CSSProperties = { border: '1px solid var(--border)', borderRadius: 8, padding: 10, marginBlockEnd: 10, color: 'var(--text-main)' };
const muted: React.CSSProperties = { color: 'var(--text-muted)', fontSize: 12, margin: '4px 0' };
const row: React.CSSProperties = { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' };
const iconBtn: React.CSSProperties = { padding: '2px 5px', lineHeight: 1 };
const PROJECT_FILE = 'project.tcs';
const MARK_KEY: Record<Mark, FKey> = { modified: 'mModified', untracked: 'mNew', deleted: 'mDeleted', added: 'mAdded', 'contains-changes': 'mInside' };

type Prompt = { kind: 'file' | 'folder' | 'rename'; base: string; from?: string } | null;
interface Props { ws: FolderWorkspace; onClose: () => void; lang?: string }

const flat = (nodes: TreeNode[], out = new Set<string>()): Set<string> => { for (const n of nodes) { out.add(n.path); if (n.children) flat(n.children, out); } return out; };
const reasonKey = (r: string): FKey => (r === 'appeared-on-disk' ? 'cAppeared' : r === 'removed-on-disk' ? 'cRemoved' : 'cChanged');

/** The project folder as it will be pushed: real files as files, folders as folders. Works on the useFolderWorkspace state. */
export const FolderTreePanel: React.FC<Props> = ({ ws, onClose, lang }) => {
  const t = makeFT(lang);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [prompt, setPrompt] = useState<Prompt>(null);
  const [name, setName] = useState('');
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [del, setDel] = useState<TreeNode | null>(null);
  const [askReload, setAskReload] = useState(false);
  const [keepAsk, setKeepAsk] = useState(false);
  const [marks, setMarks] = useState<Map<string, Mark>>(new Map());
  const writable = ws.writable;
  const buf = ws.activeFile ? ws.buffers[ws.activeFile] : undefined;

  useEffect(() => {
    const api = getDesktopGit();
    if (!api || !ws.rootId || ws.status === 'closed') { setMarks(new Map()); return; }
    let live = true;
    void api.vcs.status({ rootId: ws.rootId }).then((r) => { if (live) setMarks(r.ok ? gitMarks(r.data.files) : new Map()); }).catch(() => { if (live) setMarks(new Map()); });
    return () => { live = false; };
  }, [ws.rootId, ws.treeRevision, ws.diskChanged, ws.status]);

  const taken = useMemo(() => flat(ws.tree), [ws.tree]);
  const parentOf = (p: string) => { const i = p.lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i); };
  const join = (base: string, n: string) => (base ? `${base}/${n}` : n);

  const startPrompt = (kind: 'file' | 'folder' | 'rename', base: string, from?: string) => { setPrompt({ kind, base, from }); setName(from ? from.slice(from.lastIndexOf('/') + 1) : ''); setErr(''); setDel(null); };
  const submit = async () => {
    if (!prompt) return;
    const n = name.trim();
    if (!n || n === '.' || n === '..' || /[\\/]/.test(n) || n.includes('\0')) { setErr(t('badName')); return; }
    const to = join(prompt.base, n);
    const r = prompt.kind === 'file' ? await ws.newFile(to) : prompt.kind === 'folder' ? await ws.newFolder(to) : await ws.rename(prompt.from!, to);
    if (r.status === 'exists') { setErr(t('exists')); return; }
    if (r.status === 'done') { setPrompt(null); setErr(''); if (prompt.base) setOpen((o) => ({ ...o, [prompt.base]: true })); }
  };
  const confirmDelete = async () => { if (!del) return; const r = await ws.remove(del.path); if (r.status === 'done') setDel(null); };

  const reloadNow = async () => { setAskReload(false); await ws.reload(); };
  const onReloadClick = () => { if (ws.dirty || ws.dirtyFiles.length > 0) setAskReload(true); else void reloadNow(); };

  const renderNode = (n: TreeNode, depth: number): React.ReactNode => {
    const mark = marks.get(n.path);
    const expanded = n.dir && open[n.path];
    return (
      <li key={n.path} role="treeitem" aria-expanded={n.dir ? !!expanded : undefined} data-path={n.path} data-kind={n.dir ? 'folder' : 'file'} data-mark={mark}
        style={{ listStyle: 'none' }}>
        <div style={{ ...row, flexWrap: 'nowrap', paddingInlineStart: depth * 14, justifyContent: 'space-between' }}>
          <button className="btn btn-sm" style={{ ...iconBtn, border: 'none', background: 'transparent', color: 'var(--text-main)', flex: 1, justifyContent: 'flex-start', gap: 6, minWidth: 0 }}
            onClick={() => (n.dir ? setOpen((o) => ({ ...o, [n.path]: !o[n.path] })) : void ws.openFile(n.path))}>
            {n.dir ? (expanded ? <FolderOpen size={14} aria-hidden /> : <Folder size={14} aria-hidden />) : <FileIcon size={14} aria-hidden />}
            <span data-name style={{ ...ltr, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{n.name}</span>
          </button>
          <span style={{ ...row, flexWrap: 'nowrap', gap: 2 }}>
            {mark && <span style={{ fontSize: 11, color: mark === 'contains-changes' ? 'var(--text-muted)' : 'var(--accent-text)' }}>{t(MARK_KEY[mark])}</span>}
            {writable && n.dir && <>
              <button className="btn btn-sm" style={iconBtn} aria-label={`${t('newFile')} in ${n.path}`} title={t('newFile')} onClick={() => startPrompt('file', n.path)}><FilePlus size={12} /></button>
              <button className="btn btn-sm" style={iconBtn} aria-label={`${t('newFolder')} in ${n.path}`} title={t('newFolder')} onClick={() => startPrompt('folder', n.path)}><FolderPlus size={12} /></button>
            </>}
            {writable && n.path !== PROJECT_FILE && <>
              <button className="btn btn-sm" style={iconBtn} aria-label={`${t('rename')} ${n.path}`} title={t('rename')} onClick={() => startPrompt('rename', parentOf(n.path), n.path)}><Pencil size={12} /></button>
              <button className="btn btn-sm" style={iconBtn} aria-label={`${t('delete')} ${n.path}`} title={t('delete')} onClick={() => { setDel(n); setPrompt(null); }}><Trash2 size={12} /></button>
            </>}
          </span>
        </div>
        {expanded && n.children && <ul role="group" style={{ margin: 0, padding: 0 }}>{n.children.map((c) => renderNode(c, depth + 1))}</ul>}
      </li>
    );
  };

  const c = ws.conflict;
  const onSaveCopy = async () => {
    if (!c) return;
    setNote('');
    if (c.scope === 'project') {
      const r = await ws.saveProjectCopy();
      if (r.status === 'saved') setNote(t('copyFolderSaved', r.name));
      else if (r.status === 'conflict') setNote(t('copyTaken'));
      return; // the conflict stays open: the person still picks reload or keep mine
    }
    const path = c.paths[0].path; const b = ws.buffers[path]; if (!b) return;
    const to = copyPath(path, (p) => taken.has(p));
    const r = await ws.newFile(to, b.text);
    if (r.status === 'done') { ws.dismissConflict(); setNote(t('copySaved', to)); }
  };
  const keepMine = async () => { if (!c) return; setKeepAsk(false); if (c.scope === 'file') await ws.saveFile(c.paths[0].path, { force: true }); else await ws.save({ force: true }); };
  const reloadConflict = async () => { if (!c) return; setKeepAsk(false); if (c.scope === 'file') await ws.reloadFile(c.paths[0].path); else await ws.reload(); };

  return (
    <div className="modal-backdrop">
      <div className="modal-card" role="dialog" aria-label={t('title')} style={{ maxWidth: 720, width: '96vw' }}>
        <div className="modal-header"><strong>{t('title')}{ws.name ? ` · ${ws.name}` : ''}</strong><button className="btn" onClick={onClose}>{t('close')}</button></div>
        <div className="modal-body" style={{ maxHeight: '78vh', overflow: 'auto' }}>
          {(ws.message || note) && <div role="status" style={card}>{ws.message || note}</div>}

          <div style={{ ...row, marginBlockEnd: 8 }}>
            <button className="btn" disabled={ws.busy} onClick={() => { setNote(''); void ws.openFolder(); }}>{t('openFolder')}</button>
            {ws.status !== 'closed' && <button className="btn" onClick={() => ws.closeFolder()}>{t('closeFolder')}</button>}
            {writable && ws.status === 'ready' && ws.dirty && <button className="btn" disabled={ws.busy} onClick={() => void ws.save()}>{t('saveProject')}</button>}
          </div>

          {ws.status !== 'closed' && !writable && <p style={card}>{t('readOnly')}</p>}
          {ws.status === 'no-project' && writable && <div style={card}><p style={muted}>{t('noProject')}</p><button className="btn" disabled={ws.busy} onClick={() => void ws.save()}>{t('noProjectBtn')}</button></div>}
          {ws.dirty && <p style={muted}>{t('unsaved')}</p>}
          {ws.diskChanged && <div style={card}><p style={muted}>{t('diskChanged')}</p><button className="btn" disabled={ws.busy} onClick={onReloadClick}>{t('reloadDisk')}</button></div>}
          {askReload && <div role="alertdialog" aria-label={t('reloadDisk')} style={card}><p>{t('reloadAsk')}</p><div style={row}><button className="btn" onClick={() => setAskReload(false)}>{t('cancel')}</button><button className="btn" onClick={() => void reloadNow()}>{t('reloadYes')}</button></div></div>}

          {c && (
            <div role="alertdialog" data-conflict aria-label={t('conflictTitle')} style={{ ...card, borderColor: 'var(--danger, var(--accent-text))' }}>
              <strong>{t('conflictTitle')}</strong>
              <ul style={{ margin: '6px 0', padding: 0 }}>{c.paths.map((p) => <li key={p.path} style={{ listStyle: 'none' }}>{(() => { const [pre, post] = t(reasonKey(p.reason), '\u0000').split('\u0000'); return <>{pre}<bdi style={ltr}>{p.path}</bdi>{post}</>; })()}</li>)}</ul>
              <p style={muted}>{t('cNothing')}</p>
              {keepAsk ? (
                <div><p>{t('keepMineWarn')}</p><div style={row}><button className="btn" onClick={() => setKeepAsk(false)}>{t('cancel')}</button><button className="btn" onClick={() => void keepMine()}>{t('keepMineYes')}</button></div></div>
              ) : (
                <div style={row}>
                  <button className="btn btn-primary" autoFocus onClick={() => void reloadConflict()}>{t('reloadFromDisk')}</button>
                  <button className="btn" disabled={ws.busy} onClick={() => void onSaveCopy()}>{t('saveAsCopy')}</button>
                  <button className="btn" onClick={() => setKeepAsk(true)}>{t('keepMine')}</button>
                </div>
              )}
            </div>
          )}

          {ws.status === 'closed' ? <p style={muted}>{t('noFolder')}</p> : (
            <section aria-label={t('folderTree')} style={card}>
              {writable && <div style={{ ...row, marginBlockEnd: 6 }}>
                <button className="btn btn-sm" onClick={() => startPrompt('file', '')}>{t('newFile')}</button>
                <button className="btn btn-sm" onClick={() => startPrompt('folder', '')}>{t('newFolder')}</button>
              </div>}
              {prompt && (
                <div style={{ ...row, marginBlockEnd: 6 }}>
                  <input className="input" dir="ltr" aria-label={t('namePlaceholder')} placeholder={t('namePlaceholder')} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void submit(); }} />
                  <button className="btn btn-sm" onClick={() => void submit()}>{prompt.kind === 'rename' ? t('rename') : t('create')}</button>
                  <button className="btn btn-sm" onClick={() => { setPrompt(null); setErr(''); }}>{t('cancel')}</button>
                  {err && <span style={{ ...muted, color: 'var(--text-main)' }}>{err}</span>}
                </div>
              )}
              {del && (
                <div role="alertdialog" aria-label={t('delete')} style={{ ...card, marginBlockEnd: 6 }}>
                  <p>{del.dir ? t('deleteFolderAsk', del.path) : t('deleteFileAsk', del.path)}</p>
                  <p style={muted}>{t('deleteWarn')}</p>
                  <div style={row}><button className="btn" onClick={() => setDel(null)}>{t('cancel')}</button><button className="btn btn-danger" onClick={() => void confirmDelete()}>{t('deleteYes')}</button></div>
                </div>
              )}
              {ws.tree.length === 0 ? <p style={muted}>{t('empty')}</p> : <ul role="tree" style={{ margin: 0, padding: 0 }}>{ws.tree.map((n) => renderNode(n, 0))}</ul>}
              {ws.truncated && <p style={muted}>{t('truncated')}</p>}
            </section>
          )}

          {ws.status !== 'closed' && (buf ? (
            <section style={card}>
              <div style={{ ...row, justifyContent: 'space-between' }}>
                <strong style={ltr}>{buf.path}</strong>
                <span style={row}>
                  {buf.dirty && <span style={muted}>{t('unsavedFile')}</span>}
                  {writable && buf.dirty && !buf.source && <button className="btn btn-sm" disabled={ws.busy} onClick={() => void ws.saveFile(buf.path)}>{t('saveFile')}</button>}
                  <button className="btn btn-sm" onClick={() => ws.closeFile(buf.path)}>{t('closeFile')}</button>
                </span>
              </div>
              <Editor key={buf.path} path={buf.path} text={buf.text} readOnly={!writable} label={t('editing', buf.path)} onChange={(v) => ws.editFile(buf.path, v)} />
            </section>
          ) : <p style={muted}>{t('pickFile')}</p>)}
        </div>
      </div>
    </div>
  );
};

/** Keeps the text being typed locally so source files (whose text lives in the project) do not lose the caret. */
const Editor: React.FC<{ path: string; text: string; readOnly: boolean; label: string; onChange: (v: string) => void }> = ({ text, readOnly, label, onChange }) => {
  const [v, setV] = useState(text);
  return <textarea aria-label={label} dir="ltr" readOnly={readOnly} spellCheck={false} value={v} onChange={(e) => { setV(e.target.value); onChange(e.target.value); }}
    style={{ ...ltr, width: '100%', minHeight: 200, fontFamily: 'monospace', fontSize: 12, background: 'var(--bg-input, transparent)', color: 'var(--text-main)', border: '1px solid var(--border)', borderRadius: 6, padding: 8, boxSizing: 'border-box' }} />;
};
