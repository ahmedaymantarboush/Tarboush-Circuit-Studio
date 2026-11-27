import { isAr } from './uiLang';
// Plain words for the noise setting. English is the source; Arabic is everyday wording.
export const NEN = {
  title: 'Realistic noise', close: 'Close',
  switchLabel: 'Add realistic noise to readings',
  what: 'Real sensors and wires are never perfectly steady. With noise on, some readings wobble a little, like in real life. With it off, readings are perfectly clean.',
  seed: 'Noise pattern number', seedHelp: 'The same number gives the same wobble every run, so you can repeat a test.',
  notConnected: 'What it changes today: resistors add real thermal noise (microvolts, too small to see on most probes). A DHT22 reading wobbles by about its datasheet repeatability (0.2 °C and 1 % humidity; its accuracy is wider, 0.5 °C and 2 %). We treat that repeatability as a 3-sigma bound, which is our assumption. Op-amps get a small seeded start-up offset (up to 2 mV, different per part) so balanced oscillators can start. Other sensors and parts stay clean.',
  on: 'On', off: 'Off',
} as const;
export type NKey = keyof typeof NEN;
export const NAR: Record<NKey, string> = {
  title: 'ضوضاء واقعية', close: 'إغلاق',
  switchLabel: 'ضيف ضوضاء واقعية على القراءات',
  what: 'الحساسات والأسلاك الحقيقية عمرها ما بتبقى ثابتة تمام. لما الضوضاء تكون شغالة، القراءات بتتأرجح شوية زي الحقيقة. ولما تكون مقفولة، القراءات بتبقى نضيفة تمام.',
  seed: 'رقم نمط الضوضاء', seedHelp: 'نفس الرقم بيدّي نفس التأرجح كل مرة، فتقدر تعيد نفس التجربة.',
  notConnected: 'اللي بتغيّره دلوقتي: المقاومات بتضيف ضوضاء حرارية حقيقية (ميكروفولت، صغيرة جدًا ومش هتظهر على أغلب البروبات). وقراءة DHT22 بتتأرجح تقريبًا بقد التكرارية بتاعتها في الداتاشيت (٠٫٢ درجة و١٪ رطوبة)، والدقة بتاعته أوسع (٠٫٥ درجة و٢٪). واحنا بنعتبر التكرارية دي حد ٣ سيجما، وده افتراض مننا. ومكبّر العمليات (op-amp) بياخد انحراف بداية صغير ثابت بالرقم العشوائي (لحد ٢ ملي فولت ومختلفة لكل قطعة) عشان دوائر التذبذب المتوازنة تقدر تبدأ. باقي الحساسات والقطع بتفضل نضيفة.',
  on: 'شغّال', off: 'مقفول',
};
export const NMSA: Record<NKey, string> = {
  title: 'ضوضاء واقعية', close: 'إغلاق',
  switchLabel: 'أضف ضوضاء واقعية إلى القراءات',
  what: 'الحساسات والأسلاك الحقيقية لا تكون ثابتة تمامًا أبدًا. عند تشغيل الضوضاء تتذبذب بعض القراءات قليلًا كما في الواقع. وعند إيقافها تكون القراءات نظيفة تمامًا.',
  seed: 'رقم نمط الضوضاء', seedHelp: 'يعطي الرقم نفسه التذبذب نفسه في كل تشغيل، فيمكنك إعادة التجربة نفسها.',
  notConnected: 'ما يتغير حاليًا: تضيف المقاومات ضوضاء حرارية حقيقية (ميكروفولت، صغيرة جدًا ولا تظهر على معظم البروبات). وتتذبذب قراءة DHT22 بمقدار قابلية التكرار المذكورة في الداتاشيت تقريبًا (٠٫٢ درجة و١٪ رطوبة)، أما دقتها فأوسع (٠٫٥ درجة و٢٪). ونعتبر قابلية التكرار هذه حدًّا عند ٣ سيجما، وهذا افتراض منا. ويأخذ مكبّر العمليات (op-amp) انحراف بداية صغيرًا ثابتًا بالرقم العشوائي (حتى ٢ ملي فولت ويختلف من قطعة لأخرى) كي تستطيع دوائر التذبذب المتوازنة أن تبدأ. وتبقى بقية الحساسات والقطع نظيفة.',
  on: 'يعمل', off: 'متوقف',
};
export function makeNT(lang: string | undefined) {
  const table: Record<NKey, string> = lang === 'MSA' ? NMSA : isAr(lang) ? NAR : (NEN as Record<NKey, string>);
  return (k: NKey) => table[k];
}
