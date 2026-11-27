import { isAr } from '../services/uiLang';
// The honest accuracy label of a catalog part, read from its validation card (docs/validation/<kind>.md), shown in the part panel and the catalog.
// A part with no card has not been validated: the UI says so instead of showing nothing. English is the source; Arabic is plain Egyptian.
export type AccuracyLabel = 'vendor-model' | 'generic-model' | 'ideal' | 'visual-only';
export type Accuracy = AccuracyLabel | 'unvalidated';

const RAW = import.meta.glob('../../docs/validation/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const KNOWN = new Set<string>(['vendor-model', 'generic-model', 'ideal', 'visual-only']);

const CARD_LABELS = new Map<string, AccuracyLabel>();
for (const [path, text] of Object.entries(RAW)) {
  const kind = /([^/]+)\.md$/.exec(path)?.[1];
  if (!kind || kind === 'README' || kind === 'TEMPLATE') continue;
  const m = /^## Accuracy label\s*\n+\s*`?([a-z-]+)`?/m.exec(text);
  if (m && KNOWN.has(m[1])) CARD_LABELS.set(kind, m[1] as AccuracyLabel);
}

export function accuracyOf(kind: string): Accuracy {
  return CARD_LABELS.get(kind) ?? 'unvalidated';
}

export const ACCURACY_TEXT: Record<'EN' | 'AR', Record<Accuracy, string>> = {
  EN: {
    'vendor-model': 'Vendor model',
    'generic-model': 'Generic model, from datasheet values',
    ideal: 'Ideal model, simplified',
    'visual-only': 'Visual only, not simulated',
    unvalidated: 'Not validated',
  },
  AR: {
    'vendor-model': 'موديل الشركة المصنّعة',
    'generic-model': 'موديل عام من قيم الداتاشيت',
    ideal: 'موديل مثالي ومبسّط',
    'visual-only': 'شكل بس، مش بتتحاكى',
    unvalidated: 'لسه ماتراجعش',
  },
};

export const ACCURACY_MSA: Record<Accuracy, string> = {
  'vendor-model': 'نموذج الشركة المصنّعة',
  'generic-model': 'نموذج عام من قيم الداتاشيت',
  ideal: 'نموذج مثالي ومبسّط',
  'visual-only': 'شكل فقط، لا تتم محاكاته',
  unvalidated: 'لم تتم مراجعته بعد',
};

export function accuracyText(a: Accuracy, lang?: string): string {
  return lang === 'MSA' ? ACCURACY_MSA[a] : ACCURACY_TEXT[isAr(lang) ? 'AR' : 'EN'][a];
}
