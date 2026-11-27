import { isAr } from './uiLang';
// Words for the notice list shown after a project opens. English is the source; Arabic is a plain, everyday translation.
// The notices themselves come from the importer and are shown as written.
export type ONKey = keyof typeof ONEN;
export const ONEN = {
  one: '1 notice about this project',
  many: '{0} notices about this project',
  close: 'Close',
  region: 'Notices about the project you just opened',
};
export const ONAR: Record<ONKey, string> = {
  one: 'ملاحظة واحدة عن المشروع',
  many: '{0} ملاحظات عن المشروع',
  close: 'قفل',
  region: 'ملاحظات عن المشروع اللي فتحته دلوقتي',
};
export const ONMSA: Record<ONKey, string> = {
  one: 'ملاحظة واحدة عن المشروع',
  many: '{0} ملاحظات عن المشروع',
  close: 'إغلاق',
  region: 'ملاحظات عن المشروع الذي فتحته للتو',
};
/** Arabic needs its own word for two. */
export const AR_TWO = 'ملاحظتين عن المشروع';
export function makeONT(lang: string | undefined) {
  const table: Record<ONKey, string> = lang === 'MSA' ? ONMSA : isAr(lang) ? ONAR : ONEN;
  const count = (n: number) => (n === 1 ? table.one : isAr(lang) && n === 2 ? AR_TWO : table.many.replace('{0}', String(n)));
  return { t: (k: ONKey) => table[k], count };
}
