// Words for the two modals a person meets first: the component picker and the library manager. English is the source;
// the Arabic is plain, everyday wording, and Egyptian and MSA are kept apart the way the editor bar keeps them.
//
// What stays as written: component and part names, their descriptions, library and vendor names, part numbers, and pin or
// protocol identifiers. A resistor is a resistor in both languages. What changes is the chrome around them.
//
// The search box is a real limit, not a translation: the index is built from the English names, part numbers and
// descriptions in the catalog, so an Arabic query matches nothing. The placeholder says what it does instead of inviting
// a search that cannot work. Arabic search over the catalog is a follow-up.
import { isAr } from './uiLang';

const L = (s: string) => `\u2066${s}\u2069`;

export const PKEN = {
  pkTitle: 'Component & MCU Picker ({0} parts · {1} boards)',
  pkCreateCustom: 'Create Custom Part',
  pkClose: 'Close',
  pkTabParts: 'Electronic Parts ({0})',
  pkTabBoards: 'MCUs & Dev Kits ({0})',
  pkSearch: 'Search components, pins, or synonyms ("oled", "nfc", "distance", "esp32")...',
  pkAllCategories: 'All Categories',
  pkAdd: 'Add',
  pkAddBoard: 'Add Board',
  pkPins: '{0} pins',
  pkPartLine: '{0} · {1} pins',
  pkEditPart: 'Edit Part',
  pkDatasheet: 'Datasheet',
  catPassives: 'Passives & Power',
  catSemi: 'Semiconductors & Analog ICs',
  catLeds: 'LEDs & Lighting',
  catDisplays: 'Displays',
  catSwitches: 'Switches & Inputs',
  catSensors: 'Sensors',
  catMotors: 'Motors & Actuators',
  catLogic: 'Logic, Memory & Expanders',
  catWireless: 'Wireless, RFID & Comms',
  catProto: 'Prototyping & Instruments',
  catCustom: 'Custom',
  libTitle: 'Library Manager + Custom .ZIP Upload — {0}',
  libSearch: 'Search Arduino, ESP-IDF, Adafruit, STM32 libraries...',
  libUpload: 'Upload .ZIP / .H Library',
  libInstalledOn: 'Installed on {0}:',
  libNone: 'None',
  libInstall: 'Install',
  libInstalled: 'Installed',
  libUploadedZip: 'Installed custom .ZIP library "{0}" ({1} KB) into {2}.',
  libAddedHeader: 'Added header "{0}" into {1} project files.',
};

export type PKKey = keyof typeof PKEN;

export const PKAR: Record<PKKey, string> = {
  pkTitle: 'اختيار القطع والبوردات ({0} قطعة · {1} بورد)',
  pkCreateCustom: 'اعمل قطعة',
  pkClose: 'اقفل',
  pkTabParts: 'القطع الإلكترونية ({0})',
  pkTabBoards: 'المتحكمات وبوردات التطوير ({0})',
  pkSearch: `ابحث بالاسم الإنجليزي أو رقم القطعة زي ${L('"oled"')} أو ${L('"nfc"')} أو ${L('"esp32"')}...`,
  pkAllCategories: 'كل الأقسام',
  pkAdd: 'ضيف',
  pkAddBoard: 'ضيف بورد',
  pkPins: '{0} أرجل',
  pkPartLine: '{0} · {1} أرجل',
  pkEditPart: 'عدّل القطعة',
  pkDatasheet: 'الداتاشيت',
  catPassives: 'القطع السلبية والباور',
  catSemi: 'نصف الموصلات والآيسيهات التماثلية',
  catLeds: `إضاءة و${L('LED')}`,
  catDisplays: 'شاشات',
  catSwitches: 'مفاتيح ودخلات',
  catSensors: 'حساسات',
  catMotors: 'موتورات ومشغلات',
  catLogic: 'منطق وذاكرة وتوسعات',
  catWireless: `لاسلكي و${L('RFID')} واتصالات`,
  catProto: 'بوردات تجارب وأجهزة قياس',
  catCustom: 'مخصص',
  libTitle: `مدير المكتبات + رفع ${L('.ZIP')} مخصص — {0}`,
  libSearch: `ابحث باسم المكتبة أو وصفها زي ما هو مكتوب (${L('Arduino')}, ${L('ESP-IDF')}, ${L('Adafruit')}, ${L('STM32')})...`,
  libUpload: `ارفع مكتبة ${L('.ZIP / .H')}`,
  libInstalledOn: 'متسطّبة على {0}:',
  libNone: 'مفيش',
  libInstall: 'سطّب',
  libInstalled: 'متسطّبة',
  libUploadedZip: `اتسطّبت مكتبة ${L('.ZIP')} مخصصة "{0}" ({1} ${L('KB')}) في {2}.`,
  libAddedHeader: `اتضاف الهيدر "{0}" لملفات مشروع {1}.`,
};

export const PKMSA: Record<PKKey, string> = {
  pkTitle: 'اختيار المكوّنات واللوحات ({0} مكوّن · {1} لوحة)',
  pkCreateCustom: 'أنشئ مكوّناً مخصصاً',
  pkClose: 'إغلاق',
  pkTabParts: 'المكوّنات الإلكترونية ({0})',
  pkTabBoards: 'المتحكمات ولوحات التطوير ({0})',
  pkSearch: `ابحث بالاسم الإنجليزي أو رقم المكوّن مثل ${L('"oled"')} أو ${L('"nfc"')} أو ${L('"esp32"')}...`,
  pkAllCategories: 'كل الفئات',
  pkAdd: 'أضف',
  pkAddBoard: 'أضف لوحة',
  pkPins: '{0} أطراف',
  pkPartLine: '{0} · {1} أطراف',
  pkEditPart: 'تعديل المكوّن',
  pkDatasheet: 'ورقة البيانات',
  catPassives: 'المكوّنات السلبية والقدرة',
  catSemi: 'أشباه الموصلات والدارات التماثلية',
  catLeds: `إضاءة و${L('LED')}`,
  catDisplays: 'شاشات',
  catSwitches: 'مفاتيح ومدخلات',
  catSensors: 'حساسات',
  catMotors: 'محركات ومشغلات',
  catLogic: 'منطق وذاكرة وتوسعات',
  catWireless: `لاسلكي و${L('RFID')} واتصالات`,
  catProto: 'لوحات تجارب وأجهزة قياس',
  catCustom: 'مخصص',
  libTitle: `مدير المكتبات + رفع ${L('.ZIP')} مخصص — {0}`,
  libSearch: `ابحث باسم المكتبة أو وصفها كما هو مكتوب (${L('Arduino')}, ${L('ESP-IDF')}, ${L('Adafruit')}, ${L('STM32')})...`,
  libUpload: `ارفع مكتبة ${L('.ZIP / .H')}`,
  libInstalledOn: 'المثبّتة على {0}:',
  libNone: 'لا شيء',
  libInstall: 'ثبّت',
  libInstalled: 'مثبّتة',
  libUploadedZip: `ثُبّتت مكتبة ${L('.ZIP')} مخصصة "{0}" ({1} ${L('KB')}) في {2}.`,
  libAddedHeader: `أُضيف الملف "{0}" إلى ملفات مشروع {1}.`,
};

// The catalog's category values are the keys the app stores; the label is what a person reads.
const CATEGORY_KEY: Record<string, PKKey> = {
  'Passives & Power': 'catPassives',
  'Semiconductors & Analog ICs': 'catSemi',
  'LEDs & Lighting': 'catLeds',
  Displays: 'catDisplays',
  'Switches & Inputs': 'catSwitches',
  Sensors: 'catSensors',
  'Motors & Actuators': 'catMotors',
  'Logic, Memory & Expanders': 'catLogic',
  'Wireless, RFID & Comms': 'catWireless',
  'Prototyping & Instruments': 'catProto',
  Custom: 'catCustom',
};

export function makePK(lang: string | undefined) {
  const ar = isAr(lang);
  const table: Record<PKKey, string> = lang === 'MSA' ? PKMSA : ar ? PKAR : (PKEN as Record<PKKey, string>);
  const t = (k: PKKey, ...v: (string | number)[]) =>
    table[k].replace(/\{(\d)\}/g, (_m, i) => {
      const x = v[Number(i)] === undefined ? '' : String(v[Number(i)]);
      return ar && x ? `\u2068${x}\u2069` : x;
    });
  // A category the table does not know (a custom one) is shown as the catalog stores it rather than dropped.
  const category = (value: string) => (CATEGORY_KEY[value] ? t(CATEGORY_KEY[value]) : value);
  return Object.assign(t, { category });
}
