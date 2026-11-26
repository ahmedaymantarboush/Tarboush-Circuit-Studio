// Words for the My Projects page. English is the source; Arabic is plain, everyday wording.
// Names stay left-to-right inside Arabic sentences (isolates are added around inserted values).
export const MPEN = {
  badge: 'PERSONAL WORKSPACE HUB',
  title: 'My Projects, Saved Circuits & Custom Chips',
  intro: 'Open the built-in sample project, your browser-saved copies, imported `.tcs` files, and your custom components.',
  save: 'Save "{0}"', importTcs: 'Import .TCS', newProject: 'New Project',
  localTitle: 'Built-in Sample Project',
  sampleTag: 'Built-in sample',
  localBlurb: 'A ready-made ESP32-S3 sample (ESP-IDF, 115200 baud) with a 220Ω resistor and a green LED on GPIO2. It is part of the app, not a folder on your computer.',
  openStudio: 'Open in Studio Editor',
  savedTitle: 'Browser-Saved Workspaces ({0})',
  savedEmpty: 'No browser snapshots saved yet. Click "Save" above or press Ctrl+S inside the Editor to snapshot any project here.',
  savedAt: 'Saved {0}', deleteSnap: 'Delete Snapshot',
  counts: '{0} Board(s) · {1} Parts · {2} Wires', openWorkspace: 'Open Workspace',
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
  localBlurb: 'مشروع جاهز لبورد ESP32-S3 (بنظام ESP-IDF وسرعة 115200) فيه مقاومة 220Ω وLED أخضر على GPIO2. هو جزء من التطبيق، مش مجلد على جهازك.',
  openStudio: 'افتح في المحرر',
  savedTitle: 'النسخ المحفوظة في المتصفح ({0})',
  savedEmpty: 'لسه مفيش نسخ محفوظة في المتصفح. دوس "احفظ" فوق أو اضغط Ctrl+S جوه المحرر عشان تحفظ نسخة من أي مشروع هنا.',
  savedAt: 'اتحفظ {0}', deleteSnap: 'امسح النسخة',
  counts: '{0} بورد · {1} قطعة · {2} سلك', openWorkspace: 'افتح المشروع',
  customTitle: 'القطع اللي عملتها أو عدّلتها ({0})', createComp: 'اعمل قطعة جديدة',
  customEmpty: 'لسه مفيش قطع من عندك. اعمل حساس أو شريحة جديدة، أو عدّل أي قطعة جاهزة من استوديو القطع أو متصفح الداتاشيت!',
  pins: '{0} رجل', behavior: 'السلوك: {0}', editPart: 'عدّل القطعة', placeInEditor: 'حطها في المحرر',
};
export function makeMP(lang: string | undefined) {
  const ar = lang === 'AR';
  const table: Record<MPKey, string> = ar ? MPAR : (MPEN as Record<MPKey, string>);
  return (k: MPKey, ...v: (string | number)[]) =>
    table[k].replace(/\{(\d)\}/g, (_m, i) => { const x = v[Number(i)] === undefined ? '' : String(v[Number(i)]); return ar && x ? `\u2068${x}\u2069` : x; });
}
