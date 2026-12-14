// The rule that keeps an Arabic placeholder on the reading edge inside a .mono field has no geometry in jsdom, so the pair of
// renders is the visual evidence (docs/notes/placeholder-direction/). What can be held here is the rule itself and that every
// .mono field whose placeholder can be an Arabic string carries the class: without this, deleting the rule or dropping the class
// leaves every other case green, which is what happened for two days.
//
// Five fields, and the list is meant to be exhaustive. The fifth was missed for a round: AiAgentPanel's API-key input shows an
// Arabic placeholder when a key is stored in the desktop build or when the openai-compat provider is selected, and it is the only
// one of the fourteen .mono placeholder elements in src whose placeholder can be Arabic without the class.
//
// The assertion is on the className EXPRESSION, sliced from `className=` to the end of its brace, not on the element: the API-key
// field also carries dir={isAr(lang) && !capture ? ...}, which satisfied a bare /isAr\(lang\)/ over the whole element and let a
// hardcoded class stay green.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '../..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

/** The end of a JSX tag starting at `from` (its '<'): the first '>' that is not inside braces or a string. */
function tagEnd(src: string, from: number): number {
  let braces = 0;
  let quote: string | null = null;
  for (let i = from; i < src.length; i++) {
    const c = src[i];
    if (quote) { if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
    if (c === '{') braces++;
    else if (c === '}') braces--;
    else if (c === '>' && braces === 0) return i;
  }
  return -1;
}

/** The element that carries `locator`: the tag it sits in. */
function elementAt(src: string, locator: string, file: string): string {
  const at = src.indexOf(locator);
  expect(at, `${file}: the placeholder prop this case looks for (${locator}) is not there, so the case would be checking nothing`).toBeGreaterThan(-1);
  const open = src.lastIndexOf('<', at);
  const close = tagEnd(src, open);
  expect(close, `${file}: the tag carrying ${locator} does not end`).toBeGreaterThan(open);
  return src.slice(open, close + 1);
}

/** The className expression on an element: `"input mono"`, or a template from `{` to its matching `}`. */
function classNameExpression(element: string, what: string): string {
  const at = element.indexOf('className=');
  expect(at, `${what}: the element must set a className, or the class cannot be on it`).toBeGreaterThan(-1);
  const rest = element.slice(at + 'className='.length);
  if (!rest.startsWith('{')) {
    const quote = rest[0];
    const end = rest.indexOf(quote, 1);
    return rest.slice(0, end + 1);
  }
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < rest.length; i++) {
    const c = rest[i];
    if (quote) { if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return rest.slice(0, i + 1); }
  }
  throw new Error(`${what}: the className expression does not close`);
}

type Field = {
  file: string;
  what: string;
  /** The placeholder prop, as written, so a field whose prop disappears fails instead of passing on nothing. */
  locator: string;
  /** The gate the className expression must name, in full, for that field. */
  gate: RegExp;
  /** Inline className on the element, or the shared `mono` constant the gateway's fields are built from. */
  shape: 'inline' | 'constant';
};

const FIELDS: Field[] = [
  { file: 'src/components/AiAgentPanel.tsx', what: 'the agent panel web address', locator: "placeholder={t('webPlaceholder')}", gate: /isAr\(lang\)\s*&&\s*!capture/, shape: 'inline' },
  // Arabic here means a stored key in the desktop build, or the openai-compat provider: never the 'AIza…' case
  { file: 'src/components/AiAgentPanel.tsx', what: 'the API-key field', locator: 'placeholder={desktop ? (keyStored', gate: /isAr\(lang\)\s*&&\s*\(compat \|\| keyStored\)/, shape: 'inline' },
  { file: 'src/components/BottomDock.tsx', what: 'the serial send line', locator: "placeholder={t('sbPh')}", gate: /isAr\(lang\)/, shape: 'inline' },
  { file: 'src/components/MonitorPanel.tsx', what: 'the monitor go-to field', locator: "placeholder={t('mpGoTo')}", gate: /isAr\(lang\)/, shape: 'inline' },
  { file: 'src/components/IotGatewayModal.tsx', what: 'the IoT gateway topic field', locator: "placeholder={pk('iotTopic')}", gate: /isAr\(lang\)/, shape: 'constant' },
];

describe('the Arabic placeholder rule', () => {
  it('exists in the stylesheet, with the two declarations that put it on the reading edge', () => {
    const css = read('src/index.css');
    const rule = /\.mono\.ph-ar::placeholder\s*\{([^}]*)\}/.exec(css);
    expect(rule, '.mono.ph-ar::placeholder must exist: .mono sets direction ltr, so an Arabic prompt sits at the left edge').toBeTruthy();
    const body = rule![1].replace(/\s+/g, ' ');
    expect(body, 'the rule sets direction').toMatch(/direction:\s*rtl/);
    expect(body, 'the rule sets the alignment').toMatch(/text-align:\s*right/);
  });

  it.each(FIELDS)('$file: $what carries ph-ar, gated on the language', (field) => {
    const src = read(field.file);
    const element = elementAt(src, field.locator, field.file);
    const cls = classNameExpression(element, field.what);
    // The expression that decides the class: the element's own className, or the shared constant the element uses.
    let expr = cls;
    if (field.shape === 'constant') {
      // The gateway builds its className from a shared constant, so the element must use it rather than a literal. This pins the
      // usage to exactly {mono} on purpose: inlining `input mono${...}` on those two inputs would be correct and would still fail
      // here, loudly. That red is the case asking for the constant to be used, not a regression, and it is written down so the
      // next person reads it that way instead of widening the case.
      expect(cls, `${field.what}: the element uses the shared mono constant`).toBe('{mono}');
      const constant = /const mono = ([^;]+);/.exec(src);
      expect(constant, `${field.what}: the shared mono constant exists`).toBeTruthy();
      expr = constant![1];
    }
    expect(expr, `${field.what}: the expression carrying the Arabic placeholder must carry ph-ar`).toMatch(/ph-ar/);
    expect(expr, `${field.what}: and it is a .mono field, which is why the rule is needed`).toMatch(/mono/);
    // Hardcoding the class with no gate would keep the Arabic case green and put an Arabic-only class on an English field.
    expect(expr, `${field.what}: the class is gated on the language, in the expression that sets it`).toMatch(field.gate);
  });

  it('the gateway topic input takes its class from the constant at the usage, not only in the constant', () => {
    // Dropping the class at the usage ("input mono") used to leave this green: the constant still had it.
    const src = read('src/components/IotGatewayModal.tsx');
    for (const key of ['iotTopic', 'iotPayload']) {
      const element = elementAt(src, `placeholder={pk('${key}')}`, 'src/components/IotGatewayModal.tsx');
      expect(classNameExpression(element, `the gateway ${key} field`), `the gateway ${key} field`).toBe('{mono}');
    }
  });
});
