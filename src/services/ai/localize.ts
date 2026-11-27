import { arForm } from '../arPlural';
// Shows the studio's own English result lines (what happened to each proposed change) in Arabic.
// The English text is what the model reads, so it never changes; this only changes what the user sees.
// A line that has no Arabic form here is shown in English, never dropped.
import { makeAiT } from '../aiStrings';
import type { TurnResult } from './agent';
import type { ChatMessage } from './types';
import { isAr } from '../uiLang';

type Rule = [RegExp, (m: RegExpExecArray) => string];

const RULES: Rule[] = [
  // what a working change did
  [/^Create part "(.+)" \((.+), (\d+) pins, (.+)\)$/, (m) => `إنشاء قطعة "${m[1]}" (${m[2]}، ${m[3]} أطراف، ${m[4]})`],
  [/^Update part "(.+)" \((.+)\)$/, (m) => `تعديل قطعة "${m[1]}" (${m[2]})`],
  [/^Delete part "(.+)"$/, (m) => `حذف قطعة "${m[1]}"`],
  [/^Create (\S+)$/, (m) => `إنشاء ملف ${m[1]}`],
  [/^Rewrite (\S+)$/, (m) => `إعادة كتابة ملف ${m[1]}`],
  [/^Edit (\S+) \((\d+) changes?\)$/, (m) => `تعديل ملف ${m[1]} (${m[2]} تعديل)`],
  [/^Delete (\S+)$/, (m) => `مسح ملف ${m[1]}`],
  [/^Move (\S+) → (\S+)$/, (m) => `نقل ${m[1]} ← ${m[2]}`],
  [/^Copy (\S+) → (\S+)$/, (m) => `نسخ ${m[1]} ← ${m[2]}`],
  [/^Add board (.+) "(.+)"$/, (m) => `إضافة بورد ${m[1]} "${m[2]}"`],
  [/^Update board "(.+)"$/, (m) => `تعديل بورد "${m[1]}"`],
  [/^Remove board "(.+)"$/, (m) => `مسح بورد "${m[1]}"`],
  [/^Add (.+) "(.+)"$/, (m) => `إضافة ${m[1]} "${m[2]}"`],
  [/^Update "(.+?)"(?: \((.+)\))?$/, (m) => `تعديل "${m[1]}"${m[2] ? ` (${m[2]})` : ''}`],
  [/^Remove "(.+)" and its wires$/, (m) => `مسح "${m[1]}" وأسلاكه`],
  [/^Wire (\S+) → (\S+)$/, (m) => `توصيل ${m[1]} ← ${m[2]}`],
  // why a change failed
  [/^(.+): text to find was not found$/, (m) => `${m[1]}: النص المطلوب البحث عنه مش موجود`],
  [/^(.+): text to find matches (\d+) places — .*$/, (m) => `${m[1]}: النص المطلوب بيظهر في ${m[2]} أماكن، لازم تحديد السطر والعمود أو إضافة سياق أكتر`],
  [/^(.+): line (\d+), column (\d+) is outside the file$/, (m) => `${m[1]}: السطر ${m[2]} والعمود ${m[3]} برّه الملف`],
  [/^(.+): invalid line range (\d+)-(\d+) \(file has (\d+) lines\)$/, (m) => `${m[1]}: نطاق أسطر غلط ${m[2]}-${m[3]} (الملف فيه ${m[4]} سطر)`],
  [/^"(.+)" changed since the assistant read it — .*$/, (m) => `"${m[1]}" اتغيّر بعد ما الذكاء الاصطناعي قراه، اطلب تاني عشان يقرا النص الحالي`],
  [/^"(.+)" already exists — use write_file or edit_file$/, (m) => `"${m[1]}" موجود قبل كده، استخدم إعادة الكتابة أو التعديل`],
  [/^"(.+)" does not exist$/, (m) => `"${m[1]}" مش موجود`],
  [/^"(.+)" already exists$/, (m) => `"${m[1]}" موجود قبل كده`],
  [/^Unknown board "(.+)"$/, (m) => `بورد غير معروف "${m[1]}"`],
  [/^Unknown component "(.+)"$/, (m) => `مكوّن غير معروف "${m[1]}"`],
  [/^Unknown component or board "(.+)"$/, (m) => `مكوّن أو بورد غير معروف "${m[1]}"`],
  [/^Unknown component kind "(.+)"$/, (m) => `نوع مكوّن غير معروف "${m[1]}"`],
  [/^Unknown board kind "(.+)"$/, (m) => `نوع بورد غير معروف "${m[1]}"`],
  [/^"(.+)" has no pin "(.+)" \(pins: (.+)\)$/, (m) => `"${m[1]}" ملوش طرف "${m[2]}" (الأطراف: ${m[3]})`],
  [/^That wire already exists$/, () => 'السلك ده موجود قبل كده'],
  [/^No matching wire$/, () => 'مفيش سلك مطابق'],
  [/^create_file needs the file text in "content" — none was received$/, () => 'إنشاء الملف محتاج نص الملف ومجاش'],
  [/^write_file needs the COMPLETE new file .* so (\S+) was left untouched$/, (m) => `إعادة الكتابة محتاجة الملف الجديد كامل ومجاش، فـ ${m[1]} اتساب زي ما هو`],
  [/^write_file got empty content and would erase (\d+) lines of (\S+) — .*$/, (m) => `المحتوى فاضي وكان هيمسح ${m[1]} سطر من ${m[2]}، فاتـرفض`],
  [/^edit_file needs at least one edit$/, () => 'تعديل الملف محتاج تعديل واحد على الأقل'],
  [/^pin\(s\) (.+) are still wired \(wire (.+)\) — .*$/, (m) => `الأطراف ${m[1]} لسه متوصّلة (سلك ${m[2]})، سيبها أو امسح الأسلاك الأول`],
  [/^"(.+)" is used by (.+) — remove those first$/, (m) => `"${m[1]}" مستخدمة في ${m[2]}، امسحهم الأول`],
  [/^"(.+)" is a built-in part — .*$/, (m) => `"${m[1]}" قطعة أساسية في البرنامج، اعمل نسخة مخصصة جديدة بدالها`],
  [/^Unknown custom component "(.+)"$/, (m) => `قطعة مخصصة غير معروفة "${m[1]}"`],
  [/^kind "(.+)" already exists — .*$/, (m) => `النوع "${m[1]}" موجود قبل كده، اختار اسم تاني أو عدّل القطعة الموجودة`],
  [/^behavior "(.+)" is simulated by pin id — add pin\(s\): (.+?) \(needs (.+)\)$/, (m) => `السلوك "${m[1]}" بيتحاكى بأسماء الأطراف، ضيف الأطراف: ${m[2]} (محتاج ${m[3]})`],
  [/^A component needs at least one pin$/, () => 'القطعة محتاجة طرف واحد على الأقل'],
  // warnings
  [/^"(.+)" parts in the catalog use these pin ids \(usual pin ids: (.+?)\)\. Missing here: (.+?)\. The part may not simulate correctly\. Check the pin ids\.$/, (m) => `القطع من نوع "${m[1]}" في الكتالوج بتستخدم أسماء الأطراف دي: ${m[2]}. الناقص هنا: ${m[3]}. ممكن القطعة ماتتحاكاش صح، راجع أسماء الأطراف.`],
];

/** Modern Standard Arabic wording of the same lines. */
const RULES_MSA: Rule[] = [
  [/^Create part "(.+)" \((.+), (\d+) pins, (.+)\)$/, (m) => `إنشاء قطعة "${m[1]}" (${m[2]}، ${arForm(Number(m[3]), 'طرف واحد', 'طرفان', 'أطراف', 'طرفًا')}، ${m[4]})`],
  [/^Update part "(.+)" \((.+)\)$/, (m) => `تعديل قطعة "${m[1]}" (${m[2]})`],
  [/^Delete part "(.+)"$/, (m) => `حذف قطعة "${m[1]}"`],
  [/^Create (\S+)$/, (m) => `إنشاء ملف ${m[1]}`],
  [/^Rewrite (\S+)$/, (m) => `إعادة كتابة ملف ${m[1]}`],
  [/^Edit (\S+) \((\d+) changes?\)$/, (m) => `تعديل ملف ${m[1]} (${arForm(Number(m[2]), 'تعديل واحد', 'تعديلان', 'تعديلات', 'تعديلًا')})`],
  [/^Delete (\S+)$/, (m) => `حذف ملف ${m[1]}`],
  [/^Move (\S+) → (\S+)$/, (m) => `نقل ${m[1]} ← ${m[2]}`],
  [/^Copy (\S+) → (\S+)$/, (m) => `نسخ ${m[1]} ← ${m[2]}`],
  [/^Add board (.+) "(.+)"$/, (m) => `إضافة لوحة ${m[1]} "${m[2]}"`],
  [/^Update board "(.+)"$/, (m) => `تعديل لوحة "${m[1]}"`],
  [/^Remove board "(.+)"$/, (m) => `حذف لوحة "${m[1]}"`],
  [/^Add (.+) "(.+)"$/, (m) => `إضافة ${m[1]} "${m[2]}"`],
  [/^Update "(.+?)"(?: \((.+)\))?$/, (m) => `تعديل "${m[1]}"${m[2] ? ` (${m[2]})` : ''}`],
  [/^Remove "(.+)" and its wires$/, (m) => `حذف "${m[1]}" وأسلاكه`],
  [/^Wire (\S+) → (\S+)$/, (m) => `توصيل ${m[1]} ← ${m[2]}`],
  [/^(.+): text to find was not found$/, (m) => `${m[1]}: لم يُعثر على النص المطلوب البحث عنه`],
  [/^(.+): text to find matches (\d+) places — .*$/, (m) => `${m[1]}: يظهر النص المطلوب في ${arForm(Number(m[2]), 'مكان واحد', 'مكانين', 'أماكن', 'مكانًا')}، يجب تحديد السطر والعمود أو إضافة سياق أكثر`],
  [/^(.+): line (\d+), column (\d+) is outside the file$/, (m) => `${m[1]}: السطر ${m[2]} والعمود ${m[3]} خارج الملف`],
  [/^(.+): invalid line range (\d+)-(\d+) \(file has (\d+) lines\)$/, (m) => `${m[1]}: نطاق أسطر غير صحيح ${m[2]}-${m[3]} (في الملف ${arForm(Number(m[4]), 'سطر واحد', 'سطران', 'أسطر', 'سطرًا')})`],
  [/^"(.+)" changed since the assistant read it — .*$/, (m) => `"${m[1]}" تغيّر بعد أن قرأه الذكاء الاصطناعي، اطلب مرة أخرى ليقرأ النص الحالي`],
  [/^"(.+)" already exists — use write_file or edit_file$/, (m) => `"${m[1]}" موجود بالفعل، استخدم إعادة الكتابة أو التعديل`],
  [/^"(.+)" does not exist$/, (m) => `"${m[1]}" غير موجود`],
  [/^"(.+)" already exists$/, (m) => `"${m[1]}" موجود بالفعل`],
  [/^Unknown board "(.+)"$/, (m) => `لوحة غير معروفة "${m[1]}"`],
  [/^Unknown component "(.+)"$/, (m) => `مكوّن غير معروف "${m[1]}"`],
  [/^Unknown component or board "(.+)"$/, (m) => `مكوّن أو لوحة غير معروفة "${m[1]}"`],
  [/^Unknown component kind "(.+)"$/, (m) => `نوع مكوّن غير معروف "${m[1]}"`],
  [/^Unknown board kind "(.+)"$/, (m) => `نوع لوحة غير معروف "${m[1]}"`],
  [/^"(.+)" has no pin "(.+)" \(pins: (.+)\)$/, (m) => `"${m[1]}" لا يحتوي على الطرف "${m[2]}" (الأطراف: ${m[3]})`],
  [/^That wire already exists$/, () => 'هذا السلك موجود بالفعل'],
  [/^No matching wire$/, () => 'لا يوجد سلك مطابق'],
  [/^create_file needs the file text in "content" — none was received$/, () => 'إنشاء الملف يحتاج إلى نص الملف ولم يصل'],
  [/^write_file needs the COMPLETE new file .* so (\S+) was left untouched$/, (m) => `إعادة الكتابة تحتاج إلى الملف الجديد كاملًا ولم يصل، لذلك بقي ${m[1]} كما هو`],
  [/^write_file got empty content and would erase (\d+) lines of (\S+) — .*$/, (m) => `المحتوى فارغ وكان سيحذف ${arForm(Number(m[1]), 'سطرًا واحدًا', 'سطرين', 'أسطر', 'سطرًا')} من ${m[2]}، لذلك رُفض`],
  [/^edit_file needs at least one edit$/, () => 'تعديل الملف يحتاج إلى تعديل واحد على الأقل'],
  [/^pin\(s\) (.+) are still wired \(wire (.+)\) — .*$/, (m) => `الأطراف ${m[1]} لا تزال موصولة (سلك ${m[2]})، اتركها أو احذف الأسلاك أولًا`],
  [/^"(.+)" is used by (.+) — remove those first$/, (m) => `"${m[1]}" مستخدم في ${m[2]}، احذفها أولًا`],
  [/^"(.+)" is a built-in part — .*$/, (m) => `"${m[1]}" قطعة أساسية في البرنامج، أنشئ بدلًا منها نسخة مخصصة جديدة`],
  [/^Unknown custom component "(.+)"$/, (m) => `قطعة مخصصة غير معروفة "${m[1]}"`],
  [/^kind "(.+)" already exists — .*$/, (m) => `النوع "${m[1]}" موجود بالفعل، اختر اسمًا آخر أو عدّل القطعة الموجودة`],
  [/^behavior "(.+)" is simulated by pin id — add pin\(s\): (.+?) \(needs (.+)\)$/, (m) => `السلوك "${m[1]}" يُحاكى بأسماء الأطراف، أضف الأطراف: ${m[2]} (يحتاج ${m[3]})`],
  [/^A component needs at least one pin$/, () => 'القطعة تحتاج إلى طرف واحد على الأقل'],
  [/^"(.+)" parts in the catalog use these pin ids \(usual pin ids: (.+?)\)\. Missing here: (.+?)\. The part may not simulate correctly\. Check the pin ids\.$/, (m) => `القطع من نوع "${m[1]}" في الكتالوج تستخدم أسماء الأطراف هذه: ${m[2]}. الناقص هنا: ${m[3]}. قد لا تُحاكى القطعة بشكل صحيح، راجع أسماء الأطراف.`],
];

export function localizeLine(text: string, lang?: string): string {
  if (!isAr(lang)) return text;
  for (const [re, fn] of lang === 'MSA' ? RULES_MSA : RULES) {
    const m = re.exec(text);
    if (m) return fn(m);
  }
  return text;
}

/**
 * Chat bubbles for one finished turn. `text` is canonical English (it is what the model reads on the next turn);
 * `display` is the same words in the UI language and is only ever drawn on screen.
 */
export function turnToBubbles(r: TurnResult, lang?: string): ChatMessage[] {
  const t = makeAiT(lang);
  const tEn = makeAiT('EN');
  return r.messages.map((m, i) => {
    const last = i === r.messages.length - 1;
    const fb = (f: typeof t) => (r.operations.length ? f('hereChanges') : f('noMessage'));
    const text = m.text || (last ? fb(tEn) : '');
    const display = m.display ?? (!m.text && last ? fb(t) : undefined);
    return {
      role: 'assistant' as const,
      text,
      ...(display && display !== text ? { display } : {}),
      filesRead: m.filesRead.length ? m.filesRead : undefined,
      ...(last && r.operations.length ? { operations: r.operations, baseHashes: r.baseHashes } : {}),
    };
  });
}
