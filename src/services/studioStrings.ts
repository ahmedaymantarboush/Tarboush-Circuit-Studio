import { isAr } from './uiLang';
// Words for the Component Studio and Datasheet windows. English is the source.
// Egyptian is plain everyday wording; Modern Standard (MSA) is formal. Part numbers, SPICE, I2C, SPI, UART, LED, GPIO and file names stay English in all three.
export type SKey = keyof typeof SEN;
export const SEN = {
  // Datasheet window
  dsTitle: 'Live Internet Datasheet Browser & Importer', close: 'Close',
  dsSearchPh: 'Search any chip or sensor datasheet (for example ATmega328P, STM32F103, PN532, LM358, MPU6050)…',
  dsFetch: 'Fetch from Internet', dsSearching: 'Searching Internet Archive manuals, the Wikipedia engineering index and distributor PDFs…',
  dsLive: 'Live Online Match', dsCached: 'Cached / Links Ready', dsImport: 'Import as New Component',
  dsDocs: 'Datasheet Documents & Manufacturer Sources ({0})', dsOpen: 'Open Datasheet', dsPreview: 'Preview Embedded', dsPreviewTitle: 'Internet Archive Datasheet Preview',
  // Component Studio window
  stNew: 'Component Studio — Easy Create & Edit', stEdit: 'Edit Component: {0}',
  importJson: 'Import JSON', exportJson: 'Export JSON',
  name: 'Component Name', partNo: 'Part Number', category: 'Category', pkg: 'Package Style', bodyColor: 'Body Color',
  width: 'Width (px)', height: 'Height (px)', dsUrl: 'Datasheet URL (or Auto-Fetch from Internet)', autoFill: 'Internet Auto-Fill', fetching: 'Fetching…',
  desc: 'Description', behavior: 'Simulation Behavior Model', logicEq: 'Boolean Logic Equation', i2cAddr: 'I2C Address (Hex, e.g. 0x48)',
  preview: 'Live Package Preview', pins: 'Pins ({0})', nPin: '{0}-Pin', addPin: 'Add Pin', pinId: 'ID', pinLabel: 'Label',
  left: 'left', right: 'right', top: 'top', bottom: 'bottom', removePin: 'Remove pin',
  reset: 'Reset to Built-in Default', save: 'Save Component to Studio',
  stQuerying: 'Querying online datasheet index…', stFilled: 'Auto-filled datasheet & specs from the internet!', stLoadedLink: 'Loaded verified datasheet link & specs.',
  stJsonOk: 'Loaded component JSON.', stJsonBad: 'Invalid component JSON file.',
  catPassives: 'Passives & Power', catSemi: 'Semiconductors & Analog ICs', catLed: 'LEDs & Lighting', catDisplays: 'Displays', catSwitches: 'Switches & Inputs', catSensors: 'Sensors', catMotors: 'Motors & Actuators', catLogic: 'Logic, Memory & Expanders', catWireless: 'Wireless, RFID & Comms', catProto: 'Prototyping & Instruments', catCustom: 'Custom',
  // Simulation behavior list
  bResistor: 'SPICE Resistor / Load', bCapacitor: 'SPICE Capacitor', bDiode: 'SPICE Diode', bLed: 'LED / Optical Indicator', bPush: 'Momentary Pushbutton',
  bToggle: 'Toggle Switch', bAnalog: 'Interactive Analog / Digital Sensor', bI2c: 'I2C Virtual Peripheral (Custom Hex Addr)', bSpi: 'SPI Virtual Peripheral',
  bUart: 'UART Serial Peripheral', bLogic: 'Digital Logic IC', bServo: 'Servo / Actuator', bReg: 'Voltage Regulator', bCustom: 'Custom Boolean Equation (OUT = ...)',
};
export const SAR: Record<SKey, string> = {
  dsTitle: 'متصفح الداتاشيت من النت + الاستيراد', close: 'اقفل',
  dsSearchPh: 'دوّر على داتاشيت أي شريحة أو سنسور (مثلا ATmega328P أو STM32F103 أو PN532 أو LM358 أو MPU6050)…',
  dsFetch: 'هات من النت', dsSearching: 'بندوّر في كتالوجات Internet Archive وفهرس Wikipedia الهندسي وملفات PDF بتاعة الموزّعين…',
  dsLive: 'نتيجة مباشرة من النت', dsCached: 'محفوظة / اللينكات جاهزة', dsImport: 'استورده كقطعة جديدة',
  dsDocs: 'ملفات الداتاشيت ومصادر الشركات المصنّعة ({0})', dsOpen: 'افتح الداتاشيت', dsPreview: 'معاينة جوّه التطبيق', dsPreviewTitle: 'معاينة الداتاشيت من Internet Archive',
  stNew: 'استوديو القطع — إنشاء وتعديل بسهولة', stEdit: 'تعديل القطعة: {0}',
  importJson: 'استيراد JSON', exportJson: 'تصدير JSON',
  name: 'اسم القطعة', partNo: 'رقم القطعة (Part Number)', category: 'التصنيف', pkg: 'شكل التغليف (Package)', bodyColor: 'لون الجسم',
  width: 'العرض (px)', height: 'الارتفاع (px)', dsUrl: 'لينك الداتاشيت (أو هاته من النت أوتوماتيك)', autoFill: 'املا من النت', fetching: 'بنجيب…',
  desc: 'الوصف', behavior: 'نوع سلوك المحاكاة', logicEq: 'معادلة المنطق (Boolean)', i2cAddr: 'عنوان I2C (Hex، مثلا 0x48)',
  preview: 'معاينة شكل القطعة', pins: 'الأرجل ({0})', nPin: '{0} رجل', addPin: 'ضيف رجل', pinId: 'الرمز (ID)', pinLabel: 'الاسم',
  left: 'شمال', right: 'يمين', top: 'فوق', bottom: 'تحت', removePin: 'امسح الرجل',
  reset: 'رجّع الافتراضي الأصلي', save: 'احفظ القطعة في الاستوديو',
  stQuerying: 'بندوّر في فهرس الداتاشيت على النت…', stFilled: 'اتملا الداتاشيت والمواصفات من النت!', stLoadedLink: 'اتحمّل لينك داتاشيت موثوق والمواصفات.',
  stJsonOk: 'اتحمّل ملف JSON بتاع القطعة.', stJsonBad: 'ملف JSON بتاع القطعة مش صحيح.',
  catPassives: 'مقاومات ومكثفات وطاقة', catSemi: 'أشباه موصلات وشرائح أنالوج', catLed: 'LED وإضاءة', catDisplays: 'شاشات', catSwitches: 'مفاتيح ومدخلات', catSensors: 'سنسورات', catMotors: 'موتورات ومحرّكات', catLogic: 'منطق وذاكرة وموسّعات', catWireless: 'لاسلكي وRFID واتصالات', catProto: 'تجارب وأجهزة قياس', catCustom: 'مخصص',
  bResistor: 'مقاومة / حِمل (SPICE)', bCapacitor: 'مكثّف (SPICE)', bDiode: 'دايود (SPICE)', bLed: 'LED / مؤشر ضوئي', bPush: 'زرار ضغط لحظي',
  bToggle: 'مفتاح تشغيل/إيقاف', bAnalog: 'سنسور أنالوج / ديجيتال تفاعلي', bI2c: 'جهاز I2C افتراضي (عنوان Hex تحدده)', bSpi: 'جهاز SPI افتراضي',
  bUart: 'جهاز UART تسلسلي', bLogic: 'دايرة منطقية ديجيتال (IC)', bServo: 'سيرفو / محرّك', bReg: 'منظّم جهد', bCustom: 'معادلة منطقية مخصصة (OUT = ...)',
};
export const SMSA: Record<SKey, string> = {
  dsTitle: 'متصفح أوراق البيانات (Datasheet) عبر الإنترنت والاستيراد', close: 'إغلاق',
  dsSearchPh: 'ابحث عن ورقة بيانات أي شريحة أو مستشعر (مثل ATmega328P أو STM32F103 أو PN532 أو LM358 أو MPU6050)…',
  dsFetch: 'جلب من الإنترنت', dsSearching: 'جارٍ البحث في أدلة Internet Archive وفهرس Wikipedia الهندسي وملفات PDF الخاصة بالموزّعين…',
  dsLive: 'نتيجة مباشرة من الإنترنت', dsCached: 'محفوظة / الروابط جاهزة', dsImport: 'استيراد كقطعة جديدة',
  dsDocs: 'مستندات أوراق البيانات ومصادر الشركات المصنّعة ({0})', dsOpen: 'فتح ورقة البيانات', dsPreview: 'معاينة داخل التطبيق', dsPreviewTitle: 'معاينة ورقة البيانات من Internet Archive',
  stNew: 'استوديو القطع — إنشاء وتعديل بسهولة', stEdit: 'تعديل القطعة: {0}',
  importJson: 'استيراد JSON', exportJson: 'تصدير JSON',
  name: 'اسم القطعة', partNo: 'رقم القطعة (Part Number)', category: 'الفئة', pkg: 'نمط التغليف (Package)', bodyColor: 'لون الجسم',
  width: 'العرض (px)', height: 'الارتفاع (px)', dsUrl: 'رابط ورقة البيانات (أو جلبه تلقائيًا من الإنترنت)', autoFill: 'تعبئة تلقائية من الإنترنت', fetching: 'جارٍ الجلب…',
  desc: 'الوصف', behavior: 'نموذج سلوك المحاكاة', logicEq: 'المعادلة المنطقية (Boolean)', i2cAddr: 'عنوان I2C (Hex، مثل 0x48)',
  preview: 'معاينة شكل القطعة', pins: 'الأطراف ({0})', nPin: 'أطراف: {0}', addPin: 'إضافة طرف', pinId: 'المعرّف (ID)', pinLabel: 'الاسم',
  left: 'يسار', right: 'يمين', top: 'أعلى', bottom: 'أسفل', removePin: 'حذف الطرف',
  reset: 'استعادة الإعداد الافتراضي الأصلي', save: 'حفظ القطعة في الاستوديو',
  stQuerying: 'جارٍ البحث في فهرس أوراق البيانات على الإنترنت…', stFilled: 'تمت تعبئة ورقة البيانات والمواصفات من الإنترنت!', stLoadedLink: 'تم تحميل رابط ورقة بيانات موثوق والمواصفات.',
  stJsonOk: 'تم تحميل ملف JSON الخاص بالقطعة.', stJsonBad: 'ملف JSON الخاص بالقطعة غير صالح.',
  catPassives: 'العناصر السلبية والطاقة', catSemi: 'أشباه الموصلات والدارات المتكاملة التماثلية', catLed: 'LED والإضاءة', catDisplays: 'شاشات العرض', catSwitches: 'المفاتيح والمدخلات', catSensors: 'المستشعرات', catMotors: 'المحركات والمشغّلات', catLogic: 'المنطق والذاكرة والموسّعات', catWireless: 'اللاسلكي وRFID والاتصالات', catProto: 'النماذج الأولية وأجهزة القياس', catCustom: 'مخصص',
  bResistor: 'مقاومة / حِمل (SPICE)', bCapacitor: 'مكثّف (SPICE)', bDiode: 'صمام ثنائي (SPICE)', bLed: 'LED / مؤشر ضوئي', bPush: 'زر ضغط لحظي',
  bToggle: 'مفتاح تبديل', bAnalog: 'مستشعر تماثلي / رقمي تفاعلي', bI2c: 'جهاز I2C افتراضي (عنوان Hex يحدده المستخدم)', bSpi: 'جهاز SPI افتراضي',
  bUart: 'جهاز UART تسلسلي', bLogic: 'دارة منطقية رقمية (IC)', bServo: 'سيرفو / مشغّل', bReg: 'منظّم جهد', bCustom: 'معادلة منطقية مخصصة (OUT = ...)',
};

export function makeST(lang: string | undefined) {
  const table: Record<SKey, string> = lang === 'MSA' ? SMSA : isAr(lang) ? SAR : (SEN as Record<SKey, string>);
  return (k: SKey, ...v: (string | number)[]) => table[k].replace(/\{(\d)\}/g, (_m, i) => String(v[Number(i)] ?? ''));
}
