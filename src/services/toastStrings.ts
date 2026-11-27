import { fillPlural } from './arPlural';
import { isAr } from './uiLang';
// Short messages shown at the bottom of the app. English is the source; Arabic is plain, everyday wording.
// Names (parts, boards, files, paths) stay left-to-right inside Arabic sentences.
export const TEN = {
  customSaveFail: 'Your custom parts could not be saved. Browser storage may be full.',
  autosaveFail: 'Autosave failed. Save your project to a file so you do not lose your work.',
  workspacesSaveFail: 'My Projects could not be saved. Browser storage may be full.',
  restored: 'Restored your autosaved project ({0}).',
  checkOk: 'Check passed. Nothing was compiled.',
  checkFail: 'The check found {0} problem(s). Open the Build tab to see them.',
  formatted: 'Formatted {0}.',
  savedMine: 'Saved "{0}" to My Projects.',
  addedBoard: 'Added {0} ({1}).',
  booted: 'Started {0} with {1}.',
  loaded: 'Loaded "{0}".',
  loadedWorkspace: 'Opened the built-in sample (my-test-project).',
  savedStudio: 'Saved "{0}" to Component Studio.',
  flashed: 'Loaded {0} ({1} bytes) onto {2}.',
  fwBad: 'This is not a valid firmware file. {0}',
  fwBadDefault: 'The format was not recognised.',
  pickPart: 'Pick a part first, and make sure a board is on the canvas.',
  noFreePins: 'There are no free matching pins to wire, or they are already wired.',
  autoWired: 'Wired {0} pins to {1}.',
  openFail: 'Could not open this project. {0}',
  saveFailed: 'Could not save. {0}',
  notJson: 'The file is not readable as a project (it is not valid JSON).',
  savedFolder: 'Saved to the folder "{0}".',
  savedProjectFile: 'Saved Projects/{0}/project.tcs. Commit it from Open > GitHub.',
  invalidTcs: 'This is not a valid .tcs project file.',
  savedTcsTo: 'Saved project.tcs to "{0}".',
  committedPushed: 'Saved your changes and sent them to GitHub ("{0}").',
  nothingNewPushed: 'No new changes to save. Sent "{0}" to GitHub anyway.',
  pulledRepo: 'Got the latest changes for "{0}".',
  badJsonAt: '{0} is not valid JSON.',
  noSourceFiles: 'No source files found in that folder.',
  clonedNoTcs: 'Downloaded into Projects/{0}, but it has no project.tcs. Use "Open" below to import its source files.',
  switchedDroppedOne: 'Switched to {0}. 1 wire was removed because this version has no pin {1}.',
  errQuota: 'Browser storage is full. Export your project to a file.',
  errPermission: 'The browser did not allow this. Check the permission and try again.',
  errAbort: 'Cancelled.',
  errOffline: 'Could not reach the internet. Check your connection and try again.',
  errAuth: 'GitHub did not accept your login. Connect GitHub again with a new token.',
  errForbidden: 'You do not have permission for this. Check the token or folder access.',
  errRateLimit: 'Too many requests. Wait a few minutes and try again.',
  errConflict: 'Your changes clash with newer ones on GitHub. Get the latest first, then send again.',
  errGeneric: 'Something went wrong. Try again.',
  langChanged: 'Interface language: {0}',
  addedFile: 'Added {0} to {1}.',
  opened: 'Opened "{0}".',
  importedFiles: 'Imported {0} files from "{1}".',
  clonedOpened: 'Downloaded and opened "{0}".',
  folderOpened: 'Opened your folder project.',
  folderOpenedNotes: 'Opened your folder project. {0} note(s) about files that were skipped.',
  switchedDropped: 'Switched to {0}. {1} wire(s) were removed because this version has no pin {2}.',
  resetAll: 'Reset the board and the circuit.',
  autoFwWired: 'Created starter firmware from the wired parts.',
  autoFwCircuit: 'Created starter firmware from your circuit.',
  createdAnalog: 'Created "{0}" (analog circuit).',
  restoredDefaults: 'Restored the built-in part defaults.',
  sdkUpdated: 'Updated the ESP-IDF settings ({0} MHz, {1} MB flash).',
} as const;
export type TKey = keyof typeof TEN;

// NEW Arabic strings for native review: all of this table.
export const TAR: Record<TKey, string> = {
  customSaveFail: 'مقدرناش نحفظ القطع اللي عملتها. ممكن مساحة المتصفح تكون مليانة.',
  autosaveFail: 'الحفظ التلقائي فشل. احفظ مشروعك في ملف عشان شغلك ميضيعش.',
  workspacesSaveFail: 'مقدرناش نحفظ "مشاريعي". ممكن مساحة المتصفح تكون مليانة.',
  restored: 'رجّعنا مشروعك المحفوظ تلقائي ({0}).',
  checkOk: 'الفحص نجح. مفيش حاجة اتعملها كومبايل.',
  checkFail: 'الفحص لقى {0} مشكلة. افتح تبويب البناء (Build) تشوفهم.',
  formatted: 'اتنسّق الملف {0}.',
  savedMine: 'اتحفظ "{0}" في مشاريعي.',
  addedBoard: 'اتضاف {0} ({1}).',
  booted: 'اتشغّل {0} بلغة {1}.',
  loaded: 'اتفتح "{0}".',
  loadedWorkspace: 'اتفتح المشروع التجريبي الجاهز (my-test-project).',
  savedStudio: 'اتحفظ "{0}" في استوديو القطع.',
  flashed: 'اتحمّل {0} ({1} بايت) على {2}.',
  fwBad: 'ده مش ملف فيرمور سليم. {0}',
  fwBadDefault: 'الصيغة مش معروفة.',
  pickPart: 'اختار قطعة الأول، وتأكد إن فيه بورد على اللوحة.',
  noFreePins: 'مفيش أطراف فاضية مناسبة للتوصيل، أو هي متوصّلة أصلاً.',
  autoWired: 'اتوصّل {0} طرف بـ {1}.',
  openFail: 'مقدرناش نفتح المشروع ده. {0}',
  saveFailed: 'مقدرناش نحفظ. {0}',
  notJson: 'الملف مش مقروء كمشروع (مش JSON سليم).',
  savedFolder: 'اتحفظ في المجلد "{0}".',
  savedProjectFile: 'اتحفظ \u2066Projects/{0}/project.tcs\u2069. اعمله commit من فتح > GitHub.',
  invalidTcs: 'ده مش ملف مشروع \u2066.tcs\u2069 سليم.',
  savedTcsTo: 'اتحفظ \u2066project.tcs\u2069 في "{0}".',
  committedPushed: 'اتحفظت تغييراتك واتبعتت لـ GitHub ("{0}").',
  nothingNewPushed: 'مفيش تغييرات جديدة تتحفظ. "{0}" اتبعت لـ GitHub برضه.',
  pulledRepo: 'نزّلنا آخر التغييرات لـ "{0}".',
  badJsonAt: '{0} مش JSON سليم.',
  noSourceFiles: 'مفيش ملفات كود في المجلد ده.',
  clonedNoTcs: 'اتنزّل في Projects/{0}، بس مفيهوش \u2066project.tcs\u2069. استخدم "فتح" تحت عشان تستورد ملفات الكود.',
  switchedDroppedOne: 'اتغيّر لـ {0}. اتمسح سلك واحد لأن النسخة دي مفيهاش الرجل {1}.',
  errQuota: 'مساحة المتصفح مليانة. صدّر مشروعك في ملف.',
  errPermission: 'المتصفح مسمحش بده. اتأكد من الإذن وحاول تاني.',
  errAbort: 'اتلغى.',
  errOffline: 'مفيش اتصال بالنت. اتأكد من الاتصال وحاول تاني.',
  errAuth: 'GitHub مقبلش تسجيل الدخول. اربط GitHub تاني بتوكن جديد.',
  errForbidden: 'معندكش صلاحية لده. اتأكد من التوكن أو من صلاحية المجلد.',
  errRateLimit: 'طلبات كتير أوي. استنى كام دقيقة وحاول تاني.',
  errConflict: 'تغييراتك بتتعارض مع تغييرات أحدث على GitHub. هات آخر التغييرات الأول وبعدين ابعت تاني.',
  errGeneric: 'حصل خطأ. حاول تاني.',
  langChanged: 'لغة الواجهة: {0}',
  addedFile: 'اتضاف {0} إلى {1}.',
  opened: 'اتفتح "{0}".',
  importedFiles: 'اتستورد {0} ملف من "{1}".',
  clonedOpened: 'اتنزّل واتفتح "{0}".',
  folderOpened: 'اتفتح مشروع المجلد.',
  folderOpenedNotes: 'اتفتح مشروع المجلد. فيه {0} ملاحظة عن ملفات اتخطّت.',
  switchedDropped: 'اتغيّر لـ {0}. اتمسح {1} سلك لأن النسخة دي مفيهاش الرجل {2}.',
  resetAll: 'اتعمل ريسيت للبورد والدايرة.',
  autoFwWired: 'اتعمل كود بداية من القطع المتوصّلة.',
  autoFwCircuit: 'اتعمل كود بداية من الدايرة بتاعتك.',
  createdAnalog: 'اتعمل "{0}" (دايرة أنالوج).',
  restoredDefaults: 'رجّعنا الإعدادات الأصلية للقطع.',
  sdkUpdated: 'اتحدّثت إعدادات ESP-IDF ({0} ميجاهرتز، {1} ميجابايت فلاش).',
};

// Modern Standard Arabic. All of this table is NEW for native review.
export const TMSA: Record<TKey, string> = {
  customSaveFail: 'تعذّر حفظ القطع التي أنشأتها. ربما مساحة المتصفح ممتلئة.',
  autosaveFail: 'فشل الحفظ التلقائي. احفظ مشروعك في ملف حتى لا يضيع عملك.',
  workspacesSaveFail: 'تعذّر حفظ "مشاريعي". ربما مساحة المتصفح ممتلئة.',
  restored: 'تمت استعادة مشروعك المحفوظ تلقائيًا ({0}).',
  checkOk: 'نجح الفحص. لم تتم ترجمة أي شيء.',
  checkFail: 'وجد الفحص {0|مشكلة واحدة|مشكلتين|مشكلات|مشكلة}. افتح تبويب البناء (Build) لعرضها.',
  formatted: 'تم تنسيق الملف {0}.',
  savedMine: 'تم حفظ "{0}" في مشاريعي.',
  addedBoard: 'تمت إضافة {0} ({1}).',
  booted: 'تم تشغيل {0} بلغة {1}.',
  loaded: 'تم فتح "{0}".',
  loadedWorkspace: 'تم فتح المشروع التجريبي الجاهز (my-test-project).',
  savedStudio: 'تم حفظ "{0}" في استوديو القطع.',
  flashed: 'تم تحميل {0} ({1} بايت) على {2}.',
  fwBad: 'هذا ليس ملف برنامج ثابت سليمًا. {0}',
  fwBadDefault: 'الصيغة غير معروفة.',
  pickPart: 'اختر قطعة أولًا، وتأكد من وجود لوحة على مساحة العمل.',
  noFreePins: 'لا توجد أطراف حرة مناسبة للتوصيل، أو أنها موصولة بالفعل.',
  autoWired: 'تم توصيل {0|طرف واحد|طرفين|أطراف|طرفًا} بـ {1}.',
  openFail: 'تعذّر فتح هذا المشروع. {0}',
  saveFailed: 'تعذّر الحفظ. {0}',
  notJson: 'تعذّرت قراءة الملف كمشروع (ليس JSON سليمًا).',
  savedFolder: 'تم الحفظ في المجلد "{0}".',
  savedProjectFile: 'تم حفظ \u2066Projects/{0}/project.tcs\u2069. نفّذ له commit من فتح > GitHub.',
  invalidTcs: 'هذا ليس ملف مشروع \u2066.tcs\u2069 سليمًا.',
  savedTcsTo: 'تم حفظ \u2066project.tcs\u2069 في "{0}".',
  committedPushed: 'تم حفظ تغييراتك وإرسالها إلى GitHub ("{0}").',
  nothingNewPushed: 'لا توجد تغييرات جديدة للحفظ. تم إرسال "{0}" إلى GitHub على أي حال.',
  pulledRepo: 'تم جلب آخر التغييرات لـ "{0}".',
  badJsonAt: '{0} ليس JSON سليمًا.',
  noSourceFiles: 'لا توجد ملفات كود في هذا المجلد.',
  clonedNoTcs: 'تم التنزيل في Projects/{0}، لكنه لا يحتوي على \u2066project.tcs\u2069. استخدم "فتح" أدناه لاستيراد ملفات الكود.',
  switchedDroppedOne: 'تم التبديل إلى {0}. حُذف سلك واحد لأن هذه النسخة لا تحتوي على الطرف {1}.',
  errQuota: 'مساحة المتصفح ممتلئة. صدّر مشروعك إلى ملف.',
  errPermission: 'لم يسمح المتصفح بذلك. تحقق من الإذن وحاول مرة أخرى.',
  errAbort: 'تم الإلغاء.',
  errOffline: 'لا يوجد اتصال بالإنترنت. تحقق من الاتصال وحاول مرة أخرى.',
  errAuth: 'لم يقبل GitHub تسجيل الدخول. اربط GitHub مرة أخرى برمز جديد.',
  errForbidden: 'ليست لديك صلاحية لهذا. تحقق من الرمز أو من صلاحية المجلد.',
  errRateLimit: 'طلبات كثيرة جدًا. انتظر بضع دقائق وحاول مرة أخرى.',
  errConflict: 'تتعارض تغييراتك مع تغييرات أحدث على GitHub. اجلب آخر التغييرات أولًا ثم أرسل مرة أخرى.',
  errGeneric: 'حدث خطأ. حاول مرة أخرى.',
  langChanged: 'لغة الواجهة: {0}',
  addedFile: 'تمت إضافة {0} إلى {1}.',
  opened: 'تم فتح "{0}".',
  importedFiles: 'تم استيراد {0|ملف واحد|ملفين|ملفات|ملفًا} من "{1}".',
  clonedOpened: 'تم التنزيل والفتح: "{0}".',
  folderOpened: 'تم فتح مشروع المجلد.',
  folderOpenedNotes: 'تم فتح مشروع المجلد. عدد الملاحظات عن الملفات التي تم تخطيها: {0}.',
  switchedDropped: 'تم التبديل إلى {0}. حُذف {1|سلك واحد|سلكان|أسلاك|سلكًا} لأن هذه النسخة لا تحتوي على الطرف {2}.',
  resetAll: 'تمت إعادة ضبط اللوحة والدائرة.',
  autoFwWired: 'تم إنشاء كود بداية من القطع الموصولة.',
  autoFwCircuit: 'تم إنشاء كود بداية من دائرتك.',
  createdAnalog: 'تم إنشاء "{0}" (دائرة أنالوج).',
  restoredDefaults: 'تمت استعادة الإعدادات الأصلية للقطع.',
  sdkUpdated: 'تم تحديث إعدادات ESP-IDF ({0} ميغاهرتز، {1} ميغابايت فلاش).',
};

const FSI = '\u2068', PDI = '\u2069';
/** Message builder. In Arabic every inserted name is isolated so it keeps its own direction. */
export function makeTT(lang: string | undefined) {
  const ar = isAr(lang);
  const table: Record<TKey, string> = lang === 'MSA' ? TMSA : ar ? TAR : (TEN as Record<TKey, string>);
  return (k: TKey, ...v: (string | number)[]) =>
    fillPlural(table[k], v).replace(/\{(\d)\}/g, (_m, i) => { const x = String(v[Number(i)] ?? ''); return ar && x ? `${FSI}${x}${PDI}` : x; });
}
export type TT = ReturnType<typeof makeTT>;
/** A toast line a caller hands over as a key plus values, so App can say it in the current language. */
export type ToastNotice = { key: TKey; args?: (string | number)[] };
export const sayNotice = (tt: TT, n: ToastNotice): string => tt(n.key, ...(n.args ?? []));

/** A plain sentence for an error thrown while opening or saving. Known cases get their own wording; anything else gets a generic sentence and the raw text goes to the console only. */
export function describeError(e: unknown, tt: TT): string {
  if (e instanceof SyntaxError) return tt('notJson');
  const name = (e as { name?: string } | null)?.name ?? '';
  if (name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED') return tt('errQuota');
  if (name === 'NotAllowedError' || name === 'SecurityError') return tt('errPermission');
  if (name === 'AbortError') return tt('errAbort');
  const m = e instanceof Error ? e.message : typeof e === 'string' ? e : '';
  // Status numbers only count in "HTTP 401" / "status 401" form, so hashes and paths with digits never match.
  const http = (n: number) => new RegExp(`\\b(?:http|status|code)[ :=]*${n}\\b`, 'i').test(m);
  if (/rate.?limit|too many requests/i.test(m) || http(429)) return tt('errRateLimit');
  if (/enotfound|econnrefused|econnreset|etimedout|failed to fetch|fetch failed|could not resolve host|network is unreachable|\boffline\b/i.test(m)) return tt('errOffline');
  if (/non.?fast.?forward|fetch first|merge conflict|\bCONFLICT \(/i.test(m)) return tt('errConflict');
  if (/bad credentials|authentication failed|invalid username or password/i.test(m) || http(401)) return tt('errAuth');
  if (/permission denied|\bforbidden\b/i.test(m) || http(403)) return tt('errForbidden');
  console.warn('[toast] unexpected error:', e);
  return tt('errGeneric');
}

/** The toast after switching a module version: only when wires were lost; singular for one. */
export function switchToast(tt: TT, label: string, dropped: { pinId: string }[]): string | null {
  if (dropped.length === 0) return null;
  if (dropped.length === 1) return tt('switchedDroppedOne', label, dropped[0].pinId);
  return tt('switchedDropped', label, dropped.length, [...new Set(dropped.map((d) => d.pinId))].join(', '));
}

/** A date and time for a toast: Arabic digits and words in AR, the browser default otherwise. */
export function formatWhen(lang: string | undefined, ts: number): string {
  return new Date(ts).toLocaleString(isAr(lang) ? 'ar-EG' : undefined);
}
