import { isAr } from './uiLang';
// Words for the Examples page and the Boards page. English is the source.
// Board, chip and protocol names (ESP32, ATmega328P, I2C, SPICE, HAL...) stay English in all three languages.
export type XKey = keyof typeof XEN;
export const XEN = {
  // Examples page
  exChip: 'READY-TO-RUN WORKSPACES',
  exSub: 'Inspect BOMs & source code or launch any circuit directly in Tarboush Circuit Studio.',
  exOpenSample: 'Open the Built-in Sample Project (my-test-project)',
  exFilterPh: 'Filter examples by board, sensor, protocol, or keyword...',
  lvlAll: 'All Levels', lvlBeginner: 'Beginner', lvlIntermediate: 'Intermediate', lvlPro: 'Pro',
  catAll: 'ALL', catEsp: 'ESP32 & IoT', catAvr: 'Arduino AVR', catArm: 'ARM & STM32', catRpi: 'Raspberry Pi', catMulti: 'Multi-Board', catAnalog: 'Pure Analog SPICE',
  exCounts: '{0} MCU · {1} Parts', exInspect: 'Inspect', exSimulate: 'Simulate', exNone: 'No examples match your filter.',
  exBoards: 'Boards: {0}', exPureAnalog: 'Pure Analog', exParts: 'Parts ({0}): {1}', exWires: 'Wires: {0}', exFirmware: 'Firmware Preview',
  exClose: 'Close', exOpenStudio: 'Open in Studio Editor',
  // Boards page
  bdChip: 'SUPPORTED HARDWARE MATRIX', bdTitle: 'All {0} Microcontrollers & Dev Kits',
  bdSub: 'Includes AVR8 kits & bare DIP chips, STM32 & RP2040/RP2350 ARM Cortex-M, Raspberry Pi Linux 40-pin SBCs, partner kits, and ESP-IDF support on every ESP device.',
  bdSearchPh: 'Search boards, CPUs, ATmega, STM32, ESP32, RP2040, M5Stack...', fAll: 'ALL',
  bdSpecs: '{0} · {1} MHz · {2} KB Flash · {3}V', bdBare: 'Bare MCU', bdLaunch: 'Launch Simulator', bdDatasheet: 'Datasheet',
};
export const XAR: Record<XKey, string> = {
  exChip: 'مشاريع جاهزة للتشغيل',
  exSub: 'اتفرّج على قايمة القطع والكود، أو شغّل أي دايرة علطول في استوديو طربوش للدوائر.',
  exOpenSample: 'افتح المثال الجاهز (my-test-project)',
  exFilterPh: 'دوّر في الأمثلة بالبورد أو السنسور أو البروتوكول أو أي كلمة...',
  lvlAll: 'كل المستويات', lvlBeginner: 'مبتدئ', lvlIntermediate: 'متوسط', lvlPro: 'محترف',
  catAll: 'الكل', catEsp: 'ESP32 وإنترنت الأشياء', catAvr: 'Arduino AVR', catArm: 'ARM و STM32', catRpi: 'Raspberry Pi', catMulti: 'أكتر من بورد', catAnalog: 'دواير أنالوج (SPICE)',
  exCounts: 'MCU: {0} · القطع: {1}', exInspect: 'اتفرّج', exSimulate: 'شغّل', exNone: 'مفيش أمثلة بتطابق البحث.',
  exBoards: 'البوردات: {0}', exPureAnalog: 'أنالوج بس', exParts: 'القطع ({0}): {1}', exWires: 'الأسلاك: {0}', exFirmware: 'معاينة الكود',
  exClose: 'اقفل', exOpenStudio: 'افتحه في المحرر',
  bdChip: 'الهاردوير المدعوم', bdTitle: 'كل الميكروكنترولرز وبوردات التطوير ({0})',
  bdSub: 'فيه بوردات AVR8 وشرائح DIP لوحدها، وSTM32 وRP2040/RP2350 (ARM Cortex-M)، وبوردات Raspberry Pi لينكس بـ 40 رجل، وبوردات الشركاء، ودعم ESP-IDF على كل أجهزة ESP.',
  bdSearchPh: 'دوّر على بورد أو CPU: ATmega وSTM32 وESP32 وRP2040 وM5Stack...', fAll: 'الكل',
  bdSpecs: '{0} · {1} MHz · {2} KB Flash · {3}V', bdBare: 'شريحة لوحدها', bdLaunch: 'شغّل المحاكي', bdDatasheet: 'الداتاشيت',
};
export const XMSA: Record<XKey, string> = {
  exChip: 'مشاريع جاهزة للتشغيل',
  exSub: 'استعرض قائمة القطع والشيفرة المصدرية، أو شغّل أي دارة مباشرة في استوديو طربوش للدوائر.',
  exOpenSample: 'فتح المثال الجاهز (my-test-project)',
  exFilterPh: 'ابحث في الأمثلة حسب اللوحة أو المستشعر أو البروتوكول أو أي كلمة...',
  lvlAll: 'كل المستويات', lvlBeginner: 'مبتدئ', lvlIntermediate: 'متوسط', lvlPro: 'محترف',
  catAll: 'الكل', catEsp: 'ESP32 وإنترنت الأشياء', catAvr: 'Arduino AVR', catArm: 'ARM و STM32', catRpi: 'Raspberry Pi', catMulti: 'لوحات متعددة', catAnalog: 'دارات تماثلية (SPICE)',
  exCounts: 'MCU: {0} · القطع: {1}', exInspect: 'استعراض', exSimulate: 'تشغيل', exNone: 'لا توجد أمثلة تطابق البحث.',
  exBoards: 'اللوحات: {0}', exPureAnalog: 'تماثلية فقط', exParts: 'القطع ({0}): {1}', exWires: 'الأسلاك: {0}', exFirmware: 'معاينة الشيفرة',
  exClose: 'إغلاق', exOpenStudio: 'فتح في المحرر',
  bdChip: 'العتاد المدعوم', bdTitle: 'جميع المتحكمات الدقيقة ولوحات التطوير ({0})',
  bdSub: 'تشمل لوحات AVR8 وشرائح DIP المنفردة، وSTM32 وRP2040/RP2350 (ARM Cortex-M)، ولوحات Raspberry Pi لينكس بـ 40 طرفًا، ولوحات الشركاء، ودعم ESP-IDF على كل أجهزة ESP.',
  bdSearchPh: 'ابحث عن لوحة أو CPU: ATmega وSTM32 وESP32 وRP2040 وM5Stack...', fAll: 'الكل',
  bdSpecs: '{0} · {1} MHz · {2} KB Flash · {3}V', bdBare: 'شريحة منفردة', bdLaunch: 'تشغيل المحاكي', bdDatasheet: 'ورقة البيانات',
};
export function makeXT(lang: string | undefined) {
  const table: Record<XKey, string> = lang === 'MSA' ? XMSA : isAr(lang) ? XAR : (XEN as Record<XKey, string>);
  return (k: XKey, ...v: (string | number)[]) => table[k].replace(/\{(\d)\}/g, (_m, i) => String(v[Number(i)] ?? ''));
}
