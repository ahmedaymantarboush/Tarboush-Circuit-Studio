// Board Settings window text in English, Egyptian Arabic and Modern Standard Arabic.
import { isAr } from './uiLang';
// Register names, chip names, file types and baud values stay English; only the words around them are translated.
// {0} stays a placeholder (the board id or the camera sensor).
export type BoardOptKey =
  | 'title' | 'label' | 'family' | 'clock' | 'flash' | 'ram' | 'io' | 'tolerant' | 'pins' | 'firmware' | 'source'
  | 'revision' | 'camera' | 'camPattern' | 'camImage' | 'camWebcam' | 'camNote1' | 'camNote2'
  | 'language' | 'baud' | 'baudUnit' | 'sdkconfig' | 'flashFile' | 'flashExt' | 'remove';

export const BEN: Record<BoardOptKey, string> = {
  title: 'Board Settings — {0}', label: 'Label', family: 'Family', clock: 'Clock', flash: 'Flash', ram: 'RAM', io: 'I/O voltage',
  tolerant: '5V tolerant', pins: 'Pins', firmware: 'Firmware', source: 'source code', revision: 'Board revision',
  camera: 'Camera ({0}) — what it sees', camPattern: 'Test pattern', camImage: 'A picture I upload', camWebcam: "My computer's webcam (asks permission)",
  camNote1: 'The preview appears next to the board once the firmware calls', camNote2: '. Wrong camera pins fail to probe, exactly like the real driver.',
  language: 'Language / Runtime Mode', baud: 'Serial UART Baud Rate', baudUnit: 'baud', sdkconfig: 'Open ESP-IDF sdkconfig',
  flashFile: 'Flash', flashExt: '.HEX / .BIN', remove: 'Remove Board',
};
export const BAR: Record<BoardOptKey, string> = {
  title: 'إعدادات البورد — {0}', label: 'الاسم', family: 'العيلة', clock: 'السرعة (Clock)', flash: 'Flash', ram: 'RAM', io: 'جهد الدخل والخرج',
  tolerant: 'بيتحمّل 5V', pins: 'عدد الأرجل', firmware: 'Firmware', source: 'الكود المصدري', revision: 'إصدار البورد',
  camera: 'الكاميرا ({0}) — بتشوف إيه', camPattern: 'صورة اختبار', camImage: 'صورة أرفعها أنا', camWebcam: 'كاميرا الويب بتاعة جهازي (هتطلب إذن)',
  camNote1: 'المعاينة بتظهر جنب البورد أول ما الـ Firmware ينادي', camNote2: '. لو أرجل الكاميرا غلط، الفحص بيفشل زي الدرايفر الحقيقي بالظبط.',
  language: 'اللغة / وضع التشغيل', baud: 'سرعة الاتصال Serial UART (Baud Rate)', baudUnit: 'baud', sdkconfig: 'افتح ESP-IDF sdkconfig',
  flashFile: 'ارفع ملف', flashExt: '.HEX / .BIN', remove: 'امسح البورد',
};
export const BMSA: Record<BoardOptKey, string> = {
  title: 'إعدادات اللوحة — {0}', label: 'التسمية', family: 'العائلة', clock: 'التردد (Clock)', flash: 'Flash', ram: 'RAM', io: 'جهد الدخل والخرج',
  tolerant: 'يتحمّل 5V', pins: 'عدد الأطراف', firmware: 'Firmware', source: 'الشيفرة المصدرية', revision: 'إصدار اللوحة',
  camera: 'الكاميرا ({0}) — ما تراه', camPattern: 'صورة اختبار', camImage: 'صورة أرفعها', camWebcam: 'كاميرا الويب في جهازي (تطلب إذنًا)',
  camNote1: 'تظهر المعاينة بجانب اللوحة عندما يستدعي الـ Firmware', camNote2: '. إذا كانت أطراف الكاميرا خاطئة يفشل الفحص تمامًا كما في المشغّل الحقيقي.',
  language: 'اللغة / وضع التشغيل', baud: 'سرعة الاتصال التسلسلي Serial UART (Baud Rate)', baudUnit: 'baud', sdkconfig: 'فتح ESP-IDF sdkconfig',
  flashFile: 'رفع ملف', flashExt: '.HEX / .BIN', remove: 'حذف اللوحة',
};
export function makeBT(lang: string | undefined) {
  const set = lang === 'MSA' ? BMSA : isAr(lang) ? BAR : BEN;
  return (k: BoardOptKey, a?: string | number) => set[k].replace('{0}', a === undefined ? '' : String(a));
}

/** Wraps each English word or code (v1.5.2, GPIO48, LED) in its own left-to-right isolate so it keeps its shape inside Arabic text. */
export const isolateLatin = (s: string): string => s.replace(/(?<![\u2066A-Za-z0-9._-])\.?[A-Za-z][A-Za-z0-9._-]*(?!\u2069)/g, (m) => `\u2066${m}\u2069`);
