// The rule that keeps an Arabic placeholder on the reading edge inside a .mono field has no geometry in jsdom, so the pair of
// renders is the visual evidence (docs/notes/placeholder-direction/). What can be held here is the rule itself and that every
// .mono field with an Arabic placeholder behind it carries the class: without this, deleting the rule or dropping the class
// leaves every other case green, which is what happened for two days.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '../..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

describe('the Arabic placeholder rule', () => {
  it('exists in the stylesheet, with the two declarations that put it on the reading edge', () => {
    const css = read('src/index.css');
    const rule = /\.mono\.ph-ar::placeholder\s*\{([^}]*)\}/.exec(css);
    expect(rule, '.mono.ph-ar::placeholder must exist: .mono sets direction ltr, so an Arabic prompt sits at the left edge').toBeTruthy();
    const body = rule![1].replace(/\s+/g, ' ');
    expect(body, 'the rule sets direction').toMatch(/direction:\s*rtl/);
    expect(body, 'the rule sets the alignment').toMatch(/text-align:\s*right/);
  });

  // Each field: the placeholder key it uses, and the file it lives in. The class has to be on that field's own element, so the
  // check looks at the element that carries the placeholder rather than at the file as a whole.
  // [file, placeholder key, what it is, whether the placeholder is built through the shared `mono` helper]. Only the gateway
  // does that; the other three carry the prop on their own element, so for them a missing prop is a failure rather than a
  // reason to fall back to "the file mentions ph-ar somewhere" - which is what let a dropped class stay green.
  const FIELDS: Array<[string, string, string, boolean]> = [
    ['src/components/AiAgentPanel.tsx', 'webPlaceholder', 'the agent panel web address', false],
    ['src/components/BottomDock.tsx', 'sbPh', 'the serial send line', false],
    ['src/components/MonitorPanel.tsx', 'mpGoTo', 'the monitor go-to field', false],
    ['src/components/IotGatewayModal.tsx', 'gwPlaceholder', 'the IoT gateway field', true],
  ];

  it.each(FIELDS)('%s: the field with an Arabic placeholder (%s) carries ph-ar, gated on the language', (file, key, label, throughHelper) => {
    const src = read(file);
    const at = src.indexOf(`placeholder={t('${key}')}`);
    if (throughHelper) {
      expect(at, `${label}: this field is the one built through the helper, so its placeholder prop is not inline`).toBe(-1);
      // the shared constant carries the class and the language gate together
      expect(src, `${label}: the class is applied through the shared mono constant`).toMatch(/ph-ar/);
      expect(src, `${label}: and only when the language is Arabic`).toMatch(/isAr\(lang\)[^\n]*ph-ar/);
      return;
    }
    expect(at, `${label}: the placeholder prop must be where this case looks for it`).toBeGreaterThan(-1);
    const open = src.lastIndexOf('<', at);
    const close = src.indexOf('>', at);
    const element = src.slice(open, close + 1);
    expect(element, `${label}: the element carrying the Arabic placeholder must carry ph-ar`).toMatch(/ph-ar/);
    expect(element, `${label}: and it is a .mono field, which is why the rule is needed`).toMatch(/mono/);
    // Hardcoding the class with no gate would keep the Arabic case green and put an Arabic-only class on an English field.
    expect(element, `${label}: the class is gated on the language`).toMatch(/isAr\(lang\)/);
  });
});
