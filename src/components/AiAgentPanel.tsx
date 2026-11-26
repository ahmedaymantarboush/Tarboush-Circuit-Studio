import { friendlyAiError } from '../services/ai/errors';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, ChevronDown, ChevronRight, Eye, EyeOff, FileText, RefreshCw, Send, Settings, Square, Trash2 } from 'lucide-react';
import type { CircuitTelemetry, ComponentDefinition, TcsProject } from '../types/circuit';
import type { AiOperation, AiSettings, ChatMessage } from '../services/ai/types';
import { applyOperations, diffFiles, lineDiff } from '../services/ai/changes';
import { runTurn } from '../services/ai/agent';
import { DEFAULT_MODELS } from '../services/ai/gemini';
import { createProvider, type AiProvider } from '../services/ai/provider';
import { getDesktopAi, type DesktopAi } from '../services/aiBridge';
import { loadAiSettings, saveAiSettings } from '../services/ai/settings';
import { webSession } from '../services/ai/webSession';

interface Props {
  project: TcsProject;
  /** The app keeps custom parts outside the project; the AI sees and extends them through this. */
  customComponents: ComponentDefinition[];
  telemetry: CircuitTelemetry;
  messages: ChatMessage[];
  setMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  /** Called only after the user approves. The caller owns saving / undo history / engine rebuild. */
  /** `complete` is true only when every selected change worked (all or nothing). The receiver must refuse otherwise. */
  onApply: (next: TcsProject, notice: string, complete: boolean) => void;
}

const opLabel = (o: AiOperation) =>
  o.type.replace(/_/g, ' ') + (o.path ? ` ${o.path}` : o.from ? ` ${o.from} → ${o.to}` : o.id ? ` ${o.id}` : o.kind ? ` ${o.kind}${o.name ? ` (${o.name})` : ''}` : o.boardKind ? ` ${o.boardKind}` : '');

type WebStatus = { available: boolean; configured: boolean };

/** Optional unofficial fallback used when no API key is entered. */
const WebFallback: React.FC<{ status: WebStatus; onChange: (s: WebStatus) => void }> = ({ status, onChange }) => {
  const [capture, setCapture] = useState('');
  const [msg, setMsg] = useState('');
  const apply = async (value: string | null) => {
    try {
      const r = await webSession.configure(value);
      onChange({ available: true, configured: r.configured });
      setCapture('');
      setMsg(value ? 'Saved on this computer.' : 'Removed.');
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
      <b style={{ fontSize: 12 }}>
        No API key? Web-session fallback (unofficial){' '}
        {status.configured ? <span className="chip chip-green">configured</span> : <span className="chip chip-amber">not set</span>}
      </b>
      {!status.available ? (
        <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Needs the local backend (run the app with <span className="mono">npm start</span> or the desktop app).</div>
      ) : (
        <>
          <div style={{ fontSize: 11, color: 'var(--syn-warn)', lineHeight: 1.5 }}>
            Uses Google's private Gemini web endpoint, not the official API: it can stop working at any time and may not be allowed by Google's terms. The pasted session stays in a local, git-ignored file on this computer; keep it private and never commit it. The official API key above is the reliable option.
          </div>
          <textarea
            className="input mono"
            rows={3}
            spellCheck={false}
            placeholder={'gemini.google.com → DevTools → Network → send a message → right-click the "batchexecute" request → Copy → Copy as fetch → paste here'}
            value={capture}
            onChange={(e) => setCapture(e.target.value)}
          />
          <div style={{ display: 'flex', gap: 6 }}>
            <button className="btn btn-sm btn-primary" disabled={!capture.trim()} onClick={() => void apply(capture.trim())}>Save web session</button>
            {status.configured && <button className="btn btn-sm" onClick={() => void apply(null)}>Remove</button>}
          </div>
          {msg && <div style={{ fontSize: 11.5, color: /saved|removed/i.test(msg) ? 'var(--syn-ok)' : 'var(--syn-err)' }}>{msg}</div>}
        </>
      )}
    </div>
  );
};

const SettingsPanel: React.FC<{ settings: AiSettings; onChange: (s: AiSettings) => void; web: WebStatus; onWeb: (s: WebStatus) => void; desktop: DesktopAi | null; keyStored: boolean; onKeyStored: (v: boolean) => void }> = ({ settings, onChange, web, onWeb, desktop, keyStored, onKeyStored }) => {
  const [show, setShow] = useState(false);
  const [draftKey, setDraftKey] = useState('');
  const providerId = settings.provider ?? 'gemini';
  const compat = providerId === 'openai-compat';
  const saveKey = async () => {
    if (!desktop) return;
    const r = await desktop.saveKey(providerId, draftKey.trim(), compat ? settings.baseUrl : undefined);
    if (r.ok) { setDraftKey(''); onKeyStored(r.data.connected); setStatus(r.data.warning ?? 'Key saved in the OS keychain.'); } else setStatus(r.error.message);
  };
  const clearKey = async () => {
    if (!desktop) return;
    const r = await desktop.clearKey(providerId);
    if (r.ok) { onKeyStored(r.data.connected); setStatus('Key removed.'); } else setStatus(r.error.message);
  };
  const ready = compat ? !!settings.baseUrl?.trim() : desktop ? keyStored : !!settings.apiKey;
  const [models, setModels] = useState<string[]>(DEFAULT_MODELS);
  const [status, setStatus] = useState('');
  const set = (patch: Partial<AiSettings>) => onChange({ ...settings, ...patch });

  const loadModels = async () => {
    setStatus('Checking…');
    try {
      const p = createProvider(settings, { desktop, desktopKeyStored: keyStored });
      const list = (await p?.listModels?.()) ?? [];
      setModels(list.length ? list : DEFAULT_MODELS);
      setStatus(`Key works · ${list.length} models available`);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'Failed');
    }
  };

  return (
    <div style={{ background: 'var(--bg-deep)', border: '1px solid var(--border)', borderRadius: 8, padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div>
        <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>Model provider</label>
        <select className="input" value={providerId} onChange={(e) => set({ provider: e.target.value as AiSettings['provider'] })}>
          <option value="gemini">Google Gemini (free tier available)</option>
          <option value="openai-compat">Local or OpenAI-compatible server (Ollama, LM Studio…)</option>
        </select>
      </div>
      {compat && (
        <div>
          <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>Server address</label>
          <input className="input mono" spellCheck={false} placeholder="http://127.0.0.1:11434/v1" value={settings.baseUrl ?? ''} onChange={(e) => set({ baseUrl: e.target.value.trim() })} />
          <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 3 }}>https, or http on this computer only. A key is optional for local servers. A saved key only works with the address it was saved for.</div>
        </div>
      )}
      <div>
        <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>{compat ? 'API key (optional)' : 'Google Gemini API key'}</label>
        <div style={{ display: 'flex', gap: 6 }}>
          <input
            className="input mono"
            type={show ? 'text' : 'password'}
            autoComplete="off"
            spellCheck={false}
            placeholder={desktop ? (keyStored ? 'Saved in the OS keychain' : compat ? 'Optional' : 'AIza…') : compat ? 'Optional' : 'AIza…'}
            value={desktop ? draftKey : settings.apiKey}
            onChange={(e) => (desktop ? setDraftKey(e.target.value.trim()) : set({ apiKey: e.target.value.trim() }))}
          />
          <button className="btn btn-sm" onClick={() => setShow((v) => !v)} title={show ? 'Hide key' : 'Show key'}>{show ? <EyeOff size={13} /> : <Eye size={13} />}</button>
          {desktop && <button className="btn btn-sm" disabled={draftKey.trim().length < 8} onClick={saveKey}>Save</button>}
          {desktop && keyStored && <button className="btn btn-sm" onClick={clearKey}>Remove</button>}
        </div>
        <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 3 }}>
          {desktop
            ? 'The key is kept in your operating system keychain by the app, not in the page, and is never shown again. '
            : 'Stored in plain text in this browser (no secure store here); use the desktop app to keep it in the OS keychain. '}
          {!compat && 'Create one free at aistudio.google.com/apikey. '}
          Your project's file tree and the files the AI asks for are sent with each request.
        </div>
      </div>

      <div className="resp-grid-2">
        <div>
          <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>Model</label>
          <div style={{ display: 'flex', gap: 6 }}>
            <input className="input mono" list="tcs-ai-models" value={settings.model} onChange={(e) => set({ model: e.target.value.trim() })} />
            <datalist id="tcs-ai-models">{models.map((m) => <option key={m} value={m} />)}</datalist>
            <button className="btn btn-sm" disabled={!ready} onClick={loadModels} title="Load the models your key can use"><RefreshCw size={13} /></button>
          </div>
        </div>
        <div>
          <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>Creativity (temperature): {settings.temperature.toFixed(1)}</label>
          <input type="range" min={0} max={1} step={0.1} value={settings.temperature} onChange={(e) => set({ temperature: Number(e.target.value) })} style={{ width: '100%' }} />
        </div>
      </div>

      <div>
        <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>Extra instructions (added to the system prompt)</label>
        <textarea
          className="input"
          rows={2}
          placeholder="e.g. Always comment code in Arabic. Prefer ESP-IDF over Arduino on ESP boards."
          value={settings.extraInstructions}
          onChange={(e) => set({ extraInstructions: e.target.value })}
        />
      </div>
      {status && <div style={{ fontSize: 11.5, color: status.startsWith('Key works') ? 'var(--syn-ok)' : 'var(--syn-err)' }}>{status}</div>}
      <WebFallback status={web} onChange={onWeb} />
      <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>App build: {typeof __BUILD_TIME__ !== 'undefined' ? __BUILD_TIME__ : 'dev'} — if the AI behaves like an old version, rebuild / reinstall the desktop app.</div>
    </div>
  );
};

const DiffView: React.FC<{ before: string | null; after: string | null }> = ({ before, after }) => {
  const lines = useMemo(() => lineDiff(before, after), [before, after]);
  return (
    <pre className="mono" style={{ margin: 0, maxHeight: 240, overflow: 'auto', fontSize: 11, lineHeight: 1.45, background: 'var(--code-bg)', border: '1px solid var(--border)', borderRadius: 6, padding: 6 }}>
      {lines.map((l, i) => (
        <div key={i} style={{ whiteSpace: 'pre', color: l.t === 'add' ? 'var(--syn-ok)' : l.t === 'del' ? 'var(--syn-err)' : 'var(--text-muted)', background: l.t === 'add' ? 'rgba(34,197,94,0.10)' : l.t === 'del' ? 'rgba(239,68,68,0.10)' : undefined }}>
          {l.t === 'add' ? '+ ' : l.t === 'del' ? '- ' : '  '}{l.text}
        </div>
      ))}
    </pre>
  );
};

/** Review card for one proposal. Nothing is applied until "Apply". */
export const Proposal: React.FC<{
  project: TcsProject;
  ops: AiOperation[];
  baseHashes?: Record<string, string>;
  /** `complete` is true only when every selected change worked (all or nothing). The receiver must refuse otherwise. */
  onApply: (next: TcsProject, notice: string, complete: boolean) => void;
  onResolve: (r: 'applied' | 'discarded', note?: string) => void;
  /** Unchecked operations live on the message, so the editor preview and this card always agree. */
  deselected: number[];
  onToggle: (index: number) => void;
}> = ({ project, ops, baseHashes, onApply, onResolve, deselected, onToggle }) => {
  const accepted = ops.map((_, i) => !deselected.includes(i));
  const [open, setOpen] = useState<Record<string, boolean>>({});
  // Few files: show the diffs straight away. Many files: collapsed, and Apply says none were opened.
  const AUTO_OPEN_MAX = 3;
  const chosen = ops.filter((_, i) => accepted[i]);
  const { project: preview, results, applied } = useMemo(() => applyOperations(project, chosen, { baseHashes, atomic: true }), [project, accepted, ops, baseHashes]); // eslint-disable-line react-hooks/exhaustive-deps
  const fileChanges = useMemo(() => diffFiles(project, preview), [project, preview]);
  const resultFor = new Map(chosen.map((op, i) => [op, results[i]]));
  const isOpen = (path: string) => open[path] ?? fileChanges.length <= AUTO_OPEN_MAX;
  const noneOpened = fileChanges.length > AUTO_OPEN_MAX && !fileChanges.some((c) => isOpen(c.path));
  const okCount = results.filter((r) => r.ok).length;
  const failedCount = results.length - okCount;

  return (
    <div style={{ border: '1px solid var(--accent)', borderRadius: 8, background: 'var(--accent-soft)', padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ fontWeight: 700, fontSize: 12.5 }}>Proposed changes — not applied yet</div>
      {ops.map((op, i) => {
        const r = resultFor.get(op);
        return (
          <label key={i} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12, cursor: 'pointer' }}>
            <input type="checkbox" checked={accepted[i]} onChange={() => onToggle(i)} style={{ marginTop: 2 }} />
            <span style={{ flex: 1 }}>
              <span style={{ color: r && !r.ok ? 'var(--syn-err)' : undefined }}>
                {r ? (r.ok ? r.summary : `✗ ${opLabel(op)} — ${r.summary}`) : opLabel(op)}
              </span>
              {op.reason && <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>{op.reason}</div>}
              {r?.ok && r.warnings?.map((w, k) => (
                <div key={`w${k}`} style={{ color: 'var(--syn-warn)', fontSize: 11 }}>⚠ {w}</div>
              ))}
              {r?.ok && r.edits?.map((d, k) => (
                <div key={k} className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
                  line {d.line}, col {d.column}:
                  {d.removed && <span style={{ color: 'var(--syn-err)' }}> −{JSON.stringify(d.removed.length > 70 ? d.removed.slice(0, 70) + '…' : d.removed)}</span>}
                  {d.inserted && <span style={{ color: 'var(--syn-ok)' }}> +{JSON.stringify(d.inserted.length > 70 ? d.inserted.slice(0, 70) + '…' : d.inserted)}</span>}
                </div>
              ))}
            </span>
          </label>
        );
      })}

      {fileChanges.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {fileChanges.map((c) => (
            <div key={c.path}>
              <button className="btn btn-sm" style={{ width: '100%', justifyContent: 'flex-start' }} onClick={() => setOpen((o) => ({ ...o, [c.path]: !isOpen(c.path) }))}>
                {isOpen(c.path) ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                <FileText size={12} />
                <span className="mono" style={{ flex: 1, textAlign: 'left' }}>{c.path}</span>
                <span style={{ color: c.kind === 'created' ? 'var(--syn-ok)' : c.kind === 'deleted' ? 'var(--syn-err)' : 'var(--syn-warn)' }}>{c.kind}</span>
              </button>
              {isOpen(c.path) && <DiffView before={c.before} after={c.after} />}
            </div>
          ))}
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <button
          className="btn btn-primary"
          disabled={okCount === 0 || failedCount > 0 || !applied}
          onClick={() => {
            if (failedCount > 0 || !applied) return; // all or nothing
            const skipped = ops.length - chosen.length;
            const note = `Applied ${okCount} of ${ops.length} change${ops.length === 1 ? '' : 's'}` + (skipped ? `; ${skipped} unchecked` : '');
            onApply(preview, `${note} (Ctrl+Z to undo)`, applied);
            onResolve('applied', note);
          }}
        >
          <Check size={14} /> Apply {okCount} change{okCount === 1 ? '' : 's'}
        </button>
        <button className="btn" onClick={() => onResolve('discarded')}><Trash2 size={14} /> Discard</button>
        {noneOpened && <span data-testid="none-opened" style={{ fontSize: 11, color: 'var(--syn-warn)' }}>{fileChanges.length} files changed, none opened</span>}
        {results.some((r) => !r.ok) && (
          <span style={{ fontSize: 11, color: 'var(--syn-warn)', display: 'inline-flex', gap: 4, alignItems: 'center' }}>
            <AlertTriangle size={12} /> Nothing is applied while a selected change fails. Uncheck it, or ask the AI to fix it.
          </span>
        )}
      </div>
    </div>
  );
};

export const AiAgentPanel: React.FC<Props> = ({ project: appProject, customComponents, telemetry, messages, setMessages, onApply }) => {
  const project = useMemo<TcsProject>(() => ({ ...appProject, customComponents }), [appProject, customComponents]);
  const [settings, setSettingsState] = useState<AiSettings>(loadAiSettings);
  const [web, setWeb] = useState<WebStatus>({ available: false, configured: false });
  const desktop = useMemo(() => getDesktopAi(), []);
  const [keyStored, setKeyStored] = useState(false);
  const [showSettings, setShowSettings] = useState(() => !loadAiSettings().apiKey && !desktop);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState('');
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  // Desktop: the key never stays in the page or in localStorage. An older plain-text key is moved into the OS keychain once.
  const setSettings = (s: AiSettings) => {
    const next = desktop ? { ...s, apiKey: '' } : s;
    setSettingsState(next);
    saveAiSettings(next);
  };
  const providerId = settings.provider ?? 'gemini';
  useEffect(() => {
    if (!desktop) return;
    let alive = true;
    void (async () => {
      if (settings.apiKey && providerId === 'gemini') {
        const r = await desktop.saveKey('gemini', settings.apiKey);
        if (r.ok) setSettings({ ...settings, apiKey: '' });
      }
      const st = await desktop.status(providerId);
      if (alive) {
        const ok = st.ok && st.data.connected;
        setKeyStored(ok);
        if (!ok && !settings.baseUrl && providerId === 'gemini') setShowSettings(true);
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desktop, providerId]);
  const provider = useMemo<AiProvider | null>(
    () => createProvider(settings, { desktop, desktopKeyStored: keyStored }) ?? (web.configured ? createProvider({ ...settings, provider: 'web-session' }) : null),
    [settings, desktop, keyStored, web.configured],
  );
  useEffect(() => {
    let alive = true;
    void webSession.status().then((s) => {
      if (alive) setWeb(s);
    });
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    // Nothing to follow yet: scrolling on first open pushed the top of the panel (the settings button) under the header on phones.
    if (messages.length === 0 && !busy) return;
    endRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [messages, busy]);

  const send = async () => {
    const text = input.trim();
    if (!text || busy) return;
    if (!provider) {
      setShowSettings(true);
      return;
    }
    const history = messages;
    setMessages((m) => [...m, { role: 'user', text }]);
    setInput('');
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      const r = await runTurn({ settings, provider, project, telemetry, history, userText: text, signal: ctrl.signal, onStatus: setBusy });
      // Every model message is shown (one bubble per round), the proposal hangs off the last one.
      const bubbles: ChatMessage[] = r.messages.map((m, i) => {
        const last = i === r.messages.length - 1;
        return {
          role: 'assistant',
          text: m.text || (last ? (r.operations.length ? 'Here are my proposed changes.' : '(no message)') : ''),
          filesRead: m.filesRead.length ? m.filesRead : undefined,
          ...(last && r.operations.length ? { operations: r.operations, baseHashes: r.baseHashes } : {}),
        };
      });
      setMessages((all) => [...all, ...bubbles]);
    } catch (e) {
      const aborted = e instanceof DOMException && e.name === 'AbortError';
      setMessages((m) => [...m, { role: 'assistant', text: aborted ? 'Stopped.' : friendlyAiError(e), error: true }]);
    } finally {
      setBusy('');
      abortRef.current = null;
    }
  };

  const lastProposal = messages.map((m, i) => ({ m, i })).filter(({ m }) => m.operations && !m.resolution).pop()?.i;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minHeight: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
          {provider && provider.id !== 'web-session'
            ? <>{provider.id === 'openai-compat' ? 'Local/compatible' : 'Gemini'} <b className="mono" style={{ color: 'var(--text-main)' }}>{settings.model}</b></>
            : web.configured ? <b style={{ color: 'var(--syn-warn)' }}>Gemini web session (unofficial, no key)</b> : <b style={{ color: 'var(--syn-err)' }}>{providerId === 'openai-compat' ? 'No server address' : 'No API key'}</b>}
          {' '}· changes are proposals until you apply them
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          {messages.length > 0 && <button className="btn btn-sm" onClick={() => setMessages([])}>Clear chat</button>}
          <button className={`btn btn-sm ${showSettings ? 'btn-primary' : ''}`} onClick={() => setShowSettings((v) => !v)}><Settings size={13} /> AI settings</button>
        </div>
      </div>

      {showSettings && <SettingsPanel settings={settings} onChange={setSettings} web={web} onWeb={setWeb} desktop={desktop} keyStored={keyStored} onKeyStored={setKeyStored} />}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: '42vh', overflowY: 'auto', paddingRight: 4 }}>
        {messages.length === 0 && (
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)', lineHeight: 1.55 }}>
            Ask for firmware, wiring, fixes or whole new parts. The AI sees your file tree and asks for the files it needs; every change is a proposal you approve.
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
              {[
                'Why does my LED stay off? Check the wiring and code.',
                'Add a DS3231 and print the time every second',
                'Create a new part: MAX31855 K-type thermocouple amplifier (SPI) and wire it to my board',
                'Explain what my firmware does',
              ].map((ex) => (
                <button key={ex} className="btn btn-sm btn-wrap" onClick={() => setInput(ex)}>{ex}</button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} style={{ alignSelf: m.role === 'user' ? 'flex-end' : 'stretch', maxWidth: m.role === 'user' ? '85%' : '100%' }}>
            <div
              style={{
                background: m.error ? 'rgba(239,68,68,0.12)' : m.role === 'user' ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                border: `1px solid ${m.error ? 'rgba(239,68,68,0.4)' : 'var(--border)'}`,
                borderRadius: 10, padding: '8px 11px', fontSize: 12.5, whiteSpace: 'pre-wrap', lineHeight: 1.5,
              }}
            >
              {m.text || (m.operations ? 'Here are my proposed changes.' : '…')}
              {m.filesRead && m.filesRead.length > 0 && (
                <div style={{ marginTop: 6, fontSize: 11, color: 'var(--text-muted)' }}>Read: {m.filesRead.join(', ')}</div>
              )}
              {m.resolution && (
                <div style={{ marginTop: 6, fontSize: 11, color: m.resolution === 'applied' ? 'var(--syn-ok)' : 'var(--text-muted)' }}>
                  {m.resolution === 'applied' ? '✓ ' : 'Discarded · '}{m.note ?? `${m.operations?.length} proposed change(s)`}
                </div>
              )}
            </div>
            {m.operations && !m.resolution && i === lastProposal && (
              <div style={{ marginTop: 6 }}>
                <Proposal
                  project={project}
                  ops={m.operations}
                  baseHashes={m.baseHashes}
                  onApply={onApply}
                  deselected={m.deselected ?? []}
                  onToggle={(k) => setMessages((all) => all.map((x, j) => (j === i ? { ...x, deselected: (x.deselected ?? []).includes(k) ? (x.deselected ?? []).filter((n) => n !== k) : [...(x.deselected ?? []), k] } : x)))}
                  onResolve={(r, note) => setMessages((all) => all.map((x, j) => (j === i ? { ...x, resolution: r, ...(note ? { note } : {}) } : x)))}
                />
              </div>
            )}
            {m.operations && !m.resolution && i !== lastProposal && <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>Superseded by a newer proposal.</div>}
          </div>
        ))}
        {busy && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{busy}</div>}
        <div ref={endRef} />
      </div>

      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
        <textarea
          className="input"
          rows={2}
          style={{ flex: 1, resize: 'vertical' }}
          placeholder="Describe what you want… (Ctrl+Enter to send)"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void send(); } }}
        />
        {busy ? (
          <button className="btn" onClick={() => abortRef.current?.abort()}><Square size={13} /> Stop</button>
        ) : (
          <button className="btn btn-primary" disabled={!input.trim()} onClick={() => void send()}><Send size={14} /> Send</button>
        )}
      </div>
    </div>
  );
};
