import { isAr } from './uiLang';
import { CHIP_REFUSAL_EN } from '../simulation/esp32sim/engineSelect';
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
  // Refusal reasons, worded from the validator's code and params. The chip-id rule's English entry IS the validator's own
  // sentence, imported from the engine rather than copied, so the dialog and the engine notice cannot say different words:
  // the validator names the chips and falls back to the id for a chip the table does not know, while the ids stay in
  // `params` beside the names for anything machine-readable. The app-only refusal has no entry here yet - it gains one,
  // with the same import, in the commit that gives it a code.
  reasonChipId: CHIP_REFUSAL_EN,
  // The wrong-file-type sentences for a board that takes an app image. English is the validator's own wording, unchanged.
  'file-ihex': 'an Intel HEX file (.hex) is for AVR-style and ARM boards, not ESP32 flash images. Upload the ESP-IDF app image (.bin) built for this chip.',
  'file-elf': 'an .elf file is the linker output with debug data, not a flash image. Upload the ESP-IDF app image (.bin) built for this chip.',
  'file-uf2': 'a .uf2 file is for UF2-bootloader boards such as the RP2040, not ESP32 flash images. Upload the ESP-IDF app image (.bin) built for this chip.',
  'file-other': 'the file is {format}, not a .bin flash image. Upload the ESP-IDF app image (.bin) built for this chip.',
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
  reasonChipId: 'مبنية لـ \u2066{gotName}\u2069، والبورد ده محتاج \u2066{wantName}\u2069',
  'file-ihex': 'ملف \u2066Intel HEX\u2069 (\u2066.hex\u2069) ده للبوردات اللي زي \u2066AVR\u2069 و\u2066ARM\u2069، مش صورة فلاش لـ \u2066ESP32\u2069. ارفع صورة تطبيق \u2066.bin\u2069 من \u2066ESP-IDF\u2069 مبنية للشريحة دي.',
  'file-elf': 'ملف \u2066.elf\u2069 ده ناتج الـ \u2066linker\u2069 ومعاه بيانات التنقيح، مش صورة فلاش. ارفع صورة تطبيق \u2066.bin\u2069 من \u2066ESP-IDF\u2069 مبنية للشريحة دي.',
  'file-uf2': 'ملف \u2066.uf2\u2069 ده للبوردات اللي فيها \u2066UF2 bootloader\u2069 زي \u2066RP2040\u2069، مش صورة فلاش لـ \u2066ESP32\u2069. ارفع صورة تطبيق \u2066.bin\u2069 من \u2066ESP-IDF\u2069 مبنية للشريحة دي.',
  'file-other': 'الملف ده \u2066{format}\u2069، مش صورة فلاش \u2066.bin\u2069. ارفع صورة تطبيق \u2066.bin\u2069 من \u2066ESP-IDF\u2069 مبنية للشريحة دي.',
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
  reasonChipId: 'مبنية لـ \u2066{gotName}\u2069، وهذه اللوحة تحتاج \u2066{wantName}\u2069',
  'file-ihex': 'ملف \u2066Intel HEX\u2069 (\u2066.hex\u2069) مخصص للوحات مثل \u2066AVR\u2069 و\u2066ARM\u2069، وليس صورة فلاش لـ \u2066ESP32\u2069. ارفع صورة تطبيق \u2066.bin\u2069 من \u2066ESP-IDF\u2069 مبنية لهذه الشريحة.',
  'file-elf': 'ملف \u2066.elf\u2069 هو ناتج الربط مع بيانات التنقيح، وليس صورة فلاش. ارفع صورة تطبيق \u2066.bin\u2069 من \u2066ESP-IDF\u2069 مبنية لهذه الشريحة.',
  'file-uf2': 'ملف \u2066.uf2\u2069 مخصص للوحات التي تعمل بـ \u2066UF2 bootloader\u2069 مثل \u2066RP2040\u2069، وليس صورة فلاش لـ \u2066ESP32\u2069. ارفع صورة تطبيق \u2066.bin\u2069 من \u2066ESP-IDF\u2069 مبنية لهذه الشريحة.',
  'file-other': 'الملف هو \u2066{format}\u2069، وليس صورة فلاش \u2066.bin\u2069. ارفع صورة تطبيق \u2066.bin\u2069 من \u2066ESP-IDF\u2069 مبنية لهذه الشريحة.',
};

/** The uploader's words in the current UI language. English for ES / FR / DE until their tables exist. */
export function makeHexUpload(lang: string | undefined) {
  const table: Record<HexKey, string> = lang === 'MSA' ? HEX_MSA : isAr(lang) ? HEX_AR : (HEX_EN as Record<HexKey, string>);
  return (k: HexKey, ...v: (string | number)[]) => table[k].replace(/\{(\d)\}/g, (_m, i) => String(v[Number(i)] ?? ''));
}
export type HexT = ReturnType<typeof makeHexUpload>;

/**
 * The one-line description under each built-in sample's name. English lives on the sample itself (firmwareParsers), so the
 * English dialog needs no entry here and a sample added later still shows a true sentence. Keyed by the sample's id.
 */
export const SAMPLE_DESC_AR: Record<string, string> = {
  'avr-uno-blink': 'كود \u2066AVR8\u2069 أصلي بيقلّب البت 5 في \u2066PORTB\u2069 (\u2066D13\u2069) عن طريق \u2066DDRB\u2069 و\u2066OUT\u2069.',
  'avr-uno-uart': 'بيبعت \u2066"HEX\\n"\u2069 على \u2066USART0\u2069 في \u2066ATmega328P\u2069 وبيقلّب \u2066D13\u2069 في نفس الوقت.',
  'avr-attiny85-blink': 'بيقلّب \u2066PB0\u2069 (الطرف 5) على \u2066ATtiny85 DIP-8\u2069 باستخدام \u2066avr8js\u2069.',
  'arm-stm32-pc13': 'كود \u2066ARM Thumb-2\u2069 على \u20660x08000000\u2069 بيقلّب \u2066GPIOC_ODR PC13\u2069.',
  'arm-rp2040-blink': 'كود \u2066ARM Cortex-M0+ Thumb\u2069 على \u20660x10000000\u2069 بيقلّب \u2066SIO GPIO25\u2069.',
  'esp-c3-gpio2-blink': 'صورة تطبيق \u2066RISC-V RV32I\u2069 (معرّف الشريحة \u20660x0005\u2069) بتخلّي \u2066GPIO2\u2069 مخرج وبتقلّبه.',
  'esp-gpio2-blink': 'كود \u2066RISC-V RV32I\u2069 لـ \u2066GPIO2\u2069. الـ \u2066ESP32\u2069 الكلاسيكي مش هيقدر يشغّله: محتاج صورة فلاش مدمجة.',
};

export const SAMPLE_DESC_MSA: Record<string, string> = {
  'avr-uno-blink': 'شفرة آلة \u2066AVR8\u2069 أصلية تقلب البت 5 في \u2066PORTB\u2069 (\u2066D13\u2069) عبر \u2066DDRB\u2069 و\u2066OUT\u2069.',
  'avr-uno-uart': 'يرسل \u2066"HEX\\n"\u2069 عبر \u2066USART0\u2069 في \u2066ATmega328P\u2069 مع قلبة \u2066D13\u2069.',
  'avr-attiny85-blink': 'يقلب \u2066PB0\u2069 (الطرف 5) على \u2066ATtiny85 DIP-8\u2069 باستخدام \u2066avr8js\u2069.',
  'arm-stm32-pc13': 'شفرة \u2066ARM Thumb-2\u2069 عند \u20660x08000000\u2069 تقلب \u2066GPIOC_ODR PC13\u2069.',
  'arm-rp2040-blink': 'شفرة \u2066ARM Cortex-M0+ Thumb\u2069 عند \u20660x10000000\u2069 تقلب \u2066SIO GPIO25\u2069.',
  'esp-c3-gpio2-blink': 'صورة تطبيق \u2066RISC-V RV32I\u2069 (معرّف الشريحة \u20660x0005\u2069) تجعل \u2066GPIO2\u2069 مخرجًا وتقلبه.',
  'esp-gpio2-blink': 'شفرة \u2066RISC-V RV32I\u2069 لـ \u2066GPIO2\u2069. لا يستطيع \u2066ESP32\u2069 الكلاسيكي تشغيلها: يحتاج صورة فلاش مدمجة.',
};

/** The sample's own English description, or its Arabic one when the table has it. An unknown id keeps the English sentence. */
export function hexSampleDescription(lang: string | undefined, id: string, fallback: string): string {
  if (lang === 'MSA') return SAMPLE_DESC_MSA[id] ?? fallback;
  return isAr(lang) ? (SAMPLE_DESC_AR[id] ?? fallback) : fallback;
}

/** Validator refusal codes that have words in the table. A code that is absent falls back to the validator's English sentence. */
const REASON_KEYS: Partial<Record<string, HexKey>> = {
  'chip-id': 'reasonChipId',
  'file-ihex': 'file-ihex', 'file-elf': 'file-elf', 'file-uf2': 'file-uf2', 'file-other': 'file-other',
};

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
