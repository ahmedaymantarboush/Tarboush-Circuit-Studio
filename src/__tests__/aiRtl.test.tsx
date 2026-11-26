import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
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
