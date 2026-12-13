// The toolchain dialog is where a person fixes a tool path when a build cannot find one. The chrome speaks the chosen
// language; tool names, their purpose lines, the paths and the version strings are what the backend reports and stay as
// reported. The command names (npm start, npm run serve, STUDIO_TOOL_<ID>, vendor/tools/<id>/bin, tools.local.json) stay
// in the sentence as code and keep the mono span they had.
//
// Every assertion here proves the thing it names, in the element that holds it: a button is looked up inside its own table
// row, a sentence is compared as an ordered list of its child texts (so a connector cannot be satisfied by the same word
// somewhere else on the page), and the ESP-IDF paragraph is asserted clause by clause in all three locales. Earlier
// versions of this file searched the page's whole text, and six mutants survived them.
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IdfPathSection, ToolchainModal } from '../components/ToolchainModal';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ''; vi.unstubAllGlobals(); });

// One tool per source, so all five source labels are under test rather than two of them.
const TOOLS = {
  tools: [
    { id: 'git', label: 'git', purpose: 'version control', source: 'override', path: '/usr/bin/git', version: 'git version 2.43.0' },
    { id: 'cmake', label: 'cmake', purpose: 'build files', source: 'env', path: '/opt/cmake/bin/cmake' },
    { id: 'ninja', label: 'ninja', purpose: 'fast builds', source: 'bundled', path: '/app/vendor/tools/ninja/bin/ninja' },
    { id: 'python3', label: 'python3', purpose: 'scripts', source: 'system', path: '/usr/bin/python3' },
    { id: 'idf.py', label: 'idf.py', purpose: 'ESP-IDF driver', source: 'missing', path: null },
  ],
};
const ROWS = ['git', 'cmake', 'ninja', 'python3', 'idf.py'];
const NOT_OVERRIDE = ['cmake', 'ninja', 'python3', 'idf.py'];

/** A backend that answers the two calls the dialog makes, so the table renders instead of the "no backend" line. */
const stubBackend = () => {
  vi.stubGlobal('fetch', async (url: string) => {
    const body = String(url).includes('/capabilities') ? { backend: true } : TOOLS;
    return { ok: true, status: 200, text: async () => JSON.stringify(body) } as unknown as Response;
  });
};

const mountModal = async (lang?: string) => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  await act(async () => {
    createRoot(host).render(<ToolchainModal lang={lang} onClose={() => {}} />);
  });
  await act(async () => { await Promise.resolve(); });
  return host;
};

/** The table row for one tool, so a button is asserted where it lives rather than anywhere on the page. */
const rowOf = (host: HTMLElement, label: string): HTMLElement => {
  const row = [...host.querySelectorAll('tr')].find((tr) => tr.textContent?.includes(label));
  if (!row) throw new Error(`no row for ${label}`);
  return row as HTMLElement;
};
const buttonsIn = (el: HTMLElement): string[] => [...el.querySelectorAll('button')].map((b) => (b.textContent ?? '').trim());

/**
 * The element's own text broken into its parts, in order, with adjacent text coalesced. This is what lets a case say "the
 * word أو sits between the two command spans" instead of "the page contains أو".
 */
const parts = (el: HTMLElement): string[] => {
  const out: string[] = [];
  let pending = '';
  const flush = () => { if (pending.trim()) out.push(pending.trim().replace(/\s+/g, ' ')); pending = ''; };
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === 3) { pending += node.textContent ?? ''; continue; }
    if (node.nodeType === 1) { flush(); out.push(`‹${(node.textContent ?? '').trim()}›`); }
  }
  flush();
  return out;
};

/** One element's text as a single sentence: whitespace collapsed, nothing else normalised. */
const sentence = (el: HTMLElement): string => (el.textContent ?? '').replace(/\s+/g, ' ').trim();

/** The element whose own leading text node starts with one of these openings - a paragraph, not a container. */
const para = (host: HTMLElement, openings: string[]): HTMLElement => {
  const found = [...host.querySelectorAll('div')].find((d) => {
    const first = d.firstChild;
    return first?.nodeType === 3 && openings.some((o) => (first.textContent ?? '').trim().startsWith(o));
  });
  if (!found) throw new Error(`no paragraph starting with ${openings[0]}`);
  return found as HTMLElement;
};

describe('the toolchain dialog speaks the chosen language', () => {
  it('English chrome in EN, with the Set button in every row and Auto only where it belongs', async () => {
    stubBackend();
    const h = await mountModal();
    expect(h.textContent).toContain('Toolchain & third-party paths');
    expect(h.textContent).toContain('Path override');
    expect(h.querySelector('button[title="Re-detect"]')).toBeTruthy();
    for (const label of ROWS) {
      expect(buttonsIn(rowOf(h, label))).toContain('Set');
    }
    expect(buttonsIn(rowOf(h, 'git'))).toContain('Auto');
    for (const label of NOT_OVERRIDE) {
      expect(buttonsIn(rowOf(h, label))).not.toContain('Auto');
    }
    expect(rowOf(h, 'git').textContent).toContain('/usr/bin/git');
    expect(rowOf(h, 'git').textContent).toContain('git version 2.43.0');
    for (const src of ['your path', 'environment', 'bundled (vendor/tools)', 'system PATH', 'not found']) {
      expect(h.textContent).toContain(src);
    }
    const idf = para(h, ['Your own installed ESP-IDF']);
    expect(sentence(idf)).toBe(
      'Your own installed ESP-IDF, used only when you press Build on an ESP-IDF project. The app itself does not download anything from the network. '
      + 'Pressing "Set and check" runs the export script in that folder once to read its version, so choose only a folder you installed yourself.',
    );
  });

  it('Egyptian chrome in AR: every row, all five source labels, the four order steps, and the ESP-IDF paragraph clause by clause', async () => {
    stubBackend();
    const h = await mountModal('AR');
    expect(h.textContent).toContain('مسارات الأدوات والأدوات الخارجية');
    expect(h.textContent).toContain('مسار بديل');
    expect(h.querySelector('button[title="إعادة الكشف"]')).toBeTruthy();
    expect(h.textContent).not.toContain('Path override');

    expect(rowOf(h, 'git').textContent).toContain('مسارك');
    expect(rowOf(h, 'cmake').textContent).toContain('متغير بيئة');
    expect(rowOf(h, 'ninja').textContent).toContain('محمول (vendor/tools)');
    expect(rowOf(h, 'python3').textContent).toContain('system PATH');
    expect(rowOf(h, 'idf.py').textContent).toContain('مش موجود');

    for (const label of ROWS) {
      expect(buttonsIn(rowOf(h, label))).toContain('حدّد');
      expect(buttonsIn(rowOf(h, label))).not.toContain('Set');
    }
    expect(buttonsIn(rowOf(h, 'git'))).toContain('تلقائي');
    for (const label of NOT_OVERRIDE) {
      expect(buttonsIn(rowOf(h, label))).not.toContain('تلقائي');
    }

    // the tool order: four numbered steps, the code token inside its own step, and the token is a real .mono span
    const steps = [...h.querySelectorAll('ol > li')] as HTMLElement[];
    expect(steps).toHaveLength(4);
    expect(steps[0].textContent?.trim()).toBe('مسارك');
    expect(steps[1].textContent).toContain('متغير البيئة');
    const envSpan = steps[1].querySelector('span.mono');
    expect(envSpan?.textContent).toBe('STUDIO_TOOL_<ID>');
    expect(steps[2].textContent).toContain('نسخة محمولة في');
    expect(steps[2].querySelector('span.mono')?.textContent).toBe('vendor/tools/<id>/bin');
    expect(steps[2].textContent).toContain('(بتشتغل من غير نت)');
    expect(steps[3].textContent?.trim()).toBe('مسار النظام');

    // the storage line names the file last, and nothing follows it
    const storeLine = [...h.querySelectorAll('div')].find((d) => (d.textContent ?? '').startsWith('بتتحفظ المسارات في الملف'));
    expect(storeLine?.textContent?.trim()).toBe('بتتحفظ المسارات في الملف tools.local.json');

    // The ESP-IDF paragraph, compared as a whole sentence rather than searched for words: the affirmative verb, the named
    // button, the script it runs, why it runs, the app-only download line and the folder restriction are all in one
    // string, so a negation slipped in front of the verb, a deleted body or a swapped clause fails here. Word searches let
    // a warning that says the button does NOT run the script pass, which is what happened.
    const idf = para(h, ['ESP-IDF اللي إنت مسطّبه']);
    expect(sentence(idf)).toBe(
      'ESP-IDF اللي إنت مسطّبه، بيتستخدم بس لما تدوس على زرار البناء في مشروع ESP-IDF. البرنامج نفسه مش بينزّل حاجة من النت. '
      + 'لما تدوس «حدّد وافحص» بيشغّل سكريبت الـ export في المجلد ده مرة واحدة عشان يقرا الإصدار، فاختار مجلد إنت مسطّبه بنفسك.',
    );
  });

  it('MSA chrome in MSA: rows, and the same ESP-IDF clauses in MSA rather than in English', async () => {
    stubBackend();
    const h = await mountModal('MSA');
    expect(h.textContent).toContain('مسار بديل');
    expect(rowOf(h, 'idf.py').textContent).toContain('غير موجود');
    for (const label of ROWS) {
      expect(buttonsIn(rowOf(h, label))).toContain('تعيين');
    }
    expect(buttonsIn(rowOf(h, 'git'))).toContain('تلقائي');
    for (const label of NOT_OVERRIDE) {
      expect(buttonsIn(rowOf(h, label))).not.toContain('تلقائي');
    }
    const idf = para(h, ['ESP-IDF الخاص بك']);
    expect(sentence(idf)).toBe(
      'ESP-IDF الخاص بك والمثبّت عندك، يُستخدم فقط عند الضغط على زر البناء في مشروع ESP-IDF. البرنامج نفسه لا ينزّل أي شيء من الشبكة. '
      + 'الضغط على «تعيين وفحص» يشغّل سكربت التصدير في ذلك المجلد مرة واحدة لقراءة الإصدار، لذا اختر مجلدًا ثبّتته بنفسك.',
    );
  });

  it('the unavailable line is one ordered sentence in each of the three languages, with its connector between the commands', async () => {
    const ar = await mountModal('AR');
    const arLine = para(ar, ['اكتشاف الأدوات محتاج الخدمة المحلية']);
    expect(parts(arLine)).toEqual([
      'اكتشاف الأدوات محتاج الخدمة المحلية، وهي مش متاحة في النسخة دي. شغّل البرنامج باستخدام',
      '‹npm start›',
      'أو',
      '‹npm run serve›',
      '، أو استخدم تطبيق الديسكتوب.',
    ]);
    const arSpans = [...arLine.querySelectorAll('span')];
    expect(arSpans.map((x) => x.textContent)).toEqual(['npm start', 'npm run serve']);
    for (const span of arSpans) expect(span.className).toContain('mono');
    document.body.innerHTML = '';

    const en = await mountModal();
    const enLine = para(en, ['Tool discovery needs the local service']);
    expect(parts(enLine)).toEqual([
      'Tool discovery needs the local service, which is not available in this build. Start the app using',
      '‹npm start›',
      'or',
      '‹npm run serve›',
      ', or use the desktop app.',
    ]);
    document.body.innerHTML = '';

    const msa = await mountModal('MSA');
    const msaLine = para(msa, ['اكتشاف الأدوات يحتاج الخدمة المحلية']);
    expect(parts(msaLine)).toEqual([
      'اكتشاف الأدوات يحتاج الخدمة المحلية، وهي غير متاحة في هذه النسخة. شغّل التطبيق باستخدام',
      '‹npm start›',
      'أو',
      '‹npm run serve›',
      '، أو استخدم تطبيق سطح المكتب.',
    ]);
  });

  it('the nested ESP-IDF section takes the language too, inside the dialog and on its own', async () => {
    stubBackend();
    const h = await mountModal('AR');
    expect(h.textContent).toContain('ESP-IDF (اختياري)');
    expect(h.textContent).toContain('حدّد وافحص');
    expect(h.textContent).toContain('امسح');
    const input = [...h.querySelectorAll('input')].find((i) => i.getAttribute('aria-label') === 'مجلد ESP-IDF');
    expect(input).toBeTruthy();
    document.body.innerHTML = '';
    const en = document.createElement('div');
    document.body.appendChild(en);
    act(() => createRoot(en).render(<IdfPathSection />));
    expect(en.textContent).toContain('ESP-IDF (optional)');
    expect(en.textContent).toContain('Set and check');
  });
});
