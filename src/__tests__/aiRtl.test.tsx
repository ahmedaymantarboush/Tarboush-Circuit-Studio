import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { webSession } from '../services/ai/webSession';
import { DEFAULT_AI_SETTINGS, saveAiSettings } from '../services/ai/settings';
import { AiAgentPanel, Proposal, statusText } from '../components/AiAgentPanel';
import { EN, AR, makeAiT } from '../services/aiStrings';
import { friendlyAiError } from '../services/ai/errors';
import { GeminiError } from '../services/ai/gemini';
import type { ChatMessage } from '../services/ai/types';
import type { TcsProject } from '../types/circuit';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ''; localStorage.clear(); });

const project = (): TcsProject => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 'T',
  boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g1', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
  fileGroups: { g1: [{ name: 'main.ino', content: 'void setup() {}\n' }] }, components: [], wires: [], activeBoardId: 'uno',
});
const arabic = /[\u0600-\u06FF]/;
// Product names, units and code that stay Latin in an Arabic sentence.
const ALLOWED = /\b(Gemini|Google|OpenAI|API|Ollama|LM|Studio|Ctrl|Enter|npm|start|DS3231|MAX31855|SPI|LED|ESP|IDF|Arduino|git|DevTools|Network|batchexecute|Copy|fetch|temperature|https|http|aistudio|google|com|apikey|AIza|OS|dev|localhost|uno|main|ino|keychain|ltr|rtl|Local|build)\b/gi;
const leftoverEnglish = (text: string) => (text.replace(ALLOWED, ' ').match(/[A-Za-z]{3,}/g) ?? []);

function mountPanel(lang: string, messages: ChatMessage[] = []) {
  const Wrap = () => {
    const [m, setM] = useState<ChatMessage[]>(messages);
    return <AiAgentPanel project={project()} customComponents={[]} telemetry={{ faults: [] } as never} messages={m} setMessages={setM} onApply={() => {}} lang={lang} />;
  };
  const host = document.createElement('div'); document.body.appendChild(host);
  act(() => createRoot(host).render(<Wrap />));
  return host;
}

describe('string tables', () => {
  it('Arabic has every key English has, no extras, and no empty strings', () => {
    expect(Object.keys(AR).sort()).toEqual(Object.keys(EN).sort());
    for (const [k, v] of Object.entries(AR)) expect(v.trim().length, k).toBeGreaterThan(0);
  });
  it('every {n} placeholder in English is in the Arabic string too (except plural letters)', () => {
    for (const k of Object.keys(EN) as Array<keyof typeof EN>) {
      const en = new Set((EN[k].match(/\{\d\}/g) ?? [])); const ar = new Set((AR[k].match(/\{\d\}/g) ?? []));
      for (const ph of en) if (!EN[k].includes(`change${ph}`)) expect(ar.has(ph), `${k} ${ph}`).toBe(true);
    }
  });
  it('Arabic strings contain Arabic letters (not an English copy)', () => {
    for (const k of Object.keys(AR) as Array<keyof typeof AR>) expect(arabic.test(AR[k]) || /^(Gemini)$/.test(AR[k]), k).toBe(true);
  });
  it('an unknown language falls back to English; substitution works', () => {
    expect(makeAiT('FR')('stop')).toBe('Stop');
    expect(makeAiT('AR')('keyWorks', 7)).toContain('7');
    expect(makeAiT('EN')('applyN', 1, '')).toBe('Apply 1 change');
    expect(makeAiT('EN')('applyN', 2, 's')).toBe('Apply 2 changes');
  });
});

describe('panel in Arabic', () => {
  it('chat view and settings show no leftover English words', () => {
    const host = mountPanel('AR', [{ role: 'user', text: 'مرحبا' }, { role: 'assistant', text: 'أهلاً', filesRead: ['uno/main.ino'], operations: [{ type: 'create_file', path: 'uno/a.ino', content: 'x' }], resolution: 'discarded' }]);
    const text = host.textContent ?? '';
    expect(text).toMatch(arabic);
    expect(leftoverEnglish(text)).toEqual([]);
    // the placeholders and titles too
    const attrs = [...host.querySelectorAll('[placeholder],[title]')].map((e) => `${e.getAttribute('placeholder') ?? ''} ${e.getAttribute('title') ?? ''}`).join(' ');
    expect(leftoverEnglish(attrs)).toEqual([]);
  });
  it('English stays exactly English', () => {
    const host = mountPanel('EN');
    expect(host.textContent).toContain('Ask for firmware, wiring, fixes');
    expect(host.textContent).not.toMatch(arabic);
  });
  it('code, paths, urls and keys are left-to-right even in an Arabic page', () => {
    const host = mountPanel('AR');
    for (const sel of ['input[placeholder="AIza…"]', 'input[list="tcs-ai-models"]']) expect(host.querySelector(sel)?.getAttribute('dir'), sel).toBe('ltr');
  });
  it('the chat column pads its end side (logical), not a fixed right side', () => {
    const host = mountPanel('AR', [{ role: 'user', text: 'مرحبا' }]);
    const col = [...host.querySelectorAll('div')].find((d) => d.style.overflowY === 'auto') as HTMLElement;
    expect(col.style.paddingInlineEnd).toBe('4px');
    expect(col.style.paddingRight).toBe('');
  });
});

describe('proposal card in Arabic', () => {
  const ops = [{ type: 'create_file' as const, path: 'uno/a.ino', content: 'int a;\n' }];
  function mount(lang: string) {
    const Wrap = () => { const [d, setD] = useState<number[]>([]); return <Proposal project={project()} ops={ops} deselected={d} onToggle={(i) => setD((x) => x.includes(i) ? x.filter((n) => n !== i) : [...x, i])} onApply={() => {}} onResolve={() => {}} lang={lang} />; };
    const host = document.createElement('div'); document.body.appendChild(host); act(() => createRoot(host).render(<Wrap />)); return host;
  }
  it('title, buttons and file paths: Arabic chrome, left-to-right path', () => {
    const host = mount('AR');
    expect(host.textContent).toContain(AR.proposedTitle);
    expect(host.textContent).toContain('طبّق 1 تغيير');
    expect(host.textContent).toContain(AR.discard);
    expect(host.querySelector('span.mono[dir="ltr"]')?.textContent).toBe('uno/a.ino');
  });
  it('English plurals are unchanged', () => {
    const host = mount('EN');
    expect(host.textContent).toContain('Apply 1 change');
    expect(host.textContent).not.toContain('Apply 1 changes');
  });
});

describe('errors and progress texts follow the language', () => {
  it('network, timeout, 429, 5xx in Arabic', () => {
    expect(friendlyAiError(new TypeError('Failed to fetch'), 'AR')).toBe(AR.eNetwork);
    expect(friendlyAiError(new GeminiError('boom', 503), 'AR')).toMatch(/^boom \(.*[\u0600-\u06FF]/);
    expect(friendlyAiError(new GeminiError('slow', 429), 'AR')).toContain('slow');
    expect(friendlyAiError(new TypeError('x is undefined'), 'AR')).toContain('x is undefined');
    expect(friendlyAiError(new Error('  '), 'AR')).toBe(AR.eUnknown);
  });
  it('progress texts from the agent loop are translated, unknown ones pass through', () => {
    const t = makeAiT('AR');
    expect(statusText('Thinking…', t)).toBe(AR.thinking);
    expect(statusText('Fixing problems in the proposal…', t)).toBe(AR.fixing);
    expect(statusText('Reading files (round 3)…', t)).toBe(AR.readingRound.replace('{0}', '3'));
    expect(statusText('something else', t)).toBe('something else');
  });
});

describe('Arabic polish', () => {
  it('board is called "بورد" everywhere (add, update, remove), never "لوحة"', () => {
    expect(AR['op.remove_board']).toBe('مسح بورد');
    for (const k of ['op.add_board', 'op.update_board', 'op.remove_board'] as const) { expect(AR[k], k).toContain('بورد'); expect(AR[k], k).not.toContain('لوحة'); }
  });
  it('the keychain is "مخزن مفاتيح النظام" in both places, not a Windows/device keychain', () => {
    expect(AR.savedInKeychain).toContain('مخزن مفاتيح النظام');
    expect(AR.savedInKeychain).not.toMatch(/ويندوز|الجهاز/);
    expect(AR.keySaved).toContain('مخزن مفاتيح النظام');
  });
  it('one word per idea: the AI is "الذكاء الاصطناعي", a model is "الموديل", a server is "سيرفر", never "النموذج" or "خادم"', () => {
    const all = Object.values(AR).join(' \n ');
    expect(all).not.toMatch(/نموذج|النموذج|خادم|الخادم/);
    expect(AR.provider).toContain('الموديل');
    expect(AR.model).toBe('الموديل');
    expect(AR.eNetwork).toContain('سيرفر الذكاء الاصطناعي');
  });
  it('the web-session textarea reads right to left while empty in Arabic (so the arrows point the right way)', async () => {
    const spy = vi.spyOn(webSession, 'status').mockResolvedValue({ available: true, configured: false });
    try {
      const host = mountPanel('AR');
      await act(async () => { await Promise.resolve(); await Promise.resolve(); });
      const ta = host.querySelector('textarea.mono') as HTMLTextAreaElement | null;
      expect(ta, 'the web-session textarea must be on screen for this test').not.toBeNull();
      // An empty box reads the Arabic steps right to left, so each ← points to the next step; pasted code stays left to right.
      expect(ta!.getAttribute('dir')).toBe('rtl');
      expect(ta!.getAttribute('placeholder')).toBe(AR.webPlaceholder);
    } finally { spy.mockRestore(); }
  });
});

describe('a network error in the middle of a chat is shown in the panel language', () => {
  async function sendWithFailingNetwork(lang: string) {
    saveAiSettings({ ...DEFAULT_AI_SETTINGS, apiKey: 'AIzaTestKey123456789' });
    const orig = globalThis.fetch;
    globalThis.fetch = vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))) as unknown as typeof fetch;
    try {
      const host = mountPanel(lang);
      const ta = host.querySelector('textarea[placeholder]:not(.mono)') as HTMLTextAreaElement;
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
      await act(async () => { setter.call(ta, 'hello'); ta.dispatchEvent(new Event('input', { bubbles: true })); });
      const btn = [...host.querySelectorAll('button')].find((b) => b.className.includes('btn-primary') && !b.disabled)!;
      await act(async () => { btn.click(); await new Promise((r) => setTimeout(r, 20)); });
      return host.textContent ?? '';
    } finally { globalThis.fetch = orig; }
  }
  it('Arabic panel: the Arabic network message, not the English one', async () => {
    const text = await sendWithFailingNetwork('AR');
    expect(text).toContain(AR.eNetwork);
    expect(text).not.toContain(EN.eNetwork);
  });
  it('English panel: the English network message', async () => {
    expect(await sendWithFailingNetwork('EN')).toContain(EN.eNetwork);
  });
});

describe('proposal card shows the studio result lines in Arabic', () => {
  function mountOps(lang: string, ops: any[]) {
    const Wrap = () => <Proposal project={project()} ops={ops} deselected={[]} onToggle={() => {}} onApply={() => {}} onResolve={() => {}} lang={lang} />;
    const host = document.createElement('div'); document.body.appendChild(host); act(() => createRoot(host).render(<Wrap />)); return host;
  }
  it('a working change and a failing one, in Arabic, with English kept for English', () => {
    const ops = [{ type: 'create_file', path: 'uno/a.ino', content: 'int a;\n' }, { type: 'edit_file', path: 'uno/main.ino', edits: [{ kind: 'replace', find: 'NOPE', text: 'x' }] }];
    const ar = mountOps('AR', ops).textContent!;
    expect(ar).toContain('إنشاء ملف uno/a.ino');
    expect(ar).toContain('النص المطلوب البحث عنه مش موجود');
    expect(ar).not.toContain('text to find was not found');
    document.body.innerHTML = '';
    const en = mountOps('EN', ops).textContent!;
    expect(en).toContain('Create uno/a.ino');
    expect(en).toContain('text to find was not found');
  });
});

describe('AI assistant modal header follows the UI language', () => {
  async function mountModal(lang?: string) {
    const { AiAssistantModal } = await import('../components/AiAssistantModal');
    const host = document.createElement('div'); document.body.appendChild(host);
    act(() => createRoot(host).render(<AiAssistantModal project={project()} customComponents={[]} telemetry={{ totalCurrentMa: 0, totalPowerMw: 0, faults: [] } as any} aiPanel={null} onCreateAiPart={() => {}} onClose={() => {}} lang={lang} />));
    return host.textContent!;
  }
  it('Arabic: title, tabs and Close are Arabic (Gemini kept); English is unchanged', async () => {
    const ar = await mountModal('AR');
    for (const k of ['mTitle', 'mClose', 'mAgent', 'mChecks', 'mPart'] as const) expect(ar).toContain(AR[k]);
    for (const w of ['Circuit checks', 'Part from template', 'Close']) expect(ar).not.toContain(w);
    expect(ar).toContain('Gemini');
    document.body.innerHTML = '';
    const en = await mountModal('EN');
    for (const w of ['Circuit checks', 'Part from template', 'Close', 'Agent (Gemini)']) expect(en).toContain(w);
  });
  it('uses the narrow-screen layout classes, and the stylesheet defines them (layout itself was checked in a real browser at 320 and 390 px)', async () => {
    const { readFileSync } = await import('node:fs');
    const css = readFileSync('src/index.css', 'utf8');
    const { AiAssistantModal } = await import('../components/AiAssistantModal');
    const host = document.createElement('div'); document.body.appendChild(host);
    act(() => createRoot(host).render(<AiAssistantModal project={project()} customComponents={[]} telemetry={{ totalCurrentMa: 0, totalPowerMw: 0, faults: [] } as any} aiPanel={null} onCreateAiPart={() => {}} onClose={() => {}} lang="AR" />));
    for (const c of ['ai-modal-header', 'ai-modal-title', 'ai-modal-tabs']) {
      expect(host.querySelector('.' + c), c).not.toBeNull();
      expect(css).toContain('.' + c);
    }
    expect(css).toMatch(/\.ai-modal-header\s*\{\s*flex-wrap:\s*nowrap/);
    expect(css).toMatch(/\.tab-strip\.ai-modal-tabs\s*\{[^}]*flex-wrap:\s*nowrap[^}]*overflow-x:\s*auto/);
  });
  it('Circuit checks and Part tabs are Arabic, and English is unchanged', async () => {
    const { AiAssistantModal } = await import('../components/AiAssistantModal');
    const faults = [{ title: 'Short', detail: 'VCC to GND' }];
    const show = async (lang: string, proj: TcsProject, f: any[], tabIdx: number) => {
      document.body.innerHTML = '';
      const host = document.createElement('div'); document.body.appendChild(host);
      const root = createRoot(host);
      act(() => root.render(<AiAssistantModal project={proj} customComponents={[]} telemetry={{ totalCurrentMa: 12, totalPowerMw: 40, faults: f } as any} aiPanel={null} onCreateAiPart={() => {}} onClose={() => {}} lang={lang} />));
      await act(async () => { (host.querySelectorAll('.tab-btn')[tabIdx] as HTMLButtonElement).click(); });
      return host.textContent!;
    };
    const analog = { ...project(), boards: [] };
    const ar1 = await show('AR', project(), [], 1);
    expect(ar1).toContain(AR.cwTitle.replace('{0}', 'T'));
    expect(ar1).toContain(AR.cwBoard.replace('{0}', 'uno').replace('{1}', 'arduino-uno').replace('{2}', 'ARDUINO').replace('{3}', '9600'));
    expect(ar1).toContain(AR.cwSafe); expect(ar1).toContain(AR.cwPower.replace('{0}', '12').replace('{1}', '40'));
    expect(ar1).not.toContain('Electrical Safety Check');
    expect(await show('AR', analog, [], 1)).toContain(AR.cwAnalog.replace('{0}', '0').replace('{1}', '0'));
    const arF = await show('AR', project(), faults, 1);
    expect(arF).toContain('⚠ فحص الأعطال — Short: VCC to GND'); expect(arF).not.toContain(AR.cwSafe);
    const ar2 = await show('AR', project(), [], 2);
    expect(ar2).toContain(AR.ptHelp); expect(ar2).toContain(AR.ptGen);
    const en1 = await show('EN', project(), [], 1);
    expect(en1).toContain('Live Guided Walkthrough of "T"'); expect(en1).toContain('Electrical Safety Check'); expect(en1).toContain('Power Budget: Circuit draws 12 mA (40 mW total).');
    expect(en1).toContain('Board "uno" (arduino-uno) is configured for ARDUINO execution @ 9600 baud.');
    const en2 = await show('EN', project(), [], 2);
    expect(en2).toContain('Describe any sensor, IC, or module'); expect(en2).toContain('Generate & Open in Component Studio');
  });
  it('Checks text follows a live language switch with the modal open (same project and telemetry objects)', async () => {
    const { AiAssistantModal } = await import('../components/AiAssistantModal');
    document.body.innerHTML = '';
    const host = document.createElement('div'); document.body.appendChild(host);
    const root = createRoot(host);
    const proj = project(); const tele = { totalCurrentMa: 12, totalPowerMw: 40, faults: [] } as any;
    const draw = (lang: string) => act(() => root.render(<AiAssistantModal project={proj} customComponents={[]} telemetry={tele} aiPanel={null} onCreateAiPart={() => {}} onClose={() => {}} lang={lang} />));
    draw('EN');
    await act(async () => { (host.querySelectorAll('.tab-btn')[1] as HTMLButtonElement).click(); });
    expect(host.textContent).toContain('✓ Electrical Safety Check: No short circuits, LED overcurrents, or 5V-to-3.3V logic violations detected.');
    draw('AR');
    expect(host.textContent).toContain('✓ فحص السلامة الكهربائية: مفيش ماس كهربائي ولا تيار زيادة على LED ولا مشاكل بين منطق 5V و3.3V.');
    expect(host.textContent).not.toContain('Electrical Safety Check');
    draw('EN');
    expect(host.textContent).toContain('Electrical Safety Check');
    expect(host.textContent).not.toContain('فحص السلامة');
  });
});

describe('info line beside the buttons (real browser at 320 px showed it squeezed to 51 to 93 px; now 288 px, buttons wrap below)', () => {
  it.each(['EN', 'AR'])('%s: the header row wraps and the info line keeps a real minimum width', (lang) => {
    const host = mountPanel(lang, [{ role: 'user', text: 'hi' }]);
    const row = [...host.querySelectorAll('div')].find((d) => (d as HTMLElement).style.justifyContent === 'space-between' && (d.firstElementChild as HTMLElement | null)?.style.fontSize === '12px') as HTMLElement;
    expect(row.style.flexWrap).toBe('wrap');
    const info = row.firstElementChild as HTMLElement;
    expect(info.style.flex).toBe('1 1 200px');
  });
});

describe('long words and settings errors', () => {
  it('a chat bubble breaks a very long unbroken word instead of overflowing', () => {
    const host = mountPanel('EN', [{ role: 'assistant', text: 'see https://x.test/' + 'a'.repeat(500) }]);
    const bubble = [...host.querySelectorAll('div')].find((d) => d.textContent?.startsWith('see https') && (d as HTMLElement).style.whiteSpace === 'pre-wrap') as HTMLElement;
    expect(bubble.style.overflowWrap).toBe('anywhere');
  });
  it.each(['EN', 'AR'])('loading models with no network shows the plain sentence, not the raw error (%s)', async (lang) => {
    saveAiSettings({ ...DEFAULT_AI_SETTINGS, apiKey: 'AIzaTestKey123456789' });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    const host = mountPanel(lang);
    const t = makeAiT(lang);
    await act(async () => { ([...host.querySelectorAll('button')].find((b) => b.textContent?.includes(t('aiSettings'))) as HTMLElement).click(); });
    await act(async () => { (host.querySelector(`button[title="${t('loadModels')}"]`) as HTMLElement).click(); await new Promise((r) => setTimeout(r, 20)); });
    expect(host.textContent).toContain(t('eNetwork'));
    expect(host.textContent).not.toContain('Failed to fetch');
    vi.unstubAllGlobals();
  });
});

describe('saving a key on desktop with no secure storage', () => {
  const ok = <T,>(data: T) => Promise.resolve({ ok: true as const, data });
  const run = async (lang: string) => {
    const warn = { connected: true, storage: 'session-only', warning: 'English fallback text', warningCode: 'session-only' };
    (window as unknown as { tarboushDesktop: unknown }).tarboushDesktop = { ai: { status: vi.fn(() => ok({ connected: false, storage: 'os-keychain' })), saveKey: vi.fn(() => ok(warn)), clearKey: vi.fn(), request: vi.fn(), cancel: vi.fn() } };
    const host = mountPanel(lang); const t = makeAiT(lang);
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
    if (!host.querySelector('input[type="password"]')) await act(async () => { ([...host.querySelectorAll('button')].find((b) => b.textContent?.includes(t('aiSettings'))) as HTMLElement).click(); });
    const input = host.querySelector('input[type="password"]') as HTMLInputElement;
    await act(async () => { const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!; set.call(input, 'AIzaTestKey123456789'); input.dispatchEvent(new Event('input', { bubbles: true })); });
    await act(async () => { ([...host.querySelectorAll('button')].find((b) => b.textContent === t('save')) as HTMLElement).click(); await new Promise((r) => setTimeout(r, 10)); });
    return host.textContent!;
  };
  afterEach(() => { delete (window as unknown as { tarboushDesktop?: unknown }).tarboushDesktop; });
  it('Arabic shows the Arabic warning for code session-only', async () => { const txt = await run('AR'); expect(txt).toContain(AR.sessionOnlyKey); expect(txt).not.toContain('English fallback text'); });
  it('English shows the text the app sent', async () => { expect(await run('EN')).toContain('English fallback text'); });
});
