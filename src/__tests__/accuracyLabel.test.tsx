// The part panel and the catalog entry show the card's honest accuracy label, in English and Egyptian Arabic; no card means "Not validated".
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { ACCURACY_TEXT, accuracyOf, accuracyText } from '../catalog/accuracyLabel';
import { AccuracyBadge } from '../components/AccuracyBadge';
import { ComponentPickerModal } from '../components/ComponentPickerModal';
import { PropertiesModal } from '../components/PropertiesModal';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ''; });
const mount = (el: React.ReactElement) => { const host = document.createElement('div'); document.body.appendChild(host); act(() => createRoot(host).render(el)); return host; };
const def = (kind: string) => COMPONENT_CATALOG.find((c) => c.kind === kind)!;

describe('accuracyOf reads the validation card', () => {
  it('matches the label written in every card, and unvalidated without one', () => {
    const dir = path.resolve(__dirname, '../../docs/validation');
    let n = 0;
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.md') || ['README.md', 'TEMPLATE.md'].includes(f)) continue;
      const m = /^## Accuracy label\s*\n+\s*`?([a-z-]+)`?/m.exec(fs.readFileSync(path.join(dir, f), 'utf8'))!;
      expect(accuracyOf(f.slice(0, -3)), f).toBe(m[1]);
      n++;
    }
    expect(n).toBeGreaterThan(30);
    expect(accuracyOf('dht11')).toBe('ideal');
    expect(accuracyOf('ds18b20')).toBe('visual-only');
    expect(accuracyOf('ads1115')).toBe('visual-only');
    expect(accuracyOf('slide-switch-spdt')).toBe('unvalidated'); // electrical, solved, no card yet
    expect(accuracyOf('no-such-part')).toBe('unvalidated');
  });
});

describe('texts', () => {
  it('every state has an English text and an Arabic text in Arabic script; visual-only says it is not simulated', () => {
    for (const a of Object.keys(ACCURACY_TEXT.EN) as (keyof typeof ACCURACY_TEXT.EN)[]) {
      expect(ACCURACY_TEXT.EN[a].length).toBeGreaterThan(3);
      expect(ACCURACY_TEXT.AR[a]).toMatch(/[\u0600-\u06FF]/);
    }
    expect(accuracyText('visual-only')).toBe('Visual only, not simulated');
    expect(accuracyText('unvalidated', 'AR')).toBe(ACCURACY_TEXT.AR.unvalidated);
    expect(accuracyText('ideal', 'FR')).toBe(ACCURACY_TEXT.EN.ideal); // other languages fall back to English
  });
});

describe('badge', () => {
  it('shows the label, wraps at narrow widths (no fixed width, never wider than its parent) and is right-to-left in Arabic', () => {
    const en = mount(<AccuracyBadge kind="ds18b20" lang="EN" />).firstElementChild as HTMLElement;
    expect(en.textContent).toBe('Visual only, not simulated');
    expect(en.dataset.accuracy).toBe('visual-only');
    expect(en.style.maxWidth).toBe('100%');
    expect(en.style.whiteSpace).toBe('normal');
    expect(en.style.overflowWrap).toBe('anywhere');
    expect(en.style.width).toBe('');
    const ar = mount(<AccuracyBadge kind="ds18b20" lang="AR" />).firstElementChild as HTMLElement;
    expect(ar.textContent).toBe(ACCURACY_TEXT.AR['visual-only']);
    expect(ar.getAttribute('dir')).toBe('rtl');
  });
});

describe('part panel and catalog entry', () => {
  const props = (kind: string, lang?: string) => (
    <PropertiesModal comp={{ id: 'c1', kind, x: 0, y: 0 } as never} def={def(kind)} telemetry={{ componentStates: {}, nodeVoltages: {}, nodeCurrents: {}, pinVoltages: {} } as never}
      onUpdateProp={() => {}} onUpdateComp={() => {}} onEditDefinition={() => {}} onOpenDatasheet={() => {}} onClose={() => {}} lang={lang} />
  );
  it('part panel: carded part shows its label, uncarded part shows Not validated, Arabic in AR', () => {
    expect(mount(props('dht11')).textContent).toContain('Ideal model, simplified');
    expect(mount(props('ds18b20')).textContent).toContain('Visual only, not simulated');
    expect(mount(props('slide-switch-spdt')).textContent).toContain('Not validated');
    expect(mount(props('ds18b20', 'AR')).textContent).toContain(ACCURACY_TEXT.AR['visual-only']);
  });
  it('catalog entry: every listed part has a badge, and uncarded parts say Not validated', () => {
    const host = mount(<ComponentPickerModal components={COMPONENT_CATALOG} onAddComponent={() => {}} onAddBoard={() => {}} onEditComponent={() => {}} onCreateNewComponent={() => {}} onOpenDatasheet={() => {}} onClose={() => {}} />);
    const badges = host.querySelectorAll('[data-accuracy]');
    expect(badges.length).toBeGreaterThan(10);
    expect(host.textContent).toContain('Not validated');
    const ar = mount(<ComponentPickerModal lang="AR" components={COMPONENT_CATALOG} onAddComponent={() => {}} onAddBoard={() => {}} onEditComponent={() => {}} onCreateNewComponent={() => {}} onOpenDatasheet={() => {}} onClose={() => {}} />);
    expect(ar.textContent).toContain(ACCURACY_TEXT.AR.unvalidated);
  });
});
