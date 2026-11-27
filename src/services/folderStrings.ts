import { isAr } from './uiLang';
// Words for the folder tree panel. English is the source; Arabic is plain everyday wording. Other languages use English.
export type FKey = keyof typeof FEN;
export const FEN = {
  title: 'Project folder', close: 'Close', openFolder: 'Open folder…', closeFolder: 'Close folder',
  readOnly: 'This browser can only read folders. Use Chrome, Edge or the desktop app to save and change files.',
  noProject: 'This folder has no project yet. Save your current project here to start.', noProjectBtn: 'Save project here',
  saveProject: 'Save project', unsaved: 'You have changes that are not saved to the folder.',
  diskChanged: 'Files in this folder changed (for example after getting the latest from GitHub).', reloadDisk: 'Reload from disk',
  reloadAsk: 'Reloading replaces the project in the app with what is on disk. Your unsaved changes will be lost.', reloadYes: 'Yes, reload',
  truncated: 'This folder is very big. Only the first part is shown.', empty: 'This folder is empty.',
  newFile: 'New file', newFolder: 'New folder', rename: 'Rename', delete: 'Delete', create: 'Create', cancel: 'Cancel', namePlaceholder: 'name',
  badName: 'Use a simple name, without slashes.',
  exists: 'A file or folder with that name already exists.',
  deleteFileAsk: 'Delete the file {0}?', deleteFolderAsk: 'Delete the folder {0} and everything inside it?', deleteWarn: 'This cannot be undone.', deleteYes: 'Yes, delete',
  saveFile: 'Save file', closeFile: 'Close file', pickFile: 'Pick a file to open it.', editing: 'Editing {0}', unsavedFile: 'Not saved',
  conflictTitle: 'This file changed somewhere else',
  cChanged: '{0} was changed outside the app.', cAppeared: '{0} was created outside the app.', cRemoved: '{0} was deleted outside the app.',
  cNothing: 'Nothing was overwritten.',
  reloadFromDisk: 'Reload from disk', saveAsCopy: 'Save as copy', keepMine: 'Keep mine',
  keepMineWarn: 'Keep mine replaces the version on disk with yours. The other version is lost.', keepMineYes: 'Yes, replace it',
  copySaved: 'Saved a copy as {0}.', copyFolderSaved: 'Saved a copy of the project in the folder {0}. This folder is unchanged.',
  copyTaken: 'That folder already has a project, so nothing was written. Pick an empty folder.',
  mModified: 'Changed', mNew: 'New', mDeleted: 'Deleted', mAdded: 'New (staged)', mInside: 'Has changes',
  noFolder: 'No folder is open yet. Open a folder to see its files here.', folderTree: 'Files',
} as const;

export const FAR: Record<FKey, string> = {
  title: 'مجلد المشروع', close: 'إغلاق', openFolder: 'افتح مجلد…', closeFolder: 'اقفل المجلد',
  readOnly: 'المتصفح ده بيقرا المجلدات بس. استخدم Chrome أو Edge أو تطبيق سطح المكتب عشان تحفظ وتعدّل الملفات.',
  noProject: 'المجلد ده لسه مفيهوش مشروع. احفظ مشروعك الحالي هنا عشان تبدأ.', noProjectBtn: 'احفظ المشروع هنا',
  saveProject: 'احفظ المشروع', unsaved: 'عندك تعديلات لسه ما اتحفظتش في المجلد.',
  diskChanged: 'الملفات اللي في المجلد اتغيرت (مثلاً بعد ما جبت الجديد من جيت هاب).', reloadDisk: 'حمّل من القرص تاني',
  reloadAsk: 'التحميل من القرص هيبدّل المشروع اللي في التطبيق باللي على القرص. تعديلاتك اللي ما اتحفظتش هتضيع.', reloadYes: 'أيوه، حمّل',
  truncated: 'المجلد كبير جداً. بيظهر أول جزء منه بس.', empty: 'المجلد ده فاضي.',
  newFile: 'ملف جديد', newFolder: 'مجلد جديد', rename: 'غيّر الاسم', delete: 'امسح', create: 'اعمل', cancel: 'إلغاء', namePlaceholder: 'الاسم',
  badName: 'استخدم اسم بسيط من غير شرطات مائلة.',
  exists: 'فيه ملف أو مجلد بنفس الاسم ده.',
  deleteFileAsk: 'تمسح الملف {0}؟', deleteFolderAsk: 'تمسح المجلد {0} وكل اللي جواه؟', deleteWarn: 'مينفعش ترجّع ده تاني.', deleteYes: 'أيوه، امسح',
  saveFile: 'احفظ الملف', closeFile: 'اقفل الملف', pickFile: 'اختار ملف عشان تفتحه.', editing: 'بتعدّل {0}', unsavedFile: 'لسه ما اتحفظش',
  conflictTitle: 'الملف ده اتغيّر في مكان تاني',
  cChanged: '{0} اتغيّر برّه التطبيق.', cAppeared: '{0} اتعمل برّه التطبيق.', cRemoved: '{0} اتمسح برّه التطبيق.',
  cNothing: 'مفيش حاجة اتكتب فوقها.',
  reloadFromDisk: 'حمّل من القرص', saveAsCopy: 'احفظ كنسخة', keepMine: 'خلّي بتاعي',
  keepMineWarn: '"خلّي بتاعي" هيبدّل النسخة اللي على القرص بنسختك. النسخة التانية هتضيع.', keepMineYes: 'أيوه، بدّلها',
  copySaved: 'اتحفظت نسخة باسم {0}.', copyFolderSaved: 'اتحفظت نسخة من المشروع في المجلد {0}. المجلد ده ما اتغيّرش.',
  copyTaken: 'المجلد ده فيه مشروع أصلاً، فمفيش حاجة اتكتبت. اختار مجلد فاضي.',
  mModified: 'اتعدّل', mNew: 'جديد', mDeleted: 'اتمسح', mAdded: 'جديد (جاهز للحفظ)', mInside: 'فيه تعديلات',
  noFolder: 'لسه مفيش مجلد مفتوح. افتح مجلد عشان تشوف ملفاته هنا.', folderTree: 'الملفات',
};

// Modern Standard Arabic. All of this table is NEW for native review.
export const FMSA: Record<FKey, string> = {
  title: 'مجلد المشروع', close: 'إغلاق', openFolder: 'فتح مجلد…', closeFolder: 'إغلاق المجلد',
  readOnly: 'هذا المتصفح يقرأ المجلدات فقط. استخدم Chrome أو Edge أو تطبيق سطح المكتب لحفظ الملفات وتعديلها.',
  noProject: 'لا يوجد مشروع في هذا المجلد بعد. احفظ مشروعك الحالي هنا للبدء.', noProjectBtn: 'احفظ المشروع هنا',
  saveProject: 'حفظ المشروع', unsaved: 'لديك تعديلات لم تُحفظ في المجلد بعد.',
  diskChanged: 'تغيّرت الملفات في هذا المجلد (مثلًا بعد جلب الجديد من GitHub).', reloadDisk: 'إعادة التحميل من القرص',
  reloadAsk: 'ستستبدل إعادة التحميل المشروعَ الموجود في التطبيق بما هو على القرص. وستضيع تعديلاتك غير المحفوظة.', reloadYes: 'نعم، أعد التحميل',
  truncated: 'هذا المجلد كبير جدًا. يظهر الجزء الأول منه فقط.', empty: 'هذا المجلد فارغ.',
  newFile: 'ملف جديد', newFolder: 'مجلد جديد', rename: 'إعادة تسمية', delete: 'حذف', create: 'إنشاء', cancel: 'إلغاء', namePlaceholder: 'الاسم',
  badName: 'استخدم اسمًا بسيطًا بدون شرطات مائلة.',
  exists: 'يوجد ملف أو مجلد بهذا الاسم بالفعل.',
  deleteFileAsk: 'هل تريد حذف الملف {0}؟', deleteFolderAsk: 'هل تريد حذف المجلد {0} وكل ما بداخله؟', deleteWarn: 'لا يمكن التراجع عن هذا.', deleteYes: 'نعم، احذف',
  saveFile: 'حفظ الملف', closeFile: 'إغلاق الملف', pickFile: 'اختر ملفًا لفتحه.', editing: 'تعديل {0}', unsavedFile: 'غير محفوظ',
  conflictTitle: 'تغيّر هذا الملف في مكان آخر',
  cChanged: 'تم تغيير {0} خارج التطبيق.', cAppeared: 'تم إنشاء {0} خارج التطبيق.', cRemoved: 'تم حذف {0} خارج التطبيق.',
  cNothing: 'لم يُكتب فوق أي شيء.',
  reloadFromDisk: 'تحميل من القرص', saveAsCopy: 'حفظ كنسخة', keepMine: 'الإبقاء على نسختي',
  keepMineWarn: '"الإبقاء على نسختي" يستبدل النسخة الموجودة على القرص بنسختك. وتضيع النسخة الأخرى.', keepMineYes: 'نعم، استبدلها',
  copySaved: 'تم حفظ نسخة باسم {0}.', copyFolderSaved: 'تم حفظ نسخة من المشروع في المجلد {0}. لم يتغير هذا المجلد.',
  copyTaken: 'يوجد مشروع في هذا المجلد بالفعل، لذلك لم يُكتب شيء. اختر مجلدًا فارغًا.',
  mModified: 'معدَّل', mNew: 'جديد', mDeleted: 'محذوف', mAdded: 'جديد (جاهز للحفظ)', mInside: 'يحتوي على تعديلات',
  noFolder: 'لا يوجد مجلد مفتوح بعد. افتح مجلدًا لعرض ملفاته هنا.', folderTree: 'الملفات',
};

export function makeFT(lang: string | undefined) {
  const table: Record<FKey, string> = lang === 'MSA' ? FMSA : isAr(lang) ? FAR : (FEN as Record<FKey, string>);
  return (k: FKey, ...v: string[]) => table[k].replace(/\{(\d)\}/g, (_m, i) => v[Number(i)] ?? '');
}
