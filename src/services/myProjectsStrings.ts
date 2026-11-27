import { fillPlural } from './arPlural';
import { isAr } from './uiLang';
// Words for the My Projects page. English is the source; Arabic is plain, everyday wording.
// Names stay left-to-right inside Arabic sentences (isolates are added around inserted values).
export const MPEN = {
  badge: 'PERSONAL WORKSPACE HUB',
  title: 'My Projects, Saved Circuits & Custom Chips',
  intro: 'Open the built-in sample project, your browser-saved copies, imported .tcs files, and your custom components.',
  save: 'Save "{0}"', importTcs: 'Import .TCS', newProject: 'New Project',
  localTitle: 'Built-in Sample Project',
  sampleTag: 'Built-in sample',
  localBlurb: 'A ready-made ESP32-S3 sample you can open and run. It is part of the app, not a folder on your computer.',
  openStudio: 'Open in Studio Editor',
  savedTitle: 'Browser-Saved Workspaces ({0})',
  savedEmpty: 'No browser snapshots saved yet. Click "Save" above or press Ctrl+S inside the Editor to snapshot any project here.',
  savedAt: 'Saved {0}', deleteSnap: 'Delete Snapshot',
  openWorkspace: 'Open Workspace',
  customTitle: 'My Custom & Edited Components ({0})', createComp: 'Create New Component',
  customEmpty: 'Zero custom components saved yet. Create a brand new sensor/IC or edit any built-in component inside Part Studio or Datasheet Browser!',
  pins: '{0} pins', behavior: 'Behavior: {0}', editPart: 'Edit Part', placeInEditor: 'Place in Editor',
};
export type MPKey = keyof typeof MPEN;
export const MPAR: Record<MPKey, string> = {
  badge: 'مساحة شغلك',
  title: 'مشاريعي والدوائر المحفوظة والشرائح بتاعتي',
  intro: 'افتح المشروع التجريبي الجاهز، والنسخ المحفوظة في المتصفح، وملفات \u2066.tcs\u2069 اللي استوردتها، والقطع اللي عملتها.',
  save: 'احفظ "{0}"', importTcs: 'استيراد ملف \u2066.tcs\u2069', newProject: 'مشروع جديد',
  localTitle: 'مشروع تجريبي جاهز',
  sampleTag: 'مشروع جاهز في التطبيق',
  localBlurb: 'مشروع تجريبي جاهز لبورد ESP32-S3 تفتحه وتشغّله. هو جزء من التطبيق، مش مجلد على جهازك.',
  openStudio: 'افتح في المحرر',
  savedTitle: 'النسخ المحفوظة في المتصفح ({0})',
  savedEmpty: 'لسه مفيش نسخ محفوظة في المتصفح. دوس "احفظ" فوق أو اضغط Ctrl+S جوه المحرر عشان تحفظ نسخة من أي مشروع هنا.',
  savedAt: 'اتحفظ {0}', deleteSnap: 'امسح النسخة',
  openWorkspace: 'افتح المشروع',
  customTitle: 'القطع اللي عملتها أو عدّلتها ({0})', createComp: 'اعمل قطعة جديدة',
  customEmpty: 'لسه مفيش قطع من عندك. اعمل حساس أو شريحة جديدة، أو عدّل أي قطعة جاهزة من استوديو القطع أو متصفح الداتاشيت!',
  pins: '{0} رجل', behavior: 'السلوك: {0}', editPart: 'عدّل القطعة', placeInEditor: 'حطها في المحرر',
};
export const MPMSA: Record<MPKey, string> = {
  badge: 'مساحة عملك',
  title: 'مشاريعي والدوائر المحفوظة وشرائحي',
  intro: 'افتح المشروع التجريبي الجاهز، والنسخ المحفوظة في المتصفح، وملفات \u2066.tcs\u2069 التي استوردتها، والقطع التي أنشأتها.',
  save: 'حفظ "{0}"', importTcs: 'استيراد ملف \u2066.tcs\u2069', newProject: 'مشروع جديد',
  localTitle: 'مشروع تجريبي جاهز',
  sampleTag: 'مشروع جاهز في التطبيق',
  localBlurb: 'مشروع تجريبي جاهز للوحة ESP32-S3 يمكنك فتحه وتشغيله. هو جزء من التطبيق وليس مجلدًا على جهازك.',
  openStudio: 'افتح في المحرر',
  savedTitle: 'النسخ المحفوظة في المتصفح ({0})',
  savedEmpty: 'لا توجد نسخ محفوظة في المتصفح بعد. اضغط "حفظ" أعلاه أو Ctrl+S داخل المحرر لحفظ نسخة من أي مشروع هنا.',
  savedAt: 'تم الحفظ {0}', deleteSnap: 'حذف النسخة',
  openWorkspace: 'افتح المشروع',
  customTitle: 'القطع التي أنشأتها أو عدّلتها ({0})', createComp: 'إنشاء قطعة جديدة',
  customEmpty: 'لا توجد قطع من إنشائك بعد. أنشئ حساسًا أو شريحة جديدة، أو عدّل أي قطعة جاهزة من استوديو القطع أو متصفح الداتاشيت!',
  pins: '{0|طرف واحد|طرفان|أطراف|طرفًا}', behavior: 'السلوك: {0}', editPart: 'تعديل القطعة', placeInEditor: 'ضعها في المحرر',
};
export function makeMP(lang: string | undefined) {
  const ar = isAr(lang);
  const table: Record<MPKey, string> = lang === 'MSA' ? MPMSA : ar ? MPAR : (MPEN as Record<MPKey, string>);
  return (k: MPKey, ...v: (string | number)[]) =>
    fillPlural(table[k], v).replace(/\{(\d)\}/g, (_m, i) => { const x = v[Number(i)] === undefined ? '' : String(v[Number(i)]); return ar && x ? `\u2068${x}\u2069` : x; });
}

const arCount = (n: number, one: string, two: string, few: string, many: string) =>
  n === 1 ? one : n === 2 ? two : n >= 3 && n <= 10 ? `\u2068${n}\u2069 ${few}` : `\u2068${n}\u2069 ${many}`;
/** "1 Board · 4 Parts · 11 Wires" with the right singular or plural, in English or Arabic. */
export function formatCounts(lang: string | undefined, boards: number, parts: number, wires: number): string {
  if (lang === 'MSA') {
    return [arCount(boards, 'لوحة واحدة', 'لوحتان', 'لوحات', 'لوحة'), arCount(parts, 'قطعة واحدة', 'قطعتان', 'قطع', 'قطعة'), arCount(wires, 'سلك واحد', 'سلكان', 'أسلاك', 'سلك')].join(' · ');
  }
  if (isAr(lang)) {
    return [arCount(boards, 'بورد واحد', 'بوردين', 'بوردات', 'بورد'), arCount(parts, 'قطعة واحدة', 'قطعتين', 'قطع', 'قطعة'), arCount(wires, 'سلك واحد', 'سلكين', 'أسلاك', 'سلك')].join(' · ');
  }
  const f = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
  return `${f(boards, 'Board')} · ${f(parts, 'Part')} · ${f(wires, 'Wire')}`;
}
