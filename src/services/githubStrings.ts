import { isAr } from './uiLang';
// Words for the GitHub and folders panel. English is the source; Arabic is a plain, everyday translation.
// Other interface languages fall back to English.
export type StrKey = keyof typeof EN;
export const EN = {
  title: 'GitHub and folders', close: 'Close',
  webOnly: 'GitHub and opening folders from your computer work in the desktop app only. This web page cannot do it.',
  connectTitle: '1. Connect GitHub', status: 'Status:', connected: 'Connected', notConnected: 'Not connected',
  guidance: 'Make a fine-grained personal access token on GitHub. Pick only the repositories you need. Give it Contents: read and write, and Metadata: read. Set an expiry date. The app never asks for your password.',
  tokenLabel: 'GitHub token', tokenPlaceholder: 'Paste token here', connect: 'Connect', disconnect: 'Disconnect',
  pasteFirst: 'Paste your token first.', connectedOk: 'GitHub is connected.', disconnectedOk: 'Disconnected. The token was removed from this computer.',
  chooseTitle: '2. Choose a folder', chooseHelp: 'Pick a folder on your computer. The app can only see inside the folder you pick.', chooseBtn: 'Choose folder…',
  copyTitle: '3. Copy a repository from GitHub', copyHelp: 'The folder must be empty. Skip this if the folder is already a git project.',
  repoLabel: 'Repository link', repoPlaceholder: 'https://github.com/name/repository', copyBtn: 'Copy',
  badLink: 'Use a link like https://github.com/name/repository', copied: 'Copied the repository. You are on "{0}".',
  changesTitle: '4. Your changes', branch: 'Branch', newBranchLabel: 'New branch name', newBranchPlaceholder: 'new-branch-name', newBranchBtn: 'New branch',
  noChanges: 'No changes. Everything is saved.', sAdded: 'New (staged)', sModified: 'Changed', sDeleted: 'Deleted', sUntracked: 'New',
  seeChanges: 'See changes', fileChanges: 'File changes', notText: 'This file is not text, so it cannot be shown.', large: 'The file is large. Only the start is shown.',
  before: 'Before', now: 'Now', empty: '(empty)', hide: 'Hide',
  commitLabel: 'Commit message', commitPlaceholder: 'What did you change?', nameLabel: 'Your name', emailLabel: 'Your email',
  saveChanges: 'Save changes', getLatest: 'Get latest', send: 'Send to GitHub',
  sendNote: "Sending never overwrites other people's work. If GitHub has newer changes, you will be asked to get the latest first.",
  needFields: 'Write a short message, your name and your email.', saved: 'Saved your changes (commit).',
  conflict: 'Could not combine the changes. Nothing was changed. Files in conflict: {0}', upToDate: 'Already up to date.', gotLatest: 'Got the latest changes.',
  sent: 'Sent your commits to GitHub.', nowOn: 'Now on "{0}".',
  e401: 'GitHub did not accept the token. Check that it is correct and has not expired.',
  e403: 'GitHub said no. Make sure the token can read and write Contents on this repository.',
  e404: 'GitHub could not find that repository, or the token cannot see it.',
  eFF: 'GitHub has newer changes. Pull first, then push again.',
  fallback: 'Something went wrong. Check your internet, then try again.',
  sessionOnly: 'OS secure storage is not available here, so the token is kept in memory for this session only and is not saved to disk. You will need to enter it again next time.',
} as const;

export const AR: Record<StrKey, string> = {
  title: 'جيت هاب والمجلدات', close: 'إغلاق',
  webOnly: 'ربط جيت هاب وفتح المجلدات من جهازك يشتغلوا في تطبيق سطح المكتب فقط. صفحة الويب دي مش بتقدر تعمل كده.',
  connectTitle: '١. اربط جيت هاب', status: 'الحالة:', connected: 'مربوط', notConnected: 'مش مربوط',
  guidance: 'اعمل رمز وصول شخصي دقيق الصلاحيات (fine-grained token) على جيت هاب. اختار المستودعات اللي محتاجها بس. إدّيله صلاحية Contents: قراءة وكتابة، وMetadata: قراءة. حدد تاريخ انتهاء. التطبيق عمره ما بيطلب كلمة السر بتاعتك.',
  tokenLabel: 'رمز جيت هاب', tokenPlaceholder: 'الصق الرمز هنا', connect: 'اربط', disconnect: 'افصل',
  pasteFirst: 'الصق الرمز الأول.', connectedOk: 'جيت هاب مربوط.', disconnectedOk: 'تم الفصل. الرمز اتمسح من الجهاز ده.',
  chooseTitle: '٢. اختار مجلد', chooseHelp: 'اختار مجلد على جهازك. التطبيق بيشوف اللي جوه المجلد ده بس.', chooseBtn: 'اختار مجلد…',
  copyTitle: '٣. انسخ مستودع من جيت هاب', copyHelp: 'لازم المجلد يكون فاضي. اتخطى الخطوة دي لو المجلد مشروع git أصلاً.',
  repoLabel: 'رابط المستودع', repoPlaceholder: 'https://github.com/name/repository', copyBtn: 'انسخ',
  badLink: 'استخدم رابط زي https://github.com/name/repository', copied: 'اتنسخ المستودع. إنت دلوقتي على الفرع "{0}".',
  changesTitle: '٤. تعديلاتك', branch: 'الفرع', newBranchLabel: 'اسم الفرع الجديد', newBranchPlaceholder: 'new-branch-name', newBranchBtn: 'فرع جديد',
  noChanges: 'مفيش تعديلات. كل حاجة محفوظة.', sAdded: 'جديد (جاهز للحفظ)', sModified: 'اتعدّل', sDeleted: 'اتمسح', sUntracked: 'جديد',
  seeChanges: 'شوف التعديلات', fileChanges: 'تعديلات الملف', notText: 'الملف ده مش نص، فمينفعش يتعرض.', large: 'الملف كبير. بيظهر أوله بس.',
  before: 'قبل', now: 'دلوقتي', empty: '(فاضي)', hide: 'اخفي',
  commitLabel: 'رسالة الحفظ', commitPlaceholder: 'عدّلت إيه؟', nameLabel: 'اسمك', emailLabel: 'إيميلك',
  saveChanges: 'احفظ التعديلات', getLatest: 'هات الجديد', send: 'ابعت لجيت هاب',
  sendNote: 'الإرسال عمره ما بيمسح شغل حد تاني. لو جيت هاب فيه تعديلات أحدث، هتتطلب منك تجيب الجديد الأول.',
  needFields: 'اكتب رسالة قصيرة واسمك وإيميلك.', saved: 'اتحفظت تعديلاتك.',
  conflict: 'معرفناش ندمج التعديلات. مفيش حاجة اتغيرت. الملفات المتعارضة: {0}', upToDate: 'كله محدّث بالفعل.', gotLatest: 'جبنا آخر التعديلات.',
  sent: 'اتبعتت تعديلاتك لجيت هاب.', nowOn: 'إنت دلوقتي على "{0}".',
  e401: 'جيت هاب مقبلش الرمز. اتأكد إنه صح وإنه لسه ما انتهاش.',
  e403: 'جيت هاب رفض. اتأكد إن الرمز يقدر يقرا ويكتب Contents على المستودع ده.',
  e404: 'جيت هاب مالقاش المستودع ده، أو الرمز مش شايفه.',
  eFF: 'جيت هاب فيه تعديلات أحدث. هات الجديد الأول وبعدين ابعت تاني.',
  fallback: 'حصل خطأ. اتأكد من النت وحاول تاني.',
  sessionOnly: 'التخزين الآمن بتاع النظام مش متاح هنا، فالرمز بيتحفظ في الذاكرة لحد ما تقفل البرنامج بس، ومش بيتكتب على القرص. هتحتاج تدخله تاني المرة الجاية.',
};

export function makeT(lang: string | undefined) {
  const table: Record<StrKey, string> = isAr(lang) ? AR : (EN as Record<StrKey, string>);
  return (k: StrKey, ...vars: string[]) => table[k].replace(/\{(\d)\}/g, (_m, i) => vars[Number(i)] ?? '');
}
