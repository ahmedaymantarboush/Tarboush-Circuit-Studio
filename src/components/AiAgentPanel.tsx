import { friendlyAiError } from '../services/ai/errors';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, ChevronDown, ChevronRight, Eye, EyeOff, FileText, RefreshCw, Send, Settings, Square, Trash2 } from 'lucide-react';
import type { CircuitTelemetry, ComponentDefinition, TcsProject } from '../types/circuit';
import type { AiOperation, AiSettings, ChatMessage } from '../services/ai/types';
import { applyOperations, diffFiles, lineDiff } from '../services/ai/changes';
import { runTurn } from '../services/ai/agent';
import { riskFlags } from '../services/ai/risk';
import { turnToBubbles } from '../services/ai/localize';
import { DEFAULT_MODELS } from '../services/ai/gemini';
import { createProvider, type AiProvider } from '../services/ai/provider';
import { getDesktopAi, type DesktopAi } from '../services/aiBridge';
import { loadAiSettings, saveAiSettings } from '../services/ai/settings';
import { webSession } from '../services/ai/webSession';
import { localizeLine } from '../services/ai/localize';
import { makeAiT, type AiT, type AiStrKey } from '../services/aiStrings';
import { isAr } from '../services/uiLang';
import { ErrorLine } from './ErrorLine';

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
  /** Interface language ('AR' switches the panel to Arabic, right to left). */
  lang?: string;
}

const opLabel = (o: AiOperation, t: AiT) =>
  t(`op.${o.type}` as AiStrKey) + (o.path ? ` ${o.path}` : o.from ? ` ${o.from} → ${o.to}` : o.id ? ` ${o.id}` : o.kind ? ` ${o.kind}${o.name ? ` (${o.name})` : ''}` : o.boardKind ? ` ${o.boardKind}` : '');

/** Progress texts come from the agent loop in English; show them in the panel's language. */
export function statusText(st: string, t: AiT): string {
  if (st === 'Thinking…') return t('thinking');
  if (st === 'Fixing problems in the proposal…') return t('fixing');
  const m = /^Reading files \(round (\d+)\)…$/.exec(st);
  return m ? t('readingRound', m[1]) : st;
}

type WebStatus = { available: boolean; configured: boolean };

/** Optional unofficial fallback used when no API key is entered. */
const WebFallback: React.FC<{ status: WebStatus; onChange: (s: WebStatus) => void; t: AiT; lang?: string }> = ({ status, onChange, t, lang }) => {
  const [capture, setCapture] = useState('');
  const [msg, setMsg] = useState('');
  const apply = async (value: string | null) => {
    try {
      const r = await webSession.configure(value);
      onChange({ available: true, configured: r.configured });
      setCapture('');
      setMsg(value ? t('webSaved') : t('webRemoved'));
    } catch (e) {
      setMsg(friendlyAiError(e, lang));
    }
  };
  return (
    <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
      <b style={{ fontSize: 12 }}>
        {t('webTitle')}{' '}
        {status.configured ? <span className="chip chip-green">{t('configured')}</span> : <span className="chip chip-amber">{t('notSet')}</span>}
      </b>
      {!status.available ? (
        <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t('needsBackend')}</div>
      ) : (
        <>
          <div style={{ fontSize: 11, color: 'var(--syn-warn)', lineHeight: 1.5 }}>
            {t('webWarn')}
          </div>
          <textarea
            className={`input mono${isAr(lang) && !capture ? ' ph-ar' : ''}`}
            rows={3}
            spellCheck={false}
            placeholder={t('webPlaceholder')}
            dir={isAr(lang) && !capture ? 'rtl' : 'ltr'} style={{ textAlign: 'start' }}
            value={capture}
            onChange={(e) => setCapture(e.target.value)}
          />
          <div style={{ display: 'flex', gap: 6 }}>
            <button className="btn btn-sm btn-primary" disabled={!capture.trim()} onClick={() => void apply(capture.trim())}>{t('saveWeb')}</button>
            {status.configured && <button className="btn btn-sm" onClick={() => void apply(null)}>{t('remove')}</button>}
          </div>
          {msg && (msg === t('webSaved') || msg === t('webRemoved') ? <div style={{ fontSize: 11.5, color: 'var(--syn-ok)' }}>{msg}</div> : <ErrorLine style={{ fontSize: 11.5 }}>{msg}</ErrorLine>)}
        </>
      )}
    </div>
  );
};

const SettingsPanel: React.FC<{ settings: AiSettings; onChange: (s: AiSettings) => void; web: WebStatus; onWeb: (s: WebStatus) => void; desktop: DesktopAi | null; keyStored: boolean; onKeyStored: (v: boolean) => void; lang?: string }> = ({ settings, onChange, web, onWeb, desktop, keyStored, onKeyStored, lang }) => {
  const t = makeAiT(lang);
  const [show, setShow] = useState(false);
  const [draftKey, setDraftKey] = useState('');
  const providerId = settings.provider ?? 'gemini';
  const compat = providerId === 'openai-compat';
  const saveKey = async () => {
    if (!desktop) return;
    const r = await desktop.saveKey(providerId, draftKey.trim(), compat ? settings.baseUrl : undefined);
    if (r.ok) { setDraftKey(''); onKeyStored(r.data.connected); setStatus(r.data.warning ? (isAr(lang) && r.data.warningCode === 'session-only' ? t('sessionOnlyKey') : r.data.warning) : t('keySaved')); } else setStatus(r.error.message);
  };
  const clearKey = async () => {
    if (!desktop) return;
    const r = await desktop.clearKey(providerId);
    if (r.ok) { onKeyStored(r.data.connected); setStatus(t('keyRemoved')); } else setStatus(r.error.message);
  };
  const ready = compat ? !!settings.baseUrl?.trim() : desktop ? keyStored : !!settings.apiKey;
  const [models, setModels] = useState<string[]>(DEFAULT_MODELS);
  const [status, setStatus] = useState('');
  const set = (patch: Partial<AiSettings>) => onChange({ ...settings, ...patch });

  const loadModels = async () => {
    setStatus(t('checking'));
    try {
      const p = createProvider(settings, { desktop, desktopKeyStored: keyStored });
      const list = (await p?.listModels?.()) ?? [];
      setModels(list.length ? list : DEFAULT_MODELS);
      setStatus(t('keyWorks', list.length));
    } catch (e) {
      setStatus(friendlyAiError(e, lang));
    }
  };

  return (
    <div style={{ background: 'var(--bg-deep)', border: '1px solid var(--border)', borderRadius: 8, padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div>
        <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('provider')}</label>
        <select className="input" value={providerId} onChange={(e) => set({ provider: e.target.value as AiSettings['provider'] })}>
          <option value="gemini">{t('provGemini')}</option>
          <option value="openai-compat">{t('provCompat')}</option>
        </select>
      </div>
      {compat && (
        <div>
          <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('serverAddr')}</label>
          <input className="input mono" dir="ltr" style={{ textAlign: 'start' }} spellCheck={false} placeholder="http://127.0.0.1:11434/v1" value={settings.baseUrl ?? ''} onChange={(e) => set({ baseUrl: e.target.value.trim() })} />
          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3 }}>{t('serverHelp')}</div>
        </div>
      )}
      <div>
        <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>{compat ? t('keyCompat') : t('keyGemini')}</label>
        <div style={{ display: 'flex', gap: 6 }}>
          <input
            // .mono sets direction ltr, so an Arabic prompt sits at the left edge; the placeholder here is Arabic when a key is
            // stored in the desktop build (savedInKeychain) or when the openai-compat provider is selected (optional), and never
            // on the 'AIza…' case, so the class is gated on exactly those two.
            className={`input mono${isAr(lang) && (compat || keyStored) ? ' ph-ar' : ''}`}
            dir="ltr"
            style={{ textAlign: 'start' }}
            type={show ? 'text' : 'password'}
            autoComplete="off"
            spellCheck={false}
            placeholder={desktop ? (keyStored ? t('savedInKeychain') : compat ? t('optional') : 'AIza…') : compat ? t('optional') : 'AIza…'}
            value={desktop ? draftKey : settings.apiKey}
            onChange={(e) => (desktop ? setDraftKey(e.target.value.trim()) : set({ apiKey: e.target.value.trim() }))}
          />
          <button className="btn btn-sm" onClick={() => setShow((v) => !v)} title={show ? t('hideKey') : t('showKey')}>{show ? <EyeOff size={13} /> : <Eye size={13} />}</button>
          {desktop && <button className="btn btn-sm" disabled={draftKey.trim().length < 8} onClick={saveKey}>{t('save')}</button>}
          {desktop && keyStored && <button className="btn btn-sm" onClick={clearKey}>{t('remove')}</button>}
        </div>
        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3 }}>
          {desktop ? t('keyHelpDesktop') : t('keyHelpWeb')}{' '}
          {!compat && `${t('keyCreate')} `}
          {t('sentNote')}
        </div>
      </div>

      <div className="resp-grid-2">
        <div>
          <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('model')}</label>
          <div style={{ display: 'flex', gap: 6 }}>
            <input className="input mono" dir="ltr" style={{ textAlign: 'start' }} list="tcs-ai-models" value={settings.model} onChange={(e) => set({ model: e.target.value.trim() })} />
            <datalist id="tcs-ai-models">{models.map((m) => <option key={m} value={m} />)}</datalist>
            <button className="btn btn-sm" disabled={!ready} onClick={loadModels} title={t('loadModels')}><RefreshCw size={13} /></button>
          </div>
        </div>
        <div>
          <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('creativity')}: {settings.temperature.toFixed(1)}</label>
          <input type="range" min={0} max={1} step={0.1} value={settings.temperature} onChange={(e) => set({ temperature: Number(e.target.value) })} style={{ width: '100%' }} />
        </div>
      </div>

      <div>
        <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('extraLabel')}</label>
        <textarea
          className="input"
          rows={2}
          placeholder={t('extraPlaceholder')}
          value={settings.extraInstructions}
          onChange={(e) => set({ extraInstructions: e.target.value })}
        />
      </div>
      {status && <div style={{ fontSize: 11.5, color: status === t('keyWorks', models.length) || /^(Key works|المفتاح يعمل)/.test(status) ? 'var(--syn-ok)' : 'var(--syn-err)' }}>{status}</div>}
      <WebFallback status={web} onChange={onWeb} t={t} lang={lang} />
      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('buildNote', typeof __BUILD_TIME__ !== 'undefined' ? __BUILD_TIME__ : 'dev')}</div>
    </div>
  );
};

const DiffView: React.FC<{ before: string | null; after: string | null }> = ({ before, after }) => {
  const lines = useMemo(() => lineDiff(before, after), [before, after]);
  return (
    <pre className="mono" dir="ltr" style={{ textAlign: 'left', margin: 0, maxHeight: 240, overflow: 'auto', fontSize: 11, lineHeight: 1.45, background: 'var(--code-bg)', border: '1px solid var(--border)', borderRadius: 6, padding: 6 }}>
      {lines.map((l, i) => (
        <div key={i} style={{ whiteSpace: 'pre', color: l.t === 'add' ? 'var(--syn-ok)' : l.t === 'del' ? 'var(--syn-err)' : 'var(--text-muted)', background: l.t === 'add' ? 'rgba(34,197,94,0.10)' : l.t === 'del' ? 'rgba(239,68,68,0.10)' : undefined }}>
          {l.t === 'add' ? '+ ' : l.t === 'del' ? '- ' : '  '}{l.text}
        </div>
      ))}
    </pre>
  );
};

/** Review card for one proposal. Nothing is applied until "Apply". */
/** File names are Latin text: keep them left to right inside an Arabic sentence so their order reads correctly. */
const PATHS = '\u0001';
const withPaths = (sentence: string, paths: string[]) => {
  const [a, b = ''] = sentence.split(PATHS);
  return <>{a}<bdi dir="ltr">{paths.join(', ')}</bdi>{b}</>;
};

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
  lang?: string;
}> = ({ project, ops, baseHashes, onApply, onResolve, deselected, onToggle, lang }) => {
  const t = makeAiT(lang);
  const rtl = isAr(lang);
  const accepted = ops.map((_, i) => !deselected.includes(i));
  const [open, setOpen] = useState<Record<string, boolean>>({});
  // Few files: show the diffs straight away. Many files: collapsed, and Apply says none were opened.
  const AUTO_OPEN_MAX = 3;
  const chosen = ops.filter((_, i) => accepted[i]);
  const { project: preview, results, applied } = useMemo(() => applyOperations(project, chosen, { baseHashes, atomic: true }), [project, accepted, ops, baseHashes]); // eslint-disable-line react-hooks/exhaustive-deps
  const fileChanges = useMemo(() => diffFiles(project, preview), [project, preview]);
  const risk = useMemo(() => riskFlags(fileChanges), [fileChanges]);
  const resultFor = new Map(chosen.map((op, i) => [op, results[i]]));
  const isOpen = (path: string) => open[path] ?? fileChanges.length <= AUTO_OPEN_MAX;
  const noneOpened = fileChanges.length > AUTO_OPEN_MAX && !fileChanges.some((c) => isOpen(c.path));
  const okCount = results.filter((r) => r.ok).length;
  const failedCount = results.length - okCount;

  return (
    <div style={{ border: '1px solid var(--accent)', borderRadius: 8, background: 'var(--accent-soft)', padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ fontWeight: 700, fontSize: 12.5 }}>{t('proposedTitle')}</div>
      {ops.map((op, i) => {
        const r = resultFor.get(op);
        return (
          <label key={i} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12, cursor: 'pointer' }}>
            <input type="checkbox" checked={accepted[i]} onChange={() => onToggle(i)} style={{ marginTop: 2 }} />
            <span style={{ flex: 1 }}>
              <span style={{ color: r && !r.ok ? 'var(--syn-err)' : undefined }}>
                {r ? (r.ok ? localizeLine(r.summary, lang) : `✗ ${opLabel(op, t)} — ${localizeLine(r.summary, lang)}`) : opLabel(op, t)}
              </span>
              {op.reason && <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>{op.reason}</div>}
              {r?.ok && r.warnings?.map((w, k) => (
                <div key={`w${k}`} style={{ color: 'var(--syn-warn)', fontSize: 11 }}>⚠ {localizeLine(w, lang)}</div>
              ))}
              {r?.ok && r.edits?.map((d, k) => (
                <div key={k} className="mono" dir="ltr" style={{ textAlign: 'left', fontSize: 11, color: 'var(--text-muted)', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
                  {t('line')} {d.line}, {t('col')} {d.column}:
                  {d.removed && <span style={{ color: 'var(--syn-err)' }}> −{JSON.stringify(d.removed.length > 70 ? d.removed.slice(0, 70) + '…' : d.removed)}</span>}
                  {d.inserted && <span style={{ color: 'var(--syn-ok)' }}> +{JSON.stringify(d.inserted.length > 70 ? d.inserted.slice(0, 70) + '…' : d.inserted)}</span>}
                </div>
              ))}
            </span>
          </label>
        );
      })}

      {fileChanges.length > 0 && (
        <div data-testid="files-summary" style={{ fontSize: 11.5, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span>{t('rkFiles', fileChanges.length)}</span>
          {risk.network.length > 0 && <span data-testid="risk-network" style={{ color: 'var(--syn-warn)' }}>⚠ {withPaths(t('rkNet', PATHS), risk.network)} {t('rkRead')}</span>}
          {risk.files.length > 0 && <span data-testid="risk-files" style={{ color: 'var(--syn-warn)' }}>⚠ {withPaths(t('rkFs', PATHS), risk.files)} {t('rkRead')}</span>}
        </div>
      )}
      {fileChanges.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {fileChanges.map((c) => (
            <div key={c.path}>
              <button className="btn btn-sm" style={{ width: '100%', justifyContent: 'flex-start' }} onClick={() => setOpen((o) => ({ ...o, [c.path]: !isOpen(c.path) }))}>
                {isOpen(c.path) ? <ChevronDown size={12} /> : <ChevronRight size={12} style={rtl ? { transform: 'scaleX(-1)' } : undefined} />}
                <FileText size={12} />
                <span className="mono" dir="ltr" style={{ flex: 1, textAlign: 'start' }}>{c.path}</span>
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
            const note = t('appliedNote', okCount, ops.length, ops.length === 1 ? '' : 's') + (skipped ? `; ${t('uncheckedNote', skipped)}` : '');
            onApply(preview, `${note} (${t('undoHint')})`, applied);
            onResolve('applied', note);
          }}
        >
          <Check size={14} /> {t('applyN', okCount, okCount === 1 ? '' : 's')}
        </button>
        <button className="btn" onClick={() => onResolve('discarded')}><Trash2 size={14} /> {t('discard')}</button>
        {noneOpened && <span data-testid="none-opened" style={{ fontSize: 11, color: 'var(--syn-warn)' }}>{fileChanges.length} files changed, none opened</span>}
        {results.some((r) => !r.ok) && (
          <span style={{ fontSize: 11, color: 'var(--syn-warn)', display: 'inline-flex', gap: 4, alignItems: 'center' }}>
            <AlertTriangle size={12} /> {t('failNotice')}
          </span>
        )}
      </div>
    </div>
  );
};

export const AiAgentPanel: React.FC<Props> = ({ project: appProject, customComponents, telemetry, messages, setMessages, onApply, lang }) => {
  const t = makeAiT(lang);
  const rtl = isAr(lang);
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
      const r = await runTurn({ settings, provider, project, telemetry, history, userText: text, signal: ctrl.signal, lang, onStatus: (st) => setBusy(statusText(st, t)) });
      // Every model message is shown (one bubble per round), the proposal hangs off the last one.
      const bubbles = turnToBubbles(r, lang);
      setMessages((all) => [...all, ...bubbles]);
    } catch (e) {
      const aborted = e instanceof DOMException && e.name === 'AbortError';
      setMessages((m) => [...m, { role: 'assistant', text: aborted ? t('stopped') : friendlyAiError(e, lang), error: true }]);
    } finally {
      setBusy('');
      abortRef.current = null;
    }
  };

  const lastProposal = messages.map((m, i) => ({ m, i })).filter(({ m }) => m.operations && !m.resolution).pop()?.i;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minHeight: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ fontSize: 12, color: 'var(--text-muted)', flex: '1 1 200px', minWidth: 0 }}>
          {provider && provider.id !== 'web-session'
            ? <>{provider.id === 'openai-compat' ? t('localCompat') : t('gemini')} <b className="mono" style={{ color: 'var(--text-main)' }}>{settings.model}</b></>
            : web.configured ? <b style={{ color: 'var(--syn-warn)' }}>{t('webSession')}</b> : <b style={{ color: 'var(--syn-err)' }}>{providerId === 'openai-compat' ? t('noServer') : t('noKey')}</b>}
          {' '}· {t('proposalsNote')}
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          {messages.length > 0 && <button className="btn btn-sm" onClick={() => setMessages([])}>{t('clearChat')}</button>}
          <button className={`btn btn-sm ${showSettings ? 'btn-primary' : ''}`} onClick={() => setShowSettings((v) => !v)}><Settings size={13} /> {t('aiSettings')}</button>
        </div>
      </div>

      {showSettings && <SettingsPanel settings={settings} onChange={setSettings} web={web} onWeb={setWeb} desktop={desktop} keyStored={keyStored} onKeyStored={setKeyStored} lang={lang} />}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: '42vh', overflowY: 'auto', paddingInlineEnd: 4 }}>
        {messages.length === 0 && (
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)', lineHeight: 1.55 }}>
            {t('intro')}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
              {[t('ex1'), t('ex2'), t('ex3'), t('ex4')].map((ex) => (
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
                borderRadius: 10, padding: '8px 11px', fontSize: 12.5, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', lineHeight: 1.5,
              }}
            >
              {m.display || m.text || (m.operations ? t('hereChanges') : '…')}
              {m.filesRead && m.filesRead.length > 0 && (
                <div style={{ marginTop: 6, fontSize: 11, color: 'var(--text-muted)' }}>{t('read')}: <span dir="ltr">{m.filesRead.join(', ')}</span></div>
              )}
              {m.resolution && (
                <div style={{ marginTop: 6, fontSize: 11, color: m.resolution === 'applied' ? 'var(--syn-ok)' : 'var(--text-muted)' }}>
                  {m.resolution === 'applied' ? '✓ ' : `${t('discarded')} · `}{m.note ?? t('nChanges', m.operations?.length ?? 0)}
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
                  lang={lang}
                  deselected={m.deselected ?? []}
                  onToggle={(k) => setMessages((all) => all.map((x, j) => (j === i ? { ...x, deselected: (x.deselected ?? []).includes(k) ? (x.deselected ?? []).filter((n) => n !== k) : [...(x.deselected ?? []), k] } : x)))}
                  onResolve={(r, note) => setMessages((all) => all.map((x, j) => (j === i ? { ...x, resolution: r, ...(note ? { note } : {}) } : x)))}
                />
              </div>
            )}
            {m.operations && !m.resolution && i !== lastProposal && <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>{t('superseded')}</div>}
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
          placeholder={t('placeholder')}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void send(); } }}
        />
        {busy ? (
          <button className="btn" onClick={() => abortRef.current?.abort()}><Square size={13} /> {t('stop')}</button>
        ) : (
          <button className="btn btn-primary" disabled={!input.trim()} onClick={() => void send()}><Send size={14} style={rtl ? { transform: 'scaleX(-1)' } : undefined} /> {t('send')}</button>
        )}
      </div>
    </div>
  );
};
