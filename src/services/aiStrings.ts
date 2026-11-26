// Words for the AI panel. English is the source; Arabic is a plain, everyday translation.
// Other interface languages fall back to English. Keep every user-visible sentence of the panel here.
export type AiStrKey = keyof typeof EN;
export const EN = {
  // header and chat
  localCompat: 'Local/compatible', gemini: 'Gemini', webSession: 'Gemini web session (unofficial, no key)',
  noServer: 'No server address', noKey: 'No API key', proposalsNote: 'changes are proposals until you apply them',
  clearChat: 'Clear chat', aiSettings: 'AI settings',
  intro: 'Ask for firmware, wiring, fixes or whole new parts. The AI sees your file tree and asks for the files it needs; every change is a proposal you approve.',
  ex1: 'Why does my LED stay off? Check the wiring and code.', ex2: 'Add a DS3231 and print the time every second',
  ex3: 'Create a new part: MAX31855 K-type thermocouple amplifier (SPI) and wire it to my board', ex4: 'Explain what my firmware does',
  hereChanges: 'Here are my proposed changes.', noMessage: '(no message)', stopped: 'Stopped.',
  read: 'Read', discarded: 'Discarded', nChanges: '{0} proposed change(s)', superseded: 'Superseded by a newer proposal.',
  placeholder: 'Describe what you want… (Ctrl+Enter to send)', stop: 'Stop', send: 'Send',
  thinking: 'Thinking…', fixing: 'Fixing problems in the proposal…', readingRound: 'Reading files (round {0})…',
  // proposal card
  proposedTitle: 'Proposed changes — not applied yet', applyN: 'Apply {0} change{1}', discard: 'Discard',
  appliedNote: 'Applied {0} of {1} change{2}', uncheckedNote: '{0} unchecked', undoHint: 'Ctrl+Z to undo',
  failNotice: 'Nothing is applied while a selected change fails. Uncheck it, or ask the AI to fix it.',
  line: 'line', col: 'col',
  // settings
  provider: 'Model provider', provGemini: 'Google Gemini (free tier available)', provCompat: 'Local or OpenAI-compatible server (Ollama, LM Studio…)',
  serverAddr: 'Server address', serverHelp: 'https, or http on this computer only. A key is optional for local servers. A saved key only works with the address it was saved for.',
  keyCompat: 'API key (optional)', keyGemini: 'Google Gemini API key', savedInKeychain: 'Saved in the OS keychain', optional: 'Optional',
  hideKey: 'Hide key', showKey: 'Show key', save: 'Save', remove: 'Remove',
  keyHelpDesktop: 'The key is kept in your operating system keychain by the app, not in the page, and is never shown again.',
  keyHelpWeb: 'Stored in plain text in this browser (no secure store here); use the desktop app to keep it in the OS keychain.',
  keyCreate: 'Create one free at aistudio.google.com/apikey.', sentNote: "Your project's file tree and the files the AI asks for are sent with each request.",
  model: 'Model', loadModels: 'Load the models your key can use', creativity: 'Creativity (temperature)',
  extraLabel: 'Extra instructions (added to the system prompt)', extraPlaceholder: 'e.g. Always comment code in Arabic. Prefer ESP-IDF over Arduino on ESP boards.',
  checking: 'Checking…', keyWorks: 'Key works · {0} models available', failed: 'Failed', keySaved: 'Key saved in the OS keychain.', keyRemoved: 'Key removed.',
  buildNote: 'App build: {0} — if the AI behaves like an old version, rebuild / reinstall the desktop app.',
  // web fallback
  webTitle: 'No API key? Web-session fallback (unofficial)', configured: 'configured', notSet: 'not set',
  needsBackend: 'Needs the local backend (run the app with npm start or the desktop app).',
  webWarn: "Uses Google's private Gemini web endpoint, not the official API: it can stop working at any time and may not be allowed by Google's terms. The pasted session stays in a local, git-ignored file on this computer; keep it private and never commit it.",
  webPlaceholder: 'gemini.google.com → DevTools → Network → send a message → right-click the "batchexecute" request → Copy → Copy as fetch → paste here',
  saveWeb: 'Save web session', webSaved: 'Saved on this computer.', webRemoved: 'Removed.',
  // errors
  eNetwork: 'Could not reach the AI server. Check your internet connection (or that your local model server is running) and try again.',
  eTimeout: 'The AI server took too long to answer. Try again, or ask for a smaller change.',
  eUnknown: 'The AI request failed for an unknown reason. Try again.',
  eApp: 'Something went wrong in the app ({0}). Try again; if it keeps happening, report it with this text.',
  e429: '{0} (too many requests: wait a minute and try again)', e403: '{0} (the key may not be allowed to use this model)',
  e5xx: '{0} (the AI server is having trouble: try again in a moment)',
  // operation names
  'op.create_file': 'create file', 'op.write_file': 'rewrite file', 'op.edit_file': 'edit file', 'op.delete_file': 'delete file', 'op.move_file': 'move file', 'op.copy_file': 'copy file',
  'op.add_component': 'add component', 'op.update_component': 'update component', 'op.remove_component': 'remove component',
  'op.add_wire': 'add wire', 'op.remove_wire': 'remove wire', 'op.add_board': 'add board', 'op.update_board': 'update board', 'op.remove_board': 'remove board',
  'op.create_component_definition': 'create part', 'op.update_component_definition': 'update part', 'op.delete_component_definition': 'delete part',
};
export const AR: Record<AiStrKey, string> = {
  localCompat: 'محلي / متوافق', gemini: 'Gemini', webSession: 'جلسة ويب Gemini (غير رسمية، بدون مفتاح)',
  noServer: 'لا يوجد عنوان خادم', noKey: 'لا يوجد مفتاح API', proposalsNote: 'التغييرات مجرد اقتراحات حتى تطبّقها',
  clearChat: 'مسح المحادثة', aiSettings: 'إعدادات الذكاء الاصطناعي',
  intro: 'اطلب كود جهاز، توصيلات، إصلاحات أو قطعاً جديدة كاملة. الذكاء الاصطناعي يرى شجرة الملفات ويطلب الملفات التي يحتاجها، وكل تغيير هو اقتراح توافق عليه أنت.',
  ex1: 'ليه الـ LED مش بيشتغل؟ راجع التوصيلات والكود.', ex2: 'أضف DS3231 واطبع الوقت كل ثانية',
  ex3: 'أنشئ قطعة جديدة: مضخم مزدوج حراري MAX31855 من النوع K (SPI) ووصّله باللوحة', ex4: 'اشرح ماذا يفعل الكود الخاص بي',
  hereChanges: 'هذه هي التغييرات التي أقترحها.', noMessage: '(لا توجد رسالة)', stopped: 'تم الإيقاف.',
  read: 'قرأ', discarded: 'تم التجاهل', nChanges: '{0} تغيير مقترح', superseded: 'استُبدل باقتراح أحدث.',
  placeholder: 'اوصف ما تريد… (Ctrl+Enter للإرسال)', stop: 'إيقاف', send: 'إرسال',
  thinking: 'جارٍ التفكير…', fixing: 'جارٍ إصلاح مشاكل في الاقتراح…', readingRound: 'جارٍ قراءة الملفات (الجولة {0})…',
  proposedTitle: 'تغييرات مقترحة — لم تُطبَّق بعد', applyN: 'طبّق {0} تغيير', discard: 'تجاهل',
  appliedNote: 'تم تطبيق {0} من {1} تغيير', uncheckedNote: '{0} غير محدد', undoHint: 'Ctrl+Z للتراجع',
  failNotice: 'لن يُطبَّق شيء طالما أحد التغييرات المحددة يفشل. ألغِ تحديده أو اطلب من الذكاء الاصطناعي إصلاحه.',
  line: 'سطر', col: 'عمود',
  provider: 'مزوّد النموذج', provGemini: 'Google Gemini (توجد نسخة مجانية)', provCompat: 'خادم محلي أو متوافق مع OpenAI (Ollama, LM Studio…)',
  serverAddr: 'عنوان الخادم', serverHelp: 'https، أو http على هذا الجهاز فقط. المفتاح اختياري للخوادم المحلية. المفتاح المحفوظ يعمل فقط مع العنوان الذي حُفظ له.',
  keyCompat: 'مفتاح API (اختياري)', keyGemini: 'مفتاح Google Gemini API', savedInKeychain: 'محفوظ في مخزن مفاتيح النظام', optional: 'اختياري',
  hideKey: 'إخفاء المفتاح', showKey: 'إظهار المفتاح', save: 'حفظ', remove: 'إزالة',
  keyHelpDesktop: 'يحتفظ التطبيق بالمفتاح في مخزن مفاتيح نظام التشغيل، وليس في الصفحة، ولا يُعرض مرة أخرى.',
  keyHelpWeb: 'يُخزَّن كنص عادي في هذا المتصفح (لا يوجد مخزن آمن هنا)؛ استخدم تطبيق سطح المكتب لحفظه في مخزن مفاتيح النظام.',
  keyCreate: 'أنشئ مفتاحاً مجانياً من aistudio.google.com/apikey.', sentNote: 'تُرسل شجرة ملفات مشروعك والملفات التي يطلبها الذكاء الاصطناعي مع كل طلب.',
  model: 'النموذج', loadModels: 'تحميل النماذج التي يستطيع مفتاحك استخدامها', creativity: 'الإبداع (temperature)',
  extraLabel: 'تعليمات إضافية (تُضاف إلى تعليمات النظام)', extraPlaceholder: 'مثال: اكتب التعليقات في الكود بالعربية دائماً. فضّل ESP-IDF على Arduino في لوحات ESP.',
  checking: 'جارٍ التحقق…', keyWorks: 'المفتاح يعمل · {0} نموذج متاح', failed: 'فشل', keySaved: 'تم حفظ المفتاح في مخزن مفاتيح النظام.', keyRemoved: 'تمت إزالة المفتاح.',
  buildNote: 'إصدار التطبيق: {0} — إذا كان الذكاء الاصطناعي يتصرف كنسخة قديمة، أعد بناء تطبيق سطح المكتب أو ثبّته من جديد.',
  webTitle: 'ليس لديك مفتاح API؟ بديل جلسة الويب (غير رسمي)', configured: 'مُعدّ', notSet: 'غير مُعدّ',
  needsBackend: 'يحتاج إلى الخادم المحلي (شغّل التطبيق بـ npm start أو استخدم تطبيق سطح المكتب).',
  webWarn: 'يستخدم نقطة الويب الخاصة بـ Gemini من Google وليس الواجهة الرسمية: قد يتوقف في أي وقت وقد لا تسمح به شروط Google. تبقى الجلسة التي تلصقها في ملف محلي على هذا الجهاز؛ حافظ على سريّتها ولا ترفعها إلى git أبداً.',
  webPlaceholder: 'gemini.google.com ← DevTools ← Network ← أرسل رسالة ← انقر بزر الفأرة الأيمن على طلب "batchexecute" ← Copy ← Copy as fetch ← الصق هنا',
  saveWeb: 'حفظ جلسة الويب', webSaved: 'تم الحفظ على هذا الجهاز.', webRemoved: 'تمت الإزالة.',
  eNetwork: 'تعذّر الوصول إلى خادم الذكاء الاصطناعي. تأكد من اتصالك بالإنترنت (أو من أن خادم النموذج المحلي يعمل) ثم حاول مرة أخرى.',
  eTimeout: 'استغرق خادم الذكاء الاصطناعي وقتاً طويلاً في الرد. حاول مرة أخرى أو اطلب تغييراً أصغر.',
  eUnknown: 'فشل طلب الذكاء الاصطناعي لسبب غير معروف. حاول مرة أخرى.',
  eApp: 'حدث خطأ داخل التطبيق ({0}). حاول مرة أخرى، وإذا تكرر أبلغ عنه مع هذا النص.',
  e429: '{0} (طلبات كثيرة: انتظر دقيقة ثم حاول مرة أخرى)', e403: '{0} (قد لا يكون المفتاح مسموحاً له باستخدام هذا النموذج)',
  e5xx: '{0} (خادم الذكاء الاصطناعي به مشكلة: حاول مرة أخرى بعد قليل)',
  'op.create_file': 'إنشاء ملف', 'op.write_file': 'إعادة كتابة ملف', 'op.edit_file': 'تعديل ملف', 'op.delete_file': 'حذف ملف', 'op.move_file': 'نقل ملف', 'op.copy_file': 'نسخ ملف',
  'op.add_component': 'إضافة مكوّن', 'op.update_component': 'تعديل مكوّن', 'op.remove_component': 'إزالة مكوّن',
  'op.add_wire': 'إضافة سلك', 'op.remove_wire': 'إزالة سلك', 'op.add_board': 'إضافة لوحة', 'op.update_board': 'تعديل لوحة', 'op.remove_board': 'إزالة لوحة',
  'op.create_component_definition': 'إنشاء قطعة', 'op.update_component_definition': 'تعديل قطعة', 'op.delete_component_definition': 'حذف قطعة',
};

export type AiT = (k: AiStrKey, ...vars: Array<string | number>) => string;
export function makeAiT(lang: string | undefined): AiT {
  const table: Record<AiStrKey, string> = lang === 'AR' ? AR : (EN as Record<AiStrKey, string>);
  return (k, ...vars) => table[k].replace(/\{(\d)\}/g, (_m, i) => String(vars[Number(i)] ?? ''));
}
