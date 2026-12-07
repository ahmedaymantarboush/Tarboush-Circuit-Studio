import { isAr } from './uiLang';
// Words for the firmware uploader. English is the source; Egyptian and Modern Standard Arabic are complete.
// Technical text stays as it is in every language: the file extensions, the arch hints (avr8js, ARM Thumb),
// ESP-IDF, the format names the parser reports, addresses, byte counts and the validator's own refusal reason.
export const HEX_EN = {
  title: 'Direct .HEX / .BIN / .UF2 / .ELF Firmware Uploader',
  close: 'Close',
  dropTitle: 'Click to select .HEX, .BIN, .UF2, or .ELF file',
  dropHint: 'Supports ATmega/ATtiny (avr8js), RP2040/STM32 (ARM Thumb), and ESP32/C3/S3',
  refusalTitle: 'This image will not run on {0}:',
  samplesTitle: '1-Click Built-in Verified .HEX Sample Binaries',
  noSampleEsp32: 'There is no built-in sample for {0}. Build a real image with Build (ESP-IDF), or load one above.',
  noSampleOther: 'No built-in sample runs on {0}. Load a file above, or paste an image below.',
  sampleRefused: '{0} is not offered for {1}: {2}',
  pasteTitle: 'Intel HEX Editor / Paste', saveHex: 'Save .HEX',
  parsedNotValid: 'Image Parsed ({0}), not valid for this board',
  validImage: 'Valid Firmware Image ({0})',
  validationErrors: 'Validation Errors ({0})',
  sizeLabel: 'Size:', sizeValue: '{0} bytes', baseLabel: 'Base:', entryLabel: 'Entry:', targetLabel: 'Target:',
  dumpTitle: 'Flash Memory Hex Dump', noBytes: 'No binary bytes loaded.',
  disasmTitle: 'Decoded Instruction Disassembly ({0})',
  flashBtn: 'Flash Firmware to {0} & Switch to HEX Mode',
  cannotFlash: 'Cannot flash: {0} will refuse this image',
  cannotFlashTitle: 'the board will refuse this image, so flashing it would put the board on a runner that does not use it',
  // Refusal reasons, worded from the validator's code and params. The English entry is the validator's own sentence, so an
  // English dialog reads exactly as it did before the reason became wordable; ids stay digits in every language.
  reasonChipId: 'the image is built for chip id {got}, this board needs {want}',
};
export type HexKey = keyof typeof HEX_EN;

export const HEX_AR: Record<HexKey, string> = {
  title: 'رفع الفيرموير مباشرة: .HEX / .BIN / .UF2 / .ELF',
  close: 'اقفل',
  dropTitle: 'اضغط عشان تختار ملف .HEX أو .BIN أو .UF2 أو .ELF',
  dropHint: 'بيدعم ATmega/ATtiny (avr8js) وRP2040/STM32 (ARM Thumb) وESP32/C3/S3',
  refusalTitle: 'الصورة دي مش هتشتغل على \u2066{0}\u2069:',
  samplesTitle: 'نماذج .HEX جاهزة ومتحقّق منها بضغطة واحدة',
  noSampleEsp32: 'مفيش نموذج جاهز لـ \u2066{0}\u2069. ابني صورة حقيقية من Build (ESP-IDF)، أو حمّل واحدة من فوق.',
  noSampleOther: 'مفيش نموذج جاهز بيشتغل على \u2066{0}\u2069. حمّل ملف من فوق، أو الصق صورة تحت.',
  sampleRefused: '\u2066{0}\u2069 مش معروض لـ \u2066{1}\u2069: {2}',
  pasteTitle: 'محرّر / لصق Intel HEX', saveHex: 'احفظ .HEX',
  parsedNotValid: 'الصورة اتقرت ({0})، بس مش صالحة للبورد ده',
  validImage: 'صورة فيرموير صالحة ({0})',
  validationErrors: 'أخطاء في التحقق ({0})',
  sizeLabel: 'الحجم:', sizeValue: '{0} بايت', baseLabel: 'الأساس:', entryLabel: 'البداية:', targetLabel: 'الهدف:',
  dumpTitle: 'دَمْب ذاكرة الفلاش (Hex)', noBytes: 'مفيش بايتات محمّلة.',
  disasmTitle: 'تفكيك الأوامر ({0})',
  flashBtn: 'حمّل الفيرموير على \u2066{0}\u2069 وحوّل لوضع HEX',
  cannotFlash: 'مش هينفع يتحمّل: \u2066{0}\u2069 هيرفض الصورة دي',
  cannotFlashTitle: 'البورد هيرفض الصورة دي، فتحميلها هيحط البورد على مشغّل مش بيستخدمها',
  reasonChipId: 'الصورة دي اتبنت لشريحة رقم \u2066{got}\u2069، والبورد ده محتاج \u2066{want}\u2069',
};

export const HEX_MSA: Record<HexKey, string> = {
  title: 'رفع البرنامج الثابت مباشرة: .HEX / .BIN / .UF2 / .ELF',
  close: 'إغلاق',
  dropTitle: 'اضغط لاختيار ملف .HEX أو .BIN أو .UF2 أو .ELF',
  dropHint: 'يدعم ATmega/ATtiny (avr8js) وRP2040/STM32 (ARM Thumb) وESP32/C3/S3',
  refusalTitle: 'هذه الصورة لن تعمل على \u2066{0}\u2069:',
  samplesTitle: 'نماذج .HEX مدمجة ومتحقّق منها بضغطة واحدة',
  noSampleEsp32: 'لا يوجد نموذج مدمج لـ \u2066{0}\u2069. ابنِ صورة حقيقية من Build (ESP-IDF)، أو حمّل واحدة من الأعلى.',
  noSampleOther: 'لا يوجد نموذج مدمج يعمل على \u2066{0}\u2069. حمّل ملفًا من الأعلى، أو الصق صورة أدناه.',
  sampleRefused: '\u2066{0}\u2069 غير معروض لـ \u2066{1}\u2069: {2}',
  pasteTitle: 'محرّر / لصق Intel HEX', saveHex: 'حفظ .HEX',
  parsedNotValid: 'تمت قراءة الصورة ({0})، لكنها غير صالحة لهذه اللوحة',
  validImage: 'صورة برنامج ثابت صالحة ({0})',
  validationErrors: 'أخطاء في التحقق ({0})',
  sizeLabel: 'الحجم:', sizeValue: '{0} بايت', baseLabel: 'الأساس:', entryLabel: 'نقطة البدء:', targetLabel: 'الهدف:',
  dumpTitle: 'تفريغ ذاكرة الفلاش (Hex)', noBytes: 'لا توجد بايتات محمّلة.',
  disasmTitle: 'تفكيك التعليمات ({0})',
  flashBtn: 'حمّل البرنامج الثابت على \u2066{0}\u2069 وحوّل إلى وضع HEX',
  cannotFlash: 'لا يمكن التحميل: \u2066{0}\u2069 سيرفض هذه الصورة',
  cannotFlashTitle: 'اللوحة سترفض هذه الصورة، وتحميلها سيضع اللوحة على مشغّل لا يستخدمها',
  reasonChipId: 'هذه الصورة مبنية للشريحة رقم \u2066{got}\u2069، وهذه اللوحة تحتاج \u2066{want}\u2069',
};

/** The uploader's words in the current UI language. English for ES / FR / DE until their tables exist. */
export function makeHexUpload(lang: string | undefined) {
  const table: Record<HexKey, string> = lang === 'MSA' ? HEX_MSA : isAr(lang) ? HEX_AR : (HEX_EN as Record<HexKey, string>);
  return (k: HexKey, ...v: (string | number)[]) => table[k].replace(/\{(\d)\}/g, (_m, i) => String(v[Number(i)] ?? ''));
}
export type HexT = ReturnType<typeof makeHexUpload>;

/** Validator refusal codes that have words in the table. A code that is absent falls back to the validator's English sentence. */
const REASON_KEYS: Partial<Record<string, HexKey>> = { 'chip-id': 'reasonChipId' };

/**
 * The refusal sentence for a person, from the validator's code and params. `fallback` is the validator's own English
 * sentence and is used whenever the code has no entry, so a missing translation degrades to a true sentence, never an empty one.
 */
export function hexRefusalReason(
  lang: string | undefined,
  code: string | undefined,
  params: Record<string, string | number> | undefined,
  fallback: string,
): string {
  const key = code ? REASON_KEYS[code] : undefined;
  if (!key) return fallback;
  const table: Record<HexKey, string> = lang === 'MSA' ? HEX_MSA : isAr(lang) ? HEX_AR : (HEX_EN as Record<HexKey, string>);
  const p = params ?? {};
  // named placeholders ({got}, {want}) so a clause reads as what it needs rather than as an argument order
  return table[key].replace(/\{(\w+)\}/g, (m, name) => (p[name] === undefined ? m : String(p[name])));
}
