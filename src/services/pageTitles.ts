// Page headings (h1) in English and Arabic. All Arabic here is NEW, for native review.
const T = {
  examples: { EN: 'Circuit & Firmware Examples Gallery', AR: 'معرض أمثلة الدوائر والبرامج' },
  docs: { EN: 'Tarboush Circuit Studio Documentation', AR: 'شرح استوديو طربوش للدوائر' },
  about: { EN: 'About Tarboush Circuit Studio', AR: 'عن استوديو طربوش للدوائر' },
} as const;
export type PageTitleKey = keyof typeof T;
export const pageTitle = (k: PageTitleKey, lang: string | undefined): string => (lang === 'AR' ? T[k].AR : T[k].EN);
