import { isAr } from './uiLang';
// Page headings (h1) in English and Arabic. All Arabic here is NEW, for native review.
const T = {
  examples: { EN: 'Circuit & Firmware Examples Gallery', AR: 'معرض أمثلة الدوائر والبرامج', MSA: 'معرض أمثلة الدوائر والبرامج' },
  docs: { EN: 'Tarboush Circuit Studio Documentation', AR: 'شرح استوديو طربوش للدوائر', MSA: 'دليل استوديو طربوش للدوائر' },
  about: { EN: 'About Tarboush Circuit Studio', AR: 'عن استوديو طربوش للدوائر', MSA: 'عن استوديو طربوش للدوائر' },
} as const;
export type PageTitleKey = keyof typeof T;
export const pageTitle = (k: PageTitleKey, lang: string | undefined): string => (lang === 'MSA' ? T[k].MSA : isAr(lang) ? T[k].AR : T[k].EN);
