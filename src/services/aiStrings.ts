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
  localCompat: 'محلي / متوافق', gemini: 'Gemini', webSession: 'جلسة ويب Gemini (غير رسمية، من غير مفتاح)',
  noServer: 'مفيش عنوان سيرفر', noKey: 'مفيش مفتاح API', proposalsNote: 'التغييرات اقتراحات بس لحد ما تطبّقها',
  clearChat: 'مسح المحادثة', aiSettings: 'إعدادات الذكاء الاصطناعي',
  intro: 'اطلب كود للبورد، توصيلات، إصلاحات أو قطع جديدة كاملة. الذكاء الاصطناعي بيشوف شجرة ملفاتك وبيطلب الملفات اللي محتاجها، وكل تغيير بيجي كاقتراح وإنت اللي بتوافق عليه.',
  ex1: 'ليه الـ LED مش بيشتغل؟ راجع التوصيلات والكود.', ex2: 'ضيف DS3231 واطبع الوقت كل ثانية',
  ex3: 'اعمل قطعة جديدة: مكبّر ثيرموكوبل MAX31855 نوع K (SPI) ووصّله بالبورد بتاعي', ex4: 'اشرحلي الكود بتاعي بيعمل إيه',
  hereChanges: 'دي التغييرات اللي بقترحها.', noMessage: '(مفيش رسالة)', stopped: 'اتوقّف.',
  read: 'قرا', discarded: 'اتتجاهل', nChanges: '{0} تغيير مقترح', superseded: 'اتبدّل باقتراح أحدث.',
  placeholder: 'اكتب عايز إيه… (Ctrl+Enter للإرسال)', stop: 'إيقاف', send: 'إرسال',
  thinking: 'بيفكّر…', fixing: 'بيصلّح مشاكل في الاقتراح…', readingRound: 'بيقرا الملفات (الجولة {0})…',
  proposedTitle: 'تغييرات مقترحة — لسه ما اتطبّقتش', applyN: 'طبّق {0} تغيير', discard: 'تجاهل',
  appliedNote: 'اتطبّق {0} من {1} تغيير', uncheckedNote: '{0} مش متحدد', undoHint: 'Ctrl+Z للتراجع',
  failNotice: 'مفيش حاجة هتتطبّق طول ما في تغيير متحدد فاشل. شيل علامته أو اطلب من الذكاء الاصطناعي يصلّحه.',
  line: 'سطر', col: 'عمود',
  provider: 'مزوّد الموديل', provGemini: 'Google Gemini (في نسخة مجانية)', provCompat: 'سيرفر محلي أو متوافق مع OpenAI (Ollama, LM Studio…)',
  serverAddr: 'عنوان السيرفر', serverHelp: 'https، أو http على الجهاز ده بس. المفتاح اختياري للسيرفرات المحلية. المفتاح المحفوظ بيشتغل بس مع العنوان اللي اتحفظ له.',
  keyCompat: 'مفتاح API (اختياري)', keyGemini: 'مفتاح Google Gemini API', savedInKeychain: 'محفوظ في مخزن مفاتيح الويندوز/الجهاز', optional: 'اختياري',
  hideKey: 'إخفاء المفتاح', showKey: 'إظهار المفتاح', save: 'حفظ', remove: 'مسح',
  keyHelpDesktop: 'التطبيق بيحتفظ بالمفتاح في مخزن مفاتيح نظام التشغيل، مش في الصفحة، وعمره ما بيظهر تاني.',
  keyHelpWeb: 'بيتخزّن كنص عادي في المتصفح ده (مفيش مخزن آمن هنا)؛ استخدم تطبيق سطح المكتب عشان يتحفظ في مخزن مفاتيح النظام.',
  keyCreate: 'اعمل مفتاح مجاني من aistudio.google.com/apikey.', sentNote: 'شجرة ملفات مشروعك والملفات اللي الذكاء الاصطناعي بيطلبها بتتبعت مع كل طلب.',
  model: 'الموديل', loadModels: 'حمّل الموديلات اللي مفتاحك يقدر يستخدمها', creativity: 'الإبداع (temperature)',
  extraLabel: 'تعليمات إضافية (بتتضاف لتعليمات النظام)', extraPlaceholder: 'مثال: اكتب التعليقات في الكود بالعربي دايمًا. فضّل ESP-IDF على Arduino في بوردات ESP.',
  checking: 'بيتأكد…', keyWorks: 'المفتاح بيشتغل · {0} موديل متاح', failed: 'فشل', keySaved: 'المفتاح اتحفظ في مخزن مفاتيح النظام.', keyRemoved: 'المفتاح اتمسح.',
  buildNote: 'إصدار التطبيق: {0} — لو الذكاء الاصطناعي شغال زي نسخة قديمة، ابني تطبيق سطح المكتب تاني أو نزّله من جديد.',
  webTitle: 'معندكش مفتاح API؟ بديل جلسة الويب (غير رسمي)', configured: 'متظبّط', notSet: 'مش متظبّط',
  needsBackend: 'محتاج السيرفر المحلي (شغّل التطبيق بـ npm start أو استخدم تطبيق سطح المكتب).',
  webWarn: 'بيستخدم رابط الويب الخاص بـ Gemini من Google مش الواجهة الرسمية: ممكن يقف في أي وقت وممكن شروط Google ما تسمحش بيه. الجلسة اللي بتلزقها بتفضل في ملف محلي على الجهاز ده؛ خليها سر وما ترفعهاش على git أبدًا.',
  webPlaceholder: 'gemini.google.com ← DevTools ← Network ← ابعت رسالة ← كليك يمين على طلب "batchexecute" ← Copy ← Copy as fetch ← الصق هنا',
  saveWeb: 'احفظ جلسة الويب', webSaved: 'اتحفظت على الجهاز ده.', webRemoved: 'اتمسحت.',
  eNetwork: 'مقدرناش نوصل لسيرفر الذكاء الاصطناعي. اتأكد إن النت شغال (أو إن سيرفر الموديل المحلي شغال) وجرّب تاني.',
  eTimeout: 'سيرفر الذكاء الاصطناعي اتأخر في الرد. جرّب تاني أو اطلب تغيير أصغر.',
  eUnknown: 'طلب الذكاء الاصطناعي فشل لسبب مش معروف. جرّب تاني.',
  eApp: 'حصلت مشكلة جوه التطبيق ({0}). جرّب تاني، ولو اتكررت ابعت لنا الرسالة دي.',
  e429: '{0} (طلبات كتير أوي: استنى دقيقة وجرّب تاني)', e403: '{0} (ممكن المفتاح مش مسموح له يستخدم الموديل ده)',
  e5xx: '{0} (سيرفر الذكاء الاصطناعي فيه مشكلة: جرّب تاني بعد شوية)',
  'op.create_file': 'عمل ملف', 'op.write_file': 'إعادة كتابة ملف', 'op.edit_file': 'تعديل ملف', 'op.delete_file': 'حذف ملف', 'op.move_file': 'نقل ملف', 'op.copy_file': 'نسخ ملف',
  'op.add_component': 'إضافة مكوّن', 'op.update_component': 'تعديل مكوّن', 'op.remove_component': 'مسح مكوّن',
  'op.add_wire': 'إضافة سلك', 'op.remove_wire': 'مسح سلك', 'op.add_board': 'إضافة بورد', 'op.update_board': 'تعديل بورد', 'op.remove_board': 'مسح لوحة',
  'op.create_component_definition': 'عمل قطعة', 'op.update_component_definition': 'تعديل قطعة', 'op.delete_component_definition': 'حذف قطعة',
};

export type AiT = (k: AiStrKey, ...vars: Array<string | number>) => string;
export function makeAiT(lang: string | undefined): AiT {
  const table: Record<AiStrKey, string> = lang === 'AR' ? AR : (EN as Record<AiStrKey, string>);
  return (k, ...vars) => table[k].replace(/\{(\d)\}/g, (_m, i) => String(vars[Number(i)] ?? ''));
}
